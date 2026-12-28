/**
 * =============================================================================
 * Mosaic
 * =============================================================================
 *
 * Rebuilds a shape out of many small pieces and moves them around, independent
 * from React. The volume is cut into cells; only the cells that can be seen
 * become pieces. Each piece is tied to its place by a spring.
 *
 * @packageDocumentation
 */

import { buildGrid, type Surface } from "./surface";
import type { MosaicSettings } from "./types";

export type ResolvedMosaic = Required<MosaicSettings>;

export const defaultMosaic: ResolvedMosaic = {
  piece: "cube",
  count: 32,
  where: "all",
  gap: 0.12,
  reaction: "repel",
  radius: 0.18,
  strength: 0.5,
  elasticity: 0.5,
  motion: "none",
  burstOnClick: false,
  assemble: false,
};

const clamp = (value: unknown, min: number, max: number, fallback: number) =>
  typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
const oneOf = <T,>(value: T, choices: readonly T[], fallback: T) => (choices.includes(value) ? value : fallback);

/** Fill in the settings that were left out and keep the others in range. */
export function resolveMosaic(mosaic: MosaicSettings | boolean | undefined): ResolvedMosaic | null {
  if (!mosaic) return null;
  const m: MosaicSettings = mosaic === true ? {} : mosaic;
  const d = defaultMosaic;
  return {
    piece: oneOf(m.piece!, ["cube", "sphere", "brick", "pin", "crystal"], d.piece),
    count: Math.round(clamp(m.count, 6, 160, d.count)),
    where: oneOf(m.where!, ["all", "pointer"], d.where),
    gap: clamp(m.gap, 0, 0.8, d.gap),
    reaction: oneOf(m.reaction!, ["none", "repel", "attract", "swirl", "lift", "grow"], d.reaction),
    radius: clamp(m.radius, 0.03, 0.8, d.radius),
    strength: clamp(m.strength, 0, 1, d.strength),
    elasticity: clamp(m.elasticity, 0, 1, d.elasticity),
    motion: oneOf(m.motion!, ["none", "wave", "breathe", "jitter"], d.motion),
    burstOnClick: m.burstOnClick === true,
    assemble: m.assemble === true,
  };
}

// ---------------------------------------------------------------------------
// Cutting into pieces
// ---------------------------------------------------------------------------

export interface Pieces {
  count: number;
  /** Side of a cell */
  cell: number;
  /** Place of every piece */
  home: Float32Array;
  /** Vertex of the surface that gives each piece its color and part */
  vertex: Int32Array;
  /** Cell of every piece, and which cells hold one: for exports */
  cells: Int32Array;
  grid: [number, number, number];
  origin: [number, number, number];
  filled: Uint8Array;
}

/** More pieces than this would not stay smooth */
export const MAX_PIECES = 30_000;

/** Volume of the surface as filled cells: a ray per column counts the walls it crosses. */
function fillColumns(surface: Surface, filled: Uint8Array, [nx, ny, nz]: number[], [ox, oy, oz]: number[], cell: number) {
  const { positions: p, index } = surface;
  /** Height and direction of every wall met by each column */
  const hits: number[][] = Array.from({ length: nx * ny }, () => []);
  // Rays slightly off center never run exactly along an edge
  const jx = cell * 0.000137;
  const jy = cell * 0.000271;
  for (let t = 0; t < index.length; t += 3) {
    const a = index[t] * 3, b = index[t + 1] * 3, c = index[t + 2] * 3;
    const ax = p[a], ay = p[a + 1], bx = p[b], by = p[b + 1], cx = p[c], cy = p[c + 1];
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (Math.abs(area) < cell * cell * 1e-9) continue;
    const i0 = Math.max(0, Math.ceil((Math.min(ax, bx, cx) - ox - jx) / cell - 0.5));
    const i1 = Math.min(nx - 1, Math.floor((Math.max(ax, bx, cx) - ox - jx) / cell - 0.5));
    const j0 = Math.max(0, Math.ceil((Math.min(ay, by, cy) - oy - jy) / cell - 0.5));
    const j1 = Math.min(ny - 1, Math.floor((Math.max(ay, by, cy) - oy - jy) / cell - 0.5));
    for (let j = j0; j <= j1; j++) {
      const y = oy + (j + 0.5) * cell + jy;
      for (let i = i0; i <= i1; i++) {
        const x = ox + (i + 0.5) * cell + jx;
        const u = ((bx - x) * (cy - y) - (by - y) * (cx - x)) / area;
        const v = ((cx - x) * (ay - y) - (cy - y) * (ax - x)) / area;
        const w = 1 - u - v;
        if (u < 0 || v < 0 || w < 0) continue;
        hits[j * nx + i].push(u * p[a + 2] + v * p[b + 2] + w * p[c + 2], area > 0 ? -1 : 1);
      }
    }
  }

  for (let column = 0; column < hits.length; column++) {
    const list = hits[column];
    if (list.length === 0) continue;
    const order = Array.from({ length: list.length / 2 }, (_, i) => i * 2).sort((a, b) => list[a] - list[b]);
    let winding = 0;
    let from = 0;
    const spans: number[] = [];
    for (const h of order) {
      const before = winding;
      winding += list[h + 1];
      if (before === 0 && winding !== 0) from = list[h];
      else if (before !== 0 && winding === 0) spans.push(from, list[h]);
    }
    if (winding !== 0) continue; // an open mesh: its surface alone will do
    for (let s = 0; s < spans.length; s += 2) {
      let k0 = Math.ceil((spans[s] - oz) / cell - 0.5);
      let k1 = Math.floor((spans[s + 1] - oz) / cell - 0.5);
      // Thinner than a cell: still one piece
      if (k1 < k0) k0 = k1 = Math.floor(((spans[s] + spans[s + 1]) / 2 - oz) / cell);
      for (let k = Math.max(0, k0); k <= Math.min(nz - 1, k1); k++) filled[column + k * nx * ny] = 1;
    }
  }
}

