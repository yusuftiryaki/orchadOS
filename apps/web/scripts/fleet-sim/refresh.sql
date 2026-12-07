-- Fleet sim daily refresh (`fleet-sim refresh [--network]`; docs/
-- deployment.md › Test projesinde deneme), after `fleet-sim load`, for one
-- sim org (fleet_sim.org: "Filo sim" or "Filo sim ağ"):
--
-- 1. Work whose day has passed without the robots (no `fleet-sim run` that
--    day): a scheduled request whose committed days are all over, with no
--    order out, is cancelled as ops would (the planner closes its
--    assignment), and so is an open rental whose window has passed; the next
--    load opens a new request on the parcel.
-- 2. Planned visits for the work calendar: a periodic scan on days 1, 3, 5
--    and 8 from today, each on another parcel (marked "fleet-sim" in their
--    notes); a sim visit whose day has passed is cancelled.
-- 3. The org's forecast cells are registered as synthetic (migration
--    20261211100500_sim_synthetic_weather.sql) when every parcel in the cell
--    is the org's; sim runs older than 40 days are removed. sim.ts then writes
--    the synthetic forecast of each registered cell.
--
-- One transaction; ends with the summary (one JSON line). Writes nothing
-- outside the org's rows, its cells' registration and their synthetic runs.

do $$
declare
  v_org constant uuid := current_setting('fleet_sim.org')::uuid;
  v_today constant date := (now() at time zone 'Europe/Istanbul')::date;
  v_offsets constant integer[] := array[1, 3, 5, 8];
  v_parcels uuid[];
  v_parcel uuid;
  v_cancelled integer := 0;
  v_visits_cancelled integer := 0;
  v_visits_added integer := 0;
  v_cells jsonb;
  v_skipped jsonb;
  i integer;
begin
  if v_org not in ('f5000000-0000-4000-8000-000000000001', 'f6000000-0000-4000-8000-000000000001') then
    raise exception 'fleet_sim refresh: % is not a sim org', v_org;
  end if;
  if not exists (select 1 from public.org o where o.id = v_org) then
    raise exception 'fleet_sim refresh: run fleet-sim load first';
  end if;

  -- 1. Requests whose days passed without the robots.
  with stale as (
    select r.id
    from public.service_request r
    where r.org_id = v_org
      and ((r.status = 'scheduled' and r.scheduled_date is not null
            and r.scheduled_date + coalesce((
                  select max(a.day_count) from public.plan_assignment a
                  where a.service_request_id = r.id and a.status = 'committed'), 1) - 1 < v_today)
           -- A rental whose window has passed (it is never moved).
           or (r.status in ('requested', 'scheduled') and r.rental_end is not null and r.rental_end <= now()))
      and not exists (select 1 from public.plan_assignment a
                      where a.service_request_id = r.id and a.status = 'dispatched')
      and not exists (select 1 from public.robot_mission m
                      where m.service_request_id = r.id
                        and m.status in ('dispatched', 'accepted', 'running', 'paused'))
  ),
  done as (
    update public.service_request r
    set status = 'cancelled', cancelled_at = now(), cancelled_by_role = 'ops',
        cancel_reason = 'Filo sim: günü geçti, robotlar o gün çalışmadı (fleet-sim refresh)'
    from stale s
    where r.id = s.id
    returning r.session_id
  ),
  sessions as (
    update public.session x set status = 'cancelled'
    from done d
    where x.id = d.session_id and x.status = 'planned'
    returning x.id
  )
  select count(*) into v_cancelled from done;

  -- 2. Visits.
  update public.session s set status = 'cancelled'
  where s.org_id = v_org and s.status = 'planned' and s.kind = 'periodic_scan'
    and s.notes like 'fleet-sim%' and s.planned_date < v_today;
  get diagnostics v_visits_cancelled = row_count;

  v_parcels := array(
    select p.id from public.parcel p
    where p.org_id = v_org and p.status = 'active_monitoring'
      and exists (select 1 from public.boundary b where b.parcel_id = p.id)
    order by p.name, p.id);
  if cardinality(v_parcels) > 0 then
    foreach i in array v_offsets loop
      if not exists (
        select 1 from public.session s
        where s.org_id = v_org and s.status = 'planned' and s.kind = 'periodic_scan'
          and s.notes like 'fleet-sim%' and s.planned_date = v_today + i
      ) then
        -- Another parcel each day, moving on with the date.
        v_parcel := v_parcels[1 + ((v_today - date '2026-01-01') + i) % cardinality(v_parcels)];
        insert into public.session (org_id, parcel_id, kind, status, planned_date, notes)
        values (v_org, v_parcel, 'periodic_scan', 'planned', v_today + i,
          'fleet-sim: sentetik tarama ziyareti (çalışma takvimi için)');
        v_visits_added := v_visits_added + 1;
      end if;
    end loop;
  end if;

  -- 3. Forecast cells.
  with place as (
    select p.id, p.org_id, private.weather_parcel_point(p.id) as pt
    from public.parcel p
  ),
  cell as (
    select distinct private.forecast_snap(extensions.st_y(x.pt)) as lat,
                    private.forecast_snap(extensions.st_x(x.pt)) as lon
    from place x
    where x.org_id = v_org and x.pt is not null
  ),
  judged as (
    select c.lat, c.lon,
      exists (
        select 1 from place y
        where y.org_id <> v_org and y.pt is not null
          and private.forecast_snap(extensions.st_y(y.pt)) = c.lat
          and private.forecast_snap(extensions.st_x(y.pt)) = c.lon
      ) or exists (
        select 1 from private.forecast_synthetic_cell z
        where z.grid_lat = c.lat and z.grid_lon = c.lon and z.org_id <> v_org
      ) as shared
    from cell c
  ),
  registered as (
    insert into private.forecast_synthetic_cell (grid_lat, grid_lon, org_id, note)
    select j.lat, j.lon, v_org, 'fleet-sim refresh' from judged j where not j.shared
    on conflict (grid_lat, grid_lon) do nothing
    returning grid_lat
  )
  select
    coalesce(jsonb_agg(jsonb_build_object('lat', j.lat, 'lon', j.lon) order by j.lat, j.lon)
             filter (where not j.shared), '[]'::jsonb),
    coalesce(jsonb_agg(jsonb_build_object('lat', j.lat, 'lon', j.lon) order by j.lat, j.lon)
             filter (where j.shared), '[]'::jsonb)
  into v_cells, v_skipped
  from judged j;

  delete from private.weather_forecast f
  using private.forecast_synthetic_cell c
  where c.org_id = v_org and f.source = 'synthetic'
    and f.grid_lat = c.grid_lat and f.grid_lon = c.grid_lon
    and f.fetched_at < now() - interval '40 days';

  perform set_config('fleet_sim.refresh', jsonb_build_object(
    'org_id', v_org,
    'cancelled', v_cancelled,
    'visits_cancelled', v_visits_cancelled,
    'visits_added', v_visits_added,
    'visits_open', (select count(*) from public.session s
                    where s.org_id = v_org and s.status = 'planned' and s.kind = 'periodic_scan'
                      and s.notes like 'fleet-sim%' and s.planned_date >= v_today),
    'cells', v_cells,
    'cells_shared', v_skipped
  )::text, true);
end;
$$;

select current_setting('fleet_sim.refresh');
