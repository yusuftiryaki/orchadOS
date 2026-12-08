-- Station network, package B2 (docs/superpowers/specs/2026-12-05-istasyon-agi-design.md
-- §5.5–5.7, §6.1, §6.6, §7.1–7.2; docs/veri-modeli.md "İstasyon ağı"): the
-- planner's input with the switch off (unchanged) and on (network, stations,
-- robots, requests, relocations), the apply's legs, relocation proposals,
-- days and expiries, the leg chain (transit order with its site and route,
-- the work order's order.dock, the next leg when an order is done, a failed
-- transit), relocation transitions (in_progress, done, expiry of an approved
-- one, failure), ops' manual dispatch rule and home change, the spraying
-- depot. Seed: org b0..01, ops a0..05, robot user a0..07 (robot 92..01).
-- One transaction.
begin;
create extension if not exists pgtap with schema extensions;
select plan(143);

select testing.reset_to_seed();

create function pg_temp.as_user(p_id uuid) returns void language sql
as $$ select set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true) $$;
create function pg_temp.error_of(p_sql text) returns text language plpgsql
as $$
declare
  v_detail text;
begin
  execute p_sql;
  return null;
exception when others then
  get stacked diagnostics v_detail = pg_exception_detail;
  return sqlstate || ' ' || sqlerrm || coalesce(' / ' || nullif(v_detail, ''), '');
end;
$$;
create temporary table ids (k text primary key, v uuid) on commit drop;
create temporary table claims (k text primary key, c jsonb) on commit drop;
grant select, insert, update on ids, claims to authenticated, service_role;
create function pg_temp.id(p_k text) returns uuid language sql stable as $$ select v from ids where k = p_k $$;
create function pg_temp.c(p_k text) returns jsonb language sql stable as $$ select c from claims where k = p_k $$;
create function pg_temp.line(variadic p double precision[]) returns jsonb language sql immutable
as $$ select jsonb_build_object('type', 'LineString', 'coordinates',
  (select jsonb_agg(jsonb_build_array(p[i], p[i + 1]) order by i) from generate_series(1, array_length(p, 1), 2) i)) $$;
