// workability-v1 (docs/uzman-ajan-onerileri.md section 9): the only place with
// the numbers of the rule engine. Not validated by an agronomist and not
// calibrated with field data. A rule or number change is a new version.

export const WORKABILITY_VERSION = "workability-v1";
// spraying and tillage (docs/uzman-ajan-onerileri.md §11): new rules, a new
// version; scan and mowing give the same answers as under v1.
export const WORKABILITY_VERSION_V2 = "workability-v2";

export const PARAMS = {
  // Today (0) to day 9.
  lastDay: 9,
  // 9.2: windows, minutes around sunrise and sunset, fixed local hours.
  windows: {
    scan: {
      summerMonths: [6, 7, 8],
      sunriseOffsetMin: 60,
      sunsetOffsetMin: 60,
      summerMorningEnd: 11,
      summerAfternoonStart: 16,
    },
    mowing: {
      summerMonths: [6, 7, 8, 9],
      sunriseOffsetMin: 30,
      sunsetOffsetMin: 60,
      summerMorningEnd: 11,
    },
    // 11.1.
    spraying: {
      summerMonths: [6, 7, 8, 9],
      sunriseOffsetMin: 30,
      sunsetOffsetMin: 30,
      summerMorningEnd: 10,
      summerAfternoonStart: 17,
    },
    tillage: {
      summerMonths: [6, 7, 8, 9],
      sunriseOffsetMin: 30,
      sunsetOffsetMin: 60,
      summerMorningEnd: 11,
    },
  },
  // 9.2, 9.6: hours in a row.
  crewHours: {
    scan: { ok: 3, min: 2 },
    mowing: { ok: 4, min: 2 },
    spraying: { ok: 3, min: 2 },
    tillage: { ok: 3, min: 2 },
  },
  // 9.3: mud.
  mud: {
    days: 30,
    capMm: 30,
    // k by month (January first).
    k: [0.85, 0.85, 0.8, 0.75, 0.65, 0.5, 0.5, 0.5, 0.65, 0.75, 0.8, 0.85],
    wheeled: { risky: 5, unsuitable: 10 },
    // 11.3: the tiller smears wet soil earlier than wheels sink.
    tillage: { risky: 3, unsuitable: 6 },
    walk: { risky: 10, unsuitable: null },
    recentDays: 7,
    minKnownDays: 24,
  },
  snow: { previousDays: 3, minMm: 2, maxMeanC: 1 },
  // 9.4: hour rules.
  rain: { hourlyBlocked: 0.2, stepRisky: 0.5, stepBlocked: 3 },
  wet: {
    scanGrowing: {
      months: [4, 5, 6, 7, 8, 9, 10],
      hours: 3,
      hourlyMm: 0.5,
      dewRh: 90,
    },
    scanDormant: { hours: 1, hourlyMm: 0.5 },
    mowing: { hours: 4, hourlyMm: 1 },
    // 11.2: wet leaves dilute and run off.
    spraying: { hours: 2, hourlyMm: 0.5, dewRh: 90 },
    stepMm: 1,
  },
  fog: { risky: 25, blocked: 50 },
  frost: { blockedC: 1, nightFromHour: 18, nightC: 2, thawC: 3 },
  wind: {
    scan: { risky: 5.5, blocked: 8 },
    mowing: { risky: 8, blocked: 10 },
    // 11.2: drift (10 m mean; less at nozzle height).
    spraying: { risky: 3, blocked: 4 },
    tillage: { risky: 8, blocked: 10 },
  },
  heat: {
    scan: { risky: 35, blocked: 38 },
    mowing: { risky: 30, blocked: 35 },
    spraying: { risky: 27, blocked: 32 },
    tillage: { risky: 30, blocked: 35 },
  },
  // 11.2, spraying only: calm air near sunrise and sunset (inversion), the
  // wet-bulb depression ΔT (Stull 2011), cold, rain after the job (rainfast).
  calm: { belowMs: 1.5, sunMin: 120 },
  dryAir: { risky: 8, blocked: 10 },
  cold: { riskyBelowC: 5 },
  rainfast: {
    hours: 6,
    blockedMm: 1,
    riskyMm: 0.2,
    dayHours: 24,
    dayRiskyMm: 10,
  },
  // 11.4: the check when a spraying job goes out.
  dispatch: {
    afterHours: 6,
    maxAgeHours: 12,
    rainMm: 0.2,
    firstHourWindMs: 3,
    windMs: 4,
    wetHours: 2,
    wetMm: 0.5,
    wetRh: 90,
  },
  // 9.5: dry grass fire (mowing).
  fire: {
    curedMonths: [6, 7, 8, 9, 10],
    springMonth: 5,
    springDays: 10,
    springMm: 10,
    wetHours: 24,
    wetMm: 2,
    blockedIndex: 2,
    riskyIndex: 2.5,
    windMs: 5.5,
  },
  // 9.7: age and distance.
  age: { staleHours: 24, missingHours: 48 },
  trendFromDay: 6,
} as const;

