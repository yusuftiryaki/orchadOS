// Input and output of the fleet planner's rule engine planner-v2
// (docs/superpowers/specs/2026-12-03-filo-planlayici-design.md §5.3–5.4;
// multi-service: docs/superpowers/specs/2026-12-03-coklu-hizmet-design.md §5.7).
// planner-v2 plans mowing exactly as planner-v1 did; the fields it added are
// optional (a request without them is a mowing job).
// The input is what public.fleet_planner_claim returns plus the day verdicts of
// workability-v1; the output is what public.fleet_planner_apply takes.

export const METHOD_VERSION = "planner-v2";

// workability for the request's activity; null: unknown (no forecast,
// beyond its horizon).
export type DayVerdict = "suitable" | "risky" | "unsuitable" | null;

// How a service is done (service_type.work_mode).
export type WorkMode = "area_coverage" | "per_tree" | "hourly_rental";
// Whose weather rules decide a request's days (workability activity; a
// rental is the carrier robot outdoors: mowing's rules).
export type JobActivity = "mowing" | "spraying" | "tillage";

export type PlanMode = "nightly" | "event";

export interface Station {
  id: string;
  lat: number;
  lon: number;
  chargeSlots: number;
  // Keeps plant protection products (a spraying robot lives here).
  chemicalStorage?: boolean;
}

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
}

export interface PlannerInput {
  now: string;
  mode: PlanMode;
  // This run commits tomorrow (the nightly plan). Default: mode nightly. A
  // manual run replans in full without committing.
  commit?: boolean;
  // Last day of the horizon is today + horizonDays.
  horizonDays: number;
  // Local working hours, whole hours.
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
  | "prep_missing";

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
  reason: Record<string, unknown>;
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
  };
}
