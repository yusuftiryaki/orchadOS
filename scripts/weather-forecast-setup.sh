#!/usr/bin/env bash
# Sets up the weather forecast (İP20, docs/calisma-takvimi.md) on a hosted
# Supabase project: the WEATHER_FORECAST_USER_AGENT Edge secret (app name and
# contact address, required by MET Norway; from a GitHub secret of the same
# name, never in the repository) and Vault weather_forecast_url, the address
# the hourly pg_cron job weather-forecast calls
# (private.dispatch_weather_forecast). Then calls the job's function once and
# reports the outcome. Run by deploy-db and deploy-db-pilot after the Edge
# Functions are deployed. Without the GitHub secret: a warning, nothing set.
#
# Safe to run again: the Vault entry is rewritten only when it points
# elsewhere, and the function only requests cells that are due. Through the
# Management API with the access token; the cron secret (orchados_cron_secret)
# is never written here, only compared with the Edge secret by sha256 digest.
# The report holds counts and status codes only: no cells, no User-Agent.
#
#   weather-forecast-setup.sh          set up, call once, report
#   weather-forecast-setup.sh status   report only
#
# Needs SUPABASE_ACCESS_TOKEN, SUPABASE_PROJECT_REF and (set up)
# WEATHER_FORECAST_USER_AGENT. Tests: SUPABASE_API, SETTLE_SECONDS.
set -euo pipefail

mode=${1:-setup}
case "$mode" in
  setup | status) ;;
  *) echo "usage: $0 [status]" >&2; exit 2 ;;
esac

: "${SUPABASE_ACCESS_TOKEN:?}" "${SUPABASE_PROJECT_REF:?}"
[[ "$SUPABASE_PROJECT_REF" =~ ^[a-z0-9]+$ ]] || { echo "::error::SUPABASE_PROJECT_REF is not a project ref."; exit 1; }
user_agent=${WEATHER_FORECAST_USER_AGENT:-}
if [ "$mode" = setup ] && [ -z "$user_agent" ]; then
  echo "::warning::The WEATHER_FORECAST_USER_AGENT secret is not set; the weather forecast stays off (docs/deployment.md › Hava tahmini)."
  exit 0
fi
url="https://$SUPABASE_PROJECT_REF.supabase.co/functions/v1/weather-forecast"
api="${SUPABASE_API:-https://api.supabase.com}/v1/projects/$SUPABASE_PROJECT_REF"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
printf 'Authorization: Bearer %s\n' "$SUPABASE_ACCESS_TOKEN" > "$tmp/auth"

# post WHAT PATH: POSTs $tmp/body, the answer in $tmp/resp.
post() {
  local code
  code=$(curl -sS -o "$tmp/resp" -w '%{http_code}' -X POST -H @"$tmp/auth" -H "Content-Type: application/json" \
    --data-binary @"$tmp/body" "$api$2") || { echo "::error::$1: request failed."; exit 1; }
  case "$code" in
    2??) ;;
    *) echo "::error::$1: HTTP $code $(jq -r '.message // ""' "$tmp/resp" 2>/dev/null | head -c 300)"; exit 1 ;;
  esac
}
query() { jq -n --arg q "$2" '{query: $q}' > "$tmp/body"; post "$1" /database/query; }

if [ "$mode" = setup ]; then
  UA="$user_agent" jq -n '[{name: "WEATHER_FORECAST_USER_AGENT", value: env.UA}]' > "$tmp/body"
  post "WEATHER_FORECAST_USER_AGENT" /secrets
  echo "Edge secret WEATHER_FORECAST_USER_AGENT: set"

  # The same upsert as scripts/vault-signup-cleanup.sh.
  query "Vault weather_forecast_url" "do \$\$ begin
  if exists (select 1 from vault.secrets where name = 'weather_forecast_url') then
    if (select decrypted_secret from vault.decrypted_secrets where name = 'weather_forecast_url' limit 1) is distinct from '$url' then
      perform vault.update_secret((select id from vault.secrets where name = 'weather_forecast_url'), '$url');
    end if;
  else
    perform vault.create_secret('$url', 'weather_forecast_url');
  end if;
end \$\$;"
  echo "Vault weather_forecast_url: $url"

  # A new Edge secret reaches the function within seconds.
  sleep "${SETTLE_SECONDS:-20}"
  query "private.dispatch_weather_forecast()" "select private.dispatch_weather_forecast() as id"
  id=$(jq -r '.[0].id // ""' "$tmp/resp")
  sleep "${SETTLE_SECONDS:-60}"
  if [[ "$id" =~ ^[0-9]+$ ]]; then
    # The function answers with counts ({claimed, recorded, ...}) or an error code.
    query "weather-forecast answer" "select coalesce(status_code::text, '') as code, coalesce(left(content, 200), '') as content
  from net._http_response where id = $id"
    echo "Called: HTTP $(jq -r '.[0].code // "no answer yet"' "$tmp/resp") $(jq -r '.[0].content // ""' "$tmp/resp")"
  else
    echo "Not called (no Vault address or cron secret)."
  fi
fi

query "forecast status" "select
  (select count(*) from cron.job where jobname = 'weather-forecast' and active) as jobs,
  coalesce((select encode(sha256(convert_to(decrypted_secret, 'UTF8')), 'hex')
    from vault.decrypted_secrets where name = 'orchados_cron_secret' and decrypted_secret <> '' limit 1), '') as cron_digest,
  (select count(*) from private.weather_fetch_points()) as parcels,
  count(*) as cells,
  count(*) filter (where last_status in ('ok', 'not_modified')) as good,
  count(*) filter (where last_status = 'error') as failed,
  count(*) filter (where last_status = 'error' and http_status = 403) as refused,
  coalesce(string_agg(distinct concat_ws(' ', error, http_status), ', ') filter (where last_status = 'error'), '') as errors,
  coalesce(to_char(max(last_success_at) at time zone 'utc', 'YYYY-MM-DD HH24:MI'), '') as last_success
  from private.weather_forecast_fetch where source = 'met_norway'"
row=$(jq -c '.[0]' "$tmp/resp")
get() { jq -r --arg k "$1" '.[$k] // ""' <<<"$row"; }
echo "Parcels to forecast: $(get parcels); cells: $(get cells), last fetch good: $(get good), failed: $(get failed) $(get errors); last success (UTC): $(get last_success)"

rc=0
if [ "$(get jobs)" = 0 ]; then
  echo "::error::The pg_cron job weather-forecast is missing or inactive."; rc=1
fi
edge_digest=$(curl -fsS -H @"$tmp/auth" "$api/secrets" | jq -r '.[] | select(.name == "ORCHADOS_CRON_SECRET") | .value // ""')
if [ -z "$(get cron_digest)" ] || [ "$(get cron_digest)" != "$edge_digest" ]; then
  echo "::warning::Vault orchados_cron_secret and the ORCHADOS_CRON_SECRET Edge secret are missing or differ; the forecast job cannot run (docs/deployment.md › Hava tahmini)."
fi
if [ "$(get refused)" != 0 ]; then
  echo "::error::MET Norway answers 403: the User-Agent is refused."; rc=1
fi
exit "$rc"
