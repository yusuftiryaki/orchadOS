-- Robot coverage coverage-v1 and its owner display (robot bridge,
-- docs/veri-modeli.md "Robot köprüsü"; docs/superpowers/specs/2026-12-02-robot-koprusu-design.md
-- §5.6, §5.8, §5.9): public.robot_mission_coverage, private.utm_srid,
-- private.compute_mission_coverage, private.robot_try_coverage,
-- service_request.owner_coverage_id, ops_complete_service_request
-- (p_owner_coverage_id), ops_service_coverage, owner_service_coverage.
-- Seed: org b0..01, owner a0..01, field_staff a0..03, ops a0..05, robot user
-- a0..07 (robot 92..01, MARABA-I sim), weed_mowing 91500000-..01. The file
-- builds its own parcels (as postgres): exact 20 x 10 m rectangles in UTM 37N
-- (EPSG:32637) near 37.06 N, 37.38 E; tracks are made in local metres (x
-- along the 20 m side, y along the 10 m side) and converted to degrees.
-- One transaction.
begin;
create extension if not exists pgtap with schema extensions;
select plan(60);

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
grant select, insert, update on ids to authenticated;
create function pg_temp.id(p_k text) returns uuid language sql stable as $$ select v from ids where k = p_k $$;
grant execute on all functions in schema pg_temp to authenticated;

-- Local metres -> WGS84. Each parcel's south-west corner is (p_e0, 4102800)
-- in UTM 37N.
create function pg_temp.ll(p_e0 double precision, p_x double precision, p_y double precision)
returns extensions.geometry language sql immutable
as $$ select extensions.st_transform(extensions.st_setsrid(extensions.st_makepoint(p_e0 + p_x, 4102800 + p_y), 32637), 4326) $$;
create function pg_temp.rect(p_e0 double precision, p_w double precision, p_h double precision)
returns extensions.geometry language sql immutable
as $$ select extensions.st_transform(extensions.st_makeenvelope(p_e0, 4102800, p_e0 + p_w, 4102800 + p_h, 32637), 4326) $$;

-- Strips along x (0 -> 20, back the other way on odd strips) at the given y,
-- points 0.5 m apart and 1 s apart. With p_gap the points strictly between
-- x = 8 and x = 12 are missing and the next point comes 10 s later (a 4 m
-- hole the robot drove through without a point). t starts at p_t0.
create function pg_temp.pts(p_e0 double precision, p_strips double precision[], p_work boolean, p_gap boolean,
  p_t0 integer default 1000)
returns jsonb language plpgsql immutable
as $$
declare
  v jsonb := '[]';
  t integer := p_t0 - 1;
  skipped boolean := false;
  y double precision;
  x double precision;
  g extensions.geometry;
begin
  foreach y in array p_strips loop
    for i in 0..40 loop
      x := case when (round(y - 0.5)::integer % 2) = 0 then i * 0.5 else 20 - i * 0.5 end;
      if p_gap and x > 8 and x < 12 then
        skipped := true;
        continue;
      end if;
      t := t + case when skipped then 10 else 1 end;
      skipped := false;
      g := pg_temp.ll(p_e0, x, y);
      v := v || jsonb_build_array(jsonb_build_array(t, round(extensions.st_y(g)::numeric, 9),
        round(extensions.st_x(g)::numeric, 9), p_work));
    end loop;
  end loop;
  return v;
end;
$$;

create function pg_temp.msg(p_body jsonb) returns jsonb language sql stable
as $$ select jsonb_build_object('schema', 'orchados.robot/1', 'robot_id', '11111111-1111-4111-8111-111111111111',
  'ts', '2026-12-02T08:00:00Z') || p_body $$;
create function pg_temp.chunk(p_order uuid, p_seq integer, p_points jsonb) returns jsonb language sql stable
as $$ select pg_temp.msg(jsonb_build_object('order_id', p_order, 'chunk_seq', p_seq, 'points', p_points)) $$;
create function pg_temp.ack(p_order uuid) returns jsonb language sql stable
as $$ select pg_temp.msg(jsonb_build_object('order_id', p_order, 'accepted', true, 'work_width_m', 1.0,
  'agent_version', '0.1.0')) $$;
