/**
 * =============================================================================
 * Paint
 * =============================================================================
 *
 * Brush, eraser, paint bucket and invisible separations on a surface,
 * independent from React. A painting is a list of steps that can be replayed
 * on the same shape at any quality, so it can be undone, saved and embedded.
 *
 * @packageDocumentation
 */

import * as THREE from "three";
import { paintPattern } from "./patterns";
import type { Changes } from "./changes";
import { Relief, type SculptStroke } from "./sculpt";
import { buildGraph, buildGrid, type Graph, type Grid, type Surface } from "./surface";
import type { FillPattern, PaintOp } from "./types";

/** Numbers per point of a `PaintOp` */
export const POINT_SIZE = 7;

export interface SurfacePoint {
  position: THREE.Vector3;
  normal: THREE.Vector3;
  part: number;
  /** Where this point was before the shape was modeled. Default: where it is */
  rest?: { position: THREE.Vector3; normal: THREE.Vector3 };
  /** Where it is seen, when the surface has been sculpted */
  shown?: { position: THREE.Vector3; normal: THREE.Vector3 };
}

const round = (value: number) => Math.round(value * 1e4) / 1e4;
const Z = new THREE.Vector3(0, 0, 1);

/** Store a point relative to the box of its part, so painting follows the part. */
export function encodePoint({ boxes, turns }: Surface, { position, normal, part, rest: before }: SurfacePoint): number[] {
  const { min, max } = boxes.get(part)!;
  const back = -(turns.get(part) ?? 0);
  const rest = (before?.position ?? position).clone().applyAxisAngle(Z, back);
  const facing = (before?.normal ?? normal).clone().applyAxisAngle(Z, back);
  const along = (axis: "x" | "y" | "z") => (max[axis] > min[axis] ? (rest[axis] - min[axis]) / (max[axis] - min[axis]) : 0);
  return [part, round(along("x")), round(along("y")), round(along("z")), round(facing.x), round(facing.y), round(facing.z)];
}

/** Points of a step, without those of parts that no longer exist. */
export function decodePoints({ boxes, turns, place }: Surface, points: number[]): SurfacePoint[] {
  const result: SurfacePoint[] = [];
  for (let i = 0; i + POINT_SIZE <= points.length; i += POINT_SIZE) {
    const [part, u, v, w, nx, ny, nz] = points.slice(i, i + POINT_SIZE);
    const box = boxes.get(part);
    if (!box) continue;
    const { min, max } = box;
    const angle = turns.get(part) ?? 0;
    const position = new THREE.Vector3(min.x + u * (max.x - min.x), min.y + v * (max.y - min.y), min.z + w * (max.z - min.z)).applyAxisAngle(Z, angle);
    const normal = new THREE.Vector3(nx, ny, nz).normalize().applyAxisAngle(Z, angle);
    if (!place) {
      result.push({ part, position, normal });
      continue;
    }
    const rest = { position: position.clone(), normal: normal.clone() };
    place(part, position, normal);
    result.push({ part, position, normal, rest });
  }
  return result;
}

/** Smallest dot product between normals for the brush to reach around */
const BRUSH_REACH = 0.2;
/** Smallest dot product with the clicked face for the bucket to stay on it */
const FILL_FACE = Math.cos((50 * Math.PI) / 180);
/** How different an edge pixel may be and still be swallowed by the bucket */
const FRINGE = 0.55;

interface Stroke {
  add: (points: SurfacePoint[]) => void;
}

/** Values of a buffer before a step changed them */
interface Change {
  at: Uint32Array;
  before: Float32Array;
}

/** What it takes to go back to the state before one or several steps */
interface Undo {
  /** Number of steps applied before these ones */
  from: number;
  rgba?: Change;
  zones?: { at: Uint32Array; before: Int32Array };
  /** `shape` is missing when the steps were the first to sculpt */
  sculpt?: { shape?: { positions: Change; normals: Change } };
  zone: number;
  cuts: number;
  bytes: number;
}

/** Memory that the way back may take. Older steps are replayed from the start instead */
const HISTORY_BYTES = 96 * 1024 * 1024;
/** When a whole painting is replayed, only its last steps get a way back */
const RECENT_STEPS = 32;

