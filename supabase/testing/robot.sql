-- Robot bridge simulation fixture: one deterministic parcel ("Robot sim") of the
-- seed org with an approved 20 x 15 m boundary, six placed trees, a no_go
-- square and an entry point, plus a scheduled weed_mowing request with its
-- mowing session. ops_dispatch_robot_mission(request, seed robot) works on it
-- as is. Used by the web integration tests, the maraba simulator run
-- (`pnpm db:robot-sim`) and to generate docs/robot-protocol/v1/vectors/valid/order.json.
--
-- Not a migration (see supabase/testing/README.md); callable by service_role
-- and postgres only.

-- Local metres east/north of the origin (lat 37.06, lon 37.38) as a WGS84 point
-- (equirectangular: 111320 m per degree of latitude, longitude scaled by the
-- cosine of the origin latitude), so the 20 x 15 m boundary is an exact
-- axis-aligned rectangle in lon/lat.
create or replace function testing._robot_sim_point(p_x double precision, p_y double precision)
returns extensions.geometry
language sql
immutable
set search_path = ''
as $$
  select extensions.st_setsrid(extensions.st_makepoint(
    37.38 + p_x / (111320.0 * cos(radians(37.06))), 37.06 + p_y / 111320.0), 4326)
$$;

create or replace function testing._robot_sim_box(
  p_x0 double precision, p_y0 double precision, p_x1 double precision, p_y1 double precision)
returns extensions.geometry
language sql
immutable
set search_path = ''
as $$
  select extensions.st_setsrid(extensions.st_makepolygon(extensions.st_makeline(array[
    testing._robot_sim_point(p_x0, p_y0), testing._robot_sim_point(p_x1, p_y0),
    testing._robot_sim_point(p_x1, p_y1), testing._robot_sim_point(p_x0, p_y1),
    testing._robot_sim_point(p_x0, p_y0)])), 4326)
$$;

create or replace function testing.purge_robot_sim()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_parcel constant uuid := 'c0000000-0000-4000-8000-0000000000f1';
  v_missions uuid[];
begin
  set local session_replication_role = replica;
  v_missions := array(select id from public.robot_mission where parcel_id = v_parcel);
  delete from public.robot_state where mission_id = any(v_missions);
  -- Robot camera: photos taken on these missions (their objects stay; content-addressed).
  delete from public.robot_snapshot where mission_id = any(v_missions);
  delete from public.robot_track_chunk where mission_id = any(v_missions);
  delete from public.robot_mission_coverage where mission_id = any(v_missions);
  delete from public.robot_mission_command where mission_id = any(v_missions);
  delete from public.robot_mission_event where mission_id = any(v_missions);
  delete from public.robot_mission where id = any(v_missions);
  perform testing.purge_parcels(array[v_parcel]);
end;
$$;

create or replace function testing.seed_robot_sim()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org constant uuid := 'b0000000-0000-4000-8000-000000000001';
  v_owner constant uuid := 'a0000000-0000-4000-8000-000000000001';
  v_parcel constant uuid := 'c0000000-0000-4000-8000-0000000000f1';
  v_session constant uuid := 'c0000000-0000-4000-8000-0000000000f4';
  v_request constant uuid := 'c0000000-0000-4000-8000-0000000000f3';
  v_robot constant uuid := '92000000-0000-4000-8000-000000000001';
  v_entry extensions.geometry;
  s record;
