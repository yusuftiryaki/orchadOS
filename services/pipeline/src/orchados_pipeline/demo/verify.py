# ruff: noqa: E501 - SQL text reads better unwrapped
"""Checks of a loaded demo dataset (docs/demo-turu.md §10.2, step 6).

Part one runs under the owner persona's claims with `set local role
authenticated`, i.e. through row level security, and counts what the owner
portal needs, the LiDAR crown values the tree card and the tour draw (version 4),
the world clouds of the tour's 3D world (version 5) and their tree clouds
(version 14), parcel A's winter scans with
their world clouds and LiDAR skeleton and pruning values (version 6),
the service card (unpriced, buyable) and the done mowing job with its proof
photos and the own-work note included, and every published visit's weather box
(version 7: synthetic source, full coverage, the frost, chill and heat the demo
story needs). Part two runs as postgres: the weather days and normals of the
demo parcels' synthetic cell, media
objects, persona lockdown, a billing setting that only switches the service layer
on, the catalogue row and its seasons, the robot model that can do it, no
service price, the job's rows (done by the robot MARABA-I), the parcels' species,
no notification. One read-only transaction, rolled back.
"""

from __future__ import annotations

import json

from . import ids
from . import weather as demo_weather
from .dataset import (
    CATALOG,
    DEMO_SPECIES,
    FEATURED,
    LIDAR_VERSION,
    ROBOT_JOBS,
    ROBOT_MODEL_CODE,
    ROBOT_MODEL_ID,
    SERVICE_JOBS,
    SERVICE_SEASON,
    SERVICE_TERMS_VERSION,
    SERVICE_TYPE,
    TREE_CLOUDS_VERSION,
    WEED_HEIGHTS,
    Dataset,
)
from .lidar import CODES as LIDAR_CODES
from .lidar import METHOD as LIDAR_METHOD
from .lidar import present_trees
from .sqlgen import TOKEN_COLUMNS, lit
from .winter import WINTER_BEFORE, WINTER_VISITS
from .world import WORLD_VISITS

# LiDAR codes of the winter scans (sqlgen.WINTER_LIDAR): the skeleton's on both, the
# pruning stage's on the scan after the pruning.
WINTER_SKELETON_CODES = ("scaffold_branch_count", "wood_volume", "fractal_dimension")
WINTER_PRUNING_CODES = (
    "pruning_cut_count",
    "pruning_status",
    "pruned_wood_volume",
    "pruned_wood_fraction",
)

# Card states of public.service_offers without an open request. Which one the
# portal shows depends on the day: the visits are fixed in the past, so out of
# season it is pre_request, in season available (the July 2026 observation is
# older than observation_max_age_days); never claimed to be "recommended". Either
# way the card leads to the request form: no request is open on either parcel.
OFFER_STATES = ("recommended", "available", "pre_request")
# The own-work note (apps/web/src/lib/services/independence.ts): orchadOS mowing
# in the 365 days up to the visit.
OWN_WORK_WINDOW_DAYS = 365

A, B = ids.PARCEL_A, ids.PARCEL_B
ORG = ids.ORG_ID


