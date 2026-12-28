/**
 * =============================================================================
 * Surface
 * =============================================================================
 *
 * A finely cut, colored copy of the meshes on screen, independent from React.
 * Painting and mosaics both work on it: every vertex knows its position, its
 * normal, its color as it is shown and the part it belongs to.
 *
 * @packageDocumentation
 */

import * as THREE from "three";
import { PART_STRIDE, type Placement } from "./arrange";
import { Buffer32, cut } from "./cut";

/** One mesh of the shape on screen. */
export interface SurfaceInput {
  /** Indexed geometry with normals. Only its draw range is read */
  geometry: THREE.BufferGeometry;
  /** From the geometry to the shape */
  matrix: THREE.Matrix4;
  material: THREE.Material;
  partOf: (vertex: number) => number;
  /** How far a part has been turned around the Z axis of the shape, in radians */
  turnOf?: (part: number) => number;
}

export interface SurfaceMesh {
  vertexStart: number;
  vertexCount: number;
  indexStart: number;
  indexCount: number;
}

export interface Surface {
  positions: Float32Array;
  normals: Float32Array;
  /** Where every vertex was before the shape was modeled: what paint is stored against */
  rest: Float32Array;
  restNormals: Float32Array;
  /** Sends a point from where it was to where it is, when the shape is modeled */
  place?: Placement;
  /** Color as shown, without light, in linear RGB */
  colors: Float32Array;
  /** Texture coordinates, and the colors that the mesh had per vertex */
  uvs: Float32Array;
  shades: Float32Array;
  parts: Int32Array;
  index: Uint32Array;
  /** Where each input mesh ended up, in the same order */
  meshes: SurfaceMesh[];
  /** Box of every part, before it was turned: what paint is placed against */
  boxes: Map<number, THREE.Box3>;
  /** Angle of the turned parts */
  turns: Map<number, number>;
  bounds: THREE.Box3;
  /** Largest side */
  size: number;
  /** Longest edge after cutting */
  spacing: number;
}

const Z = new THREE.Vector3(0, 0, 1);
/** position, normal, uv, color, position before modeling, normal before modeling */
const STRIDE = 17;

/** Edges are cut until they are this short, relative to the largest side */
export const SURFACE_DETAIL = 1 / 180;
/** Huge shapes are cut less, so that memory and time stay reasonable */
const MAX_TRIANGLES = 420_000;

// ---------------------------------------------------------------------------
// Colors
// ---------------------------------------------------------------------------