-- Local time on today + p_days.
create function pg_temp.at(p_days integer, p_time text) returns timestamptz language sql stable
as $$ select (((now() at time zone 'Europe/Istanbul')::date + p_days) + p_time::time) at time zone 'Europe/Istanbul' $$;
create function pg_temp.iso(p_at timestamptz) returns text language sql stable
as $$ select to_char(p_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') $$;
create function pg_temp.d1() returns date language sql stable
as $$ select (now() at time zone 'Europe/Istanbul')::date + 1 $$;
create function pg_temp.msg(p_body jsonb) returns jsonb language sql stable
as $$ select jsonb_build_object('schema', 'orchados.robot/1', 'robot_id', '92000000-0000-4000-8000-000000000001',
  'ts', '2026-12-05T08:00:00Z') || p_body $$;
create function pg_temp.robot_state(p_state jsonb) returns void language sql
as $$
  insert into public.robot_state (robot_id, org_id, seq, mission_state, state, reported_at)
  values ('92000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001',
    (extract(epoch from clock_timestamp()) * 1000000)::bigint, 'idle', p_state, now())
  on conflict (robot_id) do update set seq = excluded.seq, state = excluded.state, received_at = now()
$$;
-- A run as the Edge Function does it, on the planning clock p_now: older
-- runs are moved back so this one is the clock's latest.
create function pg_temp.claim(p_k text, p_now timestamptz) returns jsonb language plpgsql
as $$
declare
  v jsonb;
begin
  update public.plan_run set started_at = started_at - interval '1 hour'
  where org_id = 'b0000000-0000-4000-8000-000000000001';
  v := public.fleet_planner_claim('b0000000-0000-4000-8000-000000000001', 'tick', p_now);
  insert into claims values (p_k, v) on conflict (k) do update set c = excluded.c;
  return v;
end;
$$;
create function pg_temp.apply(p_k text, p_result jsonb) returns jsonb language sql
as $$ select public.fleet_planner_apply((pg_temp.c(p_k) ->> 'run_id')::uuid,
  jsonb_build_object('assignments', '[]'::jsonb, 'warnings', '[]'::jsonb, 'consideredRequestIds', '[]'::jsonb,
    'methodVersion', 'planner-v3', 'stats', '{}'::jsonb, 'legs', '[]'::jsonb) || p_result) $$;
-- A planned leg (types.ts PlannedLeg) on tomorrow.
create function pg_temp.leg(p_seq integer, p_kind text, p_request text, p_station text, p_from text, p_to text,
  p_edges text[], p_dirs boolean[], p_start text, p_end text, p_relocation uuid default null)
returns jsonb language sql stable
as $$ select jsonb_build_object('robotId', '92000000-0000-4000-8000-000000000001', 'day', pg_temp.d1(),
  'seq', p_seq, 'kind', p_kind, 'requestId', pg_temp.id(p_request), 'relocationId', p_relocation,
  'stationId', pg_temp.id(p_station), 'fromNode', pg_temp.id(p_from), 'toNode', pg_temp.id(p_to),
  'edgeIds', coalesce((select jsonb_agg(pg_temp.id(e)) from unnest(p_edges) e), '[]'::jsonb),
  'edgeDirs', coalesce(to_jsonb(p_dirs), '[]'::jsonb),
  'start', pg_temp.iso(pg_temp.at(1, p_start)), 'end', pg_temp.iso(pg_temp.at(1, p_end)), 'lengthM', 300) $$;
create function pg_temp.open_of(p_k text) returns public.plan_assignment language sql stable
as $$ select * from public.plan_assignment a where a.service_request_id = pg_temp.id(p_k)
  and a.status in ('proposed', 'committed', 'dispatched') $$;
create function pg_temp.mission() returns public.robot_mission language sql stable
as $$ select * from public.robot_mission m where m.robot_id = '92000000-0000-4000-8000-000000000001'
  order by m.dispatched_at desc, m.id desc limit 1 $$;
create function pg_temp.open_mission() returns public.robot_mission language sql stable
as $$ select * from public.robot_mission m where m.robot_id = '92000000-0000-4000-8000-000000000001'
  and m.status in ('dispatched', 'accepted', 'running', 'paused') $$;
-- The robot accepts its open order and ends it.
create function pg_temp.robot_ends(p_outcome text, p_message text default '') returns void language plpgsql
as $$
declare
  v uuid := (pg_temp.open_mission()).id;
begin
  perform pg_temp.as_user('a0000000-0000-4000-8000-000000000007');
  perform public.robot_ack_order(pg_temp.msg(jsonb_build_object('order_id', v, 'accepted', true, 'reason', null,
    'work_width_m', 0.5, 'agent_version', 'pgtap')));
  perform public.robot_finish_order(pg_temp.msg(jsonb_build_object('order_id', v, 'outcome', p_outcome,
    'last_chunk_seq', -1, 'message', p_message)));
  perform set_config('request.jwt.claims', '', true);
end;
$$;
-- The robot refuses its open order.
create function pg_temp.robot_rejects(p_reason text) returns void language plpgsql
as $$
declare
  v uuid := (pg_temp.open_mission()).id;
begin
  perform pg_temp.as_user('a0000000-0000-4000-8000-000000000007');
  perform public.robot_ack_order(pg_temp.msg(jsonb_build_object('order_id', v, 'accepted', false, 'reason', p_reason)));
  perform set_config('request.jwt.claims', '', true);
end;
$$;
create function pg_temp.leg_status(p_seq integer) returns text language sql stable
as $$ select kind || ':' || status from public.plan_leg where robot_id = '92000000-0000-4000-8000-000000000001'
  and day = (now() at time zone 'Europe/Istanbul')::date + 1 and seq = p_seq $$;
create function pg_temp.max_seq() returns integer language sql stable
as $$ select coalesce(max(seq), 0) from public.plan_leg where robot_id = '92000000-0000-4000-8000-000000000001'
  and day = (now() at time zone 'Europe/Istanbul')::date + 1 $$;
-- Largest step between consecutive points of a site's route (m).
create function pg_temp.max_step(p_site jsonb) returns double precision language sql stable
as $$ select max(extensions.st_distance(extensions.st_pointn(g, i)::extensions.geography,
    extensions.st_pointn(g, i + 1)::extensions.geography))
  from (select extensions.st_setsrid(extensions.st_geomfromgeojson(f -> 'geometry'), 4326) g
        from jsonb_array_elements(p_site -> 'features') f where f -> 'properties' ->> 'kind' = 'route') r,
  generate_series(1, extensions.st_npoints(g) - 1) i $$;
create function pg_temp.kinds(p_site jsonb) returns text language sql stable
as $$ select string_agg((f -> 'properties' ->> 'kind') || ':' || (f -> 'properties' ->> 'name'), ',')
  from jsonb_array_elements(p_site -> 'features') f where f -> 'properties' ->> 'kind' in ('area', 'station', 'route') $$;
grant execute on all functions in schema pg_temp to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Fixture: home H and depot D 350 m apart, a parcel whose entry is between
-- them, paths H-E and E-D; the robot lives at H and reports state.transit.
-- ---------------------------------------------------------------------------

insert into ids values ('p1', 'e9b00000-0000-4000-8000-0000000000a1'), ('z1', 'e9b00000-0000-4000-8000-0000000000b1'),
  ('r1', 'e9b00000-0000-4000-8000-0000000000c1'), ('robot', '92000000-0000-4000-8000-000000000001');
insert into public.parcel (id, org_id, name, estimated_area_m2)
values (pg_temp.id('p1'), 'b0000000-0000-4000-8000-000000000001', 'Ağ B2 bahçesi', 1500);
insert into public.boundary (org_id, parcel_id, version, geom, source, owner_approved_at, owner_approved_by)
values ('b0000000-0000-4000-8000-000000000001', pg_temp.id('p1'), 1,
  extensions.st_setsrid(extensions.st_makeenvelope(37.381, 37.0625, 37.3815, 37.0629), 4326),
  'field_survey', now(), 'a0000000-0000-4000-8000-000000000001');
insert into public.zone (id, org_id, parcel_id, kind, geom) values
  (pg_temp.id('z1'), 'b0000000-0000-4000-8000-000000000001', pg_temp.id('p1'), 'entry_point',
   extensions.st_setsrid(extensions.st_makepoint(37.3812, 37.0624), 4326));
insert into public.service_request (id, org_id, parcel_id, service_type_id, number, status, season_year,
  preferred_window, terms_version, area_m2, area_source, quote_total_kurus, created_at)
values (pg_temp.id('r1'), 'b0000000-0000-4000-8000-000000000001', pg_temp.id('p1'),
  '91500000-0000-4000-8000-000000000001', 'H-2026-990201', 'requested', 2026, 'asap', 'test', 1500, 'boundary',
  100000, now() - interval '20 days');
select pg_temp.robot_state('{"transit": true, "position": {"lat": 37.06, "lon": 37.38, "fix": "rtk_fixed"}}');

select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
select public.ops_set_fleet_planner_enabled('b0000000-0000-4000-8000-000000000001', true);
insert into ids select 'H', public.ops_save_station(null, 'b0000000-0000-4000-8000-000000000001', 'Ev B2',
  37.06, 37.38, 2, p_kind => 'charge', p_dock_heading_deg => 90);
insert into ids select 'D', public.ops_save_station(null, 'b0000000-0000-4000-8000-000000000001', 'Depo B2',
  37.06, 37.384, 2, p_chemical_storage => true, p_fill_lat => 37.0601, p_fill_lon => 37.3841, p_dock_heading_deg => 0);
select public.ops_set_robot_home_station(pg_temp.id('robot'), pg_temp.id('H'));
insert into ids select 'nH', id from public.transit_node where station_id = pg_temp.id('H');
insert into ids select 'nD', id from public.transit_node where station_id = pg_temp.id('D');
insert into ids select 'nE', public.ops_save_transit_node(null, 'b0000000-0000-4000-8000-000000000001', 'parcel_entry',
  p_zone_id => pg_temp.id('z1'));
insert into ids select 'nJ', public.ops_save_transit_node(null, 'b0000000-0000-4000-8000-000000000001', 'junction',
  'Kavşak B2', 37.059, 37.379);
insert into ids select 'e1', public.ops_save_transit_edge(null, 'b0000000-0000-4000-8000-000000000001',
  pg_temp.id('nH'), pg_temp.id('nE'), pg_temp.line(37.38, 37.06, 37.3806, 37.0612, 37.3812, 37.0624));
insert into ids select 'e2', public.ops_save_transit_edge(null, 'b0000000-0000-4000-8000-000000000001',
  pg_temp.id('nE'), pg_temp.id('nD'), pg_temp.line(37.3812, 37.0624, 37.384, 37.06));
insert into ids select 'e3', public.ops_save_transit_edge(null, 'b0000000-0000-4000-8000-000000000001',
  pg_temp.id('nH'), pg_temp.id('nJ'), pg_temp.line(37.38, 37.06, 37.379, 37.059));
select public.ops_approve_transit_edge(pg_temp.id(k)) from unnest(array['e1', 'e2', 'e3']) k;
select set_config('request.jwt.claims', '', true);

-- ---------------------------------------------------------------------------
-- 1. Grants and the job
-- ---------------------------------------------------------------------------

select ok(not has_function_privilege('authenticated', 'private.dispatch_transit_leg(uuid, uuid, text)', 'execute')
  and not has_function_privilege('authenticated', 'private.fleet_next_leg(uuid, date, timestamptz, uuid)', 'execute')
  and not has_function_privilege('authenticated', 'private.fleet_write_legs(public.plan_run, jsonb, date, boolean)', 'execute'),
  'grants: the dispatcher''s helpers are private');
select is((select count(*)::int from cron.job where jobname = 'fleet-legs' and schedule = '* * * * *'), 1,
  'cron: fleet-legs every minute');

-- ---------------------------------------------------------------------------
-- 2. Switch off: the claim is planner-v2's
-- ---------------------------------------------------------------------------

select pg_temp.claim('off', pg_temp.at(0, '10:00'));
select ok(not (pg_temp.c('off') -> 'input' ?| array['network', 'openRelocations', 'relocationHistory']),
  'claim_off: no network keys');
select ok(not exists (select 1 from jsonb_array_elements(pg_temp.c('off') -> 'input' -> 'stations') s
  where s ?| array['kind', 'fillLat', 'fillLon', 'hasHeading']), 'claim_off: stations as before');
select ok(not exists (select 1 from jsonb_array_elements(pg_temp.c('off') -> 'input' -> 'robots') r
  where r ?| array['currentStationId', 'transit', 'transitFailed', 'anchor', 'relocation']), 'claim_off: robots as before');
select ok(not exists (select 1 from jsonb_array_elements(pg_temp.c('off') -> 'input' -> 'requests') r
  where r ? 'entryNodeId'), 'claim_off: requests as before');
select is((select string_agg(k, ',' order by k collate "C") from jsonb_object_keys(pg_temp.c('off') -> 'input') k),
  'assignments,commit,horizonDays,mode,nightlyDone,now,requests,robots,sprayWindows,stations,workEndHour,workStartHour',
  'claim_off: the input keys are planner-v2''s');
select is(pg_temp.apply('off', jsonb_build_object('legs', jsonb_build_array(pg_temp.leg(1, 'night', null, 'H', 'nH',
  'nH', null, null, '19:00', '23:59')))) ? 'legs', false, 'apply_off: no legs written with the switch off');
select is((select count(*)::int from public.plan_leg where robot_id = pg_temp.id('robot')), 0, 'apply_off: no leg rows');

-- ---------------------------------------------------------------------------
-- 3. Switch on: the claim's network input
-- ---------------------------------------------------------------------------

select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
select public.ops_set_station_network_enabled('b0000000-0000-4000-8000-000000000001', true);
select set_config('request.jwt.claims', '', true);
-- e3's end drifts 9 m from its junction (an edit under the guard): filtered.
update public.transit_edge set path = extensions.st_translate(path, 0.0001, 0) where id = pg_temp.id('e3');

select pg_temp.claim('n1', pg_temp.at(0, '20:30'));
select is((select count(*)::int from jsonb_array_elements(pg_temp.c('n1') -> 'input' -> 'network' -> 'nodes') n
  where n ->> 'id' in (pg_temp.id('nH')::text, pg_temp.id('nD')::text, pg_temp.id('nE')::text, pg_temp.id('nJ')::text)),
  4, 'claim_on: active nodes');
select is((select string_agg(e ->> 'id', ',' order by e ->> 'id') from jsonb_array_elements(
  pg_temp.c('n1') -> 'input' -> 'network' -> 'edges') e),
  (select string_agg(x::text, ',' order by x::text) from unnest(array[pg_temp.id('e1'), pg_temp.id('e2')]) x),
  'claim_on: approved paths with both ends within 3 m (a drifted one filtered, no error)');
select is((select n ->> 'parcelId' from jsonb_array_elements(pg_temp.c('n1') -> 'input' -> 'network' -> 'nodes') n
  where n ->> 'id' = pg_temp.id('nE')::text), pg_temp.id('p1')::text, 'claim_on: an entry node names its parcel');
select is((select s ->> 'kind' || '/' || (s ->> 'hasHeading') || '/' || (s ->> 'fillLat')
  from jsonb_array_elements(pg_temp.c('n1') -> 'input' -> 'stations') s where s ->> 'id' = pg_temp.id('D')::text),
  'depot/true/37.0601', 'claim_on: station kind, heading and fill point');
select is((select jsonb_build_array(r -> 'transit', r -> 'transitFailed', r -> 'anchor', r -> 'relocation')
  from jsonb_array_elements(pg_temp.c('n1') -> 'input' -> 'robots') r where r ->> 'id' = pg_temp.id('robot')::text),
  '[true, false, null, null]'::jsonb, 'claim_on: robot transit, not failed, no anchor, no relocation');
select is((select r ->> 'entryNodeId' from jsonb_array_elements(pg_temp.c('n1') -> 'input' -> 'requests') r
  where r ->> 'id' = pg_temp.id('r1')::text), pg_temp.id('nE')::text, 'claim_on: the request''s entry node');
select is(pg_temp.c('n1') -> 'input' -> 'openRelocations', '[]'::jsonb, 'claim_on: open relocations');

-- The nightly plan: r1 tomorrow 07:05-08:00, its legs, its order.dock route.
insert into ids select 'run_n1', (pg_temp.c('n1') ->> 'run_id')::uuid;
select pg_temp.apply('n1', jsonb_build_object(
  'assignments', jsonb_build_array(jsonb_build_object('requestId', pg_temp.id('r1'), 'keepId', null,
    'replacesId', null, 'robotId', pg_temp.id('robot'), 'startDay', pg_temp.d1(), 'dayCount', 1,
    'slots', jsonb_build_array(jsonb_build_object('day', pg_temp.d1(), 'start', pg_temp.iso(pg_temp.at(1, '07:00')),
      'end', pg_temp.iso(pg_temp.at(1, '08:00')))), 'seq', 1, 'locked', false, 'status', 'proposed',
    'reason', jsonb_build_object('rule', 'test', 'path', jsonb_build_object('km', 0.3, 'charge_stops', 0,
      'dock_station_id', pg_temp.id('H'), 'night_station_id', pg_temp.id('H'),
      'dock_edge_ids', jsonb_build_array(pg_temp.id('e1')), 'dock_edge_dirs', jsonb_build_array(false))))),
  'consideredRequestIds', jsonb_build_array(pg_temp.id('r1')),
  'commitRequestIds', jsonb_build_array(pg_temp.id('r1')),
  'legs', jsonb_build_array(
    pg_temp.leg(1, 'transit', null, null, 'nH', 'nE', array['e1'], array[true], '07:00', '07:05'),
    pg_temp.leg(2, 'work', 'r1', null, 'nE', 'nE', null, null, '07:05', '08:00'),
    pg_temp.leg(3, 'transit', null, 'H', 'nE', 'nH', array['e1'], array[false], '08:00', '08:05'),
    pg_temp.leg(4, 'night', null, 'H', 'nH', 'nH', null, null, '08:05', '23:59'))));
select is((select string_agg(seq || ':' || kind || ':' || status, ',' order by seq) from public.plan_leg
  where robot_id = pg_temp.id('robot')), '1:transit:committed,2:work:committed,3:transit:committed,4:night:committed',
  'apply_on: legs written, tomorrow committed');
select ok((select assignment_id = (pg_temp.open_of('r1')).id from public.plan_leg where robot_id = pg_temp.id('robot') and seq = 2),
  'apply_on: a work leg points at its assignment');
select is((select method_version from public.plan_run where id = pg_temp.id('run_n1')), 'planner-v3',
  'apply_on: the run records planner-v3');
select is((pg_temp.open_of('r1')).status::text, 'committed', 'apply_on: tomorrow committed');

-- ---------------------------------------------------------------------------
-- 4. The leg chain (§7.1)
-- ---------------------------------------------------------------------------

-- Tomorrow 07:00: the planner dispatches r1; its transit leg goes first.
select pg_temp.claim('t1', pg_temp.at(1, '07:00'));
select pg_temp.apply('t1', jsonb_build_object(
  'assignments', jsonb_build_array(jsonb_build_object('requestId', pg_temp.id('r1'), 'keepId', (pg_temp.open_of('r1')).id)),
  'consideredRequestIds', jsonb_build_array(pg_temp.id('r1')),
  'dispatchRequestIds', jsonb_build_array(pg_temp.id('r1')),
  'legs', jsonb_build_array(
    pg_temp.leg(1, 'transit', null, null, 'nH', 'nE', array['e1'], array[true], '07:00', '07:05'),
    pg_temp.leg(2, 'work', 'r1', null, 'nE', 'nE', null, null, '07:05', '08:00'),
    pg_temp.leg(3, 'transit', null, 'H', 'nE', 'nH', array['e1'], array[false], '08:00', '08:05'),
    pg_temp.leg(4, 'night', null, 'H', 'nH', 'nH', null, null, '08:05', '23:59'))));
select is((pg_temp.open_mission()).kind, 'transit', 'chain: the job''s transit leg goes before the job');
select is((pg_temp.open_of('r1')).status::text, 'committed', 'chain: the job waits');
select ok((select l.status = 'dispatched' and l.mission_id = (pg_temp.open_mission()).id and l.kind = 'transit'
  from public.plan_leg l where l.id = (pg_temp.open_mission()).plan_leg_id), 'chain: the leg is dispatched with its mission');
select is((pg_temp.open_mission()).mission, jsonb_build_object('type', 'transit',
  'route', 'R-' || left((pg_temp.open_mission()).plan_leg_id::text, 8),
  'params', jsonb_build_object('dock', false, 'max_offset_m', 3.0)), 'transit_order: to an entry, no docking');
select is(pg_temp.kinds((pg_temp.open_mission()).site),
  'route:R-' || left((pg_temp.open_mission()).plan_leg_id::text, 8) || ',station:ST-' || left(pg_temp.id('H')::text, 8),
  'transit_order: site has the route first, then the start station');
select ok(pg_temp.max_step((pg_temp.open_mission()).site) <= 5.0, 'transit_order: route points at most 5 m apart');
select ok(not (private.robot_order_message(pg_temp.open_mission()) ? 'dock'), 'transit_order: no order.dock without docking');
select is((select (r -> 'openMission') from jsonb_array_elements(pg_temp.claim('t2', pg_temp.at(1, '07:02')) -> 'input' -> 'robots') r
  where r ->> 'id' = pg_temp.id('robot')::text), 'null'::jsonb, 'claim_chain: a transit order is not the open mission');
select is((select r -> 'anchor' ->> 'nodeId' from jsonb_array_elements(pg_temp.c('t2') -> 'input' -> 'robots') r
  where r ->> 'id' = pg_temp.id('robot')::text), pg_temp.id('nE')::text, 'claim_chain: anchored at the leg''s end');
select pg_temp.apply('t2', jsonb_build_object('assignments', jsonb_build_array(jsonb_build_object(
  'requestId', pg_temp.id('r1'), 'keepId', (pg_temp.open_of('r1')).id)),
  'legs', jsonb_build_array(
    pg_temp.leg(1, 'work', 'r1', null, 'nE', 'nE', null, null, '07:05', '08:00'),
    pg_temp.leg(2, 'transit', null, 'H', 'nE', 'nH', array['e1'], array[false], '08:00', '08:05'),
    pg_temp.leg(3, 'night', null, 'H', 'nH', 'nH', null, null, '08:05', '23:59'))));
select is((select string_agg(seq || ':' || kind || ':' || status, ',' order by seq) from public.plan_leg
  where robot_id = pg_temp.id('robot')), '1:transit:dispatched,2:work:committed,3:transit:committed,4:night:committed',
  'replan: the dispatched leg is frozen, the rest rewritten after it');

-- The robot reaches the entry: done; the job is the planner's to send.
select pg_temp.robot_ends('done');
select is((select status from public.plan_leg where robot_id = pg_temp.id('robot') and seq = 1), 'done',
  'chain: a done order''s leg is done');
select is((pg_temp.open_mission()).id, null, 'chain: a job is not sent by the leg chain');

select pg_temp.claim('t3', pg_temp.at(1, '07:06'));
select pg_temp.apply('t3', jsonb_build_object(
  'assignments', jsonb_build_array(jsonb_build_object('requestId', pg_temp.id('r1'), 'keepId', (pg_temp.open_of('r1')).id)),
  'dispatchRequestIds', jsonb_build_array(pg_temp.id('r1')),
  'legs', jsonb_build_array(
    pg_temp.leg(1, 'work', 'r1', null, 'nE', 'nE', null, null, '07:06', '08:00'),
    pg_temp.leg(2, 'transit', null, 'H', 'nE', 'nH', array['e1'], array[false], '08:00', '08:05'),
    pg_temp.leg(3, 'night', null, 'H', 'nH', 'nH', null, null, '08:05', '23:59'))));
select is((pg_temp.open_mission()).kind || '/' || (pg_temp.open_of('r1')).status::text, 'service/dispatched',
  'work_order: the job goes out after its transit');
select is((pg_temp.open_mission()).dock, jsonb_build_object('station', 'ST-' || left(pg_temp.id('H')::text, 8),
  'route', 'R-' || left((pg_temp.open_of('r1')).id::text, 8)), 'work_order: order.dock from reason.path');
select ok(pg_temp.kinds((pg_temp.open_mission()).site) like 'route:R-' || left((pg_temp.open_of('r1')).id::text, 8)
  || ',area:%,station:ST-' || left(pg_temp.id('H')::text, 8),
  'work_order: the site starts with the dock route (the entry), the dock station last');
select ok(private.robot_order_message(pg_temp.open_mission()) -> 'dock' = (pg_temp.open_mission()).dock,
  'work_order: the order message carries order.dock');
select is((select status || '/' || (mission_id = (pg_temp.open_mission()).id) from public.plan_leg
  where robot_id = pg_temp.id('robot') and kind = 'work'), 'dispatched/true', 'work_order: its legs go with it');

-- The job is done: the trip home goes at once, docking at H.
select pg_temp.robot_ends('done');
select is((pg_temp.open_mission()).kind || '/' || ((pg_temp.open_mission()).mission -> 'params' ->> 'dock'), 'transit/true',
  'chain: the trip home goes when the job is done');
select is((pg_temp.open_mission()).dock ->> 'station', 'ST-' || left(pg_temp.id('H')::text, 8),
  'transit_order: docking at the leg''s station');
select is((pg_temp.open_mission()).mission ->> 'area', 'P-' || left(pg_temp.id('p1')::text, 8),
  'transit_order: from an entry, with the parcel''s area');

-- It goes off its route: the rest of its day is skipped, it is off the plan.
select pg_temp.robot_ends('failed', 'off_route');
select is((select string_agg(kind || ':' || status, ',' order by seq) from public.plan_leg
  where robot_id = pg_temp.id('robot') and seq >= 3), 'transit:failed,night:skipped', 'transit_failed: legs failed and skipped');
select ok((select transit_failed_at is not null from public.robot where id = pg_temp.id('robot')),
  'transit_failed: the robot is marked');
select is((select r -> 'transitFailed' from jsonb_array_elements(pg_temp.claim('t4', pg_temp.at(1, '08:30')) -> 'input' -> 'robots') r
  where r ->> 'id' = pg_temp.id('robot')::text), 'true'::jsonb, 'transit_failed: the claim says so');
select pg_temp.apply('t4', '{}'::jsonb);
select is(pg_temp.error_of(format($$ select private.dispatch_transit_leg(%L, null, 'system') $$,
  (select id from public.plan_leg where robot_id = pg_temp.id('robot') and seq = 4))),
  'P0001 invalid_status / leg', 'transit_failed: a skipped leg is never sent');
select pg_temp.robot_state(jsonb_build_object('transit', true, 'dock', 'ST-' || left(pg_temp.id('H')::text, 8)));
select ok((select transit_failed_at is null and current_station_id = pg_temp.id('H') from public.robot
  where id = pg_temp.id('robot')), 'transit_failed: docking at a station puts it back on the plan');

-- ---------------------------------------------------------------------------
-- 5. Relocations
-- ---------------------------------------------------------------------------

select pg_temp.claim('r1', pg_temp.at(1, '09:00'));
select pg_temp.apply('r1', jsonb_build_object('relocationProposals', jsonb_build_array(jsonb_build_object(
  'robotId', pg_temp.id('robot'), 'fromStationId', pg_temp.id('H'), 'toStationId', pg_temp.id('D'),
  'reason', jsonb_build_object('u_min_target', 600, 'robot_utilization', 0.1, 'path_km', 0.6, 'charge_stops', 0,
    'est_days', 2, 'services', jsonb_build_array('mowing'), 'utilization_source', 0.9)))));
insert into ids select 'rel1', id from public.robot_relocation where robot_id = pg_temp.id('robot') and status = 'proposed';
select is((select origin || '/' || mode || '/' || (reason ->> 'u_min_target') from public.robot_relocation
  where id = pg_temp.id('rel1')), 'planner/self/600', 'proposal: written with its reason');
select is((select count(*)::int from public.audit_event where action = 'robot_relocation.propose'
  and entity_id = pg_temp.id('rel1') and actor_role = 'system'), 1, 'proposal: audited as system');
select pg_temp.claim('r2', pg_temp.at(1, '09:05'));
select is((select r -> 'relocation' ->> 'status' from jsonb_array_elements(pg_temp.c('r2') -> 'input' -> 'robots') r
  where r ->> 'id' = pg_temp.id('robot')::text), 'proposed', 'claim: the robot''s open relocation');
select pg_temp.apply('r2', jsonb_build_object('relocationProposals', jsonb_build_array(jsonb_build_object(
  'robotId', pg_temp.id('robot'), 'fromStationId', pg_temp.id('H'), 'toStationId', pg_temp.id('D'), 'reason', '{}'::jsonb)),
  'expireRelocationIds', jsonb_build_array(pg_temp.id('rel1'))));
select is((select count(*)::int from public.robot_relocation where robot_id = pg_temp.id('robot')), 1,
  'proposal: none while one is open');
select is((select status from public.robot_relocation where id = pg_temp.id('rel1')), 'expired', 'expiry: expireRelocationIds');
select is((select count(*)::int from public.audit_event where action = 'robot_relocation.expire'
  and entity_id = pg_temp.id('rel1') and actor_role = 'system'), 1, 'expiry: audited as the hourly job does');
select ok((pg_temp.claim('r3', pg_temp.at(1, '09:10')) -> 'input' -> 'relocationHistory') @> jsonb_build_array(
  jsonb_build_object('id', pg_temp.id('rel1'), 'status', 'expired')), 'claim: relocation history');
select pg_temp.apply('r3', '{}'::jsonb);

-- Ops' own self relocation to D, approved; the planner gives it tomorrow and
-- walks it: in progress with its first leg, done when the robot docks at D.
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
insert into ids select 'rel2', public.ops_propose_relocation(pg_temp.id('robot'), pg_temp.id('D'), 'self');
select public.ops_decide_relocation(pg_temp.id('rel2'), true);
select set_config('request.jwt.claims', '', true);
select pg_temp.claim('r4', pg_temp.at(1, '09:30'));
select pg_temp.apply('r4', jsonb_build_object(
  'relocationDays', jsonb_build_array(jsonb_build_object('relocationId', pg_temp.id('rel2'), 'robotId', pg_temp.id('robot'),
    'day', pg_temp.d1(), 'fromStationId', pg_temp.id('H'), 'toStationId', pg_temp.id('D'))),
  'legs', jsonb_build_array(
    pg_temp.leg(1, 'transit', null, null, 'nH', 'nE', array['e1'], array[true], '09:30', '09:35', pg_temp.id('rel2')),
    pg_temp.leg(2, 'transit', null, 'D', 'nE', 'nD', array['e2'], array[true], '09:35', '09:42', pg_temp.id('rel2')),
    pg_temp.leg(3, 'night', null, 'D', 'nD', 'nD', null, null, '09:42', '23:59', pg_temp.id('rel2')))));
select is((select planned_day from public.robot_relocation where id = pg_temp.id('rel2')), pg_temp.d1(),
  'relocation_day: the planner''s day');
select is((select status from public.robot_relocation where id = pg_temp.id('rel2')), 'in_progress',
  'relocation: in progress with its first dispatched leg');
select is((select count(*)::int from public.audit_event where action = 'robot_relocation.start'
  and entity_id = pg_temp.id('rel2')), 1, 'relocation: start audited');
select pg_temp.robot_ends('done');
select is((pg_temp.open_mission()).dock ->> 'station', 'ST-' || left(pg_temp.id('D')::text, 8),
  'chain: a chain goes on at once (the second transit, docking at D)');
select pg_temp.robot_ends('done');
select is((select string_agg(kind || ':' || status, ',' order by seq) from public.plan_leg
  where robot_id = pg_temp.id('robot') and relocation_id = pg_temp.id('rel2')), 'transit:done,transit:done,night:done',
  'chain: the night after a docking transit is done');
select pg_temp.robot_state(jsonb_build_object('transit', true, 'dock', 'ST-' || left(pg_temp.id('D')::text, 8)));
select is((select status from public.robot_relocation where id = pg_temp.id('rel2')) || '/'
  || (select (home_station_id = pg_temp.id('D'))::text from public.robot where id = pg_temp.id('robot')), 'done/true',
  'relocation: done when it docks at the target; the home moves');

-- An approved relocation never started expires after 7 days; one in progress
-- for more than 2 days fails; the planner warns relocation_failed.
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
insert into ids select 'rel3', public.ops_propose_relocation(pg_temp.id('robot'), pg_temp.id('H'), 'self');
select public.ops_decide_relocation(pg_temp.id('rel3'), true);
select set_config('request.jwt.claims', '', true);
update public.robot_relocation set decided_at = now() - interval '8 days' where id = pg_temp.id('rel3');
select ok(private.expire_relocation_proposals() >= 1, 'stale_approved: the hourly job runs');
select is((select status || '/' || (completed_at is not null) from public.robot_relocation where id = pg_temp.id('rel3')),
  'expired/true', 'stale_approved: expired after 7 days without starting');
select pg_temp.claim('r5', pg_temp.at(1, '12:00'));
select pg_temp.apply('r5', '{}'::jsonb);
select is((select detail ->> 'why' from public.plan_warning where run_id = (pg_temp.c('r5') ->> 'run_id')::uuid
  and code = 'relocation_failed' and robot_id = pg_temp.id('robot')), 'not_started',
  'stale_approved: warned relocation_failed (not_started)');
with x as (
  insert into public.robot_relocation (org_id, robot_id, from_station_id, to_station_id, origin, mode, status, started_at,
    decided_at, decided_by)
  values ('b0000000-0000-4000-8000-000000000001', pg_temp.id('robot'), pg_temp.id('D'), pg_temp.id('H'), 'ops', 'self',
    'in_progress', now() - interval '3 days', now() - interval '3 days', 'a0000000-0000-4000-8000-000000000005')
  returning id)
insert into ids select 'rel4', id from x;
select private.expire_relocation_proposals();
select is((select status from public.robot_relocation where id = pg_temp.id('rel4')), 'failed',
  'stale_in_progress: failed after 2 days without arriving');

-- ---------------------------------------------------------------------------
-- 6. Ops: manual dispatch and the home choice with the switch on
-- ---------------------------------------------------------------------------

select pg_temp.robot_state('{"transit": true, "position": {"lat": 37.06, "lon": 37.384, "fix": "rtk_fixed"}}');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
select is(pg_temp.error_of(format($$ select public.ops_dispatch_robot_mission(%L, %L) $$, pg_temp.id('r1'), pg_temp.id('robot'))),
  'P0001 not_at_parcel / not_at_parcel', 'manual_dispatch: refused away from the parcel');
select set_config('request.jwt.claims', '', true);
select pg_temp.robot_state('{"transit": true, "position": {"lat": 37.06232, "lon": 37.3812, "fix": "rtk_fixed"}}');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
select ok(public.ops_dispatch_robot_mission(pg_temp.id('r1'), pg_temp.id('robot')) is not null,
  'manual_dispatch: within 15 m of the entry');
select is(pg_temp.error_of(format($$ select public.ops_set_robot_home_station(%L, %L) $$, pg_temp.id('robot'), pg_temp.id('D'))),
  null, 'home: choosing the same home is a no-op');
select public.ops_set_robot_home_station(pg_temp.id('robot'), pg_temp.id('H'));
select is((select origin || '/' || mode || '/' || status from public.robot_relocation
  where robot_id = pg_temp.id('robot') and status in ('proposed', 'approved', 'in_progress')), 'ops/vehicle/approved',
  'home: a vehicle relocation is opened');
select ok((select home_station_id = pg_temp.id('D') from public.robot where id = pg_temp.id('robot')),
  'home: the home waits for the move');
select is(pg_temp.error_of(format($$ select public.ops_set_robot_home_station(%L, %L) $$, pg_temp.id('robot'), pg_temp.id('H'))),
  'P0001 invalid_status / open_relocation', 'home: one open relocation');
select public.ops_complete_vehicle_relocation((select id from public.robot_relocation
  where robot_id = pg_temp.id('robot') and status = 'approved'));
select ok((select home_station_id = pg_temp.id('H') and current_station_id = pg_temp.id('H') from public.robot
  where id = pg_temp.id('robot')), 'home: "Araçla taşındı" moves it');
select set_config('request.jwt.claims', '', true);

-- ---------------------------------------------------------------------------
-- 7. Spraying: the job's fill depot (§5.7)
-- ---------------------------------------------------------------------------

insert into ids select 'a_manual', (pg_temp.open_of('r1')).id;
select is(private.spray_job_station(pg_temp.id('a_manual'), pg_temp.d1() + 1), pg_temp.id('H'),
  'depot: no depot, no refill leg: home');
insert into public.plan_leg (org_id, robot_id, day, seq, kind, assignment_id, station_id, from_node, to_node, start_at, end_at, status)
values ('b0000000-0000-4000-8000-000000000001', pg_temp.id('robot'), pg_temp.d1() + 1, 1, 'refill', pg_temp.id('a_manual'),
  pg_temp.id('D'), pg_temp.id('nD'), pg_temp.id('nD'), pg_temp.at(2, '08:00'), pg_temp.at(2, '08:15'), 'committed'),
  ('b0000000-0000-4000-8000-000000000001', pg_temp.id('robot'), pg_temp.d1() + 2, 1, 'refill', pg_temp.id('a_manual'),
  pg_temp.id('H'), pg_temp.id('nH'), pg_temp.id('nH'), pg_temp.at(3, '08:00'), pg_temp.at(3, '08:15'), 'skipped');
select is(private.spray_job_station(pg_temp.id('a_manual'), pg_temp.d1() + 1), pg_temp.id('D'),
  'depot: without reason.path.depot_id, that day''s refill leg');
select is(private.spray_job_station(pg_temp.id('a_manual'), pg_temp.d1() + 2), pg_temp.id('H'),
  'depot: a skipped refill leg does not count (home)');
update public.plan_assignment set reason = reason || jsonb_build_object('path', jsonb_build_object('depot_id', pg_temp.id('H')))
where id = pg_temp.id('a_manual');
select is(private.spray_job_station(pg_temp.id('a_manual'), pg_temp.d1() + 1), pg_temp.id('H'),
  'depot: reason.path.depot_id first (the same depot as order.dock)');
update public.fleet_planner_org set station_network_enabled = false where org_id = 'b0000000-0000-4000-8000-000000000001';
update public.robot set home_station_id = pg_temp.id('D') where id = pg_temp.id('robot');
select is(private.spray_job_station(pg_temp.id('a_manual'), pg_temp.d1() + 1), pg_temp.id('D'),
  'depot: switch off, the robot''s home');
update public.robot set home_station_id = pg_temp.id('H') where id = pg_temp.id('robot');

-- Switch off: manual dispatch has no position rule.
select ok(not private.station_network_enabled('b0000000-0000-4000-8000-000000000001'), 'switch: off again');

-- ---------------------------------------------------------------------------
-- 8. Review fixes (PR #250): batteries and charging stops, refusals, the
-- legs lock, kept ways, frozen legs, trips to jobs, vehicle moves, the site's
-- first point, vehicle waits, one-way docking
-- ---------------------------------------------------------------------------

select pg_temp.robot_ends('done');
update public.fleet_planner_org set station_network_enabled = true where org_id = 'b0000000-0000-4000-8000-000000000001';

-- Site spread: measured from the first point; the route goes first.
create temporary table spread on commit drop as
select private.route_site_feature('R-x', extensions.st_setsrid(extensions.st_makeline(
    extensions.st_makepoint(37.38, 37.06), extensions.st_makepoint(37.38 + 4400 / 88850.0, 37.06)), 4326)) as route,
  jsonb_build_object('type', 'Feature', 'properties', jsonb_build_object('kind', 'area', 'name', 'P-x'),
    'geometry', extensions.st_asgeojson(extensions.st_setsrid(
      extensions.st_makeenvelope(37.38 - 300 / 88850.0, 37.0599, 37.38, 37.0601), 4326))::jsonb) as area;
grant select on spread to authenticated, service_role;
select is(pg_temp.error_of($$ select private.assert_site_spread(jsonb_build_object('type', 'FeatureCollection',
  'features', jsonb_build_array(route, area))) from spread $$), null,
  'site_spread: a 4.4 km route first and a parcel behind its entry fit');
select is(pg_temp.error_of($$ select private.assert_site_spread(jsonb_build_object('type', 'FeatureCollection',
  'features', jsonb_build_array(area, route))) from spread $$), '22023 invalid_input / site_spread',
  'site_spread: the same geometry measured from the parcel''s corner does not');

-- A carried robot is back on the plan.
update public.robot set transit_failed_at = now() where id = pg_temp.id('robot');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
insert into ids select 'rel5', public.ops_propose_relocation(pg_temp.id('robot'), pg_temp.id('D'), 'vehicle');
select public.ops_complete_vehicle_relocation(pg_temp.id('rel5'));
select set_config('request.jwt.claims', '', true);
select ok((select transit_failed_at is null and home_station_id = pg_temp.id('D') from public.robot
  where id = pg_temp.id('robot')), 'vehicle: "Araçla taşındı" clears transit_failed and moves the home');
update public.robot set home_station_id = pg_temp.id('H'), current_station_id = pg_temp.id('H') where id = pg_temp.id('robot');

-- Docked and failed: the same report does not clear it, a new charging does.
select pg_temp.robot_state(jsonb_build_object('transit', true, 'dock', 'ST-' || left(pg_temp.id('H')::text, 8),
  'battery', jsonb_build_object('soc', 0.5, 'supervisor', 'DOCKED_IDLE')));
update public.robot set transit_failed_at = now() where id = pg_temp.id('robot');
select pg_temp.robot_state(jsonb_build_object('transit', true, 'dock', 'ST-' || left(pg_temp.id('H')::text, 8),
  'battery', jsonb_build_object('soc', 0.5, 'supervisor', 'DOCKED_IDLE')));
select ok((select transit_failed_at is not null from public.robot where id = pg_temp.id('robot')),
  'dock_report: the same state.dock again does not put it back on the plan');
select pg_temp.robot_state(jsonb_build_object('transit', true, 'dock', 'ST-' || left(pg_temp.id('H')::text, 8),
  'battery', jsonb_build_object('soc', 0.5, 'supervisor', 'CHARGING')));
select ok((select transit_failed_at is null from public.robot where id = pg_temp.id('robot')),
  'dock_report: charging that starts after the failure does');

-- The anchor carries the battery the robot reports (0.5 × 120 min).
select is((select (r -> 'anchor' ->> 'batteryMin')::numeric from jsonb_array_elements(
  pg_temp.claim('b1', pg_temp.at(1, '13:00')) -> 'input' -> 'robots') r where r ->> 'id' = pg_temp.id('robot')::text),
  60::numeric, 'anchor: batteryMin from state.battery.soc');
select pg_temp.apply('b1', '{}'::jsonb);

-- A transit refused for charging waits (no failure, backed off). The robot
-- is full on the dock (a robot still CHARGING gets no transit).
select pg_temp.robot_state(jsonb_build_object('transit', true, 'dock', 'ST-' || left(pg_temp.id('H')::text, 8),
  'battery', jsonb_build_object('soc', 1.0, 'supervisor', 'DOCKED_IDLE')));
select pg_temp.claim('c1', pg_temp.at(1, '13:10'));
select pg_temp.apply('c1', jsonb_build_object('legs', jsonb_build_array(
  pg_temp.leg(1, 'transit', null, null, 'nH', 'nE', array['e1'], array[true], '13:10', '13:15'))));
insert into ids select 'c1leg', (pg_temp.open_mission()).plan_leg_id;
select is((pg_temp.open_mission()).kind, 'transit', 'refusal: a trip with no job goes from apply');
select pg_temp.robot_rejects('charging');
select is((select status || '/' || coalesce(mission_id::text, 'none') from public.plan_leg where id = pg_temp.id('c1leg')),
  'committed/none', 'refusal: charging keeps the leg to send again');
select ok((select transit_failed_at is null from public.robot where id = pg_temp.id('robot')),
  'refusal: charging is not a failed walk');
select is(private.fleet_next_leg(pg_temp.id('robot'), pg_temp.d1(), pg_temp.at(1, '13:11')), null,
  'refusal: backed off, not sent again at once');
-- transit_far is a failed walk.
update public.robot_mission set finished_at = now() - interval '10 minutes' where plan_leg_id = pg_temp.id('c1leg');
select ok(private.fleet_next_leg(pg_temp.id('robot'), pg_temp.d1(), pg_temp.at(1, '13:20')) is not null,
  'refusal: sent again after the backoff');
select pg_temp.robot_rejects('transit_far');
select ok((select transit_failed_at is not null from public.robot where id = pg_temp.id('robot'))
  and (select status from public.plan_leg where id = pg_temp.id('c1leg')) = 'failed',
  'refusal: transit_far is a failed walk');
select ok(private.robot_transit_held(pg_temp.id('robot')), 'held: three refused or failed transits in an hour');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
select public.ops_set_robot_current_station(pg_temp.id('robot'), pg_temp.id('H'));
select set_config('request.jwt.claims', '', true);
update public.robot_mission set finished_at = now() - interval '2 hours'
where robot_id = pg_temp.id('robot') and kind = 'transit' and status in ('rejected', 'failed', 'aborted');

-- A charging stop after a docking transit is held until its end and enough battery.
select pg_temp.claim('s1', pg_temp.at(1, '14:00'));
select pg_temp.apply('s1', jsonb_build_object('legs', jsonb_build_array(
  pg_temp.leg(1, 'transit', null, 'D', 'nH', 'nD', array['e1', 'e2'], array[true, true], '14:00', '14:10'),
  pg_temp.leg(2, 'charge', null, 'D', 'nD', 'nD', null, null, '14:10', '14:40'),
  pg_temp.leg(3, 'transit', null, null, 'nD', 'nE', array['e2'], array[false], '14:40', '14:45'))));
insert into ids select 's1leg', (pg_temp.open_mission()).plan_leg_id;
select pg_temp.robot_ends('done');
select is((select string_agg(kind || ':' || status, ',' order by seq) from public.plan_leg
  where robot_id = pg_temp.id('robot') and day = pg_temp.d1() and seq > (select seq from public.plan_leg where id = pg_temp.id('s1leg'))),
  'charge:dispatched,transit:committed', 'charging_stop: held after docking; the next leg waits');
select is((select r -> 'anchor' -> 'batteryMin' from jsonb_array_elements(
  pg_temp.claim('s2', pg_temp.at(1, '14:45')) -> 'input' -> 'robots') r where r ->> 'id' = pg_temp.id('robot')::text),
  'null'::jsonb, 'charging_stop: the anchor is its end (no battery sent: full there)');
select pg_temp.robot_state(jsonb_build_object('transit', true, 'dock', 'ST-' || left(pg_temp.id('D')::text, 8),
  'battery', jsonb_build_object('soc', 0.1, 'supervisor', 'CHARGING')));
select pg_temp.apply('s2', jsonb_build_object('legs', jsonb_build_array(
  pg_temp.leg(1, 'transit', null, null, 'nD', 'nE', array['e2'], array[false], '14:40', '14:45'))));
select is((pg_temp.open_mission()).id, null, 'charging_stop: not out with too little battery');
-- Enough battery but still charging (the fleet sim, package D): the agent
-- refuses every order while CHARGING, so the leg waits for the end of it.
select pg_temp.robot_state(jsonb_build_object('transit', true, 'dock', 'ST-' || left(pg_temp.id('D')::text, 8),
  'battery', jsonb_build_object('soc', 0.95, 'supervisor', 'CHARGING')));
select pg_temp.claim('s3', pg_temp.at(1, '14:50'));
select pg_temp.apply('s3', jsonb_build_object('legs', jsonb_build_array(
  pg_temp.leg(1, 'transit', null, null, 'nD', 'nE', array['e2'], array[false], '14:50', '14:55'))));
select is((pg_temp.open_mission()).id, null, 'charging_stop: not out while the robot still charges');
select pg_temp.robot_state(jsonb_build_object('transit', true, 'dock', 'ST-' || left(pg_temp.id('D')::text, 8),
  'battery', jsonb_build_object('soc', 1.0, 'supervisor', 'DOCKED_IDLE')));
select pg_temp.claim('s3', pg_temp.at(1, '14:52'));
select pg_temp.apply('s3', jsonb_build_object('legs', jsonb_build_array(
  pg_temp.leg(1, 'transit', null, null, 'nD', 'nE', array['e2'], array[false], '14:52', '14:57'))));
select is((pg_temp.open_mission()).kind, 'transit', 'charging_stop: out once charged and due');
select is((select status from public.plan_leg where robot_id = pg_temp.id('robot') and day = pg_temp.d1() and kind = 'charge'
  and station_id = pg_temp.id('D') order by seq desc limit 1), 'done', 'charging_stop: done when the next leg goes');
select pg_temp.robot_ends('done');

-- A trip to a job never goes from the leg chain.
insert into ids select 'a_done', id from public.plan_assignment where service_request_id = pg_temp.id('r1')
  order by created_at desc limit 1;
insert into public.plan_leg (org_id, robot_id, day, seq, kind, assignment_id, from_node, to_node, edge_ids, edge_dirs,
  start_at, end_at, status)
values ('b0000000-0000-4000-8000-000000000001', pg_temp.id('robot'), pg_temp.d1(), 200, 'transit', null,
  pg_temp.id('nE'), pg_temp.id('nD'), array[pg_temp.id('e2')], array[true], pg_temp.at(1, '15:00'), pg_temp.at(1, '15:05'),
  'committed'),
  ('b0000000-0000-4000-8000-000000000001', pg_temp.id('robot'), pg_temp.d1(), 201, 'work', pg_temp.id('a_done'),
  pg_temp.id('nD'), pg_temp.id('nD'), '{}', '{}', pg_temp.at(1, '15:05'), pg_temp.at(1, '16:00'), 'committed');
select is(private.fleet_next_leg(pg_temp.id('robot'), pg_temp.d1(), pg_temp.at(1, '15:10')), null,
  'trip_to_job: waits for the planner''s dispatch of the job');
delete from public.plan_leg where robot_id = pg_temp.id('robot') and day = pg_temp.d1() and seq in (200, 201);

-- A robot whose orders moved since the claim keeps its legs; the planner reruns.
select pg_temp.claim('m1', pg_temp.at(1, '15:20'));
update public.plan_run set started_at = now() - interval '1 minute' where id = (pg_temp.c('m1') ->> 'run_id')::uuid;
insert into ids select 'legs_before', null;
select is((pg_temp.apply('m1', jsonb_build_object('legs', jsonb_build_array(
  pg_temp.leg(1, 'night', null, 'H', 'nH', 'nH', null, null, '19:00', '23:59')))) ->> 'rerun')::boolean, true,
  'moved: the apply asks for a rerun');
select is((select count(*)::int from public.plan_leg where run_id = (pg_temp.c('m1') ->> 'run_id')::uuid), 0,
  'moved: no legs from the old anchor');

-- A kept job's reason.path follows this run's.
select pg_temp.claim('k1', pg_temp.at(1, '15:30'));
select pg_temp.apply('k1', jsonb_build_object(
  'assignments', jsonb_build_array(jsonb_build_object('requestId', pg_temp.id('r1'), 'keepId', null, 'replacesId', null,
    'robotId', pg_temp.id('robot'), 'startDay', pg_temp.d1() + 1, 'dayCount', 1,
    'slots', jsonb_build_array(jsonb_build_object('day', pg_temp.d1() + 1, 'start', pg_temp.iso(pg_temp.at(2, '08:00')),
      'end', pg_temp.iso(pg_temp.at(2, '09:00')))), 'seq', 1, 'locked', false, 'status', 'proposed',
    'reason', jsonb_build_object('rule', 'test', 'path', jsonb_build_object('dock_station_id', pg_temp.id('H'))))),
  'consideredRequestIds', jsonb_build_array(pg_temp.id('r1'))));
insert into ids select 'a_k', (pg_temp.open_of('r1')).id;
select pg_temp.claim('k2', pg_temp.at(1, '15:40'));
select pg_temp.apply('k2', jsonb_build_object(
  'assignments', jsonb_build_array(jsonb_build_object('requestId', pg_temp.id('r1'), 'keepId', pg_temp.id('a_k'),
    'reason', jsonb_build_object('rule', 'kept', 'path', jsonb_build_object('dock_station_id', pg_temp.id('D'),
      'depot_id', pg_temp.id('D'))))),
  'consideredRequestIds', jsonb_build_array(pg_temp.id('r1'))));
select is((select reason #>> '{path,dock_station_id}' from public.plan_assignment where id = pg_temp.id('a_k')),
  pg_temp.id('D')::text, 'kept: reason.path refreshed every run');

-- A skipped order's work legs are planned again.
insert into public.plan_leg (org_id, robot_id, day, seq, kind, assignment_id, from_node, to_node, start_at, end_at, status)
values ('b0000000-0000-4000-8000-000000000001', pg_temp.id('robot'), pg_temp.d1() + 1, 1, 'work', pg_temp.id('a_k'),
  pg_temp.id('nE'), pg_temp.id('nE'), pg_temp.at(2, '08:00'), pg_temp.at(2, '09:00'), 'skipped');
select pg_temp.claim('f1', pg_temp.at(1, '15:50'));
select pg_temp.apply('f1', jsonb_build_object(
  'assignments', jsonb_build_array(jsonb_build_object('requestId', pg_temp.id('r1'), 'keepId', pg_temp.id('a_k'))),
  'legs', jsonb_build_array(jsonb_build_object('robotId', pg_temp.id('robot'), 'day', pg_temp.d1() + 1, 'seq', 1,
    'kind', 'work', 'requestId', pg_temp.id('r1'), 'relocationId', null, 'stationId', null,
    'fromNode', pg_temp.id('nE'), 'toNode', pg_temp.id('nE'), 'edgeIds', '[]'::jsonb, 'edgeDirs', '[]'::jsonb,
    'start', pg_temp.iso(pg_temp.at(2, '08:00')), 'end', pg_temp.iso(pg_temp.at(2, '09:00')), 'lengthM', 0))));
select is((select count(*)::int from public.plan_leg where assignment_id = pg_temp.id('a_k') and status <> 'skipped'), 1,
  'frozen: a skipped order is not frozen, its work leg is written again');
-- Relocations: a failed one in the last day is warned; a vehicle move waits
-- without expiring.
select ok(exists (select 1 from public.plan_warning where run_id = (pg_temp.c('f1') ->> 'run_id')::uuid
  and code = 'relocation_failed' and detail ->> 'why' = 'not_arrived'), 'relocation_failed: an in-progress one that never arrived');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
insert into ids select 'rel6', public.ops_propose_relocation(pg_temp.id('robot'), pg_temp.id('D'), 'vehicle');
select public.ops_decide_relocation(pg_temp.id('rel6'), true);
select set_config('request.jwt.claims', '', true);
update public.robot_relocation set decided_at = now() - interval '8 days' where id = pg_temp.id('rel6');
select private.expire_relocation_proposals();
select is((select status from public.robot_relocation where id = pg_temp.id('rel6')), 'approved',
  'vehicle_wait: a vehicle move does not expire');
update public.robot_relocation set completed_at = now() - interval '3 days'
where robot_id = pg_temp.id('robot') and status in ('failed', 'expired');
select pg_temp.claim('v1', pg_temp.at(1, '16:10'));
select pg_temp.apply('v1', '{}'::jsonb);
select is((select detail ->> 'why' from public.plan_warning where run_id = (pg_temp.c('v1') ->> 'run_id')::uuid
  and code = 'relocation_failed'), 'vehicle_waiting', 'vehicle_wait: warned after 7 days');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
select public.ops_cancel_relocation(pg_temp.id('rel6'));

-- Docking over a one-way path: order.dock walks back only on bidirectional ones.
insert into ids select 'e6', public.ops_save_transit_edge(null, 'b0000000-0000-4000-8000-000000000001',
  pg_temp.id('nH'), pg_temp.id('nE'), pg_temp.line(37.38, 37.06, 37.3812, 37.0612, 37.3812, 37.0624), false);
select public.ops_approve_transit_edge(pg_temp.id('e6'));
insert into ids select 'e7', public.ops_save_transit_edge(null, 'b0000000-0000-4000-8000-000000000001',
  pg_temp.id('nE'), pg_temp.id('nD'), pg_temp.line(37.3812, 37.0624, 37.3826, 37.0605, 37.384, 37.06), false);
select public.ops_approve_transit_edge(pg_temp.id('e7'));
select set_config('request.jwt.claims', '', true);
select pg_temp.robot_state(jsonb_build_object('transit', true, 'dock', 'ST-' || left(pg_temp.id('H')::text, 8)));
select pg_temp.claim('o1', pg_temp.at(1, '17:00'));
select pg_temp.apply('o1', jsonb_build_object(
  'assignments', jsonb_build_array(jsonb_build_object('requestId', pg_temp.id('r1'), 'keepId', pg_temp.id('a_k'))),
  'legs', jsonb_build_array(
    pg_temp.leg(1, 'transit', null, 'D', 'nH', 'nD', array['e6', 'e2'], array[true, true], '17:00', '17:10'))));
select is((pg_temp.open_mission()).dock ->> 'route', 'R-' || left((pg_temp.open_mission()).plan_leg_id::text, 8) || '-dock',
  'one_way: order.dock is the bidirectional tail of the route');
select is((select count(*)::int from jsonb_array_elements((pg_temp.open_mission()).site -> 'features') f
  where f -> 'properties' ->> 'name' = (pg_temp.open_mission()).dock ->> 'route'), 1, 'one_way: the tail is in the site');
select pg_temp.robot_ends('done');
select pg_temp.claim('o2', pg_temp.at(1, '17:30'));
select pg_temp.apply('o2', jsonb_build_object(
  'assignments', jsonb_build_array(jsonb_build_object('requestId', pg_temp.id('r1'), 'keepId', pg_temp.id('a_k'))),
  'legs', jsonb_build_array(
    pg_temp.leg(1, 'transit', null, 'D', 'nE', 'nD', array['e7'], array[true], '17:30', '17:40'))));
select is((pg_temp.open_mission()).id, null, 'one_way: no bidirectional tail, no transit');
select is((select detail ->> 'why' from public.plan_warning where run_id = (pg_temp.c('o2') ->> 'run_id')::uuid
  and code = 'no_path'), 'no_dock', 'one_way: warned no_path / no_dock');

-- The job goes only to a robot at its parcel.
update public.plan_assignment set status = 'committed', committed_at = now(), start_day = pg_temp.d1(),
  slots = jsonb_build_array(jsonb_build_object('day', pg_temp.d1(), 'start', pg_temp.iso(pg_temp.at(1, '18:00')),
    'end', pg_temp.iso(pg_temp.at(1, '19:00'))))
where id = pg_temp.id('a_k');
select pg_temp.robot_state('{"transit": true, "position": {"lat": 37.06, "lon": 37.384, "fix": "rtk_fixed"}}');
select pg_temp.claim('w1', pg_temp.at(1, '18:00'));
select pg_temp.apply('w1', jsonb_build_object(
  'assignments', jsonb_build_array(jsonb_build_object('requestId', pg_temp.id('r1'), 'keepId', pg_temp.id('a_k'))),
  'dispatchRequestIds', jsonb_build_array(pg_temp.id('r1'))));
select is((pg_temp.open_mission()).id, null, 'work_guard: no job to a robot away from the parcel');
select is((select detail ->> 'detail' from public.plan_warning where run_id = (pg_temp.c('w1') ->> 'run_id')::uuid
  and code = 'dispatch_failed'), 'not_at_parcel', 'work_guard: warned');
select is((pg_temp.open_of('r1')).status::text, 'committed', 'work_guard: the job stays committed');


-- ---------------------------------------------------------------------------
-- 9. Found by the fleet sim (package D): a transit waits while the robot
-- charges; a robot that finished its job at the parcel starts its next day
-- there, not at its last station
-- ---------------------------------------------------------------------------

-- The robot's last order: a job done at the parcel (not docked since).
update public.robot_mission set finished_at = clock_timestamp()
where id = (select id from public.robot_mission where robot_id = pg_temp.id('robot') and kind = 'service'
            and status = 'done' order by finished_at desc limit 1);
select pg_temp.robot_state('{"transit": true, "dock": null, "battery": {"soc": 0.5, "supervisor": "NORMAL"}}');
select is(private.fleet_robot_anchor(pg_temp.id('robot'), pg_temp.d1() + 5, now()) ->> 'nodeId',
  pg_temp.id('nE')::text, 'anchor_parcel: no leg out that day, the job ended at the parcel: its entry');
select is((private.fleet_robot_anchor(pg_temp.id('robot'), pg_temp.d1() + 5, now()) ->> 'batteryMin')::numeric,
  60::numeric, 'anchor_parcel: with the battery it reports');
-- Package P (07:00-24:00): today's last leg is of that job's order (a night
-- leg to its station, done with the order): still its entry, not the station.
insert into public.plan_leg (org_id, robot_id, day, seq, kind, from_node, to_node, edge_ids, edge_dirs, start_at,
  end_at, status, station_id, mission_id)
select 'b0000000-0000-4000-8000-000000000001', pg_temp.id('robot'), pg_temp.d1() + 5, 1, 'night',
  pg_temp.id('nE'), pg_temp.id('nH'), '{}', '{}', now() - interval '2 hours', now() - interval '1 hour', 'done',
  pg_temp.id('H'), m.id
from public.robot_mission m where m.robot_id = pg_temp.id('robot') and m.kind = 'service' and m.status = 'done'
order by m.finished_at desc limit 1;
select is(private.fleet_robot_anchor(pg_temp.id('robot'), pg_temp.d1() + 5, now()) ->> 'nodeId',
  pg_temp.id('nE')::text, 'anchor_parcel: the day''s last leg of the ended job''s order: still its entry');
delete from public.plan_leg where robot_id = pg_temp.id('robot') and day = pg_temp.d1() + 5;
select pg_temp.robot_state(jsonb_build_object('transit', true, 'dock', 'ST-' || left(pg_temp.id('H')::text, 8),
  'battery', jsonb_build_object('soc', 0.5, 'supervisor', 'CHARGING')));
select is(private.fleet_robot_anchor(pg_temp.id('robot'), pg_temp.d1() + 5, now()), null,
  'anchor_parcel: docked since: its station (no anchor)');

-- Right after a transit that docked: no charging stop planned, but the robot
-- charges (any docking does); the next transit waits for a state reported
-- after that order, and until the robot is full.
insert into ids select 'dockm', id from public.robot_mission where robot_id = pg_temp.id('robot') and kind = 'transit'
  and status = 'done' order by finished_at desc limit 1;
update public.robot_mission set finished_at = clock_timestamp() where id = pg_temp.id('dockm');
insert into public.plan_leg (org_id, robot_id, day, seq, kind, from_node, to_node, edge_ids, edge_dirs, start_at,
  end_at, status, station_id, mission_id)
values ('b0000000-0000-4000-8000-000000000001', pg_temp.id('robot'), pg_temp.d1() + 5, 1, 'transit',
  pg_temp.id('nE'), pg_temp.id('nH'), array[pg_temp.id('e1')], array[false], pg_temp.at(6, '08:00'),
  pg_temp.at(6, '08:05'), 'done', pg_temp.id('H'), pg_temp.id('dockm')),
  ('b0000000-0000-4000-8000-000000000001', pg_temp.id('robot'), pg_temp.d1() + 5, 2, 'transit',
  pg_temp.id('nH'), pg_temp.id('nE'), array[pg_temp.id('e1')], array[true], pg_temp.at(6, '08:05'),
  pg_temp.at(6, '08:10'), 'committed', null, null);
create function pg_temp.ready2() returns boolean language sql stable
as $$ select private.fleet_leg_ready((select l from public.plan_leg l where l.robot_id = pg_temp.id('robot')
  and l.day = pg_temp.d1() + 5 and l.seq = 2), pg_temp.at(6, '08:30')) $$;
-- The state at hand is from before the order's end (received_at: now()).
select pg_temp.robot_state(jsonb_build_object('transit', true, 'dock', null,
  'battery', jsonb_build_object('soc', 1.0, 'supervisor', 'NORMAL')));
select ok(not pg_temp.ready2(), 'charging_ready: after a docking, not on a state from before it');
update public.robot_mission set finished_at = now() - interval '1 minute' where id = pg_temp.id('dockm');
select pg_temp.robot_state(jsonb_build_object('transit', true, 'dock', 'ST-' || left(pg_temp.id('H')::text, 8),
  'battery', jsonb_build_object('soc', 0.5, 'supervisor', 'CHARGING')));
select ok(not pg_temp.ready2(), 'charging_ready: not while CHARGING');
select pg_temp.robot_state(jsonb_build_object('transit', true, 'dock', 'ST-' || left(pg_temp.id('H')::text, 8),
  'battery', jsonb_build_object('soc', 1.0, 'supervisor', 'DOCKED_IDLE')));
select ok(pg_temp.ready2(), 'charging_ready: full on the dock');
select pg_temp.robot_state('{"transit": true, "dock": "ST-00000000"}');
select ok(pg_temp.ready2(), 'charging_ready: no battery reported: at once');

-- Right after a job (or any order): the battery the leg needs (5 minutes of
-- 120 plus the 15 % reserve), else it waits for the planner's new way.
update public.plan_leg set station_id = null where robot_id = pg_temp.id('robot') and day = pg_temp.d1() + 5 and seq = 1;
select pg_temp.robot_state('{"transit": true, "dock": null, "battery": {"soc": 0.1, "supervisor": "NORMAL"}}');
select ok(not pg_temp.ready2(), 'battery_ready: not with too little battery for the walk');
select pg_temp.robot_state('{"transit": true, "dock": null, "battery": {"soc": 0.3, "supervisor": "NORMAL"}}');
select ok(pg_temp.ready2(), 'battery_ready: with enough');

-- A walk that docks away from home waits for its planned time (15 minutes
-- early at most); home is its own place: at once.
update public.plan_leg set station_id = pg_temp.id('H'), to_node = pg_temp.id('nH'), edge_dirs = array[false],
  from_node = pg_temp.id('nE')
where robot_id = pg_temp.id('robot') and day = pg_temp.d1() + 5 and seq = 2;
select ok(private.fleet_leg_ready((select l from public.plan_leg l where l.robot_id = pg_temp.id('robot')
  and l.day = pg_temp.d1() + 5 and l.seq = 2), pg_temp.at(6, '07:30')), 'dock_time: home at once');
update public.robot set home_station_id = pg_temp.id('D') where id = pg_temp.id('robot');
select ok(not private.fleet_leg_ready((select l from public.plan_leg l where l.robot_id = pg_temp.id('robot')
  and l.day = pg_temp.d1() + 5 and l.seq = 2), pg_temp.at(6, '07:30')), 'dock_time: not hours before its place');
select ok(private.fleet_leg_ready((select l from public.plan_leg l where l.robot_id = pg_temp.id('robot')
  and l.day = pg_temp.d1() + 5 and l.seq = 2), pg_temp.at(6, '07:55')), 'dock_time: from 15 minutes before');
update public.robot set home_station_id = pg_temp.id('H') where id = pg_temp.id('robot');

-- ... and while that station is full now, counted as the planner holds
-- places: the robots docked there and the residents on its plan.
update public.plan_leg set station_id = pg_temp.id('D'), to_node = pg_temp.id('nD')
where robot_id = pg_temp.id('robot') and day = pg_temp.d1() + 5 and seq = 2;
create function pg_temp.ready_at_d() returns boolean language sql stable
as $$ select private.fleet_leg_ready((select l from public.plan_leg l where l.robot_id = pg_temp.id('robot')
  and l.day = pg_temp.d1() + 5 and l.seq = 2), pg_temp.at(6, '07:55')) $$;
insert into auth.users (id, email) values ('a9900000-0000-4000-8000-0000000000d1', 'robot-b2-other@example.com');
insert into public.device (id, org_id, kind, name, manufacturer, model, serial_number)
values ('d9900000-0000-4000-8000-0000000000d1', 'b0000000-0000-4000-8000-000000000001', 'robot', 'B2 other',
  'orchadOS', 'maraba_i', 'SIM-B2-D1');
insert into public.robot (id, org_id, device_id, robot_model_id, auth_user_id, name, home_station_id)
values ('92900000-0000-4000-8000-0000000000d1', 'b0000000-0000-4000-8000-000000000001',
  'd9900000-0000-4000-8000-0000000000d1', '91600000-0000-4000-8000-000000000001',
  'a9900000-0000-4000-8000-0000000000d1', 'B2 other', pg_temp.id('D'));
insert into public.robot_state (robot_id, org_id, seq, mission_state, state, reported_at)
values ('92900000-0000-4000-8000-0000000000d1', 'b0000000-0000-4000-8000-000000000001', 1, 'running',
  jsonb_build_object('transit', true, 'dock', null), now());
select ok(pg_temp.ready_at_d(), 'dock_full: a resident away, a place left: it goes');
update public.station set charge_slots = 1 where id = pg_temp.id('D');
select ok(not pg_temp.ready_at_d(), 'dock_full: not into the place of a resident on the plan');
update public.robot set transit_failed_at = now() where id = '92900000-0000-4000-8000-0000000000d1';
select ok(pg_temp.ready_at_d(), 'dock_full: a resident off the plan does not hold its place');
update public.robot set transit_failed_at = null, home_station_id = pg_temp.id('H')
where id = '92900000-0000-4000-8000-0000000000d1';
update public.robot_state set mission_state = 'charging',
  state = jsonb_build_object('transit', true, 'dock', 'ST-' || left(pg_temp.id('D')::text, 8))
where robot_id = '92900000-0000-4000-8000-0000000000d1';
select ok(not pg_temp.ready_at_d(), 'dock_full: not while another robot is docked in its one place');
select is(private.fleet_leg_wait_why((select l from public.plan_leg l where l.robot_id = pg_temp.id('robot')
  and l.day = pg_temp.d1() + 5 and l.seq = 2)), 'station_full', 'leg_waiting: why station_full');
update public.station set charge_slots = 2 where id = pg_temp.id('D');
select ok(pg_temp.ready_at_d(), 'dock_full: with a place left beside it');
-- A work order out holds a place at its dock station (order.dock) for as
-- long as it is out, docked or not: a job slower than its plan still
-- charges there on its dock trips (20261211100400).
update public.station set charge_slots = 1 where id = pg_temp.id('D');
update public.robot_state set mission_state = 'running', state = jsonb_build_object('transit', true, 'dock', null)
where robot_id = '92900000-0000-4000-8000-0000000000d1';
insert into public.robot_mission (org_id, robot_id, service_request_id, session_id, parcel_id, boundary_id,
  site, mission, status, kind, dock)
select x.org_id, '92900000-0000-4000-8000-0000000000d1', x.service_request_id, x.session_id, x.parcel_id,
  x.boundary_id, x.site, x.mission, 'running', 'service',
  jsonb_build_object('station', 'ST-' || left(pg_temp.id('D')::text, 8), 'route', 'R-x')
from public.robot_mission x where x.kind = 'service' order by x.dispatched_at limit 1;
select ok(not pg_temp.ready_at_d(), 'order_dock: not into the place of a work order out that docks there');
update public.robot_mission set dock = jsonb_build_object('station', 'ST-' || left(pg_temp.id('H')::text, 8), 'route', 'R-x')
where robot_id = '92900000-0000-4000-8000-0000000000d1';
select ok(pg_temp.ready_at_d(), 'order_dock: an order that docks elsewhere holds nothing here');
update public.robot_mission set status = 'done', finished_at = now(),
  dock = jsonb_build_object('station', 'ST-' || left(pg_temp.id('D')::text, 8), 'route', 'R-x')
where robot_id = '92900000-0000-4000-8000-0000000000d1';
select ok(pg_temp.ready_at_d(), 'order_dock: a done order holds nothing');
update public.station set charge_slots = 2 where id = pg_temp.id('D');

-- A walk that ends docked needs its minutes plus 5 % (a robot at a parcel
-- below its reserve still gets to a charger); other legs plus 15 %.
select pg_temp.robot_state('{"transit": true, "dock": null, "battery": {"soc": 0.1, "supervisor": "NORMAL"}}');
select ok(pg_temp.ready_at_d(), 'battery_dock: to a station with its minutes plus 5 %');
select pg_temp.robot_state('{"transit": true, "dock": null, "battery": {"soc": 0.05, "supervisor": "NORMAL"}}');
select ok(not pg_temp.ready_at_d(), 'battery_dock: not below that');

-- Still waiting 30 minutes after its start for battery it cannot charge
-- where it is (not docked): ops is told once (dispatch_failed / leg_waiting
-- on the latest done run's list).
update public.robot_mission set status = 'done', finished_at = coalesce(finished_at, now())
where robot_id = pg_temp.id('robot') and status in ('dispatched', 'accepted', 'running', 'paused');
select is(private.fleet_next_leg(pg_temp.id('robot'), pg_temp.d1() + 5, pg_temp.at(6, '08:20'), null), null,
  'leg_waiting: too little battery holds the leg');
select is((select count(*)::int from public.plan_warning where detail ->> 'detail' = 'leg_waiting'), 0,
  'leg_waiting: not warned before 30 minutes');
select private.fleet_next_leg(pg_temp.id('robot'), pg_temp.d1() + 5, pg_temp.at(6, '08:40'), null);
select private.fleet_next_leg(pg_temp.id('robot'), pg_temp.d1() + 5, pg_temp.at(6, '08:41'), null);
select is((select count(*)::int from public.plan_warning where detail ->> 'detail' = 'leg_waiting'
           and detail ->> 'why' = 'battery' and robot_id = pg_temp.id('robot')), 1,
  'leg_waiting: warned once after 30 minutes, why battery');
-- Docked, it charges: no warning for that.
select pg_temp.robot_state(jsonb_build_object('transit', true, 'dock', 'ST-' || left(pg_temp.id('H')::text, 8),
  'battery', jsonb_build_object('soc', 0.05, 'supervisor', 'NORMAL')));
select is(private.fleet_leg_wait_why((select l from public.plan_leg l where l.robot_id = pg_temp.id('robot')
  and l.day = pg_temp.d1() + 5 and l.seq = 2)), null, 'leg_waiting: not while docked');

-- ---------------------------------------------------------------------------
-- 10. Found by the fleet sim: a walk still under way that docks at a station
-- starts the replanned day with the battery the robot will have there (its
-- reported battery less the walk left), not a full one: a full one dropped
-- the charging stop it walked there for and gave its place to another robot
-- (four robots at a three-place station).
-- ---------------------------------------------------------------------------

delete from public.plan_leg where robot_id = pg_temp.id('robot') and day = pg_temp.d1() + 5;
insert into public.plan_leg (org_id, robot_id, day, seq, kind, from_node, to_node, edge_ids, edge_dirs, start_at,
  end_at, status, station_id, mission_id)
values ('b0000000-0000-4000-8000-000000000001', pg_temp.id('robot'), pg_temp.d1() + 5, 1, 'transit',
  pg_temp.id('nE'), pg_temp.id('nH'), array[pg_temp.id('e1')], array[false], now() - interval '10 minutes',
  now() + interval '30 minutes', 'dispatched', pg_temp.id('H'), pg_temp.id('dockm'));
select pg_temp.robot_state('{"transit": true, "dock": null, "battery": {"soc": 0.5, "supervisor": "NORMAL"}}');
select is(private.fleet_robot_anchor(pg_temp.id('robot'), pg_temp.d1() + 5, now()) ->> 'nodeId',
  pg_temp.id('nH')::text, 'anchor_under_way: the station the walk docks at');
select is((private.fleet_robot_anchor(pg_temp.id('robot'), pg_temp.d1() + 5, now()) ->> 'batteryMin')::numeric,
  30::numeric, 'anchor_under_way: the reported battery less the 30 minutes still to walk');
select pg_temp.robot_state('{"transit": true, "dock": null, "battery": {"soc": 0.1, "supervisor": "NORMAL"}}');
select is((private.fleet_robot_anchor(pg_temp.id('robot'), pg_temp.d1() + 5, now()) ->> 'batteryMin')::numeric,
  0::numeric, 'anchor_under_way: never below empty');
-- Past its planned end (the robot slower than planned): nothing more taken off.
update public.plan_leg set end_at = now() - interval '5 minutes'
where robot_id = pg_temp.id('robot') and day = pg_temp.d1() + 5 and seq = 1;
select pg_temp.robot_state('{"transit": true, "dock": null, "battery": {"soc": 0.5, "supervisor": "NORMAL"}}');
select is((private.fleet_robot_anchor(pg_temp.id('robot'), pg_temp.d1() + 5, now()) ->> 'batteryMin')::numeric,
  60::numeric, 'anchor_under_way: past its end, the reported battery');
-- No battery reported: the engine's own, as before.
select pg_temp.robot_state('{"transit": true, "dock": null}');
select is(private.fleet_robot_anchor(pg_temp.id('robot'), pg_temp.d1() + 5, now()) ->> 'batteryMin', null,
  'anchor_under_way: no battery reported, none');
-- A walk under way to a parcel's entry (not docking): the engine's own, as before.
update public.plan_leg set station_id = null, to_node = pg_temp.id('nE'), from_node = pg_temp.id('nH'),
  edge_dirs = array[true], end_at = now() + interval '30 minutes'
where robot_id = pg_temp.id('robot') and day = pg_temp.d1() + 5 and seq = 1;
select pg_temp.robot_state('{"transit": true, "dock": null, "battery": {"soc": 0.5, "supervisor": "NORMAL"}}');
select is(private.fleet_robot_anchor(pg_temp.id('robot'), pg_temp.d1() + 5, now()) ->> 'batteryMin', null,
  'anchor_under_way: a walk to a parcel keeps the engine''s own battery');

select * from finish();
rollback;
