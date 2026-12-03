import { describe, expect, it } from "vitest";
import type { FlowField } from "./flow";
import {
  contourInterval,
  contours,
  ELEVATION_RAMP,
  elevationColor,
  elevationRange,
  elevationRgba,
  flowLines,
  centralRelief,
  hasTerrain,
  imageCorners,
  ownerTerrainField,
  parseTerrainLayers,
  SLOPE_COLORS,
  slopeClassOf,
  slopeRgba,
  TERRAIN_LAYERS,
  type TerrainField,
} from "./layers";

// Synthetic grids only.
function field(cols: number, rows: number, over: Partial<TerrainField> = {}): TerrainField {
  const n = cols * rows;
  return {
    bbox: [37.0, 37.0, 37.01, 37.01],
    cols,
    rows,
    dir: Array(n).fill(90),
    speed: Array(n).fill(10),
    acc: Array(n).fill(0),
    elev: Array(n).fill(0),
    elev_min_m: 480,
    slope: Array(n).fill(0),
    ...over,
  };
}

// A plane rising to the east by `dmPerCol` per column.
function eastward(cols: number, rows: number, dmPerCol: number, over: Partial<TerrainField> = {}) {
  const elev = Array.from({ length: cols * rows }, (_, i) => (i % cols) * dmPerCol);
  return field(cols, rows, { elev, ...over });
}

const luminance = ([r, g, b]: readonly number[]) => 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;

describe("hasTerrain", () => {
  it("needs elevation and slope", () => {
    expect(hasTerrain(field(2, 2))).toBe(true);
    const v1: FlowField = { ...field(2, 2), elev: undefined, slope: undefined };
    expect(hasTerrain(v1)).toBe(false);
  });
});

describe("ownerTerrainField", () => {
  it("drops elevation and slope without the owner's terrain line, keeps the water", () => {
    const f = field(2, 2);
    const stripped = ownerTerrainField(f, false)!;
    expect(hasTerrain(stripped)).toBe(false);
    expect(stripped).toEqual({
      bbox: f.bbox,
      cols: 2,
      rows: 2,
      dir: f.dir,
      speed: f.speed,
      acc: f.acc,
    });
    expect(ownerTerrainField(f, true)).toBe(f);
    expect(ownerTerrainField(null, true)).toBeNull();
  });
});

describe("colours", () => {
  it("elevation runs from light beige to dark brown, darker as it rises", () => {
    const lum = ELEVATION_RAMP.map(luminance);
    for (let i = 1; i < lum.length; i++) expect(lum[i]!).toBeLessThan(lum[i - 1]!);
    expect(elevationColor(0)).toEqual(ELEVATION_RAMP[0]);
    expect(elevationColor(1)).toEqual(ELEVATION_RAMP[ELEVATION_RAMP.length - 1]);
    expect(elevationColor(-3)).toEqual(ELEVATION_RAMP[0]);
  });

  it("no layer colour is red", () => {
    for (const [r, g, b] of [...ELEVATION_RAMP, ...Object.values(SLOPE_COLORS)]) {
      // Red would be r high and g low; every colour here keeps g well above half of r.
      expect(g!).toBeGreaterThan(r! * 0.5);
      expect(b!).toBeLessThanOrEqual(255);
    }
  });

  it("slope classes follow slope_class_pct 2, 5, 10", () => {
    expect(slopeClassOf(0)).toBe("flat");
    expect(slopeClassOf(19)).toBe("flat");
    expect(slopeClassOf(20)).toBe("gentle");
    expect(slopeClassOf(49)).toBe("gentle");
    expect(slopeClassOf(50)).toBe("moderate");
    expect(slopeClassOf(99)).toBe("moderate");
    expect(slopeClassOf(100)).toBe("steep");
    expect(slopeClassOf(1000)).toBe("steep");
  });
});

describe("rasters", () => {
  it("elevation pixels: one RGBA per cell, row 0 north, low beige and high brown", () => {
    const f = eastward(3, 2, 100);
    const px = elevationRgba(f);
    expect(px.length).toBe(3 * 2 * 4);
    expect(Array.from(px.slice(0, 4))).toEqual([...ELEVATION_RAMP[0]!, 255]);
    expect(Array.from(px.slice(8, 12))).toEqual([
      ...ELEVATION_RAMP[ELEVATION_RAMP.length - 1]!,
      255,
    ]);
  });

  it("a flat field is drawn in one colour", () => {
    const px = elevationRgba(field(2, 2));
    expect(new Set(Array.from(px)).size).toBeLessThanOrEqual(4);
  });

  it("slope pixels take their class colour", () => {
    const f = field(4, 1, { slope: [0, 30, 70, 400] });
    const px = Array.from(slopeRgba(f));
    expect(px.slice(0, 4)).toEqual([...SLOPE_COLORS.flat, 255]);
    expect(px.slice(4, 8)).toEqual([...SLOPE_COLORS.gentle, 255]);
    expect(px.slice(8, 12)).toEqual([...SLOPE_COLORS.moderate, 255]);
    expect(px.slice(12, 16)).toEqual([...SLOPE_COLORS.steep, 255]);
  });

  it("image corners are the bbox from the north-west, clockwise", () => {
    expect(imageCorners(field(2, 2))).toEqual([
      [37.0, 37.01],
      [37.01, 37.01],
      [37.01, 37.0],
      [37.0, 37.0],
    ]);
  });

  it("elevation range in whole metres", () => {
    expect(elevationRange(eastward(3, 2, 125))).toEqual({ minM: 480, maxM: 505 });
    // 481.3 .. 493.8 m: no decimals.
    expect(elevationRange(field(2, 1, { elev_min_m: 481.3, elev: [0, 125] }))).toEqual({
      minM: 481,
      maxM: 494,
    });
  });
});

