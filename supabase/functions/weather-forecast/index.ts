// weather-forecast: fetches MET Norway forecasts for the grid cells of our
// parcels (İP20, docs/calisma-takvimi.md). verify_jwt is off; the caller is
// checked here.
//
// POST /functions/v1/weather-forecast   x-orchados-cron-secret (pg_cron via pg_net)
//   -> 200 {claimed, recorded, not_modified, failed} | 401 unauthorized |
//      405 | 500 failed | 503 not_configured (no WEATHER_FORECAST_USER_AGENT:
//      nothing is claimed or requested)
//
// Environment: ORCHADOS_CRON_SECRET, WEATHER_FORECAST_USER_AGENT (app name and
// contact address, required by MET Norway; not in the repository).
// Logic: ../_shared/forecast/handler.ts. Parcels never reach this function:
// only grid cell centres are requested.

import { envFrom, handleWeatherForecast } from "../_shared/forecast/handler.ts";

Deno.serve((req) => handleWeatherForecast(req, { env: envFrom((key) => Deno.env.get(key)) }));
