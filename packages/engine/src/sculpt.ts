/**
 * =============================================================================
 * Sculpting
 * =============================================================================
 *
 * Push, pull, inflate, smooth, flatten, pinch and grab a surface with strokes,
 * independent from React. Points that sit at the same place always move
 * together, so a closed shape stays closed and can still be printed.
 *
 * @packageDocumentation
 */

import * as THREE from "three";
import { Changes } from "./changes";
import type { SurfacePoint } from "./paint";
import type { Graph, Grid, Surface } from "./surface";
import type { SculptMode } from "./types";

export const SCULPT_MODES: SculptMode[] = ["push", "pull", "inflate", "smooth", "flatten", "pinch", "grab"];

/** How far a full strength stroke moves the surface, relative to its radius */
const REACH = 0.8;
/** Passes of one smoothing stamp */
const SMOOTH_PASSES = 4;

export interface SculptStroke {
  /** `line` 1 is the mirror image: both count as one stroke where they meet */
  add: (points: SurfacePoint[], line?: 0 | 1) => void;
}

interface Touched {
  x: number;
  y: number;
  z: number;
  weight: number;
}

/** The surface as it has been sculpted. The surface itself is never changed. */
export class Relief {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  /** What the latest strokes moved */
  readonly changes = new Changes();
  /** Holds every point that the stroke being added moves */
  private box = new THREE.Box3();
  /** The groups that were lit by round n are marked n */
  private lit: Uint32Array;
  private round = 0;
  /** The triangles of vertex v are `faces[start[v] .. start[v + 1]]` */
  private start: Int32Array;
  private faces: Int32Array;
  /** Direction each welded point faces, from all the faces that meet there */
  private outward: Float32Array;

  constructor(
    private surface: Surface,
    private grid: Grid,
    /** Vertices at one place are one node */
    private weld: Graph,
    /** The same, but faces that meet at a hard edge stay apart */
    private smooth: Graph
  ) {
    this.positions = surface.positions.slice();
    this.normals = surface.normals.slice();
    this.lit = new Uint32Array(smooth.count);

    const { index } = surface;
    const count = surface.positions.length / 3;
    this.start = new Int32Array(count + 1);
    for (let i = 0; i < index.length; i++) this.start[index[i] + 1]++;
    for (let v = 1; v <= count; v++) this.start[v] += this.start[v - 1];
    const cursor = this.start.slice();
    this.faces = new Int32Array(index.length);
    for (let i = 0; i < index.length; i++) this.faces[cursor[index[i]]++] = (i / 3) | 0;

    this.outward = new Float32Array(weld.count * 3);
    for (let v = 0; v < count; v++) {
      for (let k = 0; k < 3; k++) this.outward[weld.node[v] * 3 + k] += surface.normals[v * 3 + k];
    }
    for (let n = 0; n < weld.count; n++) {
      const length = Math.hypot(this.outward[n * 3], this.outward[n * 3 + 1], this.outward[n * 3 + 2]) || 1;
      for (let k = 0; k < 3; k++) this.outward[n * 3 + k] /= length;
    }
  }