def verify_sql(ds: Dataset) -> str:
    featured = ds.tree(*FEATURED).id
    claims = json.dumps({"sub": ids.OWNER, "role": "authenticated"})
    personas = ", ".join(lit(p[0]) for p in ids.PERSONAS)
    tokens = " or ".join(f"{c} is null" for c in TOKEN_COLUMNS)
    robot_requests = ", ".join(lit(j.request_id) for j in ROBOT_JOBS)
    catalog_codes = ", ".join(lit(c.code) for c in CATALOG)
    owner = f"""
select json_build_object(
  'published_scans_a', (select count(*) from public.session where parcel_id = {lit(A)} and kind = 'periodic_scan' and status = 'published'),
  'published_scans_b', (select count(*) from public.session where parcel_id = {lit(B)} and kind = 'periodic_scan' and status = 'published'),
  -- T23 (H05): the owner reads panoramas and close-ups only through the
  -- portal readers, which carry no capture time.
  'full_panoramas_a26', (select count(*) from public.portal_panorama_frames(array[{lit(ids.A_SCAN_2026)}]::uuid[]) where full_asset_id is not null),
  'paired_panoramas_a26', (
    select count(*) from public.portal_panorama_frames(array[{lit(ids.A_SCAN_2026)}]::uuid[])
    where full_asset_id is not null and preview_asset_id is not null),
  'previews_a25', (select count(*) from public.portal_panorama_frames(array[{lit(ids.A_SCAN_2025)}]::uuid[]) where preview_asset_id is not null),
  'trees_without_crop', (
    select count(*) from public.session s
    join public.tree t on t.parcel_id = s.parcel_id and t.status = 'active'
    where s.org_id = {lit(ORG)} and s.kind = 'periodic_scan' and s.status = 'published'
      and not exists (select 1 from public.asset a where a.session_id = s.id and a.tree_id = t.id and a.kind = 'tree_crop')),
  'featured_closeups', (select count(*) from public.portal_closeups(array(select id from public.session), {lit(featured)})),
  'findings_a26', (select count(*) from public.finding where session_id = {lit(ids.A_SCAN_2026)}),
  'answered_questions', (
    select count(*) from public.question q where q.parcel_id = {lit(A)}
      and exists (select 1 from public.question_reply r where r.question_id = q.id and r.author_role = 'expert')),
  'approved_inventories', (
    select count(*) from public.session s where s.org_id = {lit(ORG)} and s.kind = 'inventory' and s.status = 'published'
      and exists (select 1 from public.portal_panorama_frames(array[s.id]))
      and exists (select 1 from public.coverage_report c where c.session_id = s.id and c.passed)),
  'approved_boundaries', (
    select count(distinct parcel_id) from public.boundary where parcel_id in ({lit(A)}, {lit(B)}) and owner_approved_at is not null),
  'males_a', (select count(*) from public.tree where parcel_id = {lit(A)} and status = 'active' and sex = 'male'),
  'females_a', (select count(*) from public.tree where parcel_id = {lit(A)} and status = 'active' and sex = 'female'),
  'ungrafted_a', (select count(*) from public.tree where parcel_id = {lit(A)} and status = 'active' and graft = 'ungrafted'),
  'codes_a26', (
    select coalesce(json_object_agg(code, n), '{{}}') from (
      select d.code, count(distinct m.tree_id) as n from public.measurement m
      join public.metric_definition d on d.id = m.metric_definition_id
      where m.session_id = {lit(ids.A_SCAN_2026)} and m.tree_id is not null
      group by d.code) x),
  'viewers_a', (select count(*) from public.parcel_access where parcel_id = {lit(A)} and role = 'viewer'),
  -- Version 5 (İP17 3D world): the world clouds of A's scans, as the owner reads them.
  'world_clouds_a', (
    select count(*) from public.asset a where a.parcel_id = {lit(A)} and a.kind = 'world_cloud'
      and a.session_id in ({", ".join(lit(ds.visit(k).id) for k in WORLD_VISITS)})
      and a.mime_type = 'application/vnd.orchados.world-cloud'),
  -- Version 14 (single-tree 3D): the tree clouds of A's visits with a world cloud, as
  -- the owner reads them.
  'tree_clouds_a', (
    select coalesce(json_agg(json_build_object('session_id', a.session_id, 'sha256', a.content_hash,
      'tree_count', (a.pose ->> 'tree_count')::int, 'bytes', a.byte_size) order by a.session_id), '[]')
    from public.asset a where a.parcel_id = {lit(A)} and a.kind = 'tree_clouds'
      and a.mime_type = 'application/vnd.orchados.tree-clouds'
      and a.session_id in ({", ".join(lit(ds.visit(k).id) for k in (*WORLD_VISITS, *WINTER_VISITS))})),
  -- Version 6: parcel A's winter scans, their assessments, expert and LiDAR values
  -- and world clouds, as the owner reads them.
  'winter_visits', (
    select coalesce(json_object_agg(id, json_build_object('status', status, 'day', planned_date,
      'kind', kind)), '{{}}')
    from public.session where id in ({", ".join(lit(ds.visit(k).id) for k in WINTER_VISITS)})),
  'winter_assessments', (
    select coalesce(json_object_agg(session_id, n), '{{}}') from (
      select session_id, count(distinct tree_id) as n from public.assessment
      where session_id in ({", ".join(lit(ds.visit(k).id) for k in WINTER_VISITS)})
      group by session_id) x),
  'winter_values', (
    select coalesce(json_object_agg(session_id || ':' || source || ':' || code, n), '{{}}') from (
      select m.session_id, m.source, d.code, count(distinct m.tree_id) as n from public.measurement m
      join public.metric_definition d on d.id = m.metric_definition_id
      where m.session_id in ({", ".join(lit(ds.visit(k).id) for k in WINTER_VISITS)})
        and m.tree_id is not null
      group by m.session_id, m.source, d.code) x),
  'winter_cut_trees', (
    select count(*) from public.measurement m
    join public.metric_definition d on d.id = m.metric_definition_id and d.code = 'pruning_cut_count'
    where m.session_id = {lit(ds.visit(WINTER_VISITS[-1]).id)} and m.source = 'algorithm'
      and m.value_numeric > 0),
  'winter_worlds', (
    select coalesce(json_agg(json_build_object('session_id', a.session_id, 'sha256', a.content_hash,
      'point_count', (a.pose ->> 'point_count')::int, 'bytes', a.byte_size) order by a.session_id), '[]')
    from public.asset a where a.parcel_id = {lit(A)} and a.kind = 'world_cloud'
      and a.mime_type = 'application/vnd.orchados.world-cloud'
      and a.session_id in ({", ".join(lit(ds.visit(k).id) for k in WINTER_VISITS)})),
  -- Version 4: LiDAR crown values per scan and metric (trees with a value), as
  -- the tree card and the tour read them, and the featured tree's in A 2026.
  'lidar', (
    select coalesce(json_object_agg(session_id || ':' || code, n), '{{}}') from (
      select m.session_id, d.code, count(distinct m.tree_id) as n from public.measurement m
      join public.metric_definition d on d.id = m.metric_definition_id
      join public.session s on s.id = m.session_id and s.org_id = {lit(ORG)} and s.kind = 'periodic_scan'
      where m.source = 'algorithm' and m.method = {lit(LIDAR_METHOD)} and m.tree_id is not null
        and m.value_numeric is not null and d.code in ({", ".join(lit(c) for c in LIDAR_CODES)})
      group by m.session_id, d.code) x),
  'lidar_featured', (
    select coalesce(json_agg(distinct d.code), '[]') from public.measurement m
    join public.metric_definition d on d.id = m.metric_definition_id
    where m.session_id = {lit(ids.A_SCAN_2026)} and m.tree_id = {lit(featured)}
      and m.method = {lit(LIDAR_METHOD)}),
  -- IP15 service layer: the card and the done job, as the owner reads them.
  'service_offers', (
    select coalesce(json_agg(json_build_object('parcel_id', o.parcel_id, 'code', o.service_code,
      'state', o.state, 'weed_height', o.weed_height, 'species', o.species,
      'priced', o.price_per_donum_kurus is not null or o.estimate_total_kurus is not null,
      'open', o.open_request_id is not null, 'robot', o.robot_model_code)), '[]')
    from public.service_offers() o),
  'weed_a', (
    select m.value_category from public.measurement m
    join public.metric_definition d on d.id = m.metric_definition_id and d.code = 'weed_height'
    join public.session s on s.id = m.session_id and s.status = 'published'
    where m.parcel_id = {lit(A)} and m.tree_id is null and m.slot_id is null and m.zone_id is null
    order by m.measured_at desc limit 1),
  'done_requests_b', (
    select count(*) from public.service_request r where r.parcel_id = {lit(B)} and r.status = 'done'
      and r.payment_received_on is not null and r.terms_version = {lit(SERVICE_TERMS_VERSION)}
      and r.quote_total_kurus > 0 and r.payment_amount_kurus = r.quote_total_kurus),
  'tour_request', (
    select count(*) from public.service_request r where r.id = {lit(SERVICE_JOBS[0].request_id)}
      and r.parcel_id = {lit(B)} and r.status = 'done'),
  -- The own-work note of B's care row: an orchadOS mowing job the owner reads, in
  -- the window before B's latest published visit.
  'own_work_b', (
    select count(*) from public.operation op
    join lateral (
      select s.started_at from public.session s where s.parcel_id = {lit(B)} and s.status = 'published'
      order by s.started_at desc limit 1) v on true
    where op.parcel_id = {lit(B)} and op.kind = 'mowing' and op.details ->> 'by' = 'orchados'
      and op.started_at <= v.started_at
      and op.started_at > v.started_at - interval '{OWN_WORK_WINDOW_DAYS} days'),
  'request_history_b', (
    select coalesce(json_agg(e.to_status order by e.created_at), '[]') from public.service_request_event e
    join public.service_request r on r.id = e.request_id
    where r.id = {lit(SERVICE_JOBS[0].request_id)} and r.status = 'done'),
  'proof_photos_b', (
    select coalesce(json_object_agg(phase, n), '{{}}') from (
      select p.phase, count(*) as n from public.service_request_photo p
      join public.service_request r on r.id = p.request_id and r.status = 'done'
      join public.asset a on a.id = p.asset_id and a.kind = 'photo'
      where r.parcel_id = {lit(B)} group by p.phase) x),
  'proof_objects_b', (
    select count(*) from public.service_request_photo p
    join public.asset a on a.id = p.asset_id
    join storage.objects o on o.bucket_id = 'media'
      and o.name = 'org/' || a.org_id || '/parcel/' || a.parcel_id || '/' || a.content_hash
    where p.parcel_id = {lit(B)}),
  'proof_links_b', (select count(*) from public.service_request_photo where parcel_id = {lit(B)}),
  -- Version 7: each published visit's weather box as the owner reads it.
  'weather_cards', {weather_cards_sql(ds)},
  -- Version 9: the weed layer as the owner reads it.
  'weed_layers', json_build_object(
    'A', public.parcel_weed_layer({lit(A)}), 'B', public.parcel_weed_layer({lit(B)})),
  -- Version 13: the other services' done jobs as the owner reads them.
  'robot_jobs', (
    select coalesce(json_object_agg(r.id, json_build_object(
      'status', r.status, 'parcel_id', r.parcel_id, 'code', t.code,
      'paid', r.payment_received_on is not null and r.quote_total_kurus > 0
        and r.payment_amount_kurus = r.quote_total_kurus,
      'record', public.service_job_record(r.id),
      'prescription', (select x.status from public.prescription x where x.id = r.prescription_id),
      'photos', (select coalesce(json_object_agg(p.phase, p.n), '{{}}') from (
        select p.phase, count(*) as n from public.service_request_photo p
        join public.asset a on a.id = p.asset_id and a.kind = 'photo'
        join storage.objects o on o.bucket_id = 'media'
          and o.name = 'org/' || a.org_id || '/parcel/' || a.parcel_id || '/' || a.content_hash
        where p.request_id = r.id group by p.phase) p))), '{{}}')
    from public.service_request r join public.service_type t on t.id = r.service_type_id
    where r.id in ({robot_requests}))
)::text;"""
    admin = f"""
select json_build_object(
  'missing_media', (
    select count(*) from (
      select org_id, parcel_id, content_hash, uri from public.asset where org_id = {lit(ORG)}
      union all
      select org_id, parcel_id, content_hash, uri from public.capture where org_id = {lit(ORG)}
    ) r
    where r.uri like 'storage://media/%'
      and not exists (select 1 from storage.objects o where o.bucket_id = 'media'
                      and o.name = 'org/' || r.org_id || '/parcel/' || r.parcel_id || '/' || r.content_hash)),
  -- Evidence may be a panorama, which the owner does not read (T23): counted here.
  'findings_without_evidence', (
    select count(*) from public.finding f where f.org_id = {lit(ORG)}
      and not exists (select 1 from public.finding_evidence e where e.finding_id = f.id)),
  'mirror', (select count(*) > 0 from storage.buckets where id = 'demo-media'),
  'missing_mirror', (
    select case when not exists (select 1 from storage.buckets where id = 'demo-media') then 0 else (
      select count(*) from (
        select org_id, parcel_id, content_hash, uri from public.asset where org_id = {lit(ORG)}
        union all
        select org_id, parcel_id, content_hash, uri from public.capture where org_id = {lit(ORG)}
      ) r
      where r.uri like 'storage://media/%'
        and not exists (select 1 from storage.objects o where o.bucket_id = 'demo-media'
                        and o.name = 'org/' || r.org_id || '/parcel/' || r.parcel_id || '/' || r.content_hash))
    end),
  'personas', (select count(*) from auth.users where id in ({personas})),
  'personas_open', (
    select count(*) from auth.users where id in ({personas})
      and (coalesce(encrypted_password, '') <> '' or banned_until is null or banned_until <= now() or {tokens})),
  'personas_demo_flag', (select count(*) from auth.users where id in ({personas}) and raw_app_meta_data ? 'demo'),
  'billing_settings', (select count(*) from public.org_billing_setting where org_id = {lit(ORG)}),
  'billing_setting', (
    select row_to_json(x) from (select services_enabled, accepts_signups, allow_fake_payments
      from public.org_billing_setting where org_id = {lit(ORG)}) x),
  'service_type', (
    select row_to_json(x) from (
      select {", ".join(SERVICE_TYPE)}, active from public.service_type
      where org_id = {lit(ORG)} and code = {lit(SERVICE_TYPE["code"])}) x),
  -- The season per fruit species: one row for every species, all the same window.
  'seasons', (
    select count(*) from public.service_type_season s
    join public.service_type t on t.id = s.service_type_id and t.code = {lit(SERVICE_TYPE["code"])}
    where s.org_id = {lit(ORG)}
      and (s.season_start_month, s.season_start_day, s.season_end_month, s.season_end_day)
        = ({", ".join(str(x) for x in SERVICE_SEASON)})),
  'species', (select count(*) from public.fruit_species),
  -- No service price: the demo org has no price list rows for its services.
  'service_prices', (select count(*) from public.price_list_service_item where org_id = {lit(ORG)}),
  'parcel_species', (
    select coalesce(json_agg(species order by id), '[]') from public.parcel where org_id = {lit(ORG)}),
  -- Unpriced requests: no frozen estimate (all eight columns null), the amount ops
  -- entered, the boundary's area.
  'bad_quotes', (
    select count(*) from public.service_request r
    where r.org_id = {lit(ORG)} and (
      num_nulls(r.price_list_id, r.price_list_version, r.price_per_donum_kurus, r.minimum_fee_kurus,
        r.vat_rate_bp, r.estimate_subtotal_kurus, r.estimate_vat_kurus, r.estimate_total_kurus) <> 8
      or r.area_m2 is distinct from (select a.area_m2 from private.parcel_service_area(r.parcel_id) a)
      or (r.status in ('scheduled', 'done') and coalesce(r.quote_total_kurus, 0) <= 0))),
  -- The robot models that can do the demo org's mowing (version 3).
  'service_robot_models', (
    select coalesce(json_agg(m.code order by sm.sort_order, m.code), '[]')
    from public.service_type_robot_model sm
    join public.robot_model m on m.id = sm.robot_model_id and m.active
    join public.service_type t on t.id = sm.service_type_id and t.code = {lit(SERVICE_TYPE["code"])}
    where sm.org_id = {lit(ORG)}),
  -- Done jobs written as ops_complete_service_request leaves them: the robot did
  -- the job with the model the owner chose (version 3; internal truth).
  'done_jobs', (
    select count(*) from public.service_request r
    join public.operation op on op.id = r.operation_id and op.session_id = r.session_id
      and op.kind = 'mowing' and op.performer = 'robot' and op.details ->> 'service_request_id' = r.id::text
      and op.details ->> 'by' = 'orchados' and op.details ->> 'robot_model' = {lit(ROBOT_MODEL_CODE)}
    join public.session s on s.id = r.session_id and s.kind = 'mowing' and s.status = 'captured'
      and s.performer = 'robot'
    where r.org_id = {lit(ORG)} and r.status = 'done' and r.robot_model_id = {lit(ROBOT_MODEL_ID)}
      and exists (select 1 from public.service_request_photo p where p.request_id = r.id and p.phase = 'before')
      and exists (select 1 from public.service_request_photo p where p.request_id = r.id and p.phase = 'after')),
  'published_job_sessions', (
    select count(*) from public.session where org_id = {lit(ORG)}
      and kind in ('mowing', 'spraying', 'tillage', 'manual_entry') and status = 'published'),
  'robot_notes', (select count(*) from public.parcel_robot_note where org_id = {lit(ORG)}),
  'notifications', (select count(*) from public.notification where org_id = {lit(ORG)}),
  -- Version 13: the other services' catalogue rows, seasons, robot unit and jobs.
  'catalog', (
    select coalesce(json_object_agg(t.code, json_build_object(
      'work_mode', t.work_mode, 'operation_kind', t.operation_kind, 'active', t.active,
      'season', json_build_array(t.season_start_month, t.season_start_day, t.season_end_month,
        t.season_end_day),
      'species_seasons', (select count(*) from public.service_type_season x
        where x.service_type_id = t.id
          and (x.season_start_month, x.season_start_day, x.season_end_month, x.season_end_day)
            = (t.season_start_month, t.season_start_day, t.season_end_month, t.season_end_day)),
      'models', (select count(*) from public.service_type_robot_model sm where sm.service_type_id = t.id))),
      '{{}}')
    from public.service_type t where t.org_id = {lit(ORG)} and t.code in ({catalog_codes})),
  'robot_personas', (
    select count(*) from auth.users u join public.robot rb on rb.auth_user_id = u.id
    where rb.org_id = {lit(ORG)} and u.id = {lit(ids.ROBOT)} and u.raw_app_meta_data ->> 'robot' = 'true'
      and not exists (select 1 from public.membership m where m.user_id = u.id)),
  'robot_job_rows', (
    select coalesce(json_object_agg(r.id, json_build_object(
      'missions', (select count(*) from public.robot_mission m where m.service_request_id = r.id
        and m.status = 'done' and m.robot_id in (select id from public.robot where org_id = {lit(ORG)})),
      'mission_type', (select m.mission ->> 'type' from public.robot_mission m where m.service_request_id = r.id),
      'operation', (select op.kind::text from public.operation op
        where op.id = r.operation_id and op.performer = 'robot' and op.details ->> 'by' = 'orchados'
          and op.details ->> 'service_request_id' = r.id::text),
      'session', (select s.kind::text || ':' || s.status::text || ':' || s.performer::text
        from public.session s where s.id = r.session_id),
      'params_ok', private.service_params_check(t.param_schema, r.params) = r.params
        and r.param_schema_version = (t.param_schema ->> 'version')::integer,
      'price_unit', r.price_unit, 'robot_model', r.robot_model_id,
      'rental', r.rental_start is not null,
      'events', (select coalesce(json_agg(e.to_status order by e.created_at), '[]')
        from public.service_request_event e where e.request_id = r.id))), '{{}}')
    from public.service_request r join public.service_type t on t.id = r.service_type_id
    where r.id in ({robot_requests})),
  -- The spraying chain: prescription approved, its documents stored, the product
  -- prepared into the tanks and the rest returned (nothing left), the tanks used, one
  -- application record from the done mission.
  'spray_chain', (
    select json_build_object(
      'applications', (select count(*) from public.spray_application a
        join public.robot_mission m on m.id = a.mission_id and m.status = 'done'
        where a.org_id = {lit(ORG)} and a.prescription_id = x.id),
      'documents', (select count(*) from storage.objects o where o.bucket_id = 'service-documents'
        and o.name in (x.document_path, (select k.label_path from public.chemical_stock k
                                          where k.prescription_id = x.id))),
      'tanks', (select count(*) from public.spray_preparation p
        where p.prescription_id = x.id and p.status = 'used'),
      'tanks_planned', (select max(m.mission -> 'params' -> 'spray' ->> 'tanks')::integer
        from public.robot_mission m where m.service_request_id = x.service_request_id),
      'balance', (select coalesce(sum(private.chemical_balance(k.id)), -1)
        from public.chemical_stock k where k.prescription_id = x.id))
    from public.prescription x where x.org_id = {lit(ORG)} and x.status = 'approved'
    order by x.submitted_at limit 1),
  'registry', (select to_regclass('private.demo_org') is not null),
  -- Version 10 (İP22): the worker's pruning advice of A's winter scan before the pruning.
  'pruning_advices', (
    select count(*) from public.asset a where a.org_id = {lit(ORG)} and a.kind = 'pruning_advice'),
  'pruning_advices_before', (
    select count(*) from public.asset a where a.org_id = {lit(ORG)} and a.kind = 'pruning_advice'
      and a.session_id = {lit(ds.visit(WINTER_BEFORE).id)} and a.mime_type = 'application/json'
      and a.uri like 'storage://media/%'),
  -- Version 7: the synthetic weather of the demo parcels' cell.
  'weather', {weather_admin_sql()}
)::text;"""
    return (
        "begin;\n"
        f"do $$ begin perform set_config('request.jwt.claims', {lit(claims)}, true); end $$;\n"
        "set local role authenticated;\n"
        f"{owner}\n"
        "reset role;\n"
        f"{admin}\n"
        "rollback;\n"
    )