/** Reads the color of a texture at a point of the surface. */
export function textureSampler(map: THREE.Texture | null | undefined): ((u: number, v: number, target: THREE.Color) => THREE.Color) | null {
  const image = map?.image as (CanvasImageSource & { width: number; height: number }) | undefined;
  if (!map || !image?.width || typeof document === "undefined") return null;
  const scale = Math.min(1, 1024 / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  const width = (canvas.width = Math.max(1, Math.round(image.width * scale)));
  const height = (canvas.height = Math.max(1, Math.round(image.height * scale)));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  let data: Uint8ClampedArray;
  try {
    context.drawImage(image, 0, 0, width, height);
    data = context.getImageData(0, 0, width, height).data;
  } catch {
    return null; // compressed textures and images from other sites cannot be read
  }
  map.updateMatrix();
  const point = new THREE.Vector2();
  return (u, v, target) => {
    // Includes the repeat, the wrapping and the direction of the rows
    map.transformUv(point.set(u, v));
    const x = Math.min(width - 1, Math.max(0, Math.floor(point.x * width)));
    const y = Math.min(height - 1, Math.max(0, Math.floor(point.y * height)));
    const i = (y * width + x) * 4;
    return target.setRGB(data[i] / 255, data[i + 1] / 255, data[i + 2] / 255, THREE.SRGBColorSpace);
  };
}

// ---------------------------------------------------------------------------
// Building
// ---------------------------------------------------------------------------

export function buildSurface(inputs: SurfaceInput[], detail = SURFACE_DETAIL, place?: Placement): Surface {
  const bounds = new THREE.Box3();
  const point = new THREE.Vector3();
  const corner = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  let area = 0;
  const drawn = inputs.map((input) => {
    const { geometry, matrix } = input;
    const position = geometry.attributes.position as THREE.BufferAttribute;
    const count = Math.min(geometry.index!.count, geometry.drawRange.start + geometry.drawRange.count);
    const index = new Uint32Array((geometry.index!.array as ArrayLike<number>) as never).slice(geometry.drawRange.start, count);
    // A mirrored copy turns its triangles inside out
    if (matrix.determinant() < 0) {
      for (let t = 0; t < index.length; t += 3) [index[t + 1], index[t + 2]] = [index[t + 2], index[t + 1]];
    }
    for (let t = 0; t < index.length; t += 3) {
      for (let k = 0; k < 3; k++) bounds.expandByPoint(corner[k].fromBufferAttribute(position, index[t + k]).applyMatrix4(matrix));
      area += point.subVectors(corner[1], corner[0]).cross(corner[2].sub(corner[0])).length() / 2;
    }
    return index;
  });

  const extent = bounds.isEmpty() ? new THREE.Vector3() : bounds.getSize(new THREE.Vector3());
  const size = Math.max(extent.x, extent.y, extent.z) || 1;
  // Halving edges leaves about 0.15 × limit² of area per triangle
  const limit = Math.max(size * detail, Math.sqrt(area / (MAX_TRIANGLES * 0.15)));

  const all = {
    positions: [] as Float32Array[], normals: [] as Float32Array[], colors: [] as Float32Array[],
    rest: [] as Float32Array[], restNormals: [] as Float32Array[],
    uvs: [] as Float32Array[], shades: [] as Float32Array[],
    parts: [] as number[], index: [] as Uint32Array[], meshes: [] as SurfaceMesh[],
  };
  let vertexStart = 0;
  let indexStart = 0;
  const color = new THREE.Color();
  const tint = new THREE.Color();

  inputs.forEach((input, n) => {
    const { geometry, matrix, material, partOf } = input;
    const { position, normal, uv, color: shade, rest, restNormal } = geometry.attributes as Record<string, THREE.BufferAttribute | undefined>;
    // Only the vertices that are drawn
    const renumber = new Int32Array(position!.count).fill(-1);
    const vertices = new Buffer32(Float32Array, drawn[n].length * STRIDE);
    const parts: number[] = [];
    const normalMatrix = new THREE.Matrix3().getNormalMatrix(matrix);
    const index = drawn[n].map((old) => {
      if (renumber[old] >= 0) return renumber[old];
      vertices.reserve(STRIDE);
      const out = vertices.data;
      const at = vertices.length;
      point.fromBufferAttribute(position!, old).applyMatrix4(matrix).toArray(out, at);
      if (normal) point.fromBufferAttribute(normal, old).applyMatrix3(normalMatrix).normalize().toArray(out, at + 3);
      out[at + 6] = uv ? uv.getX(old) : 0;
      out[at + 7] = uv ? uv.getY(old) : 0;
      out[at + 8] = shade ? shade.getX(old) : 1;
      out[at + 9] = shade ? shade.getY(old) : 1;
      out[at + 10] = shade ? shade.getZ(old) : 1;
      // A modeled mesh says where it came from; any other one is where it was
      if (rest && restNormal) {
        point.fromBufferAttribute(rest, old).toArray(out, at + 11);
        point.fromBufferAttribute(restNormal, old).toArray(out, at + 14);
      } else {
        for (let k = 0; k < 6; k++) out[at + 11 + k] = out[at + k];
      }
      vertices.length += STRIDE;
      parts.push(partOf(old));
      return (renumber[old] = parts.length - 1);
    });

    const fine = cut(vertices, STRIDE, parts, index, limit);
    const count = parts.length;
    const data = vertices.data;
    const positions = new Float32Array(count * 3);
    const normals = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const before = new Float32Array(count * 3);
    const beforeNormals = new Float32Array(count * 3);
    const uvs = new Float32Array(count * 2);
    const shades = new Float32Array(count * 3);
    const surfaceMaterial = material as THREE.MeshStandardMaterial;
    const sample = uv ? textureSampler(surfaceMaterial.map) : null;
    const base = surfaceMaterial.color ?? new THREE.Color("#ffffff");
    const useShade = surfaceMaterial.vertexColors && !!shade;
    for (let i = 0; i < count; i++) {
      const at = i * STRIDE;
      positions[i * 3] = data[at];
      positions[i * 3 + 1] = data[at + 1];
      positions[i * 3 + 2] = data[at + 2];
      const length = Math.hypot(data[at + 3], data[at + 4], data[at + 5]) || 1;
      normals[i * 3] = data[at + 3] / length;
      normals[i * 3 + 1] = data[at + 4] / length;
      normals[i * 3 + 2] = data[at + 5] / length;
      uvs[i * 2] = data[at + 6];
      uvs[i * 2 + 1] = data[at + 7];
      for (let k = 0; k < 3; k++) {
        shades[i * 3 + k] = data[at + 8 + k];
        before[i * 3 + k] = data[at + 11 + k];
        beforeNormals[i * 3 + k] = data[at + 14 + k];
      }
      color.copy(base);
      if (useShade) color.multiply(tint.setRGB(data[at + 8], data[at + 9], data[at + 10]));
      if (sample) color.multiply(sample(data[at + 6], data[at + 7], tint));
      color.toArray(colors, i * 3);
    }

    all.positions.push(positions);
    all.normals.push(normals);
    all.colors.push(colors);
    all.rest.push(before);
    all.uvs.push(uvs);
    all.shades.push(shades);
    all.restNormals.push(beforeNormals);
    for (const part of parts) all.parts.push(part);
    all.index.push(fine.map((i) => i + vertexStart));
    all.meshes.push({ vertexStart, vertexCount: count, indexStart, indexCount: fine.length });
    vertexStart += count;
    indexStart += fine.length;
  });

  const join = <T extends Float32Array | Uint32Array>(type: new (size: number) => T, chunks: T[]) => {
    const result = new type(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
    let offset = 0;
    for (const chunk of chunks) {
      result.set(chunk as never, offset);
      offset += chunk.length;
    }
    return result;
  };

  const positions = join(Float32Array, all.positions);
  const rest = join(Float32Array, all.rest);
  const parts = Int32Array.from(all.parts);
  const boxes = new Map<number, THREE.Box3>();
  const turns = new Map<number, number>();
  for (const { turnOf } of inputs) {
    if (!turnOf) continue;
    for (const part of new Set(parts)) {
      const angle = turnOf(part % PART_STRIDE);
      if (angle) turns.set(part, angle);
    }
  }
  for (let i = 0; i < parts.length; i++) {
    let box = boxes.get(parts[i]);
    if (!box) boxes.set(parts[i], (box = new THREE.Box3()));
    point.fromArray(rest, i * 3);
    const angle = turns.get(parts[i]);
    if (angle) point.applyAxisAngle(Z, -angle);
    box.expandByPoint(point);
  }

  return {
    positions,
    normals: join(Float32Array, all.normals),
    rest,
    restNormals: join(Float32Array, all.restNormals),
    place,
    colors: join(Float32Array, all.colors),
    uvs: join(Float32Array, all.uvs),
    shades: join(Float32Array, all.shades),
    parts,
    index: join(Uint32Array, all.index),
    meshes: all.meshes,
    boxes,
    turns,
    bounds,
    size,
    spacing: limit,
  };
}

// ---------------------------------------------------------------------------
// Neighbors
// ---------------------------------------------------------------------------

/** Points of a surface, found by their place. */
export interface Grid {
  /** Call `visit` for every vertex closer than `radius` */
  near: (x: number, y: number, z: number, radius: number, visit: (vertex: number, distance: number) => void) => void;
}

export function buildGrid({ positions, bounds, size }: Surface): Grid {
  const count = positions.length / 3;
  const cell = size / 48;
  const min = bounds.min;
  const extent = bounds.getSize(new THREE.Vector3());
  const nx = Math.floor(extent.x / cell) + 1;
  const ny = Math.floor(extent.y / cell) + 1;
  const nz = Math.floor(extent.z / cell) + 1;
  const clamp = (v: number, max: number) => (v < 0 ? 0 : v >= max ? max - 1 : v);
  const cellOf = new Int32Array(count);
  const start = new Int32Array(nx * ny * nz + 1);
  for (let i = 0; i < count; i++) {
    const x = clamp(Math.floor((positions[i * 3] - min.x) / cell), nx);
    const y = clamp(Math.floor((positions[i * 3 + 1] - min.y) / cell), ny);
    const z = clamp(Math.floor((positions[i * 3 + 2] - min.z) / cell), nz);
    cellOf[i] = (z * ny + y) * nx + x;
    start[cellOf[i] + 1]++;
  }
  for (let i = 1; i < start.length; i++) start[i] += start[i - 1];
  const cursor = start.slice();
  const items = new Int32Array(count);
  for (let i = 0; i < count; i++) items[cursor[cellOf[i]]++] = i;

  return {
    near(x, y, z, radius, visit) {
      const radius2 = radius * radius;
      const x0 = clamp(Math.floor((x - radius - min.x) / cell), nx), x1 = clamp(Math.floor((x + radius - min.x) / cell), nx);
      const y0 = clamp(Math.floor((y - radius - min.y) / cell), ny), y1 = clamp(Math.floor((y + radius - min.y) / cell), ny);
      const z0 = clamp(Math.floor((z - radius - min.z) / cell), nz), z1 = clamp(Math.floor((z + radius - min.z) / cell), nz);
      for (let k = z0; k <= z1; k++) {
        for (let j = y0; j <= y1; j++) {
          for (let i = x0; i <= x1; i++) {
            const c = (k * ny + j) * nx + i;
            for (let n = start[c]; n < start[c + 1]; n++) {
              const v = items[n];
              const dx = positions[v * 3] - x, dy = positions[v * 3 + 1] - y, dz = positions[v * 3 + 2] - z;
              const d2 = dx * dx + dy * dy + dz * dz;
              if (d2 <= radius2) visit(v, Math.sqrt(d2));
            }
          }
        }
      }
    },
  };
}

/**
 * Who touches whom. Vertices at the same place count as one `node`: all of
 * them, or with `sharp` only those that face the same way, so that hard edges
 * separate faces.
 */
export interface Graph {
  node: Int32Array;
  count: number;
  /** Neighbors of node n are `next[start[n] .. start[n + 1]]` */
  start: Int32Array;
  next: Int32Array;
  /** Vertices of node n are `members[first[n] .. first[n + 1]]` */
  first: Int32Array;
  members: Int32Array;
}

/** Normals closer than this belong to the same face */
const SAME_FACE = Math.cos((35 * Math.PI) / 180);

export function buildGraph({ positions, normals, index, size }: Surface, sharp: boolean): Graph {
  const total = positions.length / 3;
  const grid = 1 / (size * 1e-5);
  const node = new Int32Array(total);
  // Nodes in the same bucket are chained through `after`
  const buckets = new Map<number, number>();
  const leader: number[] = [];
  const after: number[] = [];
  const place3 = new Int32Array(total * 3);
  for (let i = 0; i < total; i++) {
    const x = (place3[i * 3] = Math.round(positions[i * 3] * grid));
    const y = (place3[i * 3 + 1] = Math.round(positions[i * 3 + 1] * grid));
    const z = (place3[i * 3 + 2] = Math.round(positions[i * 3 + 2] * grid));
    const key = (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) >>> 2;
    const head = buckets.get(key);
    let id = -1;
    for (let n = head ?? -1; n >= 0; n = after[n]) {
      const o = leader[n];
      if (place3[o * 3] !== x || place3[o * 3 + 1] !== y || place3[o * 3 + 2] !== z) continue;
      if (sharp && normals[o * 3] * normals[i * 3] + normals[o * 3 + 1] * normals[i * 3 + 1] + normals[o * 3 + 2] * normals[i * 3 + 2] <= SAME_FACE) continue;
      id = n;
      break;
    }
    if (id < 0) {
      id = leader.length;
      leader.push(i);
      after.push(head ?? -1);
      buckets.set(key, id);
    }
    node[i] = id;
  }

  const count = leader.length;
  const start = new Int32Array(count + 1);
  for (let t = 0; t < index.length; t++) start[node[index[t]] + 1] += 2;
  for (let i = 1; i <= count; i++) start[i] += start[i - 1];
  const cursor = start.slice();
  const next = new Int32Array(start[count]);
  for (let t = 0; t < index.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = node[index[t + k]];
      next[cursor[a]++] = node[index[t + ((k + 1) % 3)]];
      next[cursor[a]++] = node[index[t + ((k + 2) % 3)]];
    }
  }

  const first = new Int32Array(count + 1);
  for (let i = 0; i < total; i++) first[node[i] + 1]++;
  for (let i = 1; i <= count; i++) first[i] += first[i - 1];
  const place = first.slice();
  const members = new Int32Array(total);
  for (let i = 0; i < total; i++) members[place[node[i]]++] = i;

  return { node, count, start, next, first, members };
}
