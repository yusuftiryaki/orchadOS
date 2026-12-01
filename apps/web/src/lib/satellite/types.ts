import { z } from "zod";
import type { Position } from "@/lib/map/geo";

// Satellite estimates (İP21, docs/uydu-izleme.md): the weed signal the staff
// see, and the weed layer of a demo parcel.

export const WEED_LEVELS = ["none", "low", "medium", "high"] as const;
export type WeedLevel = (typeof WEED_LEVELS)[number];

export const SIGNAL_STATUSES = [
  "ok",
  "unconfirmed",
  "out_of_season",
  "no_base",
  "stale",
  "no_data",
] as const;
export type SignalStatus = (typeof SIGNAL_STATUSES)[number];

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const number = z.number().nullish();

export const weedSignalSchema = z.object({
  version: z.string(),
  status: z.enum(SIGNAL_STATUSES),
  level: z.enum(WEED_LEVELS).nullable(),
  rise: number,
  base: number,
  base_year: number,
  ndvi: number,
  day: day.nullish(),
  observations: z.number(),
});
export type WeedSignal = z.infer<typeof weedSignalSchema>;

const cell = z.tuple([z.number(), z.number(), z.number().int().min(0).max(3)]);

export const weedLayerSchema = z.object({
  version: z.string(),
  source: z.enum(["synthetic", "sentinel2_l2a"]),
  day,
  cell_size_m: z.number().positive(),
  cells: z.array(cell).min(1),
});

// A weed layer: square cells (side sizeM, edges east/north) with level 0 to 3.
export interface WeedLayer {
  source: "synthetic" | "sentinel2_l2a";
  day: string;
  sizeM: number;
  cells: { position: Position; level: 0 | 1 | 2 | 3 }[];
}