def problems(owner: dict, admin: dict, ds: Dataset) -> list[str]:
    """What is wrong, in words; empty when the dataset is complete."""
    out = []

    def need(ok: bool, what: str) -> None:
        if not ok:
            out.append(what)

    scans_a = sum(1 for v in ds.scans() if v.parcel.id == A)
    need(
        owner["published_scans_a"] == scans_a,
        f"parcel A: {owner['published_scans_a']} published scans, expected {scans_a}",
    )
    need(
        owner["published_scans_b"] == 1,
        f"parcel B: {owner['published_scans_b']} published scans, expected 1",
    )
    need(owner["full_panoramas_a26"] > 0, "A 2026: no full panoramas")
    need(
        owner["paired_panoramas_a26"] == owner["full_panoramas_a26"],
        "A 2026: full panoramas without a preview",
    )
    need(owner["previews_a25"] > 0, "A 2025: no previews")
    need(
        owner["trees_without_crop"] == 0,
        f"{owner['trees_without_crop']} active trees without a crop in a scan",
    )
    need(owner["featured_closeups"] >= 2, "featured tree: fewer than 2 close-ups")
    need(owner["findings_a26"] >= 10, f"A 2026: {owner['findings_a26']} findings")
    need(admin["findings_without_evidence"] == 0, "findings without evidence")
    need(
        owner["answered_questions"] >= 2,
        f"{owner['answered_questions']} answered questions, expected 2",
    )
    need(
        owner["approved_inventories"] == 2,
        "approved inventories with panoramas and a passing coverage report",
    )
    need(owner["approved_boundaries"] == 2, "approved boundaries")
    need(
        owner["males_a"] > 0 and owner["females_a"] > 0 and owner["ungrafted_a"] > 0,
        "parcel A structure",
    )
    need(owner["viewers_a"] >= 1, "parcel A has no viewer")
    need(
        owner["world_clouds_a"] == len(WORLD_VISITS),
        f"parcel A: {owner['world_clouds_a']} world clouds the owner reads, expected "
        f"{len(WORLD_VISITS)} ({', '.join(WORLD_VISITS)})",
    )
    clouds = {c["session_id"]: c for c in owner["tree_clouds_a"]}
    for key in (*WORLD_VISITS, *WINTER_VISITS):
        c = clouds.get(ds.visit(key).id)
        need(
            c is not None and c["tree_count"] > 0 and c["bytes"] > 0,
            f"{key}: no tree clouds the owner reads (dataset version {TREE_CLOUDS_VERSION})",
        )
    need(
        len(owner["tree_clouds_a"]) == len(clouds),
        f"parcel A: {len(owner['tree_clouds_a'])} tree clouds rows for {len(clouds)} visits",
    )
    codes = owner["codes_a26"]
    for code in (
        "basal_sprout_level",
        "pest_sign_severity",
        "pest_sign_type",
        "fruit_load_scale",
        "dead_branch_scale",
    ):
        need(codes.get(code, 0) > 0, f"A 2026: no {code} values")
    # Version 4: every tree present in a scan has a height, and nearly all a crown
    # (the crown stage gives a bare dead tree its height only); the featured tree
    # the full drawing.
    lidar = owner["lidar"]
    for v in ds.summer_scans():
        present = len(present_trees(ds, v))
        n = {c: lidar.get(f"{v.id}:{c}", 0) for c in LIDAR_CODES}
        need(
            n["tree_height"] == present,
            f"{v.key}: {n['tree_height']} trees with a LiDAR tree_height, expected {present} "
            f"(dataset version {LIDAR_VERSION})",
        )
        need(
            n["crown_diameter"] == n["crown_volume"] == n["crown_base_height"]
            and n["crown_diameter"] >= 0.9 * present,
            f"{v.key}: LiDAR crown values {n} for {present} trees",
        )
    need(
        {"tree_height", "crown_diameter", "crown_base_height"} <= set(owner["lidar_featured"]),
        f"featured tree: LiDAR values {owner['lidar_featured']} in A 2026, the crown "
        "drawing needs height, diameter and base",
    )
    out.extend(winter_problems(owner, ds))
    out.extend(weather_problems(owner, admin, ds))
    out.extend(weed_problems(owner))
    need(
        admin["missing_media"] == 0,
        f"{admin['missing_media']} storage:// uris without an object in media",
    )
    need(
        admin["pruning_advices"] == admin["pruning_advices_before"] == 1,
        f"{admin['pruning_advices']} pruning advice assets in the demo org "
        f"({admin['pruning_advices_before']} of {WINTER_BEFORE}), expected 1 of {WINTER_BEFORE}",
    )
    need(admin["missing_mirror"] == 0, f"{admin['missing_mirror']} objects missing from demo-media")
    need(admin["personas"] == len(ids.PERSONAS), "personas missing")
    need(
        admin["personas_open"] == 0,
        f"{admin['personas_open']} personas with a password, no ban or a NULL token",
    )
    need(admin["personas_demo_flag"] == 0, "a persona carries app_metadata.demo")
    # Service layer (docs/MVP.md Module 6).
    need(
        admin["billing_settings"] == 1
        and admin["billing_setting"]
        == {"services_enabled": True, "accepts_signups": False, "allow_fake_payments": False},
        f"demo billing setting: {admin['billing_setting']}, expected only services_enabled",
    )
    st = admin["service_type"]
    need(
        st is not None and st["active"] and {k: st[k] for k in SERVICE_TYPE} == SERVICE_TYPE,
        f"demo org weed mowing catalogue row: {st}",
    )
    need(
        admin["seasons"] == admin["species"] > 0,
        f"{admin['seasons']} season rows of the demo service, expected one per species "
        f"({admin['species']}) with {SERVICE_SEASON}",
    )
    need(admin["service_prices"] == 0, "the demo org has a service price (expected unpriced)")
    need(
        admin["parcel_species"] == [DEMO_SPECIES, DEMO_SPECIES],
        f"demo parcel species {admin['parcel_species']}, expected {DEMO_SPECIES}",
    )
    offers = owner["service_offers"]
    for parcel, name in ((A, "A"), (B, "B")):
        mine = [o for o in offers if o["parcel_id"] == parcel and o["code"] == SERVICE_TYPE["code"]]
        need(
            len(mine) == 1
            and mine[0]["state"] in OFFER_STATES
            and not mine[0]["open"]
            and not mine[0]["priced"]
            and mine[0]["species"] == DEMO_SPECIES
            and mine[0]["robot"] == ROBOT_MODEL_CODE,
            f"parcel {name}: service card {mine}, expected one unpriced card in "
            f"{', '.join(OFFER_STATES)} for {ROBOT_MODEL_CODE}",
        )
        if name == "A" and mine:
            need(mine[0]["weed_height"] == WEED_HEIGHTS["A-SCN26"], "parcel A card: weed height")
    need(
        owner["weed_a"] == WEED_HEIGHTS["A-SCN26"],
        f"parcel A: latest published weed_height {owner['weed_a']!r}",
    )
    need(owner["done_requests_b"] >= 1, "parcel B: no paid done service request with a quote")
    need(owner["tour_request"] == 1, "the tour's service request is not B's done job")
    need(owner["own_work_b"] >= 1, "parcel B: no orchadOS mowing before its latest visit")
    need(
        owner["request_history_b"] == ["requested", "scheduled", "done"],
        f"parcel B: request history {owner['request_history_b']}",
    )
    proof = owner["proof_photos_b"]
    need(
        proof.get("before", 0) >= 1 and proof.get("after", 0) >= 1,
        f"parcel B: proof photos the owner reads {proof}",
    )
    need(
        owner["proof_objects_b"] == owner["proof_links_b"] > 0,
        "parcel B: proof photo objects the owner cannot read",
    )
    need(
        admin["bad_quotes"] == 0,
        f"{admin['bad_quotes']} service requests with an estimate, another area or no amount",
    )
    need(
        admin["done_jobs"] >= 1,
        "no done job with operation, captured mowing session and photos, done by the robot "
        f"{ROBOT_MODEL_CODE}",
    )
    need(
        admin["service_robot_models"] == [ROBOT_MODEL_CODE],
        f"robot models of the demo mowing {admin['service_robot_models']}, "
        f"expected [{ROBOT_MODEL_CODE!r}]",
    )
    need(admin["published_job_sessions"] == 0, "a service job session is published")
    need(admin["robot_notes"] == 2, f"{admin['robot_notes']} robot notes, expected 2")
    need(admin["notifications"] == 0, f"{admin['notifications']} notifications for the demo org")
    out.extend(robot_job_problems(owner, admin))
    return out