  /** One stroke, drawn point by point. `size` is relative to the largest side. */
  stroke(mode: SculptMode, size: number, strength: number): SculptStroke {
    const { surface, grid, weld, positions, outward } = this;
    const radius = Math.max(size * surface.size, surface.spacing * 1.5);
    const power = Math.min(1, Math.max(0, strength));
    /** Where every point was before this stroke, and how strongly it was reached */
    const touched = new Map<number, Touched>();
    const lasts: (SurfacePoint | null)[] = [null, null];
    /** Where a grab took hold, on each side, and what it holds */
    const holds: ({ at: SurfacePoint; to: SurfacePoint; near: { node: number; weight: number }[] } | null)[] = [null, null];

    /**
     * Everything within reach of the line from `a` to `b`. Measuring to the
     * line, and not to dabs along it, leaves no ripples.
     */
    const reach = (a: SurfacePoint, b: SurfacePoint) => {
      const { x, y, z } = a.position;
      const dx = b.position.x - x;
      const dy = b.position.y - y;
      const dz = b.position.z - z;
      const length = dx * dx + dy * dy + dz * dz;
      const found = new Set<number>();
      grid.near(x + dx / 2, y + dy / 2, z + dz / 2, radius + Math.sqrt(length) / 2, (v) => found.add(weld.node[v]));
      const near: { node: number; weight: number; along: number }[] = [];
      for (const node of found) {
        const v = weld.members[weld.first[node]] * 3;
        const qx = surface.positions[v] - x;
        const qy = surface.positions[v + 1] - y;
        const qz = surface.positions[v + 2] - z;
        const along = length > 0 ? Math.min(1, Math.max(0, (qx * dx + qy * dy + qz * dz) / length)) : 0;
        const t = Math.hypot(qx - dx * along, qy - dy * along, qz - dz * along) / radius;
        if (t < 1) near.push({ node, weight: (1 - t * t) ** 2, along });
      }
      return near;
    };

    /** The place on the line, and the way the surface faces there */
    const p = new THREE.Vector3();
    const n = new THREE.Vector3();

    const stamp = (a: SurfacePoint, b: SurfacePoint, changed: Set<number>) => {
      const near = reach(a, b);
      if (mode === "smooth") {
        this.relax(near, power, changed);
        return;
      }
      for (const { node, weight, along } of near) {
        let state = touched.get(node);
        if (!state) {
          const v = weld.members[weld.first[node]] * 3;
          touched.set(node, (state = { x: positions[v], y: positions[v + 1], z: positions[v + 2], weight: 0 }));
        }
        // A stroke counts once where it passes, however slowly it is drawn
        if (weight <= state.weight) continue;
        state.weight = weight;
        p.copy(a.position).lerp(b.position, along);
        n.copy(a.normal).lerp(b.normal, along).normalize();
        let { x, y, z } = state;
        const amount = weight * power;
        if (mode === "push" || mode === "pull") {
          const move = (mode === "pull" ? 1 : -1) * amount * radius * REACH;
          x += n.x * move;
          y += n.y * move;
          z += n.z * move;
        } else if (mode === "inflate") {
          const move = amount * radius * REACH;
          x += outward[node * 3] * move;
          y += outward[node * 3 + 1] * move;
          z += outward[node * 3 + 2] * move;
        } else {
          const dx = p.x - x;
          const dy = p.y - y;
          const dz = p.z - z;
          const depth = dx * n.x + dy * n.y + dz * n.z;
          if (mode === "flatten") {
            x += n.x * depth * amount;
            y += n.y * depth * amount;
            z += n.z * depth * amount;
          } else {
            // Pinch: towards the stroke, without leaving the surface
            x += (dx - n.x * depth) * amount * 0.6;
            y += (dy - n.y * depth) * amount * 0.6;
            z += (dz - n.z * depth) * amount * 0.6;
          }
        }
        this.move(node, x, y, z);
        changed.add(node);
      }
    };

    /**
     * The held points follow the pointer: they are placed from where they were
     * when grabbed, so only the first and the latest point of a line matter.
     */
    const drag = (changed: Set<number>) => {
      const pulls = new Map<number, { x: number; y: number; z: number; total: number; most: number }>();
      for (const hold of holds) {
        if (!hold) continue;
        const dx = hold.to.position.x - hold.at.position.x;
        const dy = hold.to.position.y - hold.at.position.y;
        const dz = hold.to.position.z - hold.at.position.z;
        for (const { node, weight } of hold.near) {
          let pull = pulls.get(node);
          if (!pull) pulls.set(node, (pull = { x: 0, y: 0, z: 0, total: 0, most: 0 }));
          pull.x += dx * weight;
          pull.y += dy * weight;
          pull.z += dz * weight;
          pull.total += weight;
          pull.most = Math.max(pull.most, weight);
        }
      }
      for (const [node, pull] of pulls) {
        let state = touched.get(node);
        if (!state) {
          const v = weld.members[weld.first[node]] * 3;
          touched.set(node, (state = { x: positions[v], y: positions[v + 1], z: positions[v + 2], weight: 0 }));
        }
        // Where both sides of a mirrored grab meet, they share the move
        const share = pull.total > 0 ? pull.most / pull.total : 0;
        this.move(node, state.x + pull.x * share, state.y + pull.y * share, state.z + pull.z * share);
        changed.add(node);
      }
    };

    return {
      add: (points, line = 0) => {
        const changed = new Set<number>();
        if (mode === "grab") {
          if (points.length === 0) return;
          const hold = holds[line] ?? { at: points[0], to: points[0], near: reach(points[0], points[0]) };
          hold.to = points[points.length - 1];
          holds[line] = hold;
          drag(changed);
          points = [];
        }
        for (const point of points) {
          const last = lasts[line] ?? point;
          // Smoothing works by repeating, so it dabs at short steps. The
          // others follow the line: it is only cut to keep each search small
          const step = mode === "smooth" ? radius / 3 : radius * 2;
          const pieces = Math.max(1, Math.min(100, Math.ceil(last.position.distanceTo(point.position) / step)));
          let from = last;
          for (let i = 1; i <= pieces; i++) {
            const to = i === pieces ? point : {
              part: point.part,
              position: last.position.clone().lerp(point.position, i / pieces),
              normal: last.normal.clone().lerp(point.normal, i / pieces).normalize(),
            };
            stamp(mode === "smooth" ? to : from, to, changed);
            from = to;
          }
          lasts[line] = point;
        }
        if (changed.size === 0) return;
        this.changes.record(this.box, this.relight(changed));
        this.box = new THREE.Box3();
      },
    };
  }

