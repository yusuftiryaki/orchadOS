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
select plan(74);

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
  'station:ST-' || left(pg_temp.id('H')::text, 8) || ',route:R-' || left((pg_temp.open_mission()).plan_leg_id::text, 8),
  'transit_order: site has the start station and the route');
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
select ok(pg_temp.kinds((pg_temp.open_mission()).site) like '%station:ST-' || left(pg_temp.id('H')::text, 8)
  || ',route:R-' || left((pg_temp.open_of('r1')).id::text, 8), 'work_order: the site has the dock station and its route');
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
select is(private.spray_job_station(pg_temp.id('a_manual')), pg_temp.id('H'), 'depot: no refill leg, no depot: home');
update public.plan_assignment set reason = reason || jsonb_build_object('path', jsonb_build_object('depot_id', pg_temp.id('D')))
where id = pg_temp.id('a_manual');
select is(private.spray_job_station(pg_temp.id('a_manual')), pg_temp.id('D'), 'depot: reason.path.depot_id');
insert into public.plan_leg (org_id, robot_id, day, seq, kind, assignment_id, station_id, from_node, to_node, start_at, end_at)
values ('b0000000-0000-4000-8000-000000000001', pg_temp.id('robot'), pg_temp.d1() + 1, 1, 'refill', pg_temp.id('a_manual'),
  pg_temp.id('H'), pg_temp.id('nH'), pg_temp.id('nH'), pg_temp.at(2, '08:00'), pg_temp.at(2, '08:15'));
select is(private.spray_job_station(pg_temp.id('a_manual')), pg_temp.id('H'), 'depot: the refill leg''s station first');
update public.fleet_planner_org set station_network_enabled = false where org_id = 'b0000000-0000-4000-8000-000000000001';
update public.robot set home_station_id = pg_temp.id('D') where id = pg_temp.id('robot');
select is(private.spray_job_station(pg_temp.id('a_manual')), pg_temp.id('D'), 'depot: switch off, the robot''s home');
update public.robot set home_station_id = pg_temp.id('H') where id = pg_temp.id('robot');

-- Switch off: manual dispatch has no position rule.
select ok(not private.station_network_enabled('b0000000-0000-4000-8000-000000000001'), 'switch: off again');

select * from finish();
rollback;