create function pg_temp.result(p_order uuid, p_last integer) returns jsonb language sql stable
as $$ select pg_temp.msg(jsonb_build_object('order_id', p_order, 'outcome', 'done', 'last_chunk_seq', p_last,
  'message', '')) $$;

-- Dispatch (ops), ack with work_width_m 1.0 (robot): the mission id.
create function pg_temp.start(p_request uuid) returns uuid language plpgsql
as $$
declare
  v uuid;
begin
  perform pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
  v := public.ops_dispatch_robot_mission(p_request, '92000000-0000-4000-8000-000000000001');
  perform pg_temp.as_user('a0000000-0000-4000-8000-000000000007');
  perform public.robot_ack_order(pg_temp.ack(v));
  return v;
end;
$$;
-- The robot sends the chunks (in order) and finishes with last_chunk_seq.
create function pg_temp.mow(p_order uuid, p_chunks jsonb[], p_last integer) returns void language plpgsql
as $$
begin
  perform pg_temp.as_user('a0000000-0000-4000-8000-000000000007');
  for i in 1..coalesce(array_length(p_chunks, 1), 0) loop
    perform public.robot_append_track(pg_temp.chunk(p_order, i - 1, p_chunks[i]));
  end loop;
  perform public.robot_finish_order(pg_temp.result(p_order, p_last));
end;
$$;
create function pg_temp.mission_status(p_k text) returns public.robot_mission_status language sql stable
as $$ select status from public.robot_mission where id = pg_temp.id(p_k) $$;
-- The mission's coverage with the default params (max_gap_s 5).
create function pg_temp.cov(p_k text) returns public.robot_mission_coverage language sql stable
as $$ select * from public.robot_mission_coverage where mission_id = pg_temp.id(p_k) and params ->> 'max_gap_s' = '5' $$;
grant execute on all functions in schema pg_temp to authenticated;

-- ---------------------------------------------------------------------------
-- Fixture (postgres): P1 (plain), P2 (two trees at (5, 5) and (15, 5)), P3
-- (plain; its boundary changes after dispatch), each 20 x 10 m with an
-- approved boundary and a scheduled weed_mowing request with its mowing
-- session. The owner holds all three.
-- ---------------------------------------------------------------------------

insert into ids values
  ('p1', 'e8900000-0000-4000-8000-0000000000a1'), ('p2', 'e8900000-0000-4000-8000-0000000000a2'),
  ('p3', 'e8900000-0000-4000-8000-0000000000a3'),
  ('ses1', 'e8900000-0000-4000-8000-0000000000e1'), ('ses2', 'e8900000-0000-4000-8000-0000000000e2'),
  ('ses3', 'e8900000-0000-4000-8000-0000000000e3'),
  ('r1', 'e8900000-0000-4000-8000-0000000000f1'), ('r2', 'e8900000-0000-4000-8000-0000000000f2'),
  ('r3', 'e8900000-0000-4000-8000-0000000000f3'),
  ('s21', 'e8900000-0000-4000-8000-0000000000c1'), ('s22', 'e8900000-0000-4000-8000-0000000000c2');

insert into public.parcel (id, org_id, name) values
  (pg_temp.id('p1'), 'b0000000-0000-4000-8000-000000000001', 'Bahçe 89a'),
  (pg_temp.id('p2'), 'b0000000-0000-4000-8000-000000000001', 'Bahçe 89b'),
  (pg_temp.id('p3'), 'b0000000-0000-4000-8000-000000000001', 'Bahçe 89c');
insert into public.parcel_access (org_id, parcel_id, user_id, role)
select 'b0000000-0000-4000-8000-000000000001', pg_temp.id(k), 'a0000000-0000-4000-8000-000000000001', 'owner'
from unnest(array['p1', 'p2', 'p3']) k;
insert into public.boundary (org_id, parcel_id, version, geom, source, owner_approved_at, owner_approved_by)
select 'b0000000-0000-4000-8000-000000000001', pg_temp.id(v.k), 1, pg_temp.rect(v.e0, 20, 10), 'field_survey', now(),
  'a0000000-0000-4000-8000-000000000001'