/** Where `now` differs from `kept`, which then catches up. Values come in groups of `size` */
function changesOf(kept: Float32Array, now: Float32Array, size: number): Change | undefined {
  const at: number[] = [];
  for (let i = 0; i < now.length; i += size) {
    for (let k = 0; k < size; k++) {
      if (kept[i + k] !== now[i + k]) { at.push(i); break; }
    }
  }
  if (at.length === 0) return undefined;
  const before = new Float32Array(at.length * size);
  at.forEach((i, n) => {
    for (let k = 0; k < size; k++) {
      before[n * size + k] = kept[i + k];
      kept[i + k] = now[i + k];
    }
  });
  return { at: Uint32Array.from(at), before };
}

function restore({ at, before }: Change, size: number, ...targets: Float32Array[]) {
  for (let n = 0; n < at.length; n++) {
    for (const target of targets) {
      for (let k = 0; k < size; k++) target[at[n] + k] = before[n * size + k];
    }
  }
}

export class PaintLayer {
  /** Linear RGB and coverage of every vertex. Painted means coverage ≥ 0.5 */
  readonly rgba: Float32Array;
  private grid: Grid;
  private graphs: { graph: Graph; blocked: Set<number> }[] = [];
  private applied: string[] = [];
  private relief?: Relief;
  private history: Undo[] = [];
  private historyBytes = 0;
  /** The state after the last recorded step, to find what the next one changes */
  private kept: {
    rgba: Float32Array;
    zones: Int32Array;
    shape?: { positions: Float32Array; normals: Float32Array };
    zone: number;
    cuts: number;
  };
  /** Which fill painted each vertex, so that a patterned area fills as one */
  private zones: Int32Array;
  private zone = 0;
  private patterned = new Set<number>();
  /** Changes each time the colors or the shape do */
  version = 0;
  /** Changes each time the colors do */
  colorVersion = 0;
  /** Made ahead by `prepareSculpting`, for the first stroke */
  private spare?: Relief;

  constructor(readonly surface: Surface) {
    this.rgba = new Float32Array((surface.positions.length / 3) * 4);
    this.zones = new Int32Array(surface.positions.length / 3);
    this.grid = buildGrid(surface);
    this.kept = this.blank();
  }

  private blank() {
    return { rgba: new Float32Array(this.rgba.length), zones: new Int32Array(this.zones.length), zone: 0, cuts: 0 };
  }

  /** The surface as it is seen: sculpted, or as it was */
  get positions(): Float32Array {
    return this.relief?.positions ?? this.surface.positions;
  }

  get normals(): Float32Array {
    return this.relief?.normals ?? this.surface.normals;
  }

  get sculpted(): boolean {
    return !!this.relief;
  }

  /** What sculpting strokes moved lately. `undefined` when there are none */
  get shapeChanges(): Changes | undefined {
    return this.relief?.changes;
  }

  /** Get ready for sculpting, in steps short enough to go unnoticed. */
  *prepareSculpting(): Generator<void> {
    if (this.relief || this.spare) return;
    this.graph(false);
    yield;
    this.graph(true);
    yield;
    if (!this.relief) this.spare = this.newRelief();
  }

  private newRelief(): Relief {
    return new Relief(this.surface, this.grid, this.graph(false).graph, this.graph(true).graph);
  }

  /** A sculpting stroke, drawn point by point. */
  sculptStroke(mode: Extract<PaintOp, { tool: "sculpt" }>["mode"], size: number, strength: number): SculptStroke {
    const relief = (this.relief ??= this.spare ?? this.newRelief());
    this.spare = undefined;
    const stroke = relief.stroke(mode, size, strength);
    return {
      add: (points, line) => {
        stroke.add(points, line);
        this.version++;
      },
    };
  }

  /** Where a point of the surface is seen. */
  shownAt(point: SurfacePoint): { position: THREE.Vector3; normal: THREE.Vector3 } {
    if (!this.relief) return point;
    const v = this.nearest(point);
    if (v < 0) return point;
    const from = new THREE.Vector3().fromArray(this.surface.positions, v * 3);
    return {
      position: new THREE.Vector3().fromArray(this.relief.positions, v * 3).sub(from).add(point.position),
      normal: new THREE.Vector3().fromArray(this.relief.normals, v * 3),
    };
  }

