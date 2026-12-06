// Input and output of the fleet planner's rule engine planner-v2
// (docs/superpowers/specs/2026-12-03-filo-planlayici-design.md §5.3–5.4;
// multi-service: docs/superpowers/specs/2026-12-03-coklu-hizmet-design.md §5.7).
// planner-v2 plans mowing exactly as planner-v1 did; the fields it added are
// optional (a request without them is a mowing job).
// The input is what public.fleet_planner_claim returns plus the day verdicts of
// workability-v1; the output is what public.fleet_planner_apply takes.

//
// planner-v3 (station network; docs/superpowers/specs/2026-12-05-istasyon-agi-design.md
// §6) runs when the input carries `network` (fleet_planner_claim adds it for
// an org with station_network_enabled); without it the engine is planner-v2,
// byte for byte. Every planner-v3 field is optional and additive. The JSON
// that fleet_planner_claim builds for an org with the switch on (only the
// new keys; ids are uuids, times ISO 8601 UTC, days YYYY-MM-DD):
//
//   input.network = {
//     nodes: [{ id, kind: "station"|"parcel_entry"|"junction",
//               stationId?: uuid (kind station), parcelId?: uuid (kind parcel_entry),
//               lat, lon }],                       -- active nodes only
//     edges: [{ id, from: node id, to: node id, lengthM, bidirectional }]
//                                                  -- approved, both ends active
//   }
//   input.stations[i] += { kind: "depot"|"charge", fillLat: number|null,
//                          fillLon: number|null, hasHeading: boolean }
//   input.robots[i]   += { currentStationId: uuid|null,
//                          transit: boolean,      -- state.transit reported
//                          transitFailed: boolean, -- last transit leg failed, not docked since
//                          anchor: { nodeId, at, batteryMin?: number|null } | null,
//                          relocation: { id, toStationId, fromStationId: uuid|null,
//                                        mode: "self"|"vehicle",
//                                        status: "proposed"|"approved"|"in_progress",
//                                        plannedDay: day|null, proposedAt } | null }
//   input.requests[i] += { entryNodeId: node id|null }   -- the parcel's entry node
//   input.assignments[i] += { dockStationId: uuid|null } -- its order's station
//                                                   (order.dock) once dispatched, else
//                                                   reason.path.dock_station_id
//   input.openRelocations = [RelocationRecord]   -- status proposed|approved|in_progress
//   input.relocationHistory = [RelocationRecord] -- other statuses, decided or completed
//                                                   in the last 7 days
//   RelocationRecord = { id, robotId, fromStationId: uuid|null, toStationId, status, mode,
//                        proposedAt, decidedAt: ISO|null, completedAt: ISO|null }
//
// and planner-v3 adds to the output: `legs`, `relocationProposals`,
// `relocationDays`, `expireRelocationIds`, and `reason.path` on every placed
// assignment (see PlannerOutput).

export const METHOD_VERSION = "planner-v2";
export const METHOD_VERSION_V3 = "planner-v3";
// The same engines placing jobs inside the weather's hour slots (input
// hourSlotsBy or lightHolds present; docs/superpowers/specs/
// 2026-12-06-calisma-saatleri-design.md §3, §5). Without them a run is
// planner-v2 / planner-v3, byte for byte.
export const METHOD_VERSION_SLOTS = "planner-v2.1";
export const METHOD_VERSION_V3_SLOTS = "planner-v3.1";

// workability for the request's activity; null: unknown (no forecast,
// beyond its horizon).
export type DayVerdict = "suitable" | "risky" | "unsuitable" | null;

// How a service is done (service_type.work_mode).
export type WorkMode = "area_coverage" | "per_tree" | "hourly_rental";
// Whose weather rules decide a request's days (workability activity; a
// rental is the carrier robot outdoors: mowing's rules).
export type JobActivity = "mowing" | "spraying" | "tillage";

export type PlanMode = "nightly" | "event";

// One hour slot of a parcel's day for an activity (workability-v3 hourSlots,
// design 2026-12-06-calisma-saatleri §3): [start, end) ISO, whole hours; ok:
// the rules allow work, risky: only when nothing better is left (the second
// pass, like a risky day). Hours that are not in a slot are not worked.
export interface HourSlot {
  start: string;
  end: string;
  cls: "ok" | "risky";
  codes: string[];
}

