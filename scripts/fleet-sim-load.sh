#!/usr/bin/env bash
# Loads the multi-service simulation (simulated robot models, attachments,
# robots, a station with chemical storage, services and sample requests:
# supabase/sim/multi-service.sql) into the local stack or the hosted TEST
# project. Never the pilot project: no pilot target exists, and a database URL
# naming the pilot project's ref (PILOT_SUPABASE_PROJECT_REF) is refused.
#
#   scripts/fleet-sim-load.sh --target local [--org <uuid>]   # default: the seed org
#   FLEET_SIM_DB_URL=postgresql://... scripts/fleet-sim-load.sh --target test --org <uuid>
#
# Docs: docs/veri-modeli.md "Çok hizmetli filo", the fleet-sim-data workflow.
set -euo pipefail

usage() {
  echo "usage: $0 --target local|test [--org <uuid>]" >&2
  exit 2
}

target=""
org=""
while [ $# -gt 0 ]; do
  case "$1" in
    --target) target="${2:-}"; shift 2 ;;
    --org) org="${2:-}"; shift 2 ;;
    -h | --help) usage ;;
    *) usage ;;
  esac
done

uuid_re='^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
case "$target" in
  local)
    db_url="${FLEET_SIM_DB_URL:-postgresql://postgres:postgres@127.0.0.1:54322/postgres}"
    org="${org:-b0000000-0000-4000-8000-000000000001}"
    ;;
  test)
    db_url="${FLEET_SIM_DB_URL:-}"
    if [ -z "$db_url" ]; then
      echo "fleet sim: FLEET_SIM_DB_URL is required for --target test" >&2
      exit 2
    fi
    if [ -z "$org" ]; then
      echo "fleet sim: --org is required for --target test" >&2
      exit 2
    fi
    ;;
  *)
    echo "fleet sim: target must be local or test (the pilot project is never loaded)" >&2
    exit 2
    ;;
esac
if ! [[ "$org" =~ $uuid_re ]]; then
  echo "fleet sim: --org must be a uuid" >&2
  exit 2
fi
if [ -n "${PILOT_SUPABASE_PROJECT_REF:-}" ] && [[ "$db_url" == *"$PILOT_SUPABASE_PROJECT_REF"* ]]; then
  echo "fleet sim: refusing the pilot project" >&2
  exit 3
fi

here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
psql "$db_url" -X -q -v ON_ERROR_STOP=1 -v org="$org" -v target="$target" -f "$here/supabase/sim/multi-service.sql"