begin
  perform testing.purge_robot_sim();

  insert into public.parcel (id, org_id, name) values (v_parcel, v_org, 'Robot sim');
  insert into public.parcel_access (org_id, parcel_id, user_id, role) values (v_org, v_parcel, v_owner, 'owner');
  insert into public.boundary (id, org_id, parcel_id, version, geom, source, owner_approved_at, owner_approved_by)
  values ('c0000000-0000-4000-8000-0000000000f2', v_org, v_parcel, 1,
    testing._robot_sim_box(0, 0, 20, 15), 'field_survey', now(), v_owner);

  for s in
    select * from (values
      (1, 1, 4.0, 4.0), (1, 2, 10.0, 4.0), (1, 3, 16.0, 4.0),
      (2, 1, 4.0, 11.0), (2, 2, 10.0, 11.0), (2, 3, 16.0, 11.0)) v(row_no, position_no, x, y)
  loop
    insert into public.slot (id, org_id, parcel_id, row_no, position_no, position, position_uncertainty_m)
    values (('c0000000-0000-4000-8000-00000000010' || s.row_no * 3 + s.position_no - 3)::uuid,
      v_org, v_parcel, s.row_no, s.position_no, testing._robot_sim_point(s.x, s.y), 0.05);
    insert into public.tree (org_id, parcel_id, slot_id, status)
    values (v_org, v_parcel, ('c0000000-0000-4000-8000-00000000010' || s.row_no * 3 + s.position_no - 3)::uuid, 'active');
  end loop;

  insert into public.zone (id, org_id, parcel_id, kind, name, geom) values
    ('c0000000-0000-4000-8000-0000000000e1', v_org, v_parcel, 'no_go', 'Z-nogo',
     testing._robot_sim_box(13, 6.5, 15, 8.5)),
    ('c0000000-0000-4000-8000-0000000000e2', v_org, v_parcel, 'entry_point', 'Z-entry',
     testing._robot_sim_point(1, 1));
  insert into public.session (id, org_id, parcel_id, kind, performer, status, planned_date)
  values (v_session, v_org, v_parcel, 'mowing', 'robot', 'planned', private.istanbul_today() + 1);
  insert into public.service_request (id, org_id, parcel_id, service_type_id, robot_model_id, number, status,
    season_year, terms_version, area_m2, area_source, scheduled_date, quote_total_kurus, session_id)
  values (v_request, v_org, v_parcel, '91500000-0000-4000-8000-000000000001',
    '91600000-0000-4000-8000-000000000001', 'H-2026-900001', 'scheduled', 2026, 'test', 300, 'boundary',
    private.istanbul_today() + 1, 100000, v_session);

  select geom into v_entry from public.zone where id = 'c0000000-0000-4000-8000-0000000000e2';
  return jsonb_build_object('parcel_id', v_parcel, 'request_id', v_request, 'session_id', v_session,
    'robot_id', v_robot,
    'datum', jsonb_build_object('lat', extensions.st_y(v_entry), 'lon', extensions.st_x(v_entry)));
end;
$$;

-- The server's own broadcast on robot:<id> (private.robot_broadcast:
-- realtime.send as the owner), for a test that replays a message only the
-- server may send, such as an instant_action.
create or replace function testing.robot_broadcast(p_robot_id uuid, p_event text, p_payload jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  select private.robot_broadcast(p_robot_id, p_event, p_payload);
$$;

-- Ages a robot's last state by p_seconds (received_at, the server's clock),
-- so a test sees a robot that has gone silent without waiting a minute.
create or replace function testing.age_robot_state(p_robot_id uuid, p_seconds integer)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.robot_state
  set received_at = received_at - make_interval(secs => p_seconds)
  where robot_id = p_robot_id;
$$;

-- Robot camera: moves a robot's photo requests back in time (the 10 s
-- too_soon window, the 60 s expiry) for the web integration tests.
create or replace function testing.age_robot_camera_requests(p_robot_id uuid, p_seconds integer)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.robot_camera_request
  set requested_at = requested_at - make_interval(secs => p_seconds),
      answered_at = case when answered_at is null then null
                         else greatest(answered_at - make_interval(secs => p_seconds),
                                       requested_at - make_interval(secs => p_seconds)) end
  where robot_id = p_robot_id;
$$;

revoke all on function testing._robot_sim_point(double precision, double precision) from public;
revoke all on function testing._robot_sim_box(double precision, double precision, double precision, double precision) from public;
revoke all on function testing.purge_robot_sim() from public;
revoke all on function testing.seed_robot_sim() from public;
grant execute on function testing.seed_robot_sim() to service_role;
grant execute on function testing.purge_robot_sim() to service_role;
revoke all on function testing.robot_broadcast(uuid, text, jsonb) from public;
grant execute on function testing.robot_broadcast(uuid, text, jsonb) to service_role;
revoke all on function testing.age_robot_state(uuid, integer) from public;
grant execute on function testing.age_robot_state(uuid, integer) to service_role;
revoke all on function testing.age_robot_camera_requests(uuid, integer) from public;
grant execute on function testing.age_robot_camera_requests(uuid, integer) to service_role;
