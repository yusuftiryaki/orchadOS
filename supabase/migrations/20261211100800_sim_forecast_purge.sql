-- Old synthetic runs of the fleet sim's cells may be deleted.
--
-- `fleet-sim refresh` (apps/web/scripts/fleet-sim/refresh.sql) deletes the
-- synthetic runs of its registered cells (private.forecast_synthetic_cell)
-- fetched more than 40 days ago, so that the daily runs do not pile up on the
-- test project. The table's insert-only trigger refused it: the delete failed
-- once the first "past" run (fetched 31 days before its refresh) passed 40
-- days, and with it every daily fleet-sim job.
--
-- The trigger now lets a DELETE through for a `synthetic` run whose cell is
-- registered in forecast_synthetic_cell; everything else is refused as before
-- (same message as private.forbid_mutation). The pilot's table has no
-- registered cell, so its runs stay insert-only. Synthetic runs of the sim are
-- not measurements and belong to no real place.

create function private.weather_forecast_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and old.source = 'synthetic'
     and private.forecast_is_synthetic_cell(old.grid_lat, old.grid_lon) then
    return old;
  end if;
  raise exception '% on %.% is not allowed: table is insert-only', tg_op, tg_table_schema, tg_table_name
    using errcode = 'P0001', hint = 'Insert a new row instead of changing an existing one.';
end;
$$;
comment on function private.weather_forecast_guard() is
  'Insert-only guard of private.weather_forecast, except that synthetic runs of the fleet sim''s registered cells '
  '(private.forecast_synthetic_cell) may be deleted (fleet-sim refresh).';
revoke all on function private.weather_forecast_guard() from public, anon, authenticated, service_role;

drop trigger weather_forecast_insert_only on private.weather_forecast;
create trigger weather_forecast_insert_only before update or delete on private.weather_forecast
for each row execute function private.weather_forecast_guard();