export interface Station {
  id: string;
  lat: number;
  lon: number;
  chargeSlots: number;
  // Keeps plant protection products (a spraying robot lives here).
  chemicalStorage?: boolean;
  // planner-v3: a depot keeps products and fills tanks; a charge station only
  // charges and holds robots. Absent: charge.
  kind?: StationKind;
  // planner-v3: the depot's tank filling point (refill_at; null: its place).
  fillLat?: number | null;
  fillLon?: number | null;
  // planner-v3: dock_heading_deg is set. A station without it is not docked
  // at in the network (station_no_heading); its node is only passed through.
  hasHeading?: boolean;
}

export type StationKind = "depot" | "charge";

export interface ModelSpec {
  mowRateM2H: number;
  batteryWorkMin: number;
  chargeMin: number;
  travelKmh: number;
  rangeKm: number;
}

// Who paused a robot's open mission (the latest pause command, or the robot).
export type PausedBy = "planner" | "ops" | "robot" | null;

export interface OpenMission {
  missionId: string;
  requestId: string;
  // robot_mission_status of an open mission.
  status: "dispatched" | "accepted" | "running" | "paused";
  pausedBy: PausedBy;
}

// Why a robot cannot take work for the rest of today.
export type RobotDownReason = "offline" | "rejected" | "failed";

// Its latest `charging` refusal of one of today's jobs, on the planning clock
// (docs/superpowers/specs/2026-12-03-robot-aksam-donus-design.md §2): off work
// until readyAt + READY_MARGIN_MIN, or rejectedAt + the model's chargeMin
// when the robot gave no estimate (an old agent).
export interface ChargingRefusal {
  rejectedAt: string;
  readyAt: string | null;
}

export interface Robot {
  id: string;
  name: string;
  modelId: string;
  stationId: string | null;
  active: boolean;
  // Null: the model has no planning figures.
  spec: ModelSpec | null;
  downToday: RobotDownReason | null;
  // Null (or absent): no charging refusal today; downToday wins over it.
  charging?: ChargingRefusal | null;
  openMission: OpenMission | null;
  // The attachment model mounted now, and a sprayer's tank (L).
  attachmentModelId?: string | null;
  tankL?: number | null;
  // planner-v3 (all absent under planner-v2) ---------------------------------
  // The station the robot last reported docked at (robot.current_station_id);
  // today starts there. Null: its home (stationId).
  currentStationId?: string | null;
  // The agent reported state.transit (it runs transit missions and
  // order.dock). False or absent: planned home-centred as under planner-v2
  // (robot_no_transit).
  transit?: boolean;
  // Its last transit leg failed and it has not docked (or been marked at a
  // station by ops) since: not planned at all (transit_failed).
  transitFailed?: boolean;
  // Today's start in an intraday replan: the end node and estimated end of
  // the dispatched leg chain, which stays frozen. batteryMin: minutes of
  // work left then (absent: full at a station, half at a parcel entry).
  anchor?: Anchor | null;
  // Its open relocation, if any.
  relocation?: RobotRelocation | null;
}

export interface Anchor {
  nodeId: string;
  at: string;
  batteryMin?: number | null;
}

export type RelocationStatus =
  | "proposed"
  | "approved"
  | "rejected"
  | "expired"
  | "in_progress"
  | "done"
  | "failed"
  | "cancelled";

// A robot's open relocation (robot_relocation, status proposed, approved or
// in_progress). An approved self relocation gets a relocation day; a vehicle
// one waits for ops (ops_complete_vehicle_relocation).
export interface RobotRelocation {
  id: string;
  // Null: the robot had no home when it was recorded.
  fromStationId: string | null;
  toStationId: string;
  mode: "self" | "vehicle";
  status: "proposed" | "approved" | "in_progress";
  // The day an earlier run chose (kept while the robot is still free then).
  plannedDay: string | null;
  proposedAt: string;
}