/** Directions a piece can be seen from, the most likely first */
const SIDES = [[0, 0, 1], [0, 0, -1], [-1, 0, 0], [1, 0, 0], [0, -1, 0], [0, 1, 0]] as const;

/** Cut a surface into at most `MAX_PIECES` pieces, `count` along its largest side. */
export function voxelize(surface: Surface, count: number, limit = MAX_PIECES): Pieces {
  const { bounds, positions, size } = surface;
  const cell = size / count;
  const extent = [bounds.max.x - bounds.min.x, bounds.max.y - bounds.min.y, bounds.max.z - bounds.min.z];
  const grid = extent.map((e) => Math.max(1, Math.ceil(e / cell - 0.02))) as [number, number, number];
  const origin = [bounds.min.x, bounds.min.y, bounds.min.z].map((min, i) => min + (extent[i] - grid[i] * cell) / 2) as [number, number, number];
  const [nx, ny, nz] = grid;
  const filled = new Uint8Array(nx * ny * nz);
  if (positions.length > 0) fillColumns(surface, filled, grid, origin, cell);

  // Sheets and wires have no inside: give them pieces where their points are
  const cellOf = (v: number) => {
    let at = 0;
    for (let axis = 2; axis >= 0; axis--) {
      const i = Math.min(grid[axis] - 1, Math.max(0, Math.floor((positions[v * 3 + axis] - origin[axis]) / cell)));
      at = at * grid[axis] + i;
    }
    return at;
  };
  const inside = (i: number, j: number, k: number) => i >= 0 && j >= 0 && k >= 0 && i < nx && j < ny && k < nz && filled[i + nx * (j + ny * k)] === 1;
  const thin = new Set<number>();
  for (let v = 0; v < positions.length / 3; v++) {
    const at = cellOf(v);
    if (filled[at] || thin.has(at)) continue;
    const i = at % nx, j = Math.floor(at / nx) % ny, k = Math.floor(at / (nx * ny));
    let near = false;
    for (let dk = -1; dk <= 1 && !near; dk++) for (let dj = -1; dj <= 1 && !near; dj++) for (let di = -1; di <= 1; di++) {
      if (inside(i + di, j + dj, k + dk)) { near = true; break; }
    }
    if (!near) thin.add(at);
  }
  for (const at of thin) filled[at] = 1;

  // Pieces that are surrounded on all six sides are never seen
  const cells: number[] = [];
  for (let k = 0; k < nz; k++) {
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        if (!inside(i, j, k)) continue;
        if (inside(i - 1, j, k) && inside(i + 1, j, k) && inside(i, j - 1, k) && inside(i, j + 1, k) && inside(i, j, k - 1) && inside(i, j, k + 1)) continue;
        cells.push(i + nx * (j + ny * k));
      }
    }
  }
  if (cells.length > limit && count > 6) return voxelize(surface, Math.max(6, Math.floor(count * Math.sqrt(limit / cells.length))), limit);

  const home = new Float32Array(cells.length * 3);
  const vertex = new Int32Array(cells.length);
  const nearby = buildGrid(surface);
  const { normals } = surface;
  cells.forEach((at, n) => {
    const i = at % nx, j = Math.floor(at / nx) % ny, k = Math.floor(at / (nx * ny));
    const x = origin[0] + (i + 0.5) * cell;
    const y = origin[1] + (j + 0.5) * cell;
    const z = origin[2] + (k + 0.5) * cell;
    home.set([x, y, z], n * 3);
    // The side the piece is seen from: the front when it is free, else the back or a side
    const seen = SIDES.find(([di, dj, dk]) => !inside(i + di, j + dj, k + dk)) ?? SIDES[0];
    let best = -1;
    let score = Infinity;
    const look = (radius: number, facing: number) => nearby.near(x, y, z, radius, (v, distance) => {
      if (normals[v * 3] * seen[0] + normals[v * 3 + 1] * seen[1] + normals[v * 3 + 2] * seen[2] < facing) return;
      // How far the piece lies under this vertex. Among layers stacked on each
      // other, the one that is seen is the outermost
      const under = (positions[v * 3] - x) * normals[v * 3] + (positions[v * 3 + 1] - y) * normals[v * 3 + 1]
        + (positions[v * 3 + 2] - z) * normals[v * 3 + 2];
      const value = distance - Math.max(0, under) * 2;
      if (value < score) { score = value; best = v; }
    });
    // Rounded edges and sides only count when no face turns this way nearby
    look(cell * 1.5, 0.7);
    for (let radius = cell; best < 0 && radius <= size * 2; radius *= 2) look(radius, -1);
    vertex[n] = Math.max(0, best);
  });

  return { count: cells.length, cell, home, vertex, cells: Int32Array.from(cells), grid, origin, filled };
}

