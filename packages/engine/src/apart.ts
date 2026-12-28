/**
 * =============================================================================
 * Solids Taken Apart
 * =============================================================================
 *
 * The exploded view, where every solid moves away from the middle, and the
 * animation in which a structure builds itself, one solid after the other. Both
 * need solids that were left side by side: once joined, what was hidden
 * between them is gone.
 *
 * @packageDocumentation
 */

import * as THREE from "three";
import type { BuiltSolids } from "./build";

/** The vertices of one solid: they follow each other */
interface Range {
  start: number;
  end: number;
  center: THREE.Vector3;
  /** The height of its foot, over the height of everything */
  foot: number;
}

function rangesOf({ partOf, bounds, box }: BuiltSolids): Range[] {
  const ranges: Range[] = [];
  const height = Math.max(1e-6, box.max.z - box.min.z);
  for (let v = 0, start = 0; v < partOf.length; v++) {
    if (v + 1 < partOf.length && partOf[v + 1] === partOf[start]) continue;
    const own = bounds.get(partOf[start]) ?? box;
    ranges.push({ start, end: v + 1, center: own.getCenter(new THREE.Vector3()), foot: (own.min.z - box.min.z) / height });
    start = v + 1;
  }
  return ranges;
}

/** The point everything moves away from: under the middle, so that nothing sinks into the floor */
const anchorOf = ({ box }: BuiltSolids) => new THREE.Vector3((box.min.x + box.max.x) / 2, (box.min.y + box.max.y) / 2, box.min.z);

/**
 * The solids at a distance from each other. At `amount` 1, their middles are
 * twice as far from the center as they were.
 */
export function spreadOut(built: BuiltSolids, amount: number): BuiltSolids {
  if (!built.geometry) return built;
  const geometry = built.geometry.clone();
  const position = geometry.attributes.position.array as Float32Array;
  const anchor = anchorOf(built);
  const away = (center: THREE.Vector3) => center.clone().sub(anchor).multiplyScalar(amount);
  for (const { start, end, center } of rangesOf(built)) {
    const { x, y, z } = away(center);
    for (let i = start * 3; i < end * 3; i += 3) {
      position[i] += x;
      position[i + 1] += y;
      position[i + 2] += z;
    }
  }
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  const bounds = new Map([...built.bounds].map(([id, own]) => [id, own.clone().translate(away(own.getCenter(new THREE.Vector3())))]));
  return { ...built, geometry, bounds, box: geometry.boundingBox!.clone(), holes: [] };
}

/** Shares of the cycle: everything has landed, then it goes away again */
const LANDED = 0.62;
const LEAVING = 0.9;
/** How long one solid takes to land, as a share of the cycle */
const FLIGHT = 0.09;

/** Lands a little too deep, then comes back */
const settle = (u: number) => 1 + 1.9 * (u - 1) ** 3 + 0.9 * (u - 1) ** 2;

/** A structure that builds itself from the ground up. */
export class SelfBuilding {
  readonly geometry: THREE.BufferGeometry;
  private readonly rest: Float32Array;
  private readonly ranges: (Range & { delay: number; push: THREE.Vector3; seen: number })[];

  constructor(built: BuiltSolids) {
    this.geometry = built.geometry!.clone();
    this.rest = built.geometry!.attributes.position.array as Float32Array;
    const anchor = anchorOf(built);
    const size = built.box.getSize(new THREE.Vector3());
    const ranges = rangesOf(built).sort((a, b) => a.foot - b.foot || a.start - b.start);
    this.ranges = ranges.map((range, i) => ({
      ...range,
      // By height, but also in turn: a floor of a hundred solids does not land at once
      delay: (0.35 * range.foot + (0.65 * i) / Math.max(1, ranges.length - 1)) * (LANDED - FLIGHT),
      push: new THREE.Vector3((range.center.x - anchor.x) * 0.35, (range.center.y - anchor.y) * 0.35, size.z * 0.55),
      seen: 1,
    }));
    // It stays the same all along, so that shadows and framing do not jump
    const box = built.box.clone().expandByVector(size.clone().multiplyScalar(0.2));
    box.min.z = built.box.min.z;
    box.max.z += size.z * 0.35;
    this.geometry.boundingBox = box;
    this.geometry.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
    (this.geometry.attributes.position as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
  }

  /** Put every solid where it is at `share` of the cycle, from 0 to 1. */
  pose(share: number) {
    const attribute = this.geometry.attributes.position as THREE.BufferAttribute;
    const position = attribute.array as Float32Array;
    const { rest } = this;
    let from = Infinity, to = 0;
    for (const range of this.ranges) {
      const { start, end, center, delay, push } = range;
      const landing = THREE.MathUtils.clamp((share - delay) / FLIGHT, 0, 1);
      const leaving = THREE.MathUtils.clamp((share - LEAVING - (1 - range.foot) * 0.03) / 0.06, 0, 1);
      const there = Math.min(landing, 1 - leaving);
      if (there === range.seen) continue;
      range.seen = there;
      from = Math.min(from, start);
      to = Math.max(to, end);
      const far = there === 0 || there === 1 ? 1 - there : 1 - settle(there);
      const scale = Math.min(1, there * 2.5);
      const [x, y, z] = [center.x * (1 - scale) + push.x * far, center.y * (1 - scale) + push.y * far, center.z * (1 - scale) + push.z * far];
      for (let i = start * 3; i < end * 3; i += 3) {
        position[i] = rest[i] * scale + x;
        position[i + 1] = rest[i + 1] * scale + y;
        position[i + 2] = rest[i + 2] * scale + z;
      }
    }
    if (to === 0) return;
    attribute.clearUpdateRanges();
    attribute.addUpdateRange(from * 3, (to - from) * 3);
    attribute.needsUpdate = true;
  }

  dispose() {
    this.geometry.dispose();
  }
}