// A row of robot_relocation as the proposal rules read it.
export interface RelocationRecord {
  id: string;
  robotId: string;
  // Null: the robot had no home when it was recorded.
  fromStationId: string | null;
  toStationId: string;
  status: RelocationStatus;
  mode: "self" | "vehicle";
  proposedAt: string;
  decidedAt: string | null;
  completedAt: string | null;
}

// A (model, attachment) that can do a request's service, with its rate.
export interface Capability {
  modelId: string;
  // Null: the service needs no attachment.
  attachmentModelId: string | null;
  // area_coverage: m²/h (null: the model's mowing figure); per_tree: trees/h.
  areaRateM2H: number | null;
  treesPerH: number | null;
}

export type PrescriptionState = "none" | "pending" | "approved" | "rejected";

// Spraying facts of a request.
export interface SprayFacts {
  prescription: PrescriptionState;
  // The last day the approved prescription is valid (YYYY-MM-DD).
  validUntil: string | null;
  phiDays: number;
  reiHours: number;
  // Mix of the whole job (L) and product needed (the dose's unit).
  mixL: number;
  productNeeded: number;
  // Product left per station (request's own stock).
  stockByStation: Record<string, number>;
  // Tanks prepared today per robot.
  preparedByRobot: Record<string, number>;
}

// A spraying's pre-harvest and re-entry intervals on a parcel: from a
// committed job's planned end, or an application's real end.
export interface SprayWindow {
  requestId: string;
  end: string;
  phiDays: number;
  reiHours: number;
}

export interface Request {
  id: string;
  number: string;
  parcelId: string;
  createdAt: string;
  status: "requested" | "scheduled";
  // The day the owner was told (scheduled requests).
  scheduledDate: string | null;
  areaM2: number;
  // The parcel's place; null when unknown.
  lat: number | null;
  lon: number | null;
  // An approved boundary and every active tree placed (what dispatch needs).
  siteReady: boolean;
  // estimate or quote present (owner decision 7).
  hasPrice: boolean;
  // Models that can do it (the service's, narrowed to the request's model).
  modelIds: string[];
  // The legal earliest day (withdrawal period) and the last day (§5.2).
  earliest: string;
  deadline: string;
  // A scheduled request ops dated by hand that the planner never placed: a
  // locked assignment on scheduledDate (§5.2).
  pinned: boolean;
  // Planned before (an assignment of it failed or moved); new ones wait for
  // the nightly plan in event mode.
  plannedBefore: boolean;
  // An open mission without a planner assignment, or a done assignment: not
  // planned (ops' "Robota gönder", or the job waits for ops' "Tamamla").
  inProgress: boolean;
  // Multi-service (absent: a mowing job, area_coverage).
  workMode?: WorkMode;
  activity?: JobActivity;
  // When present, replaces modelIds: who can do it, with what, how fast.
  capabilities?: Capability[];
  // per_tree: the placed trees to work (excluded rows left out).
  trees?: number;
  // hourly_rental: the owner's window (ISO).
  rental?: { start: string; end: string } | null;
  spray?: SprayFacts | null;
  // planner-v3: the network node of the parcel's entry point. Null or
  // absent: the parcel cannot be planned on the network (no_path,
  // why no_entry_node).
  entryNodeId?: string | null;
}

export type AssignmentStatus = "proposed" | "committed" | "dispatched";

export interface Slot {
  day: string;
  start: string;
  end: string;
}

export interface Assignment {
  id: string;
  requestId: string;
  robotId: string | null;
  startDay: string;
  dayCount: number;
  // Null: not placed within its day yet (a lock or move without a robot run).
  slots: Slot[] | null;
  seq: number | null;
  status: AssignmentStatus;
  locked: boolean;
  missionId: string | null;
  // planner-v3: the job's dock station (its order's once dispatched, else
  // the plan's last choice); a kept job keeps it while it is still a dock
  // station of the parcel.
  dockStationId?: string | null;
}