  /** Neighbors, on the same face only or all around. Built on first use. */
  private graph(sharp: boolean) {
    const i = sharp ? 1 : 0;
    if (!this.graphs[i]) {
      this.graphs[i] = { graph: buildGraph(this.surface, sharp), blocked: new Set() };
    }
    return this.graphs[i];
  }

  /**
   * Show a painting. Only what differs from the last call is done: new steps are
   * added, removed ones are taken back, without replaying what stays.
   */
  sync(ops: PaintOp[]) {
    const keys = ops.map((op) => JSON.stringify(op));
    let common = 0;
    while (common < this.applied.length && common < keys.length && this.applied[common] === keys[common]) common++;
    if (common < this.applied.length) this.rewind(common);
    const older = ops.length - RECENT_STEPS;
    if (older > this.applied.length) {
      while (this.applied.length < older) {
        const op = ops[this.applied.length];
        this.paintOn(op);
        this.applied.push(JSON.stringify(op));
      }
      this.forget();
    }
    for (let i = this.applied.length; i < ops.length; i++) this.apply(ops[i]);
  }

  /**
   * Steps that are already visible, such as the stroke just drawn. Those given
   * together changed the surface together, and are taken back together.
   */
  adopt(...ops: PaintOp[]) {
    if (ops.length === 0) return;
    this.remember(this.applied.length);
    for (const op of ops) this.applied.push(JSON.stringify(op));
  }

  /** Start the way back from here. */
  private forget() {
    this.history = [];
    this.historyBytes = 0;
    this.kept = {
      rgba: this.rgba.slice(),
      zones: this.zones.slice(),
      shape: this.relief && { positions: this.relief.positions.slice(), normals: this.relief.normals.slice() },
      zone: this.zone,
      cuts: this.cuts.length,
    };
  }

  /** Keep the way back from what the surface shows now to what it showed before. */
  private remember(from: number) {
    const { kept } = this;
    const undo: Undo = { from, zone: kept.zone, cuts: kept.cuts, bytes: 64 };
    undo.rgba = changesOf(kept.rgba, this.rgba, 4);
    const zones: number[] = [];
    for (let v = 0; v < this.zones.length; v++) if (kept.zones[v] !== this.zones[v]) zones.push(v);
    if (zones.length > 0) {
      undo.zones = { at: Uint32Array.from(zones), before: Int32Array.from(zones, (v) => kept.zones[v]) };
      for (const v of zones) kept.zones[v] = this.zones[v];
    }
    if (this.relief) {
      const first = !kept.shape;
      const shape = (kept.shape ??= { positions: this.surface.positions.slice(), normals: this.surface.normals.slice() });
      const positions = changesOf(shape.positions, this.relief.positions, 3);
      const normals = changesOf(shape.normals, this.relief.normals, 3);
      if (first) undo.sculpt = {};
      else if (positions || normals) {
        const none = { at: new Uint32Array(0), before: new Float32Array(0) };
        undo.sculpt = { shape: { positions: positions ?? none, normals: normals ?? none } };
      }
    }
    kept.zone = this.zone;
    kept.cuts = this.cuts.length;

    for (const change of [undo.rgba, undo.zones, undo.sculpt?.shape?.positions, undo.sculpt?.shape?.normals]) {
      if (change) undo.bytes += change.at.byteLength + change.before.byteLength;
    }
    this.history.push(undo);
    this.historyBytes += undo.bytes;
    while (this.historyBytes > HISTORY_BYTES && this.history.length > 1) this.historyBytes -= this.history.shift()!.bytes;
  }

  /** Go back until no more than `count` steps are applied. */
  private rewind(count: number) {
    while (this.applied.length > count) {
      const undo = this.history.pop();
      // Too far back to be remembered: start over
      if (!undo) { this.reset(); return; }
      this.historyBytes -= undo.bytes;
      this.restore(undo);
    }
    this.version++;
    this.colorVersion++;
  }

