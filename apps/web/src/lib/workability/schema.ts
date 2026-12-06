import { z } from "zod";
import { HOUR_MS } from "./time";
import type { CellForecast, ParcelFlags } from "./types";

// work_forecast's answer (docs/calisma-takvimi.md §3), checked before the
// engine sees it. A bad cell is dropped on its own ("Tahmin yok" for its
// parcels), so that one cell cannot hide the others.

const timestamp = z.string().refine((s) => !Number.isNaN(Date.parse(s)), "not a timestamp");
const onTheHour = timestamp.refine((s) => Date.parse(s) % HOUR_MS === 0, "not on the hour");
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const number = z.number();

const step = z.object({
  at: onTheHour,
  h: z.union([z.literal(1), z.literal(6)]),
  t: number,
  rh: number,
  w: number.min(0),
  p: number.min(0),
  fog: number.nullish(),
  cloud: number.nullish(),
  tn: number.nullish(),
  tx: number.nullish(),
  sym: z.string().nullish(),
});

const cell = z.object({
  source: z.string().nullable(),
  issued_at: timestamp.nullable(),
  fetched_at: timestamp.nullable(),
  elevation_m: number.nullish().transform((v) => v ?? null),
  steps: z.array(step),
  recent: z
    .array(z.object({ at: onTheHour, t: number, rh: number, p: number.min(0) }))
    .nullish()
    .transform((v) => v ?? []),
  rain: z
    .array(z.object({ day, p: number.min(0), t_mean: number.nullish(), source: z.string() }))
    .nullish()
    .transform((v) => v ?? []),
});

const forecast = z.object({
  as_of: timestamp,
  parcels: z.array(
    z.object({
      parcel_id: z.string(),
      lat: number.nullable(),
      lon: number.nullable(),
      cell: z.string().nullable(),
      // workability-v3: parcel night flags, present only when set.
      night_spraying_blocked: z.boolean().nullish(),
      night_irrigated: z.boolean().nullish(),
    }),
  ),
  cells: z.record(z.string(), z.unknown()),
});

export interface ParcelForecast {
  asOf: string;
  lat: number | null;
  lon: number | null;
  cell: CellForecast | null;
  // Only when a flag is set.
  flags?: ParcelFlags;
}

// By parcel id; null when the answer as a whole is not usable.
export function parseWorkForecast(data: unknown): Map<string, ParcelForecast> | null {
  const parsed = forecast.safeParse(data);
  if (!parsed.success) return null;
  const { as_of, parcels, cells } = parsed.data;
  const valid = new Map<string, CellForecast>();
  for (const [key, value] of Object.entries(cells)) {
    const c = cell.safeParse(value);
    if (c.success) valid.set(key, c.data);
  }
  return new Map(
    parcels.map((p) => [
      p.parcel_id,
      {
        asOf: as_of,
        lat: p.lat,
        lon: p.lon,
        cell: p.cell === null ? null : (valid.get(p.cell) ?? null),
        flags:
          p.night_spraying_blocked || p.night_irrigated
            ? {
                nightSprayingBlocked: p.night_spraying_blocked === true,
                nightIrrigated: p.night_irrigated === true,
              }
            : undefined,
      },
    ]),
  );
}