  private move(node: number, x: number, y: number, z: number) {
    const { first, members } = this.weld;
    const { min, max } = this.box;
    const from = members[first[node]] * 3;
    const wasX = this.positions[from], wasY = this.positions[from + 1], wasZ = this.positions[from + 2];
    for (let i = first[node]; i < first[node + 1]; i++) {
      const v = members[i] * 3;
      this.positions[v] = x;
      this.positions[v + 1] = y;
      this.positions[v + 2] = z;
    }
    // As they are stored: the box must hold the rounded values
    const isX = this.positions[from], isY = this.positions[from + 1], isZ = this.positions[from + 2];
    min.set(Math.min(min.x, wasX, isX), Math.min(min.y, wasY, isY), Math.min(min.z, wasZ, isZ));
    max.set(Math.max(max.x, wasX, isX), Math.max(max.y, wasY, isY), Math.max(max.z, wasZ, isZ));
  }

  /** Move every point towards the middle of its neighbors. */
  private relax(near: { node: number; weight: number }[], power: number, changed: Set<number>) {
    const { start, next, first, members } = this.weld;
    const { positions } = this;
    const target = new Float32Array(near.length * 3);
    for (let pass = 0; pass < SMOOTH_PASSES; pass++) {
      near.forEach(({ node, weight }, i) => {
        const v = members[first[node]] * 3;
        let x = 0, y = 0, z = 0;
        const count = start[node + 1] - start[node];
        for (let e = start[node]; e < start[node + 1]; e++) {
          const u = members[first[next[e]]] * 3;
          x += positions[u];
          y += positions[u + 1];
          z += positions[u + 2];
        }
        const amount = count > 0 ? weight * power : 0;
        target[i * 3] = positions[v] + (x / (count || 1) - positions[v]) * amount;
        target[i * 3 + 1] = positions[v + 1] + (y / (count || 1) - positions[v + 1]) * amount;
        target[i * 3 + 2] = positions[v + 2] + (z / (count || 1) - positions[v + 2]) * amount;
      });
      near.forEach(({ node }, i) => this.move(node, target[i * 3], target[i * 3 + 1], target[i * 3 + 2]));
    }
    for (const { node } of near) changed.add(node);
  }

  /**
   * Normals of everything around the points that moved. Hard edges stay hard.
   * Returns the vertices that may have changed.
   */
  private relight(changed: Set<number>): Uint32Array {
    const { index } = this.surface;
    const { positions, normals, start, faces, smooth, weld, lit } = this;
    const round = ++this.round;
    const groups: number[] = [];
    let count = 0;
    for (const node of changed) {
      for (let i = weld.first[node]; i < weld.first[node + 1]; i++) {
        const v = weld.members[i];
        for (let f = start[v]; f < start[v + 1]; f++) {
          const t = faces[f] * 3;
          for (let k = 0; k < 3; k++) {
            const group = smooth.node[index[t + k]];
            if (lit[group] === round) continue;
            lit[group] = round;
            groups.push(group);
            count += smooth.first[group + 1] - smooth.first[group];
          }
        }
      }
    }
    const vertices = new Uint32Array(count);
    let used = 0;
    for (const group of groups) {
      let nx = 0, ny = 0, nz = 0;
      for (let i = smooth.first[group]; i < smooth.first[group + 1]; i++) {
        const v = smooth.members[i];
        vertices[used++] = v;
        for (let f = start[v]; f < start[v + 1]; f++) {
          const t = faces[f] * 3;
          const a = index[t] * 3, b = index[t + 1] * 3, c = index[t + 2] * 3;
          const ux = positions[b] - positions[a], uy = positions[b + 1] - positions[a + 1], uz = positions[b + 2] - positions[a + 2];
          const vx = positions[c] - positions[a], vy = positions[c + 1] - positions[a + 1], vz = positions[c + 2] - positions[a + 2];
          // Not normalized: large faces count for more
          nx += uy * vz - uz * vy;
          ny += uz * vx - ux * vz;
          nz += ux * vy - uy * vx;
        }
      }
      const length = Math.hypot(nx, ny, nz);
      if (length === 0) continue;
      for (let i = smooth.first[group]; i < smooth.first[group + 1]; i++) {
        const v = smooth.members[i] * 3;
        normals[v] = nx / length;
        normals[v + 1] = ny / length;
        normals[v + 2] = nz / length;
      }
    }
    return vertices;
  }
}