  private restore(undo: Undo) {
    const { kept } = this;
    if (undo.rgba) restore(undo.rgba, 4, this.rgba, kept.rgba);
    if (undo.zones) {
      const { at, before } = undo.zones;
      for (let n = 0; n < at.length; n++) this.zones[at[n]] = kept.zones[at[n]] = before[n];
    }
    if (undo.sculpt) {
      const { shape } = undo.sculpt;
      if (!shape) {
        this.relief = undefined;
        kept.shape = undefined;
      } else if (this.relief && kept.shape) {
        restore(shape.positions, 3, this.relief.positions, kept.shape.positions);
        restore(shape.normals, 3, this.relief.normals, kept.shape.normals);
        this.relief.changes.recordAll();
      }
    }
    for (let id = undo.zone + 1; id <= this.zone; id++) this.patterned.delete(id);
    this.zone = kept.zone = undo.zone;
    if (this.cuts.length > undo.cuts) {
      this.cuts.length = kept.cuts = undo.cuts;
      // Which edges are closed is found again from the lines that remain
      for (const entry of this.graphs) entry?.blocked.clear();
    }
    this.applied.length = undo.from;
  }

  private reset() {
    this.rgba.fill(0);
    this.zones.fill(0);
    this.zone = 0;
    this.patterned.clear();
    this.relief = undefined;
    for (const entry of this.graphs) entry?.blocked.clear();
    this.cuts = [];
    this.applied = [];
    this.history = [];
    this.historyBytes = 0;
    this.kept = this.blank();
    this.version++;
    this.colorVersion++;
  }

  apply(op: PaintOp) {
    this.paintOn(op);
    this.adopt(op);
  }

  private paintOn(op: PaintOp) {
    const points = decodePoints(this.surface, op.points);
    if (points.length > 0) {
      if (op.tool === "brush") this.stroke(op.size, op.color, op.tip).add(points);
      else if (op.tool === "erase") this.stroke(op.size, null, op.tip).add(points);
      else if (op.tool === "fill") this.fill(points[0], op.color, op.tolerance, op.face, op.pattern);
      else if (op.tool === "cut") this.cut(points);
      else if (op.tool === "sculpt") {
        const stroke = this.sculptStroke(op.mode, op.size, op.strength);
        stroke.add(points);
        if (op.mirrored) stroke.add(decodePoints(this.surface, op.mirrored), 1);
      }
    }
  }

  /** Vertex nearest to a point, preferably facing the same way. */
  nearest({ position, normal }: SurfacePoint): number {
    const { normals, size, spacing } = this.surface;
    for (let radius = spacing * 2; radius < size * 2; radius *= 3) {
      let best = -1;
      let score = Infinity;
      this.grid.near(position.x, position.y, position.z, radius, (v, distance) => {
        const facing = normals[v * 3] * normal.x + normals[v * 3 + 1] * normal.y + normals[v * 3 + 2] * normal.z;
        const value = distance + (facing > 0.5 ? 0 : radius);
        if (value < score) { score = value; best = v; }
      });
      if (best >= 0) return best;
    }
    return -1;
  }

  /** Color of a vertex as it is shown, in linear RGB. */
  colorAt(vertex: number, target: THREE.Color): THREE.Color {
    const { rgba, surface } = this;
    return rgba[vertex * 4 + 3] >= 0.5
      ? target.setRGB(rgba[vertex * 4], rgba[vertex * 4 + 1], rgba[vertex * 4 + 2])
      : target.fromArray(surface.colors, vertex * 3);
  }