def robot_job_problems(owner: dict, admin: dict) -> list[str]:
    """Version 13: the four cards on both parcels, the other services' catalogue rows
    and done jobs (written as the functions leave them) and what the owner reads."""
    out: list[str] = []

    def need(ok: bool, msg: str) -> None:
        if not ok:
            out.append(msg)

    offers = owner["service_offers"]
    for parcel, name in ((A, "A"), (B, "B")):
        for svc in CATALOG[1:]:
            mine = [o for o in offers if o["parcel_id"] == parcel and o["code"] == svc.code]
            need(
                len(mine) == 1
                and mine[0]["state"] in OFFER_STATES
                and not mine[0]["open"]
                and not mine[0]["priced"]
                and mine[0]["robot"] is None,
                f"parcel {name}: {svc.code} card {mine}, expected one unpriced card without "
                f"a robot in {', '.join(OFFER_STATES)}",
            )
    for svc in CATALOG[1:]:
        row = admin["catalog"].get(svc.code)
        need(
            row is not None
            and row["active"]
            and row["work_mode"] == svc.work_mode
            and row["operation_kind"] == svc.operation_kind
            and tuple(row["season"]) == svc.season
            and row["species_seasons"] == admin["species"]
            and row["models"] == 0,
            f"catalogue row {svc.code}: {row}",
        )
    need(admin["robot_personas"] == 1, "the robot unit's Auth user is not the robot persona")
    rows, mine = admin["robot_job_rows"], owner["robot_jobs"]
    for job in ROBOT_JOBS:
        r, o = rows.get(job.request_id), mine.get(job.request_id)
        need(
            r is not None
            and r["missions"] == 1
            and r["operation"] == job.service.operation_kind
            and r["session"] == f"{job.session_kind}:captured:robot"
            and r["params_ok"]
            and r["robot_model"] is None
            and r["price_unit"] == ("hour" if job.rental else "donum")
            and r["rental"] == (job.rental is not None)
            and r["events"] == ["requested", "scheduled", "done"],
            f"{job.number} ({job.key}) rows: {r}",
        )
        need(
            o is not None
            and o["status"] == "done"
            and o["paid"]
            and o["parcel_id"] == job.parcel.id
            and o["photos"].get("before", 0) >= 1
            and o["photos"].get("after", 0) >= 1,
            f"{job.number} ({job.key}) as the owner reads it: {o}",
        )
        if o is None:
            continue
        record = o["record"] or {}
        if job.prescription is not None:
            a = record.get("application") or {}
            need(
                o["prescription"] == "approved"
                and a.get("product_name") == job.prescription.product_name
                and a.get("phi_until") is not None
                and record.get("mission_type") == "coverage",
                f"{job.number}: the owner's prescription and application record {o}",
            )
        if job.rental is not None:
            rent = record.get("rental") or {}
            need(
                rent.get("remote_min") == job.mission.result["remote_min"]
                and rent.get("window_start") is not None,
                f"{job.number}: the owner's rental record {record}",
            )
        if job.service.work_mode == "per_tree":
            t = record.get("trees") or {}
            skipped = [x.get("reason") for x in t.get("skipped", [])]
            need(
                t.get("total", 0) > 0
                and t.get("done") == t["total"] - len(job.mission.skipped)
                and skipped == [reason for _code, reason in job.mission.skipped],
                f"{job.number}: the owner's tree record {t}",
            )
    chain = admin["spray_chain"] or {}
    need(
        chain.get("applications") == 1
        and chain.get("documents") == 2
        and chain.get("tanks") == chain.get("tanks_planned")
        and (chain.get("tanks") or 0) > 0
        and chain.get("balance") == 0,
        f"spraying chain: {chain}",
    )
    return out


