import * as THREE from "three";
import { describe, expect, it } from "vitest";
import type { AdviceTree } from "@/lib/pruning/advice";
import { TreeWood } from "./tree-wood";

const tree: AdviceTree = {
  id: "t",
  code: "S1-1",
  en: [0, 0],
  segments: [
    [0, 0, 0, 0, 0, 1000, 40, -1],
    [0, 0, 1000, 300, 0, 1500, 12, 0],
    [0, 0, 1000, -300, 0, 1500, 12, 1],
  ],
  suggestions: ["a", "b"].map((id) => ({
    id,
    node: 0,
    cutMm: [0, 0, 1000] as [number, number, number],
    diameterMm: 24,
    lengthM: 0,
    volumeShare: 0,
    probability: 0,
    reasons: [],
  })),
};

const meshes = (w: TreeWood) => w.group.children.filter((c) => c instanceof THREE.InstancedMesh);

describe("TreeWood", () => {
  it("draws the standing wood unless told not to", () => {
    expect(meshes(new TreeWood(tree, { opacity: 1 }))).toHaveLength(3);
    expect(meshes(new TreeWood(tree, { opacity: 1, skeleton: false }))).toHaveLength(2);
  });

  it("draws suggestions behind the trunk faint", () => {
    const wood = new TreeWood(tree, { opacity: 1, skeleton: false });
    wood.setBehind(new Set(["b"]));
    const opacity = (id: string) =>
      wood.group.children
        .filter((c) => c.userData.suggestion === id)
        .map((c) => ((c as THREE.Mesh).material as THREE.Material).opacity);
    expect(opacity("a")).toEqual([1, 1]);
    expect(opacity("b")).toEqual([0.35, 0.35]);
    wood.setBehind(new Set());
    expect(opacity("b")).toEqual([1, 1]);
  });
});
