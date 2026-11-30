// workability-v1 (docs/uzman-ajan-onerileri.md section 9): the only place with
// the numbers of the rule engine. Not validated by an agronomist and not
// calibrated with field data. A rule or number change is a new version.

export const WORKABILITY_VERSION = "workability-v1";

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
  },
  // 9.2, 9.6: hours in a row.
  crewHours: {
    scan: { ok: 3, min: 2 },
    mowing: { ok: 4, min: 2 },
  },
  // 9.3: mud.
  mud: {
    days: 30,
    capMm: 30,
    // k by month (January first).
    k: [0.85, 0.85, 0.8, 0.75, 0.65, 0.5, 0.5, 0.5, 0.65, 0.75, 0.8, 0.85],
    wheeled: { risky: 5, unsuitable: 10 },
    walk: { risky: 10, unsuitable: null },
    recentDays: 7,
    minKnownDays: 24,
  },
  snow: { previousDays: 3, minMm: 2, maxMeanC: 1 },
  // 9.4: hour rules.
  rain: { hourlyBlocked: 0.2, stepRisky: 0.5, stepBlocked: 3 },
  wet: {
    scanGrowing: { months: [4, 5, 6, 7, 8, 9, 10], hours: 3, hourlyMm: 0.5, dewRh: 90 },
    scanDormant: { hours: 1, hourlyMm: 0.5 },
    mowing: { hours: 4, hourlyMm: 1 },
    stepMm: 1,
  },
  fog: { risky: 25, blocked: 50 },
  frost: { blockedC: 1, nightFromHour: 18, nightC: 2, thawC: 3 },
  wind: {
    scan: { risky: 5.5, blocked: 8 },
    mowing: { risky: 8, blocked: 10 },
  },
  heat: {
    scan: { risky: 35, blocked: 38 },
    mowing: { risky: 30, blocked: 35 },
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