def weather_cards_sql(ds: Dataset) -> str:
    """The parts of parcel_weather_summary each published visit's box draws from, as
    the owner reads them: the portal's period, as of the visit's publication."""
    parts = []
    for v, first, last in demo_weather.card_periods(ds):
        s = (
            f"public.parcel_weather_summary({lit(v.parcel.id)}, {lit(first.isoformat())}::date, "
            f"{lit(last.isoformat())}::date, {lit(v.published_at)}::timestamptz)"
        )
        parts.append(
            f"{lit(v.key)}, (select jsonb_build_object("
            "'source', s->'source', 'ratio', s->'coverage'->'ratio', "
            "'days', s->'period'->'days', 'frost_nights', s->'frost'->'nights', "
            "'winter_nights', s->'frost'->'winter_nights', "
            "'late_nights', jsonb_array_length(s->'frost'->'late_nights'), "
            "'hot_days', s->'heat'->'hot_days', 'chill_hours', s->'chill'->'hours', "
            "'chill_normal', s->'chill'->'hours_normal', "
            "'water_year_coverage', s->'precip'->'water_year_coverage', "
            "'water_year_normal_mm', s->'precip'->'water_year_normal_mm') "
            f"from {s} s)"
        )
    return "json_build_object(" + ", ".join(parts) + ")"