  /** A stroke that is drawn point by point. No color means erasing. */
  stroke(size: number, color: string | null, tip: "round" | "square" = "round"): Stroke {
    const { surface, rgba, zones } = this;
    const { normals, spacing } = surface;
    const radius = Math.max(size * surface.size, spacing * 0.75);
    const paint = new THREE.Color(color ?? "#000000");
    /** Coverage and former color of every vertex that the stroke touched */
    const touched = new Map<number, { coverage: number; before: number[] }>();
    let last: SurfacePoint | null = null;

    const square = tip === "square";
    const across = new THREE.Vector3();
    const upward = new THREE.Vector3();

    const stamp = ({ position: p, normal: n }: SurfacePoint) => {
      if (square) {
        // The sides of the square follow the width and the height of what faces the brush
        across.set(0, 1, 0);
        if (Math.abs(n.y) > 0.9) across.set(0, 0, 1);
        across.cross(n).normalize();
        upward.crossVectors(n, across);
      }
      this.grid.near(p.x, p.y, p.z, (square ? radius * Math.SQRT2 : radius) + spacing, (v, distance) => {
        if (normals[v * 3] * n.x + normals[v * 3 + 1] * n.y + normals[v * 3 + 2] * n.z < BRUSH_REACH) return;
        if (square) {
          const dx = surface.positions[v * 3] - p.x, dy = surface.positions[v * 3 + 1] - p.y, dz = surface.positions[v * 3 + 2] - p.z;
          distance = Math.max(
            Math.abs(dx * across.x + dy * across.y + dz * across.z),
            Math.abs(dx * upward.x + dy * upward.y + dz * upward.z),
            Math.abs(dx * n.x + dy * n.y + dz * n.z)
          );
        }
        // Coverage crosses one half exactly at the radius: a round, smooth edge
        const coverage = Math.min(1, (radius - distance) / spacing + 0.5);
        if (coverage <= 0) return;
        let state = touched.get(v);
        if (!state) touched.set(v, (state = { coverage: 0, before: Array.from(rgba.subarray(v * 4, v * 4 + 4)) }));
        if (coverage <= state.coverage) return;
        state.coverage = coverage;
        zones[v] = 0;
        const [r, g, b, a] = state.before;
        if (color === null) {
          rgba[v * 4 + 3] = Math.min(a, 1 - coverage);
        } else if (a < 0.004) {
          rgba.set([paint.r, paint.g, paint.b, coverage], v * 4);
        } else {
          rgba.set([r + (paint.r - r) * coverage, g + (paint.g - g) * coverage, b + (paint.b - b) * coverage, Math.max(a, coverage)], v * 4);
        }
      });
    };

    return {
      add: (points) => {
        for (const point of points) {
          if (last) {
            // Fill the gaps that a fast pointer leaves
            const steps = Math.min(200, Math.ceil(last.position.distanceTo(point.position) / (radius / 3)));
            for (let i = 1; i < steps; i++) {
              stamp({
                part: point.part,
                position: last.position.clone().lerp(point.position, i / steps),
                normal: last.normal.clone().lerp(point.normal, i / steps).normalize(),
              });
            }
          }
          stamp(point);
          last = point;
        }
        this.version++;
        this.colorVersion++;
      },
    };
  }

  /** The paint bucket: the area of one color around a point, stopped by separations. */
  private fill(at: SurfacePoint, color: string, tolerance: number, face: boolean, pattern?: FillPattern) {
    const seed = this.nearest(at);
    if (seed < 0) return;
    const { graph, blocked } = this.graph(face);
    this.blockCuts(face);
    const { node, count, start, next, first, members } = graph;
    const { normals } = this.surface;
    const current = new THREE.Color();
    const wanted = this.colorAt(seed, new THREE.Color()).convertLinearToSRGB();
    // A patterned area has two colors: it is found again by what painted it
    const zone = this.patterned.has(this.zones[seed]) ? this.zones[seed] : 0;
    const difference = (vertex: number) => {
      if (zone) return this.zones[vertex] === zone ? 0 : 1;
      this.colorAt(vertex, current).convertLinearToSRGB();
      return Math.max(Math.abs(current.r - wanted.r), Math.abs(current.g - wanted.g), Math.abs(current.b - wanted.b));
    };
    const onFace = (vertex: number) => !face ||
      normals[vertex * 3] * at.normal.x + normals[vertex * 3 + 1] * at.normal.y + normals[vertex * 3 + 2] * at.normal.z > FILL_FACE;

    const state = new Uint8Array(count); // 1: inside, 2: on the edge
    const queue = [node[seed]];
    const edge: number[] = [];
    state[node[seed]] = 1;
    for (let q = 0; q < queue.length; q++) {
      const from = queue[q];
      for (let i = start[from]; i < start[from + 1]; i++) {
        const to = next[i];
        if (state[to] === 1 || blocked.has(from < to ? from * count + to : to * count + from)) continue;
        const vertex = members[first[to]];
        if (!onFace(vertex)) continue;
        const gap = difference(vertex);
        if (gap <= tolerance) {
          state[to] = 1;
          queue.push(to);
        } else if (state[to] === 0 && gap <= FRINGE) {
          state[to] = 2;
          edge.push(to);
        }
      }
    }

    const paint = new THREE.Color(color);
    const painted: number[] = [];
    const set = (n: number, coverage: number) => {
      for (let i = first[n]; i < first[n + 1]; i++) {
        const v = members[i];
        if (coverage < 1 && this.rgba[v * 4 + 3] >= 0.5) continue;
        this.rgba.set([paint.r, paint.g, paint.b, coverage], v * 4);
        painted.push(v);
      }
    };
    for (const n of queue) set(n, 1);
    // Half pixels along the border would leave a thin line of the old color
    for (const n of edge) if (state[n] === 2) set(n, 0.5);
    const id = ++this.zone;
    for (const v of painted) this.zones[v] = id;
    if (pattern) {
      this.patterned.add(id);
      paintPattern(this.rgba, this.surface, painted, paint, pattern);
    }
    this.version++;
    this.colorVersion++;
  }