export interface PlannerInput {
  now: string;
  mode: PlanMode;
  // This run commits tomorrow (the nightly plan). Default: mode nightly. A
  // manual run replans in full without committing.
  commit?: boolean;
  // Last day of the horizon is today + horizonDays.
  horizonDays: number;
  // Local working hours, whole hours (fleet_planner_org.work_start_hour and
  // work_end_hour; 7 and 24 for every org, 24 = midnight). Robots are docked
  // by the end: a job over days pauses then and resumes at the start.
  workStartHour: number;
  workEndHour: number;
  // Tomorrow's assignments were committed already (a nightly run happened for
  // it): free work starts the day after tomorrow.
  nightlyDone: boolean;
  stations: Station[];
  robots: Robot[];
  requests: Request[];
  assignments: Assignment[];
  // parcel id -> day (YYYY-MM-DD) -> verdict. Days missing: unknown.
  verdicts: Record<string, Record<string, DayVerdict>>;
  // The same per activity other than mowing (spraying, tillage).
  verdictsBy?: Partial<Record<JobActivity, Record<string, Record<string, DayVerdict>>>>;
  // Pre-harvest and re-entry intervals per parcel.
  sprayWindows?: Record<string, SprayWindow[]>;
  // Spraying jobs held at dispatch by the hourly check (request id -> why).
  sprayHolds?: Record<string, string[]>;
  // Hour slots per activity, parcel and day (workability-v3). Present: jobs
  // are worked only inside them (mowing and tillage in pieces of at least an
  // hour across slots, spraying in one run of consecutive slots; risky slots
  // only in the second pass); a parcel's day without an entry is the whole
  // working day. Absent: the whole working day (planner-v2 / planner-v3).
  hourSlotsBy?: Partial<Record<JobActivity, Record<string, Record<string, HourSlot[]>>>>;
  // Mowing and tillage jobs held by the light dispatch check (request id ->
  // why): not sent, nor resumed, while held.
  lightHolds?: Record<string, string[]>;
  // workability-v3's day verdicts that come with hourSlotsBy (activity ->
  // parcel -> day); they replace verdicts / verdictsBy for those parcels'
  // jobs, not for rentals. Today's is read with its hours left.
  slotVerdictsBy?: Partial<Record<JobActivity, Record<string, Record<string, DayVerdict>>>>;
  // The workability version the slots and holds come from (recorded on the
  // run: stats.workabilityVersion).
  workabilityVersion?: string;
  // planner-v3 switch: present only for an org with station_network_enabled.
  network?: Network;
  // planner-v3: the org's open relocations (proposed, approved, in_progress).
  openRelocations?: RelocationRecord[];
  // planner-v3: relocations decided or completed in the last 7 days (the
  // proposal limits: rejected ones are not repeated, a robot that moved is
  // left alone).
  relocationHistory?: RelocationRecord[];
}

export type NetworkNodeKind = "station" | "parcel_entry" | "junction";

export interface NetworkNode {
  id: string;
  kind: NetworkNodeKind;
  stationId?: string | null;
  parcelId?: string | null;
  lat: number;
  lon: number;
}

// An approved path between two nodes; one-way when not bidirectional (from
// -> to). Only bidirectional edges carry an order.dock route.
export interface NetworkEdge {
  id: string;
  from: string;
  to: string;
  lengthM: number;
  bidirectional: boolean;
}

export interface Network {
  nodes: NetworkNode[];
  edges: NetworkEdge[];
}

export type WarningCode =
  | "no_capable_robot"
  | "out_of_range"
  | "no_boundary"
  | "no_price"
  | "deadline_missed"
  | "weather"
  | "weather_unknown"
  | "capacity"
  // Robot exceptions (implementer's ruling): ops looks at the robot.
  | "robot_paused"
  | "robot_offline"
  | "robot_rejected"
  | "robot_no_station"
  // Multi-service (planner-v2).
  | "no_prescription"
  | "no_product"
  | "no_trees"
  | "phi_conflict"
  | "no_attachment"
  // A spraying job whose tanks are not prepared at its start (ops).
  | "prep_missing"
  // Station network (planner-v3).
  | "no_path"
  | "no_depot"
  | "no_berth"
  | "station_no_heading"
  | "robot_no_transit"
  | "relocation_proposed"
  | "relocation_failed"
  | "transit_failed";

export interface Warning {
  code: WarningCode;
  requestId: string | null;
  robotId: string | null;
  detail: Record<string, unknown>;
}