// ---------------------------------------------------------------------------
// Movement
// ---------------------------------------------------------------------------

export interface PieceMotion {
  /** Distance of every piece from its place */
  offset: Float32Array;
  velocity: Float32Array;
  /** Size factor of every piece */
  scale: Float32Array;
}

/**
 * How much of a piece shows when the shape stays whole: nothing in its place,
 * all of it once it has left by about its own size, or grown.
 */
export function shedAmount(offset: number, grown: number, cell: number): number {
  return Math.min(1, Math.max(0, (offset / cell) * 1.5 - 0.05, (grown - 1) * 2));
}

export interface PointerRay {
  origin: { x: number; y: number; z: number };
  /** Of length 1 */
  direction: { x: number; y: number; z: number };
}

export function createMotion(count: number): PieceMotion {
  return { offset: new Float32Array(count * 3), velocity: new Float32Array(count * 3), scale: new Float32Array(count).fill(1) };
}

/** The same scattered numbers on every run */
export function noise(i: number, salt = 0): number {
  const x = Math.sin((i + 1) * 12.9898 + salt * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/** Speed of the springs, in radians per second */
const SPRING = 9;
/** Longest step of the simulation, whatever the speed of the screen */
const STEP = 1 / 120;

/**
 * Advance the pieces by `delta` seconds. Each one is on a spring that pulls it
 * to the place the pointer gives it, its own when there is no pointer. Returns
 * true while something still moves, so a still picture costs nothing.
 */
export function stepPieces(
  pieces: Pieces,
  motion: PieceMotion,
  settings: ResolvedMosaic,
  ray: PointerRay | null,
  delta: number,
  size: number
): boolean {
  const { offset, velocity, scale } = motion;
  const { home } = pieces;
  const { reaction, strength, elasticity } = settings;
  const radius = settings.radius * size;
  // A wide reach touches more pieces, but does not throw them further
  const reach = strength * Math.min(radius, size * 0.3) * 1.6;
  const stiffness = SPRING * SPRING;
  const damping = 2 * SPRING * (1 - elasticity * 0.8);
  const steps = Math.max(1, Math.ceil(Math.min(delta, 0.1) / STEP));
  const h = Math.min(delta, 0.1) / steps;
  const fade = 1 - Math.exp(-delta * 12);
  const slow = size * 4e-3;
  const close = size * 4e-4;
  let moving = false;

  for (let n = 0; n < pieces.count; n++) {
    const i = n * 3;
    let tx = 0, ty = 0, tz = 0;
    let grown = 1;
    if (ray && reaction !== "none") {
      const { origin: o, direction: d } = ray;
      // From the closest point of the pointer's ray to the piece
      const px = home[i] - o.x, py = home[i + 1] - o.y, pz = home[i + 2] - o.z;
      const t = px * d.x + py * d.y + pz * d.z;
      let rx = px - d.x * t, ry = py - d.y * t, rz = pz - d.z * t;
      const distance = Math.hypot(rx, ry, rz);
      if (distance < radius) {
        const near = 1 - distance / radius;
        const weight = near * near * (3 - 2 * near);
        const push = reach * weight;
        const length = distance || 1;
        rx /= length; ry /= length; rz /= length;
        if (reaction === "repel") {
          tx = (rx - d.x * 0.6) * push; ty = (ry - d.y * 0.6) * push; tz = (rz - d.z * 0.6) * push;
        } else if (reaction === "attract") {
          const pull = Math.min(push, distance * 0.8);
          tx = -rx * pull; ty = -ry * pull; tz = -rz * pull;
        } else if (reaction === "swirl") {
          tx = (d.y * rz - d.z * ry) * push; ty = (d.z * rx - d.x * rz) * push; tz = (d.x * ry - d.y * rx) * push;
        } else if (reaction === "lift") {
          tx = -d.x * push; ty = -d.y * push; tz = -d.z * push;
        } else {
          grown = 1 + weight * strength * 1.5;
        }
      }
    }

    let ox = offset[i], oy = offset[i + 1], oz = offset[i + 2];
    let vx = velocity[i], vy = velocity[i + 1], vz = velocity[i + 2];
    for (let s = 0; s < steps; s++) {
      vx += (stiffness * (tx - ox) - damping * vx) * h;
      vy += (stiffness * (ty - oy) - damping * vy) * h;
      vz += (stiffness * (tz - oz) - damping * vz) * h;
      ox += vx * h; oy += vy * h; oz += vz * h;
    }
    if (Math.abs(ox - tx) + Math.abs(oy - ty) + Math.abs(oz - tz) < close && Math.abs(vx) + Math.abs(vy) + Math.abs(vz) < slow) {
      ox = tx; oy = ty; oz = tz;
      vx = vy = vz = 0;
    } else {
      moving = true;
    }
    scale[n] += (grown - scale[n]) * fade;
    if (Math.abs(scale[n] - grown) < 0.002) scale[n] = grown;
    else moving = true;
    offset[i] = ox; offset[i + 1] = oy; offset[i + 2] = oz;
    velocity[i] = vx; velocity[i + 1] = vy; velocity[i + 2] = vz;
  }
  return moving;
}

/** Throw the pieces away from a point, or from the middle. */
export function burstPieces(pieces: Pieces, motion: PieceMotion, size: number, from: { x: number; y: number; z: number }, power = 1) {
  const { home } = pieces;
  for (let n = 0; n < pieces.count; n++) {
    const i = n * 3;
    const dx = home[i] - from.x + (noise(n, 1) - 0.5) * size * 0.3;
    const dy = home[i + 1] - from.y + (noise(n, 2) - 0.5) * size * 0.3;
    const dz = home[i + 2] - from.z + (noise(n, 3) - 0.3) * size * 0.6;
    const length = Math.hypot(dx, dy, dz) || 1;
    const speed = (size * power * (3 + noise(n, 4) * 4)) / (1 + (length / size) * 3);
    motion.velocity[i] += (dx / length) * speed;
    motion.velocity[i + 1] += (dy / length) * speed;
    motion.velocity[i + 2] += (dz / length) * speed;
  }
}

/** Start with the pieces all around, so that they fly into place. */
export function scatterPieces(pieces: Pieces, motion: PieceMotion, size: number) {
  for (let i = 0; i < pieces.count * 3; i++) {
    motion.offset[i] = (noise(i, 5) - 0.5) * size * 1.6;
    motion.velocity[i] = 0;
  }
}

/** Movement that the pieces make on their own, added on top of the springs. */
export function idleMotion(
  motion: ResolvedMosaic["motion"],
  time: number,
  n: number,
  [x, y, z]: readonly number[],
  [cx, cy, cz]: readonly number[],
  size: number,
  cell: number,
  target: [number, number, number]
): [number, number, number] {
  target[0] = target[1] = target[2] = 0;
  if (motion === "wave") {
    target[2] = Math.sin((x / size) * Math.PI * 4 + (y / size) * Math.PI - time * 3) * size * 0.035;
  } else if (motion === "breathe") {
    const open = (0.5 - 0.5 * Math.cos(time * 1.8)) * 0.14;
    target[0] = (x - cx) * open; target[1] = (y - cy) * open; target[2] = (z - cz) * open;
  } else if (motion === "jitter") {
    for (let axis = 0; axis < 3; axis++) target[axis] = Math.sin(time * (5 + noise(n, axis) * 4) + noise(n, axis + 7) * 6.283) * cell * 0.18;
  }
  return target;
}