def weather_admin_sql() -> str:
    """The demo parcels' synthetic cell and its days and normals (as postgres)."""
    first, last = demo_weather.FIRST_DAY.isoformat(), demo_weather.LAST_DAY.isoformat()
    cell = lambda p: (  # noqa: E731
        f"(select weather_cell_id from private.parcel_weather_cell({lit(p)}, "
        f"{lit(demo_weather.SOURCE)}))"
    )
    return f"""(
    select json_build_object(
      'cell_a', {cell(A)}, 'cell_b', {cell(B)},
      'days', (select count(distinct d.day) from public.weather_daily d
               where d.weather_cell_id = {cell(A)} and d.day between {lit(first)}::date and {lit(last)}::date),
      'normals', (select count(distinct n.month_day) from public.weather_normal n
                  where n.weather_cell_id = {cell(A)} and n.period = {lit(demo_weather.NORMAL_PERIOD)}),
      -- Version 12: the hours of the same local days.
      'hours', (select count(distinct h.hour_utc) from public.weather_hourly h
                where h.weather_cell_id = {cell(A)}
                  and h.hour_utc >= {lit(first)}::timestamp at time zone 'Europe/Istanbul'
                  and h.hour_utc < ({lit(last)}::date + 1)::timestamp at time zone 'Europe/Istanbul')))"""