from (values ('p1', 356000), ('p2', 356100), ('p3', 356200)) v(k, e0);
insert into public.slot (id, org_id, parcel_id, row_no, position_no, position, position_uncertainty_m) values
  (pg_temp.id('s21'), 'b0000000-0000-4000-8000-000000000001', pg_temp.id('p2'), 1, 1, pg_temp.ll(356100, 5, 5), 0.05),
  (pg_temp.id('s22'), 'b0000000-0000-4000-8000-000000000001', pg_temp.id('p2'), 1, 2, pg_temp.ll(356100, 15, 5), 0.05);
insert into public.tree (org_id, parcel_id, slot_id, status) values
  ('b0000000-0000-4000-8000-000000000001', pg_temp.id('p2'), pg_temp.id('s21'), 'active'),
  ('b0000000-0000-4000-8000-000000000001', pg_temp.id('p2'), pg_temp.id('s22'), 'active');
insert into public.session (id, org_id, parcel_id, kind, performer, status, planned_date)
select pg_temp.id(v.s), 'b0000000-0000-4000-8000-000000000001', pg_temp.id(v.p), 'mowing', 'robot', 'planned',
  private.istanbul_today() + 1
from (values ('ses1', 'p1'), ('ses2', 'p2'), ('ses3', 'p3')) v(s, p);
insert into public.service_request (id, org_id, parcel_id, service_type_id, number, status, season_year,
  terms_version, area_m2, area_source, scheduled_date, quote_total_kurus, session_id)
select pg_temp.id(v.r), 'b0000000-0000-4000-8000-000000000001', pg_temp.id(v.p),
  '91500000-0000-4000-8000-000000000001', v.number, 'scheduled', 2026, 'test', 200, 'boundary',
  private.istanbul_today() + 1, 100000, pg_temp.id(v.s)
from (values ('r1', 'p1', 'ses1', 'H-2026-890001'), ('r2', 'p2', 'ses2', 'H-2026-890002'),
  ('r3', 'p3', 'ses3', 'H-2026-890003')) v(r, p, s, number);

-- ---------------------------------------------------------------------------
-- Schema
-- ---------------------------------------------------------------------------

select has_table('public', 'robot_mission_coverage', 'robot_mission_coverage exists');
select col_is_unique('public', 'robot_mission_coverage', array['mission_id', 'method_version', 'params_hash'],
  'one result per (mission, method version, params hash)');
select is(
  (select count(*)::int from pg_trigger where tgname = 'zz_demo_read_only'
     and tgrelid = 'public.robot_mission_coverage'::regclass), 1, 'demo write guard on the coverage table');
select ok(not has_table_privilege('authenticated', 'public.robot_mission_coverage', 'INSERT'),
  'the coverage table is written by the database only');
select is(private.utm_srid(pg_temp.ll(356000, 0, 0)), 32637, 'utm_srid: 37.38 E is UTM 37N');
select is(private.utm_srid(extensions.st_setsrid(extensions.st_makepoint(-58.4, -34.6), 4326)), 32721,
  'utm_srid: the southern hemisphere is 327xx');
