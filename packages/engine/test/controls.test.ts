import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { getPose, Pace, reliefMatrix, turnUpright } from "../src/controls";
import { getAnimationCycle } from "../src/types";

const verdicts = (deltas: number[]) => {
  const pace = new Pace();
  return deltas.map((delta) => pace.read(delta));
};

describe("a slow device", () => {
  it("is known after three late images in a row", () => {
    expect(verdicts([0.2, 0.2, 0.2, 0.2])).toEqual([null, null, "crawling", "crawling"]);
  });

  it("is not one that stalled while shaders were made, nor one at 15 images per second", () => {
    expect(verdicts([1.8, 0.4, 1 / 60, 0.3, 1 / 60, 1 / 60])).not.toContain("crawling");
    expect(verdicts(Array(100).fill(1 / 15))).not.toContain("crawling");
  });

  it("is quick after all once twenty images follow each other closely", () => {
    const after = verdicts([0.5, 0.5, 0.5, ...Array(20).fill(1 / 60)]);
    expect(after.indexOf("quick")).toBe(22);
    expect(verdicts(Array(200).fill(1 / 15))).not.toContain("quick");
  });
});

describe("an object on a turntable", () => {
  it("keeps its vertical axis where it leans, all the way round", () => {
    const lean = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.5, -0.7, 0));
    const axis = new THREE.Vector3(0, 1, 0).applyQuaternion(lean);
    for (let rotY = 0; rotY < 6.3; rotY += 0.7) {
      const turned = axis.clone().applyQuaternion(turnUpright({ rotX: 0, rotY, rotZ: 0 }, lean, new THREE.Quaternion()));
      expect(turned.distanceTo(axis)).toBeLessThan(1e-9);
    }
  });
});

describe("from flat to 3D", () => {
  const view = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.5, -0.7, 0));
  /** Where a point of the shape ends up, once the shape has its own rotation */
  const place = (relief: number, point: THREE.Vector3) =>
    point.clone().applyQuaternion(view).applyMatrix4(reliefMatrix(relief, view, new THREE.Matrix4()));

  it("faces the viewer without thickness, then is exactly the shape as it is", () => {
    const corner = new THREE.Vector3(1, 2, 3);
    expect(place(0, corner).distanceTo(new THREE.Vector3(1, 2, 0.06))).toBeLessThan(1e-9);
    expect(place(1, corner).distanceTo(corner.clone().applyQuaternion(view))).toBeLessThan(1e-9);
  });

  it("starts flat, stays thick for half of the time, and closes its loop", () => {
    const cycle = getAnimationCycle("rise")!;
    const at = (share: number) => getPose("rise", cycle * share, 1);
    for (const key of ["relief", "rotY"] as const) expect(at(0)[key]).toBeCloseTo(at(1)[key], 12);
    expect(at(0).relief).toBeCloseTo(0, 12);
    expect(at(0.5).relief).toBe(1);
    let last = at(0);
    for (let share = 0.005; share <= 1; share += 0.005) {
      const pose = at(share);
      expect(pose.relief).toBeGreaterThan(-1e-9);
      expect(pose.relief).toBeLessThan(1.15);
      // Nothing jumps
      expect(Math.abs(pose.relief - last.relief)).toBeLessThan(0.12);
      expect(Math.abs(pose.rotY - last.rotY)).toBeLessThan(0.05);
      last = pose;
    }
  });
});