# Version 11: A lies on a real orchard (private.demo_parcel.real_location), so once the
# daily satellite job has written its real observations its layer is the real one.
WEED_SOURCES = {"A": ("synthetic", "sentinel2_l2a"), "B": ("synthetic",)}


def weed_problems(owner: dict) -> list[str]:
    """Version 9: each demo parcel has a weed layer with cells of several levels;
    synthetic, or for A (a real place) the real Sentinel-2 one."""
    out = []
    for key, layer in owner["weed_layers"].items():
        levels = {c[2] for c in (layer or {}).get("cells") or []}
        sources = WEED_SOURCES.get(key, ("synthetic",))
        if not layer or layer.get("source") not in sources or len(levels) < 2:
            out.append(
                f"weed layer {key}: {layer and layer.get('source')}, levels {sorted(levels)}"
            )
    return out


def weather_problems(owner: dict, admin: dict, ds: Dataset) -> list[str]:
    """Version 7: the synthetic weather is there, covers the demo parcels and every
    published visit's box shows what metodoloji 9.1 draws (demo/weather.py STORY);
    version 12: every hour of those days is there for the replay (İP24)."""
    out = []
    w = admin["weather"]
    if not w["cell_a"] or w["cell_a"] != w["cell_b"]:
        out.append(f"weather: demo parcels' synthetic cells {w['cell_a']}, {w['cell_b']}")
        return out
    days = (demo_weather.LAST_DAY - demo_weather.FIRST_DAY).days + 1
    if w["days"] != days:
        out.append(f"weather: {w['days']} days with data, expected {days}")
    if w["normals"] != 366:
        out.append(f"weather: {w['normals']} calendar days of normals, expected 366")
    if w.get("hours") != days * 24:
        out.append(f"weather: {w.get('hours')} hours with data, expected {days * 24}")
    cards = owner["weather_cards"]
    for v, _first, _last in demo_weather.card_periods(ds):
        c = cards.get(v.key) or {}
        if c.get("source") != demo_weather.SOURCE or c.get("ratio") != 1:
            out.append(f"weather {v.key}: box source {c.get('source')}, coverage {c.get('ratio')}")
            continue
        if c.get("water_year_coverage") != 1 or c.get("water_year_normal_mm") is None:
            out.append(f"weather {v.key}: water year without full data or normal")
        for want in demo_weather.STORY.get(v.key, ()):
            ok = {
                "winter_frost": (c.get("winter_nights") or 0) > 0,
                "chill": (c.get("chill_hours") or 0) > 0 and c.get("chill_normal") is not None,
                "late_frost": (c.get("late_nights") or 0) > 0,
                "hot": (c.get("hot_days") or 0) > 0,
            }[want]
            if not ok:
                out.append(f"weather {v.key}: the box shows no {want.replace('_', ' ')}: {c}")
    return out


