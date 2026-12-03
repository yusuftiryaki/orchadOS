import { z } from "zod";

// Terrain layer (İP23, docs/arazi-katmani.md): the owner's rounded line from
// public.parcel_terrain, and the summary row the staff read.

export const SLOPE_CLASSES = ["flat", "gentle", "moderate", "steep"] as const;
export type SlopeClass = (typeof SLOPE_CLASSES)[number];

export const DIRECTIONS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;
export type Direction = (typeof DIRECTIONS)[number];

export const ownerTerrainSchema = z.object({
  version: z.string(),
  elevation_m: z.number(),
  slope_pct: z.number(),
  slope_class: z.enum(SLOPE_CLASSES),
  // Null for a flat parcel: no compass word is ever shown for it.
  direction: z.enum(DIRECTIONS).nullable(),
  relief_m: z.number(),
  runoff: z
    .object({
      upslope_donum: z.number(),
      in: z.enum(DIRECTIONS),
      out: z.enum(DIRECTIONS),
    })
    .nullable(),
});
export type OwnerTerrain = z.infer<typeof ownerTerrainSchema>;

// The values of a terrain_summary row (docs/veri-modeli.md "Arazi katmanı"):
// the keys are open, the staff screens read the ones they show.
export const opsTerrainSchema = z.object({
  values: z.record(z.string(), z.unknown()),
  computedAt: z.string(),
  methodVersion: z.string(),
});
export type OpsTerrain = z.infer<typeof opsTerrainSchema>;