export interface PlannedAssignment {
  requestId: string;
  // The open assignment this keeps unchanged; null: a new row (the old one, if
  // any, becomes moved).
  keepId: string | null;
  // The open assignment this replaces, if any.
  replacesId: string | null;
  robotId: string | null;
  startDay: string;
  dayCount: number;
  slots: Slot[] | null;
  seq: number | null;
  locked: boolean;
  // committed: a committed one that stays on its day (another robot or
  // hour); dispatched rows are always kept.
  status: AssignmentStatus;
  // planner-v3 adds `path` for a network robot: { km (home or day start to
  // the entry), charge_stops, dock_station_id (order.dock), depot_id
  // (spraying), night_station_id (after the job's last day), dock_edge_ids and
  // dock_edge_dirs (the order.dock route from the entry to dock_station_id,
  // bidirectional edges, in order; the dispatcher's site route) }, or null
  // when the job's way is not known (a dispatched job without legs).
  reason: Record<string, unknown>;
}

// planner-v3: one piece of a robot's day (plan_leg). A transit leg is one
// robot order (a long way is split so that its geometry stays within
// MAX_ORDER_M of its first point); work legs of one request are its single
// work order (a charge or refill leg between them is the robot returning to
// order.dock inside that order); charge and night legs at the end of a
// transit are its docking. A job over days stays one order: its evening is a
// night leg with the request and the order.dock route (fromNode entry,
// toNode the night station), and the next morning starts with a work leg
// with the route back (fromNode the night station, toNode entry). The dock
// station keeps a place over the job's work (not a leg).
export type LegKind = "transit" | "work" | "charge" | "refill" | "night";

export interface PlannedLeg {
  robotId: string;
  day: string;
  // 1.. within the robot's day, by start.
  seq: number;
  kind: LegKind;
  // The request of a work leg, and of a charge or refill leg inside its
  // work order (fleet_planner_apply maps it to the assignment).
  requestId: string | null;
  // The relocation a transit, charge or night leg walks for.
  relocationId: string | null;
  // charge, refill, night: where; transit with docking at its end: there.
  stationId: string | null;
  fromNode: string | null;
  toNode: string | null;
  // Edges in order with their direction (true: from -> to).
  edgeIds: string[];
  edgeDirs: boolean[];
  start: string;
  end: string;
  // Length of the way walked (transit; charge and refill: there and back).
  lengthM: number;
}

// A relocation the planner proposes (robot_relocation, origin planner).
export interface RelocationProposal {
  robotId: string;
  fromStationId: string;
  toStationId: string;
  // { u_min_target, utilization_source, robot_utilization, services,
  //   path_km, charge_stops, est_days } (design §6.5).
  reason: Record<string, unknown>;
}

// The day an approved self relocation walks (robot_relocation.planned_day).
export interface RelocationDay {
  relocationId: string;
  robotId: string;
  day: string;
  // Null: the robot had no home when it was recorded.
  fromStationId: string | null;
  toStationId: string;
}

export interface PlannerOutput {
  methodVersion: string;
  assignments: PlannedAssignment[];
  // Requests this run planned (not left alone): an open assignment of one of
  // them that is not in `assignments` is no longer planned.
  consideredRequestIds: string[];
  // Assignment ids to commit (tomorrow's; existing or new by request id).
  commitRequestIds: string[];
  // Request ids whose assignment to dispatch now.
  dispatchRequestIds: string[];
  // Mission ids to pause (evening) and resume (morning).
  pauseMissionIds: string[];
  resumeMissionIds: string[];
  warnings: Warning[];
  stats: {
    requests: number;
    placed: number;
    unplaced: number;
    deadlineMissed: number;
    commits: number;
    changed: number;
    // Share of the robots' working minutes over the horizon that is planned.
    utilization: number;
    // A run with hour slots: the workability version they came from
    // (plan_run.workability_version).
    workabilityVersion?: string;
  };
  // planner-v3 only (absent under planner-v2).
  legs?: PlannedLeg[];
  relocationProposals?: RelocationProposal[];
  relocationDays?: RelocationDay[];
  // Proposals older than RELOCATION_PROPOSAL_TTL (2 days): set expired.
  expireRelocationIds?: string[];
}
