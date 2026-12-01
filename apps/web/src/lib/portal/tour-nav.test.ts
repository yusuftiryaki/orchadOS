import { describe, expect, it } from "vitest";
import type { Position } from "@/lib/map/geo";
import { azimuthDeg, distanceM, neighbourPanoramas, type TourPanorama } from "./tour";
import {
  chevronPolygon,
  destination,
  groundDisc,
  groundDistance,
  groundTarget,
  groundToSphere,
  keepHeading,
  stepTarget,
  walkMotion,
  walkScale,
} from "./tour-nav";

const ORIGIN: Position = [37.38, 37.06];
const M_PER_DEG_LAT = 111_195;

// A point `east`, `north` metres from ORIGIN.
function at(east: number, north: number): Position {
  return [
    ORIGIN[0] + east / (M_PER_DEG_LAT * Math.cos((ORIGIN[1] * Math.PI) / 180)),
    ORIGIN[1] + north / M_PER_DEG_LAT,
  ];
}

function pano(id: string, east: number, north: number, headingDeg = 0): TourPanorama {
  return {
    id,
    position: at(east, north),
    headingDeg,
    fullAssetId: `${id}-full`,
    previewAssetId: null,
  };
}

describe("ground geometry", () => {
  it("projects ground points onto the sphere", () => {
    const ahead = groundToSphere(0, 1.8, 0, 1.8);
    expect(ahead.yawDeg).toBeCloseTo(0);
    expect(ahead.pitchDeg).toBeCloseTo(-45);
    const right = groundToSphere(90, 0, 2, 1.8);
    expect(right.yawDeg).toBeCloseTo(180);
    const behind = groundToSphere(170, 1, 0, 1.8);
    expect(behind.yawDeg).toBeCloseTo(170);
  });

  it("finds the ground distance below the horizon only", () => {
    expect(groundDistance(-45, 1.8)).toBeCloseTo(1.8);
    expect(groundDistance(-10, 1.8)).toBeCloseTo(1.8 / Math.tan((10 * Math.PI) / 180));
    expect(groundDistance(0, 1.8)).toBeNull();
    expect(groundDistance(10, 1.8)).toBeNull();
    // Too far towards the horizon.
    expect(groundDistance(-2, 1.8)).toBeNull();
    expect(groundDistance(-2, 1.8, { maxM: 100 })).toBeCloseTo(51.5, 0);
  });

  it("lays a chevron on the ground pointing along its direction", () => {
    const chevron = chevronPolygon(30, 1.8);
    expect(chevron).toHaveLength(4);
    const [tip, right, notch, left] = chevron;
    // The tip lies straight along the direction, farther than the notch.
    expect(tip.yawDeg).toBeCloseTo(30);
    expect(notch.yawDeg).toBeCloseTo(30);
    expect(tip.pitchDeg).toBeGreaterThan(notch.pitchDeg);
    // The wings sit symmetrically to the right and left.
    expect(right.yawDeg - 30).toBeCloseTo(30 - left.yawDeg);
    expect(right.yawDeg).toBeGreaterThan(30);
    // All on the ground, below the horizon.
    for (const p of chevron) expect(p.pitchDeg).toBeLessThan(-25);
  });

  it("draws the disc around the ground point", () => {
    const disc = groundDisc(-45, 5, 1.8, { steps: 8 });
    expect(disc).toHaveLength(8);
    const pitches = disc.map((p) => p.pitchDeg);
    const centre = -Math.atan2(1.8, 5) / (Math.PI / 180);
    expect(Math.max(...pitches)).toBeGreaterThan(centre);
    expect(Math.min(...pitches)).toBeLessThan(centre);
    const yaws = disc.map((p) => p.yawDeg);
    expect(Math.max(...yaws)).toBeGreaterThan(-45);
    expect(Math.min(...yaws)).toBeLessThan(-45);
  });

  it("goes a distance along an azimuth", () => {
    const p = destination(ORIGIN, 60, 25);
    expect(distanceM(ORIGIN, p)).toBeCloseTo(25, 2);
    expect(azimuthDeg(ORIGIN, p)).toBeCloseTo(60, 2);
  });
});

describe("walking", () => {
  // A row going north every 4 m, and the next row 6 m east.
  const here = pano("here", 0, 0, 90);
  const row = [
    here,
    pano("n1", 0, 4, 0),
    pano("n2", 0, 8, 0),
    pano("s1", 0, -4, 180),
    pano("e1", 6, 0, 90),
  ];

  it("walks to the panorama nearest the clicked ground point", () => {
    // Heading 90°: yaw -90° looks north. 7.5 m north: n2.
    const far = groundTarget(row, here, -90, 7.5)!;
    expect(far.panorama.id).toBe("n2");
    expect(far.distanceM).toBeCloseTo(8, 1);
    expect(far.yawDeg).toBeCloseTo(-90, 0);
    // East (yaw 0) 5 m: the next row.
    expect(groundTarget(row, here, 0, 5)!.panorama.id).toBe("e1");
    // South, behind: yaw 90°.
    expect(groundTarget(row, here, 90, 3.5)!.panorama.id).toBe("s1");
  });

  it("forgives far clicks more (panoramas 20 m apart)", () => {
    const far = [here, pano("n20", 0, 20, 0)];
    // 7 m short of it: beyond the 6 m radius, within 60% of 13 m.
    expect(groundTarget(far, here, -90, 13)!.panorama.id).toBe("n20");
    // Nearer, the radius stays 6 m: 12 m short of it is too far.
    expect(groundTarget(far, here, -90, 8)).toBeNull();
  });

  it("does not walk at one's feet or where no panorama is near", () => {
    expect(groundTarget(row, here, -90, 1.2)).toBeNull();
    // West: nothing within the pick radius.
    expect(groundTarget(row, here, 180, 12)).toBeNull();
    expect(groundTarget([here], here, 0, 5)).toBeNull();
  });

  it("steps to the neighbour ahead or behind the view", () => {
    const neighbours = neighbourPanoramas(row, here);
    // Looking north (yaw -90): ahead n1, behind s1.
    expect(stepTarget(neighbours, -90, 1)!.panorama.id).toBe("n1");
    expect(stepTarget(neighbours, -90, -1)!.panorama.id).toBe("s1");
    // Looking north-east, between n1 and e1: the closer in angle wins.
    expect(stepTarget(neighbours, -50, 1)!.panorama.id).toBe("n1");
    expect(stepTarget(neighbours, -40, 1)!.panorama.id).toBe("e1");
    // Looking west: nothing ahead within the cone.
    expect(stepTarget(neighbours, 180, 1)).toBeNull();
  });

  it("keeps the compass direction of the view", () => {
    // Looking east (heading 90 + yaw 0); the next panorama faces north.
    expect(keepHeading({ headingDeg: 90 }, 0, { headingDeg: 0 })).toBeCloseTo(90);
    expect(keepHeading({ headingDeg: 350 }, 20, { headingDeg: 10 })).toBeCloseTo(0);
    expect(keepHeading({ headingDeg: 0 }, 170, { headingDeg: -30 })).toBeCloseTo(-160);
  });

  it("moves the old view along the walk", () => {
    expect(walkMotion(10, 40)).toBe("forward");
    expect(walkMotion(-170, 170)).toBe("forward");
    expect(walkMotion(0, 180)).toBe("back");
    expect(walkMotion(0, 90)).toBe("side");
    expect(walkScale(0)).toBeCloseTo(1.3);
    expect(walkScale(4)).toBeGreaterThan(walkScale(2));
    expect(walkScale(50)).toBe(walkScale(10));
  });
});
