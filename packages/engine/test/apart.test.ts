import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";
import type { ManifoldToplevel } from "manifold-3d";
import { SelfBuilding, spreadOut } from "../src/apart";
import { turnUpright } from "../src/controls";
import { defaultSolid, loadManifold, SolidComposer, type BuiltSolids } from "../src/build";
import type { SolidShape } from "../src/types";
import { inspect } from "./helpers";

let wasm: ManifoldToplevel;
let composer: SolidComposer;
let built: BuiltSolids;
const solids: SolidShape[] = [
  { ...defaultSolid("box", 0), size: [40, 40, 10], at: [0, 0, 5] },
  { ...defaultSolid("cylinder", 1), size: [10, 10, 30], at: [15, 0, 25] },
  { ...defaultSolid("sphere", 7), size: [10, 10, 10], at: [15, 0, 46] },
  { ...defaultSolid("cylinder", 9), hole: true, size: [6, 6, 40], at: [-10, 0, 5] },
];
beforeAll(async () => {
  wasm = await loadManifold();
  composer = new SolidComposer(wasm);
  built = composer.compose(solids, undefined, true);
  return () => composer.dispose();
});

const positions = (geometry: THREE.BufferGeometry) => geometry.attributes.position.array as Float32Array;
function boxOf(geometry: THREE.BufferGeometry, partOf: Int32Array, id: number) {
  const box = new THREE.Box3();
  const point = new THREE.Vector3();
  partOf.forEach((part, v) => { if (part === id) box.expandByPoint(point.fromBufferAttribute(geometry.attributes.position, v)); });
  return box;
}

describe("exploded view", () => {
  it("moves each solid away from the middle of the floor, whole and unchanged", () => {
    const apart = spreadOut(built, 1);
    // The floor is at 0 and its middle at 0, 0
    const [before, after] = [1, 7].map((id) => [boxOf(built.geometry!, built.partOf, id), boxOf(apart.geometry!, apart.partOf, id)]);
    for (const [from, to] of [before, after]) {
      const [c0, c1] = [from.getCenter(new THREE.Vector3()), to.getCenter(new THREE.Vector3())];
      expect(c1.distanceTo(c0.multiplyScalar(2))).toBeLessThan(0.01);
      expect(to.getSize(new THREE.Vector3()).distanceTo(from.getSize(new THREE.Vector3()))).toBeLessThan(0.001);
    }
    expect(inspect(apart.geometry!)).toMatchObject({ openEdges: 0 });
    expect(inspect(apart.geometry!).volume).toBeCloseTo(inspect(built.geometry!).volume, 0);
    // Nothing goes through the floor, and the frame of the selection follows
    expect(apart.box.min.z).toBeGreaterThan(-0.001);
    expect(apart.bounds.get(7)!.getCenter(new THREE.Vector3()).z).toBeCloseTo(92, 1);
  });

  it("leaves the original alone", () => {
    const copy = positions(built.geometry!).slice();
    spreadOut(built, 2);
    expect(positions(built.geometry!)).toEqual(copy);
  });
});

describe("a structure that builds itself", () => {
  it("turns like on a turntable: its floor never tips over", () => {
    const lean = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.5, -0.6, 0));
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(lean);
    for (const rotY of [0, 1, 2, 3, 4, 5, 6]) {
      const turned = turnUpright({ rotX: 0, rotY, rotZ: 0 }, lean, new THREE.Quaternion());
      expect(up.clone().applyQuaternion(turned).distanceTo(up)).toBeLessThan(1e-9);
      expect(turned.angleTo(new THREE.Quaternion())).toBeCloseTo(Math.min(rotY, 2 * Math.PI - rotY), 6);
    }
  });

  it("starts from nothing, ends exactly in place, and leaves again", () => {
    const show = new SelfBuilding(built);
    const rest = positions(built.geometry!);
    show.pose(0);
    expect(Math.abs(inspect(show.geometry).volume)).toBeLessThan(0.001);
    show.pose(0.7);
    expect(positions(show.geometry)).toEqual(rest);
    show.pose(0.9999);
    expect(Math.abs(inspect(show.geometry).volume)).toBeLessThan(1);
    // Any moment can follow any other
    show.pose(0.7);
    expect(positions(show.geometry)).toEqual(rest);
    show.dispose();
  });

  it("goes from the ground up, and only sends what moved to the graphics card", () => {
    const show = new SelfBuilding(built);
    const arrived = (id: number) => {
      for (let share = 0; share < 0.62; share += 0.005) {
        show.pose(share);
        const [now, end] = [boxOf(show.geometry, built.partOf, id), built.bounds.get(id)!];
        if (now.getSize(new THREE.Vector3()).x > 0.1 && now.min.distanceTo(end.min) < 0.05) return share;
      }
      return Infinity;
    };
    const times = [0, 1, 7].map(arrived);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(times[2]).toBeLessThan(0.63);
    show.pose(0.7);
    const { version } = show.geometry.attributes.position as THREE.BufferAttribute;
    show.pose(0.75);
    expect((show.geometry.attributes.position as THREE.BufferAttribute).version).toBe(version);
    show.dispose();
  });
});