def winter_problems(owner: dict, ds: Dataset) -> list[str]:
    """Version 6: parcel A's winter scans as the owner reads them."""
    from .dataset import winter_values
    from .winter import present

    out = []
    values = owner["winter_values"]
    worlds = {w["session_id"]: w for w in owner["winter_worlds"]}
    for key in WINTER_VISITS:
        v = ds.visit(key)
        row = owner["winter_visits"].get(v.id)
        if row != {"status": "published", "day": v.day, "kind": "periodic_scan"}:
            out.append(f"{key}: visit {row}, expected published periodic_scan on {v.day}")
            continue
        trees = present(ds, v)
        if owner["winter_assessments"].get(v.id, 0) != len(trees):
            out.append(f"{key}: {owner['winter_assessments'].get(v.id, 0)} assessed trees")
        codes = set(winter_values(v, trees[0], "healthy"))
        for code in sorted(codes):
            n = values.get(f"{v.id}:expert:{code}", 0)
            if n != len(trees):
                out.append(f"{key}: {n} trees with an expert {code}, expected {len(trees)}")
        lidar = WINTER_SKELETON_CODES + (WINTER_PRUNING_CODES if key == WINTER_VISITS[-1] else ())
        for code in lidar:
            n = values.get(f"{v.id}:algorithm:{code}", 0)
            if n < 0.9 * len(trees):
                out.append(f"{key}: LiDAR {code} for {n} of {len(trees)} trees")
        w = worlds.get(v.id)
        if w is None or not w["point_count"]:
            out.append(f"{key}: no world cloud the owner reads")
        elif w["bytes"] <= 11 * w["point_count"]:
            out.append(f"{key}: the world cloud carries no skeleton ({w['bytes']} bytes)")
    if owner["winter_cut_trees"] < 10:
        out.append(f"{WINTER_VISITS[-1]}: {owner['winter_cut_trees']} trees with LiDAR cuts")
    return out


def world_file_problems(owner: dict, build) -> tuple[list[str], int]:
    """The winter world clouds' files of the build (when it holds the stored bytes):
    the skeleton, and after the pruning the cut wood and the cuts. Returns the
    problems and how many files were checked."""
    from pathlib import Path

    from ..lidar.world import KIND_PRUNED, read_world

    out, checked = [], 0
    last = None
    for w in owner["winter_worlds"]:
        path = Path(build) / "files" / w["sha256"]
        if not path.is_file():
            continue
        cloud = read_world(path)
        checked += 1
        h = cloud.header
        if not h.get("segment_count") or h.get("skeleton") is None:
            out.append(f"world cloud {w['sha256'][:12]}: no skeleton segments")
            continue
        if "time" in json.dumps(h).lower():
            out.append(f"world cloud {w['sha256'][:12]}: a time field in the header")
        pruning = h["skeleton"].get("pruning")
        if pruning is not None:
            last = cloud
            if not (cloud.segment_kind == KIND_PRUNED).any() or not h.get("cut_count"):
                out.append(f"world cloud {w['sha256'][:12]}: pruning without cut wood or cuts")
    if checked == len(owner["winter_worlds"]) and checked and last is None:
        out.append("no winter world cloud carries the pruning")
    return out, checked


def tree_clouds_file_problems(owner: dict, build) -> tuple[list[str], int]:
    """The tree clouds' files of the build (when it holds the stored bytes): the header
    (schema, the visit, one block per tree of the row, no time) and every block
    decodes with tree points. Returns the problems and how many files were checked."""
    from pathlib import Path

    from ..lidar.cloud import CloudError
    from ..lidar.trees import read_tree_clouds

    out, checked = [], 0
    for c in owner["tree_clouds_a"]:
        path = Path(build) / "files" / c["sha256"]
        if not path.is_file():
            continue
        checked += 1
        name = f"tree clouds {c['sha256'][:12]}"
        try:
            f = read_tree_clouds(path)
            h = f.header
            if h.get("session_id") != c["session_id"]:
                out.append(f"{name}: of session {h.get('session_id')}, the row's {c['session_id']}")
            if len(h["trees"]) != c["tree_count"]:
                out.append(f"{name}: {len(h['trees'])} blocks, the row says {c['tree_count']}")
            if "time" in json.dumps(h).lower():
                out.append(f"{name}: a time field in the header")
            for t in h["trees"]:
                if f.block(t["tree_id"]).point_count <= 0:
                    out.append(f"{name}: tree {t['tree_id']} has no points")
        except (CloudError, KeyError, ValueError) as exc:
            out.append(f"{name}: {exc}")
    return out, checked