select ok(
  not has_function_privilege('anon', 'public.owner_service_coverage(uuid)', 'EXECUTE')
  and has_function_privilege('authenticated', 'public.owner_service_coverage(uuid)', 'EXECUTE')
  and has_function_privilege('authenticated', 'public.ops_service_coverage(uuid)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'private.compute_mission_coverage(uuid, real)', 'EXECUTE'),
  'coverage RPCs: authenticated only; the computation is private');
-- Folded-in fix: robot_ack_action locks the mission (FOR SHARE) before the command (FOR UPDATE).
select ok(
  (select strpos(prosrc, 'for share') > 0 and strpos(prosrc, 'for share') < strpos(prosrc, 'for update')
   from pg_proc where oid = 'public.robot_ack_action(jsonb)'::regprocedure),
  'robot_ack_action: lock order mission -> command (as robot_finish_order)');

-- ---------------------------------------------------------------------------
-- Geometry (P1): full, half, gap, not working
-- ---------------------------------------------------------------------------

-- Full sweep in two chunks; the finish computes the coverage.
insert into ids values ('m_full', pg_temp.start(pg_temp.id('r1')));
select pg_temp.mow(pg_temp.id('m_full'), array[
  pg_temp.pts(356000, array[0.5, 1.5, 2.5, 3.5, 4.5], true, false, 1000),
  pg_temp.pts(356000, array[5.5, 6.5, 7.5, 8.5, 9.5], true, false, 1205)], 1);
reset role;
select ok((pg_temp.cov('m_full')).ratio >= 0.97, 'full_sweep_covers_parcel');
select ok(abs((pg_temp.cov('m_full')).mowable_area_m2 - 200) < 0.5, 'full sweep: the mowable area is the 200 m² rectangle');
select is(
  (select row((c.params ->> 'work_width_m')::numeric, (c.params ->> 'max_gap_s')::numeric,
     c.params -> 'tree_radius_m', c.method_version, c.params_hash = md5(c.params::text))::text
   from public.robot_mission_coverage c where c.mission_id = pg_temp.id('m_full')),
  '(1,5,null,coverage-v1,t)', 'params: work width, max gap, no tree radius without obstacles; hash of the params');
select is(
  (select extensions.geometrytype(covered_geom) || ':' || extensions.st_srid(covered_geom)
   from public.robot_mission_coverage where mission_id = pg_temp.id('m_full')),
  'MULTIPOLYGON:4326', 'covered_geom: a WGS84 multipolygon');
select ok(
  (select abs(c.covered_area_m2 - c.ratio * c.mowable_area_m2) < 0.001 from public.robot_mission_coverage c
   where c.mission_id = pg_temp.id('m_full')),
  'ratio = covered / mowable');

insert into ids values ('m_half', pg_temp.start(pg_temp.id('r1')));
select pg_temp.mow(pg_temp.id('m_half'), array[
  pg_temp.pts(356000, array[0.5, 1.5, 2.5, 3.5, 4.5], true, false)], 0);
reset role;
select ok((pg_temp.cov('m_half')).ratio between 0.45 and 0.55, 'half_sweep_covers_half');

insert into ids values ('m_gap', pg_temp.start(pg_temp.id('r1')));
select pg_temp.mow(pg_temp.id('m_gap'), array[
  pg_temp.pts(356000, array[0.5, 1.5, 2.5, 3.5, 4.5], true, true, 1000),
  pg_temp.pts(356000, array[5.5, 6.5, 7.5, 8.5, 9.5], true, true, 2000)], 1);
reset role;
select ok((pg_temp.cov('m_gap')).ratio < 0.97 and (pg_temp.cov('m_gap')).ratio < (pg_temp.cov('m_full')).ratio,
  'gap_breaks_segment');
-- The same track with a longer max gap joins the points over the hole: a new
-- row (other params), the first stays.
insert into ids values ('cov_gap20', private.compute_mission_coverage(pg_temp.id('m_gap'), 20));
select ok(
  (select ratio >= 0.97 from public.robot_mission_coverage where id = pg_temp.id('cov_gap20'))
  and (select count(*) from public.robot_mission_coverage where mission_id = pg_temp.id('m_gap')) = 2,
  'max_gap_s 20 bridges the 10 s hole: a second result, the first kept');

insert into ids values ('m_nowork', pg_temp.start(pg_temp.id('r1')));
select pg_temp.mow(pg_temp.id('m_nowork'), array[
  pg_temp.pts(356000, array[0.5, 1.5, 2.5, 3.5, 4.5], false, false, 1000),
  pg_temp.pts(356000, array[5.5, 6.5, 7.5, 8.5, 9.5], false, false, 1205)], 1);
reset role;
select is((pg_temp.cov('m_nowork')).ratio, 0::double precision, 'non_work_points_ignored');
select ok(
  (select extensions.st_isempty(covered_geom) and extensions.geometrytype(covered_geom) = 'MULTIPOLYGON'
   from public.robot_mission_coverage where mission_id = pg_temp.id('m_nowork')),
  'nothing mowed: an empty multipolygon');

-- ---------------------------------------------------------------------------
-- Incomplete track, idempotence
-- ---------------------------------------------------------------------------

insert into ids values ('m_inc', pg_temp.start(pg_temp.id('r1')));
select pg_temp.mow(pg_temp.id('m_inc'), array[
  pg_temp.pts(356000, array[0.5, 1.5, 2.5, 3.5, 4.5], true, false, 1000)], 1);
reset role;
select is((select count(*)::int from public.robot_mission_coverage where mission_id = pg_temp.id('m_inc')), 0,
  'incomplete_track_yields_no_coverage');
select is(private.compute_mission_coverage(pg_temp.id('m_inc')), null::uuid, 'compute: null while a chunk is missing');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000007');
set local role authenticated;
select lives_ok(format('select public.robot_append_track(%L)', pg_temp.chunk(pg_temp.id('m_inc'), 1,
  pg_temp.pts(356000, array[5.5, 6.5, 7.5, 8.5, 9.5], true, false, 1205))), 'the missing chunk arrives');
reset role;
select is((select count(*)::int from public.robot_mission_coverage where mission_id = pg_temp.id('m_inc')), 1,
  'incomplete track: the last chunk computes the coverage');
select ok((pg_temp.cov('m_inc')).ratio >= 0.97, 'incomplete track: then the full ratio');

select is(private.compute_mission_coverage(pg_temp.id('m_full')), (pg_temp.cov('m_full')).id,
  'recompute_is_idempotent: the same id');
select is(private.compute_mission_coverage(pg_temp.id('m_full')), (pg_temp.cov('m_full')).id,
  'recompute: again the same id');
select is((select count(*)::int from public.robot_mission_coverage where mission_id = pg_temp.id('m_full')), 1,
  'recompute: still one row');
select is(private.robot_try_coverage(pg_temp.id('m_full')), (pg_temp.cov('m_full')).id,
  'robot_try_coverage: a closed mission with its whole track');

-- An open mission: no coverage yet.
insert into ids values ('m_open', pg_temp.start(pg_temp.id('r3')));
reset role;
select is(private.robot_try_coverage(pg_temp.id('m_open')), null::uuid, 'robot_try_coverage: null for an open mission');
select pg_temp.mow(pg_temp.id('m_open'), array[]::jsonb[], -1);
reset role;
select is((select count(*)::int from public.robot_mission_coverage where mission_id = pg_temp.id('m_open')), 0,
  'no track (last_chunk_seq -1): no coverage, the ratio is unknown');
select is(private.compute_mission_coverage(pg_temp.id('m_open')), null::uuid, 'no track: compute returns null');
-- The request's last done mission has no coverage: a row, nothing to show.
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
select is(
  (select row(mission_id, coverage_id, ratio, can_show_owner, coverage_failed, shown_to_owner)::text
   from public.ops_service_coverage(pg_temp.id('r3'))),
  row(pg_temp.id('m_open'), null::uuid, null::double precision, false, false, false)::text,
  'no track: ops_service_coverage has the mission, no coverage, can_show_owner false, not a failure');

-- ---------------------------------------------------------------------------
-- Trees (P2) and the site snapshot (P3)
-- ---------------------------------------------------------------------------

insert into ids values ('m_trees', pg_temp.start(pg_temp.id('r2')));
select pg_temp.mow(pg_temp.id('m_trees'), array[
  pg_temp.pts(356100, array[0.5, 1.5, 2.5, 3.5, 4.5], true, false, 1000),
  pg_temp.pts(356100, array[5.5, 6.5, 7.5, 8.5, 9.5], true, false, 1205)], 1);
reset role;
select ok(abs((pg_temp.cov('m_trees')).mowable_area_m2 - (200 - 2 * pi() * 0.25)) < 0.5, 'trees_reduce_mowable_area');
select is((pg_temp.cov('m_trees')).params -> 'tree_radius_m', '0.5'::jsonb, 'params: the tree radius of the site');
select ok((pg_temp.cov('m_trees')).ratio >= 0.97, 'trees: the full sweep still covers the mowable area');

insert into ids values ('m_snap', pg_temp.start(pg_temp.id('r3')));
reset role;
insert into public.boundary (org_id, parcel_id, version, geom, source, owner_approved_at, owner_approved_by)
values ('b0000000-0000-4000-8000-000000000001', pg_temp.id('p3'), 2, pg_temp.rect(356200, 20, 20), 'field_survey',
  now(), 'a0000000-0000-4000-8000-000000000001');
select pg_temp.mow(pg_temp.id('m_snap'), array[
  pg_temp.pts(356200, array[0.5, 1.5, 2.5, 3.5, 4.5], true, false, 1000),
  pg_temp.pts(356200, array[5.5, 6.5, 7.5, 8.5, 9.5], true, false, 1205)], 1);
reset role;
select ok(abs((pg_temp.cov('m_snap')).mowable_area_m2 - 200) < 0.5, 'coverage_uses_site_snapshot_not_live_boundary');

-- ---------------------------------------------------------------------------
-- A failed computation (P3): an event, the robot's result still taken
-- ---------------------------------------------------------------------------

insert into ids values ('m_fail', pg_temp.start(pg_temp.id('r3')));
reset role;
-- Forced: every coverage insert raises while this trigger exists.
create function public.pgtap89_fail_coverage() returns trigger language plpgsql
as $$ begin raise exception 'forced coverage failure' using errcode = 'XX000'; end; $$;
create trigger pgtap89_fail_coverage before insert on public.robot_mission_coverage
for each row execute function public.pgtap89_fail_coverage();
select lives_ok(format('select pg_temp.mow(%L, array[%L]::jsonb[], 0)', pg_temp.id('m_fail'),
  pg_temp.pts(356200, array[0.5, 1.5, 2.5], true, false)),
  'coverage failure: the robot''s chunk and result still succeed');
reset role;
drop trigger pgtap89_fail_coverage on public.robot_mission_coverage;
select is((pg_temp.mission_status('m_fail')), 'done'::public.robot_mission_status,
  'coverage failure: the mission is closed as done');
select is((select count(*)::int from public.robot_mission_coverage where mission_id = pg_temp.id('m_fail')), 0,
  'coverage failure: no coverage row');
select is(
  (select jsonb_agg(payload) from public.robot_mission_event
   where mission_id = pg_temp.id('m_fail') and kind = 'coverage_failed'),
  '[{"sqlstate": "XX000", "method_version": "coverage-v1"}]'::jsonb,
  'coverage_failure_records_event: the SQLSTATE and the method, no message');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
set local role authenticated;
select is(
  (select row(mission_id, coverage_id, can_show_owner, coverage_failed, shown_to_owner)::text
   from public.ops_service_coverage(pg_temp.id('r3'))),
  row(pg_temp.id('m_fail'), null::uuid, false, true, false)::text,
  'ops_service_coverage: coverage_failed for the last done mission');
reset role;

-- ---------------------------------------------------------------------------
-- Ops: the coverage of the request; completing with or without it
-- ---------------------------------------------------------------------------

select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
set local role authenticated;
select is(
  (select row(mission_id, coverage_id, can_show_owner, coverage_failed, shown_to_owner)::text
   from public.ops_service_coverage(pg_temp.id('r1'))),
  row(pg_temp.id('m_inc'), (pg_temp.cov('m_inc')).id, true, false, false)::text,
  'ops_service_coverage: the last done mission and its newest coverage, not shown yet');
select is(
  (select covered_geojson ->> 'type' from public.ops_service_coverage(pg_temp.id('r1'))), 'MultiPolygon',
  'ops_service_coverage: the covered area as GeoJSON');
select is(
  (select count(*)::int from public.ops_service_coverage(pg_temp.id('r3'))), 1,
  'ops_service_coverage: one row for the request with a done mission');
select ok(
  (select count(*) > 0 from public.robot_mission_coverage), 'ops read the coverage table');

select public.ops_add_service_photo(pg_temp.id('r1'), 'before', repeat('1', 64), 1000, 'image/jpeg');
select public.ops_add_service_photo(pg_temp.id('r1'), 'after', repeat('2', 64), 1000, 'image/jpeg');
select public.ops_add_service_photo(pg_temp.id('r2'), 'before', repeat('3', 64), 1000, 'image/jpeg');
select public.ops_add_service_photo(pg_temp.id('r2'), 'after', repeat('4', 64), 1000, 'image/jpeg');

select is(pg_temp.error_of(format($$select public.ops_complete_service_request(%L, %L, null, 'crew', %L)$$,
  pg_temp.id('r1'), (now() at time zone 'Europe/Istanbul')::date, (pg_temp.cov('m_inc')).id)),
  '22023 invalid_input / owner_coverage', 'complete_with_crew_cannot_show');
select is(pg_temp.error_of(format($$select public.ops_complete_service_request(%L, %L, null, 'robot', %L)$$,
  pg_temp.id('r1'), (now() at time zone 'Europe/Istanbul')::date, (pg_temp.cov('m_full')).id)),
  '22023 invalid_input / owner_coverage', 'complete: a coverage of an older mission cannot be shown');
select is(pg_temp.error_of(format($$select public.ops_complete_service_request(%L, %L, null, 'robot', %L)$$,
  pg_temp.id('r1'), (now() at time zone 'Europe/Istanbul')::date, (pg_temp.cov('m_trees')).id)),
  '22023 invalid_input / owner_coverage', 'complete: a coverage of another request cannot be shown');
select lives_ok(format($$select public.ops_complete_service_request(%L, %L, 'Bitti', 'robot', %L)$$,
  pg_temp.id('r1'), (now() at time zone 'Europe/Istanbul')::date, (pg_temp.cov('m_inc')).id), 'complete_with_owner_coverage');
select lives_ok(format($$select public.ops_complete_service_request(%L, %L, 'Bitti')$$,
  pg_temp.id('r2'), (now() at time zone 'Europe/Istanbul')::date), 'complete without a coverage (three arguments)');
reset role;
select is((select owner_coverage_id from public.service_request where id = pg_temp.id('r1')), (pg_temp.cov('m_inc')).id,
  'complete: the request names the coverage shown to the owner');
select is(
  (select row(details ->> 'owner_coverage_id', details ->> 'performer')::text from public.audit_event
   where entity_id = pg_temp.id('r1') and action = 'service_request.complete'),
  row((pg_temp.cov('m_inc')).id::text, 'robot')::text, 'complete: the choice is audited');
select is(
  (select details -> 'owner_coverage_id' from public.audit_event
   where entity_id = pg_temp.id('r2') and action = 'service_request.complete'),
  'null'::jsonb, 'complete: no coverage shown is audited too');
select pg_temp.as_user('a0000000-0000-4000-8000-000000000005');
set local role authenticated;
select is((select shown_to_owner from public.ops_service_coverage(pg_temp.id('r1'))), true,
  'ops_service_coverage: shown_to_owner once ops chose to show it');
select is((select shown_to_owner from public.ops_service_coverage(pg_temp.id('r2'))), false,
  'ops_service_coverage: shown_to_owner false when completed without it');
reset role;

-- ---------------------------------------------------------------------------
-- Owner
-- ---------------------------------------------------------------------------

-- What ops showed, kept for the owner's comparison (the owner cannot read the table).
create temporary table shown on commit drop as select ratio from public.robot_mission_coverage
where id = (select owner_coverage_id from public.service_request where id = pg_temp.id('r1'));
grant select on shown to authenticated;
select pg_temp.as_user('a0000000-0000-4000-8000-000000000001');
set local role authenticated;
select is(
  (select row(ratio, covered_geojson ->> 'type', boundary_geojson ->> 'type')::text
   from public.owner_service_coverage(pg_temp.id('r1'))),
  row((select ratio from shown), 'MultiPolygon', 'Polygon')::text,
  'owner_service_coverage: the shown ratio, the mowed area and the boundary');
select is((select count(*)::int from public.owner_service_coverage(pg_temp.id('r2'))), 0,
  'owner_sees_nothing_without_choice');
select is((select count(*)::int from public.owner_service_coverage(pg_temp.id('r3'))), 0,
  'owner_service_coverage: nothing before the job is done');
select is((select count(*)::int from public.robot_mission_coverage), 0, 'owner_cannot_read_coverage_table');
select is(pg_temp.error_of('select owner_coverage_id from public.service_request'),
  '42501 permission denied for table service_request', 'the owner reads the shown coverage through the RPC only');
reset role;
select pg_temp.as_user('a0000000-0000-4000-8000-000000000003');
set local role authenticated;
select is((select count(*)::int from public.owner_service_coverage(pg_temp.id('r1'))), 0,
  'owner_service_coverage: nothing for a user without the parcel');
reset role;

select * from finish();
rollback;
