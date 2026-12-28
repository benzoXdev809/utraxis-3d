/**
 * =============================================================================
 * Messages of the Joining Worker
 * =============================================================================
 *
 * What `joiner.ts` and `build-worker.ts` send each other. Apart from both: the
 * worker must not import the file that starts it, or a bundler goes round in
 * circles.
 *
 * @packageDocumentation
 */

import * as THREE from "three";
import type { ArtMesh } from "./art-mesh";
import type { BuiltSolids } from "./build";
import type { SolidShape } from "./types";

type Numbers = Float32Array | Uint32Array;
type Box = [number[], number[]];

interface PackedGeometry {
  attributes: [string, Float32Array, number][];
  index: Numbers | null;
}

/** A result as a message: plain arrays, handed over without a copy */
export interface PackedSolids extends Omit<BuiltSolids, "geometry" | "bounds" | "holes" | "box"> {
  geometry: PackedGeometry | null;
  bounds: [number, Box][];
  holes: { id: number; geometry: PackedGeometry }[];
  box: Box;
}

export interface JoinRequest {
  id: number;
  solids: SolidShape[];
  art: Map<string, ArtMesh>;
  /** Folder of the geometry kernel, when it is not where the bundler puts it */
  manifold: string;
}

export type JoinAnswer = { id: number; built: PackedSolids } | { id: number; error: string };

const packBox = ({ min, max }: THREE.Box3): Box => [min.toArray(), max.toArray()];
const unpackBox = ([min, max]: Box) => new THREE.Box3(new THREE.Vector3(...min), new THREE.Vector3(...max));

function packGeometry(geometry: THREE.BufferGeometry): PackedGeometry {
  return {
    attributes: Object.entries(geometry.attributes).map(([name, { array, itemSize }]) => [name, array as Float32Array, itemSize]),
    index: (geometry.index?.array as Numbers | undefined) ?? null,
  };
}

function unpackGeometry({ attributes, index }: PackedGeometry): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  for (const [name, array, size] of attributes) geometry.setAttribute(name, new THREE.BufferAttribute(array, size));
  if (index) geometry.setIndex(new THREE.BufferAttribute(index, 1));
  return geometry;
}

export function packSolids(built: BuiltSolids): { packed: PackedSolids; buffers: ArrayBuffer[] } {
  const packed: PackedSolids = {
    ...built,
    geometry: built.geometry && packGeometry(built.geometry),
    bounds: [...built.bounds].map(([id, box]) => [id, packBox(box)]),
    holes: built.holes.map(({ id, geometry }) => ({ id, geometry: packGeometry(geometry) })),
    box: packBox(built.box),
  };
  const buffers = new Set<ArrayBuffer>([packed.partOf.buffer as ArrayBuffer]);
  for (const geometry of [packed.geometry, ...packed.holes.map((hole) => hole.geometry)]) {
    if (!geometry) continue;
    for (const [, array] of geometry.attributes) buffers.add(array.buffer as ArrayBuffer);
    if (geometry.index) buffers.add(geometry.index.buffer as ArrayBuffer);
  }
  return { packed, buffers: [...buffers] };
}

export function unpackSolids(packed: PackedSolids): BuiltSolids {
  const geometry = packed.geometry && unpackGeometry(packed.geometry);
  geometry?.computeBoundingBox();
  geometry?.computeBoundingSphere();
  return {
    ...packed,
    geometry,
    bounds: new Map(packed.bounds.map(([id, box]) => [id, unpackBox(box)])),
    holes: packed.holes.map((hole) => ({ id: hole.id, geometry: unpackGeometry(hole.geometry) })),
    box: unpackBox(packed.box),
  };
}