// workability-v3 (docs/uzman-ajan-onerileri.md §14): robots work 07:00-24:00
// when the weather allows. Mowing, spraying and tillage only; scan stays v1,
// and v1 and v2 results keep their versions. The numbers below are added to
// PARAMS (their v2 values stay as they are); not calibrated (§14.9).
export const WORKABILITY_VERSION_V3 = "workability-v3";

export const PARAMS_V3 = {
  // 14.1: the later of 07:00 and sunrise + 30 min; mowing to 24:00 (14.3:
  // night mowing on), spraying at 24:00 with the job done by 23:00 (its slots
  // end at 23:00), tillage 07:00-24:00. No summer midday break.
  windows: {
    earliestHour: 7,
    sunriseOffsetMin: 30,
    mowingEndHour: 24,
    sprayingJobEndHour: 23,
    tillageEndHour: 24,
  },
  // 14.2: dew at night (after sunset, before sunrise), mowing and spraying.
  // Once triggered after sunset, at best risky until 24:00.
  dewNight: {
    riskyRh: 85,
    clearRh: 80,
    clearCloudBelow: 30,
    clearWindBelowMs: 2,
    mowingBlockedRh: 95,
  },
  // 14.2: daytime dew on grass (wet.mowing.dewRh, risky).
  wet: { mowing: { dewRh: 90 } },
  // 14.4: spraying after sunset and before sunrise. Blocked: cloud < 70 and
  // w < 3, or w < 1.5; risky: cloud >= 70 and 1.5 <= w < 3. The v2 calm rule
  // stays in the 120 min before sunset and after sunrise.
  nightInversion: { cloudBelow: 70, windBelowMs: 3, calmBelowMs: 1.5 },
  // 14.5: the night frost rule counts from the previous day's sunset; on a
  // clear, calm evening (from 120 min before sunset) T <= 3 °C is risky for
  // mowing and spraying.
  eveningFrost: { c: 3, cloudBelow: 30, windBelowMs: 2, beforeSunsetMin: 120 },
  // 14.5: spraying in March-May, T <= 0 °C in the 12 hours after the job.
  frostAfter: { months: [3, 4, 5], hours: 12, c: 0 },
  // 14.7: hour slots. Divisible (mowing, tillage): slots of >= 1 h; suitable
  // with >= 3 ok hours, risky with >= 2 ok or risky hours. Spraying: one run
  // of >= ceil(D) ok hours (D unknown: 3), 2 hours for risky.
  slots: {
    minHours: 1,
    okHours: 3,
    usableHours: 2,
    sprayDefaultHours: 3,
    sprayRiskyHours: 2,
  },
  // 14.8: the light check of mowing and tillage at dispatch and on every
  // return from charging: the next 2 hours.
  light: { hours: 2, rainMm: 0.2, fogBlocked: 50, maxAgeHours: 12 },
} as const;