  private cuts: SurfacePoint[][] = [];
  private blockedUpTo = [0, 0];

  private cut(points: SurfacePoint[]) {
    if (points.length < 2) return;
    const { size } = this.surface;
    const line = points.slice();
    const first = line[0];
    const last = line[line.length - 1];
    const length = line.reduce((sum, p, i) => sum + (i ? p.position.distanceTo(line[i - 1].position) : 0), 0);
    if (length > size * 0.15 && first.position.distanceTo(last.position) < size * 0.04) {
      line.push(first); // a drawn loop is closed
    } else {
      // A line drawn across a shape stops just short of its border: finish it
      const extend = (end: SurfacePoint, inner: SurfacePoint | undefined): SurfacePoint | null => {
        if (!inner) return null;
        const direction = end.position.clone().sub(inner.position).normalize();
        return { ...end, position: end.position.clone().addScaledVector(direction, size * 0.05) };
      };
      const apart = (from: SurfacePoint, list: SurfacePoint[]) => list.find((p) => p.position.distanceTo(from.position) > size * 0.01);
      const head = extend(first, apart(first, line));
      const tail = extend(last, apart(last, line.slice().reverse()));
      if (head) line.unshift(head);
      if (tail) line.push(tail);
    }
    this.cuts.push(line);
    // No color changes, but the line has to be drawn
    this.version++;
  }

  /** Forbid the edges that a separation crosses. */
  private blockCuts(face: boolean) {
    const i = face ? 1 : 0;
    const { graph, blocked } = this.graph(face);
    if (blocked.size === 0) this.blockedUpTo[i] = 0;
    const { node, count, start, next, first, members } = graph;
    const { positions, normals, spacing } = this.surface;
    const a = new THREE.Vector3();
    const d = new THREE.Vector3();
    const m = new THREE.Vector3();
    const n = new THREE.Vector3();
    const u = new THREE.Vector3();
    const v = new THREE.Vector3();
    for (; this.blockedUpTo[i] < this.cuts.length; this.blockedUpTo[i]++) {
      const line = this.cuts[this.blockedUpTo[i]];
      for (let s = 1; s < line.length; s++) {
        a.copy(line[s - 1].position);
        d.subVectors(line[s].position, a);
        const length = d.length();
        if (length < 1e-9) continue;
        n.addVectors(line[s - 1].normal, line[s].normal).normalize();
        m.crossVectors(d, n).normalize();
        const margin = (spacing * 1.5) / length;
        const depth = Math.max(spacing * 4, length * 0.5);
        const middle = a.clone().addScaledVector(d, 0.5);
        this.grid.near(middle.x, middle.y, middle.z, length / 2 + spacing * 3, (vertex) => {
          if (normals[vertex * 3] * n.x + normals[vertex * 3 + 1] * n.y + normals[vertex * 3 + 2] * n.z < BRUSH_REACH) return;
          const from = node[vertex];
          u.fromArray(positions, members[first[from]] * 3);
          const su = v.subVectors(u, a).dot(m);
          for (let e = start[from]; e < start[from + 1]; e++) {
            const to = next[e];
            v.fromArray(positions, members[first[to]] * 3);
            const sv = v.clone().sub(a).dot(m);
            if (su >= 0 === sv >= 0) continue;
            const x = v.sub(u).multiplyScalar(su / (su - sv)).add(u).sub(a);
            const along = x.dot(d) / (length * length);
            if (along < -margin || along > 1 + margin || Math.abs(x.dot(n)) > depth) continue;
            blocked.add(from < to ? from * count + to : to * count + from);
          }
        });
      }
    }
  }

  /** The invisible separations, to show them while painting. */
  get separations(): readonly SurfacePoint[][] {
    return this.cuts;
  }

  get painted(): boolean {
    for (let i = 3; i < this.rgba.length; i += 4) if (this.rgba[i] >= 0.5) return true;
    return false;
  }
}