describe("contours", () => {
  it("1 m unless that draws more than 150 lines", () => {
    expect(contourInterval(eastward(3, 1, 500))).toBe(1);
    // 400 m of relief: 1 m would be 400 lines.
    expect(contourInterval(eastward(3, 1, 2000))).toBe(5);
    expect(contourInterval(field(2, 2))).toBe(1);
  });

  // A ~2 km square of 21 x 21 cells (~100 m each): flat within 500 m of the
  // centre (6 cells), `edgeDm` outside it; `centreDm` across the 500 m.
  function square(edgeDm: number, centreDm = 0): TerrainField {
    const n = 21;
    const elev = Array.from({ length: n * n }, (_, i) => {
      const dr = Math.floor(i / n) - 10;
      const dc = (i % n) - 10;
      return Math.hypot(dr, dc) <= 6 ? (dc + 10) * (centreDm / 10) : edgeDm;
    });
    return field(n, n, { bbox: [37.0, 37.0, 37.0225, 37.018], elev });
  }

  it("the interval follows the relief within 500 m of the parcel, not the whole square", () => {
    // 300 m of relief in the square, none at the parcel: 1 m (was 2 m).
    expect(centralRelief(square(3000))).toBe(0);
    expect(contourInterval(square(3000))).toBe(1);
    // 200 m of relief around the parcel itself: 2 m.
    expect(centralRelief(square(3000, 2000))).toBe(200);
    expect(contourInterval(square(3000, 2000))).toBe(2);
  });

  it("the whole square stays under the line cap", () => {
    // 1000 m of relief in the square: 1 m would be 1000 lines over the field.
    expect(contourInterval(square(10000))).toBe(2);
    expect(contours(square(10000), 2).features.length).toBeLessThanOrEqual(500);
  });

  it("an eastward plane gives north-south lines at whole metres", () => {
    // 5 columns, 0.5 m apart: 480.0 .. 482.0 m.
    const f = eastward(5, 4, 5);
    const fc = contours(f, 1);
    const levels = fc.features.map((x) => x.properties.elevation_m).sort();
    expect(levels).toEqual([481, 482]);
    const [w, , e] = f.bbox;
    const colLon = (c: number) => w + ((c + 0.5) / f.cols) * (e - w);
    const line481 = fc.features.find((x) => x.properties.elevation_m === 481)!;
    for (const seg of line481.geometry.coordinates) {
      for (const [lon] of seg) expect(lon).toBeCloseTo(colLon(2), 9);
    }
    // Spans every row gap: 3 segments.
    expect(line481.geometry.coordinates.length).toBe(3);
  });

  it("level 482 touches the top column exactly, levels are absolute metres", () => {
    const f = eastward(3, 2, 7, { elev_min_m: 480.4 });
    // 480.4, 481.1, 481.8: only 481 m crosses.
    expect(contours(f, 1).features.map((x) => x.properties.elevation_m)).toEqual([481]);
  });

  it("marks every fifth level major and nothing on a flat field", () => {
    const f = eastward(12, 2, 10, { elev_min_m: 0 });
    const fc = contours(f, 1);
    const major = fc.features
      .filter((x) => x.properties.major)
      .map((x) => x.properties.elevation_m);
    expect(major).toEqual([5, 10]);
    expect(contours(field(3, 3), 1).features).toEqual([]);
  });

  it("closes around a hill", () => {
    const elev = [0, 0, 0, 0, 20, 0, 0, 0, 0];
    const fc = contours(field(3, 3, { elev }), 1);
    const line = fc.features.find((x) => x.properties.elevation_m === 481)!;
    // Four squares around the peak, one segment each.
    expect(line.geometry.coordinates.length).toBe(4);
  });
});

describe("flowLines", () => {
  it("joins cells of acc >= 50 to their downstream neighbour", () => {
    // 3 x 3, east-flowing; the middle row gathers.
    const acc = [0, 0, 0, 60, 70, 80, 0, 0, 0];
    const f = field(3, 3, { acc, dir: Array(9).fill(90) });
    const fc = flowLines(f);
    // (1,0)->(1,1), (1,1)->(1,2); (1,2) flows out of the field.
    expect(fc.features.length).toBe(2);
    expect(fc.features.map((x) => x.properties.acc)).toEqual([60, 70]);
    const [w, s, e, n] = f.bbox;
    const centre = (r: number, c: number) => [
      w + ((c + 0.5) / 3) * (e - w),
      n - ((r + 0.5) / 3) * (n - s),
    ];
    expect(fc.features[0]!.geometry.coordinates).toEqual([centre(1, 0), centre(1, 1)]);
  });

  it("rounds the direction to the nearest of eight neighbours", () => {
    const acc = Array(9).fill(0);
    acc[4] = 90;
    const dir = Array(9).fill(0);
    dir[4] = 140; // SE
    const f = field(3, 3, { acc, dir });
    const [w, s, e, n] = f.bbox;
    const [, end] = flowLines(f).features[0]!.geometry.coordinates;
    expect(end).toEqual([w + (2.5 / 3) * (e - w), n - (2.5 / 3) * (n - s)]);
  });

  it("draws nothing below the threshold", () => {
    expect(flowLines(field(3, 3, { acc: Array(9).fill(49) })).features).toEqual([]);
  });
});

describe("parseTerrainLayers", () => {
  it("reads kot, egim and su", () => {
    expect(parseTerrainLayers("su,kot,isi,x")).toEqual(["water", "elevation"]);
    expect(parseTerrainLayers(undefined)).toEqual([]);
    expect(TERRAIN_LAYERS).toEqual(["elevation", "slope", "water"]);
  });
});
