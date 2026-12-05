-- The fleet sim's station network org ("Filo sim ağ", apps/web/scripts/
-- fleet-sim/network.sql, `fleet-sim load --network`): removing it for the
-- integration test (apps/web/tests/integration/fleet-sim-network.test.ts) and
-- the plan screen's browser test, so each starts from an empty org. Its rows,
-- its Auth users (fsnet-…@….orchados.invalid) and the synthetic forecasts of
-- its cell (37.3, 37.6).
--
-- Not a migration (supabase/testing/README.md); service_role and postgres.

create or replace function testing.purge_fleet_sim_network()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org constant uuid := 'f6000000-0000-4000-8000-000000000001';
  v_missions uuid[];
  v_users uuid[];
begin
  v_users := array(select u.id from auth.users u
                   where u.email like 'fsnet-%@fleet-sim.orchados.invalid'
                      or u.email like 'fsnet-robot-%@robots.orchados.invalid');
  set local session_replication_role = replica;
  v_missions := array(select id from public.robot_mission where org_id = v_org);
  delete from public.robot_state where mission_id = any(v_missions) or org_id = v_org;
  delete from public.robot_track_chunk where mission_id = any(v_missions);
  delete from public.robot_mission_coverage where mission_id = any(v_missions);
  set local session_replication_role = origin;
  perform testing.purge_org(v_org);
  set local session_replication_role = replica;
  delete from auth.identities where user_id = any(v_users);
  delete from auth.sessions where user_id = any(v_users);
  delete from auth.refresh_tokens where user_id::uuid = any(v_users);
  delete from auth.users where id = any(v_users);
  delete from private.weather_forecast where source = 'synthetic' and grid_lat = 37.3 and grid_lon = 37.6;
  delete from private.weather_forecast_fetch where source = 'synthetic' and grid_lat = 37.3 and grid_lon = 37.6;
  set local session_replication_role = origin;
end;
$$;

revoke all on function testing.purge_fleet_sim_network() from public;
grant execute on function testing.purge_fleet_sim_network() to service_role;
