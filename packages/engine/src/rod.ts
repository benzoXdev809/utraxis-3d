/**
 * =============================================================================
 * Rods
 * =============================================================================
 *
 * A circle swept along a line of the artwork: a stroke that is round all over,
 * like a bent wire. The line lies in the plane z = 0. Where it turns sharply,
 * two rods meet with round ends. Independent from React and Three.js.
 *
 * @packageDocumentation
 */

export interface RodMesh {
  positions: number[];
  normals: number[];
  /** Distance along the line and turn around it, both for textures */
  uvs: number[];
  indices: number[];
}

export interface RodOptions {
  radius: number;
  /** The end joins the start */
  closed?: boolean;
  /** How the two ends of an open line look. Default "round" */
  cap?: "round" | "butt" | "square";
  /** Faces around the circle. A multiple of 4 keeps the top, bottom and sides exact */
  sides?: number;
  /** Length of one texture repeat */
  uvSize?: number;
}

interface Point {
  x: number;
  y: number;
}

/** Turns sharper than this are two rods meeting, not one rod bending */
const CORNER = (35 * Math.PI) / 180;

const direction = (a: Point, b: Point): Point => {
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  return { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
};
const turnAt = (from: Point, to: Point): number =>
  Math.atan2(from.x * to.y - from.y * to.x, from.x * to.x + from.y * to.y);

interface Piece {
  points: Point[];
  closed: boolean;
  /** Whether each end is an end of the line, rather than a corner of it */
  starts: boolean;
  ends: boolean;
}

/** Cut a line at its sharp corners. */
function split(points: Point[], closed: boolean): Piece[] {
  const count = points.length;
  const sharp = points.map((point, i) => {
    if (!closed && (i === 0 || i === count - 1)) return false;
    const before = direction(points[(i + count - 1) % count], point);
    return Math.abs(turnAt(before, direction(point, points[(i + 1) % count]))) > CORNER;
  });
  let line = points;
  let corners = sharp;
  if (closed) {
    const first = sharp.indexOf(true);
    if (first < 0) return [{ points, closed: true, starts: false, ends: false }];
    // Start at a corner and come back to it, as an open line
    line = [...points.slice(first), ...points.slice(0, first), points[first]];
    corners = [...sharp.slice(first), ...sharp.slice(0, first), sharp[first]];
  }
  const pieces: Piece[] = [];
  let from = 0;
  for (let i = 1; i < line.length; i++) {
    if (i < line.length - 1 && !corners[i]) continue;
    pieces.push({ points: line.slice(from, i + 1), closed: false, starts: !closed && from === 0, ends: !closed && i === line.length - 1 });
    from = i;
  }
  return pieces;
}

/** Build the solid that a circle leaves along a line. A single point gives a ball. */
export function buildRod(points: Point[], options: RodOptions): RodMesh {
  const { radius, closed = false, cap = "round", uvSize = radius * 8 } = options;
  const sides = Math.max(8, Math.round((options.sides ?? 24) / 4) * 4);
  const mesh: RodMesh = { positions: [], normals: [], uvs: [], indices: [] };
  if (!(radius > 0)) return mesh;

  // Points too close to tell a direction from would fold the surface
  const line: Point[] = [];
  for (const point of points) {
    const last = line[line.length - 1];
    if (!last || Math.hypot(point.x - last.x, point.y - last.y) > radius * 0.05) line.push(point);
  }
  if (closed && line.length > 1) {
    const [first, last] = [line[0], line[line.length - 1]];
    if (Math.hypot(first.x - last.x, first.y - last.y) <= radius * 0.05) line.pop();
  }
  if (line.length === 0) return mesh;

  const columns = sides + 1;
  const circle = Array.from({ length: columns }, (_, k) => {
    const angle = (2 * Math.PI * (k % sides)) / sides;
    return { cos: Math.cos(angle), sin: Math.sin(angle) };
  });
  const count = () => mesh.positions.length / 3;
  const vertex = (x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number) => {
    mesh.positions.push(x, y, z);
    mesh.normals.push(nx, ny, nz);
    mesh.uvs.push(u, v);
    return count() - 1;
  };
  /**
   * A circle across the line. `along` leans its normals forward or back, for
   * the ends; `miter` widens it where the line bends.
   */
  const ring = (center: Point, d: Point, side: Point, size: number, lean: number, miter: number, u: number) => {
    const first = count();
    const flat = Math.sqrt(Math.max(0, 1 - lean * lean));
    circle.forEach(({ cos, sin }, k) => {
      vertex(
        center.x + size * cos * miter * side.x,
        center.y + size * cos * miter * side.y,
        size * sin,
        flat * cos * side.x + lean * d.x,
        flat * cos * side.y + lean * d.y,
        flat * sin,
        u,
        k / sides,
      );
    });
    return first;
  };
  const join = (behind: number, ahead: number) => {
    for (let k = 0; k < sides; k++) {
      mesh.indices.push(behind + k, behind + k + 1, ahead + k + 1, behind + k, ahead + k + 1, ahead + k);
    }
  };
  const left = (d: Point): Point => ({ x: -d.y, y: d.x });

  /** Half a ball, or a flat disc, on one end. `way` is -1 at the start, 1 at the end */
  const close = (end: Point, d: Point, way: -1 | 1, rounded: boolean, body: number, u: number) => {
    const side = left(d);
    if (!rounded) {
      const center = vertex(end.x, end.y, 0, d.x * way, d.y * way, 0, u, 0);
      const rim = count();
      circle.forEach(({ cos, sin }, k) => {
        vertex(end.x + radius * cos * side.x, end.y + radius * cos * side.y, radius * sin, d.x * way, d.y * way, 0, u, k / sides);
      });
      for (let k = 0; k < sides; k++) {
        if (way < 0) mesh.indices.push(center, rim + k + 1, rim + k);
        else mesh.indices.push(rim + k, rim + k + 1, center);
      }
      return;
    }
    const steps = sides / 4;
    let previous = body;
    for (let j = 1; j < steps; j++) {
      const angle = (Math.PI / 2) * (j / steps);
      const out = radius * Math.sin(angle) * way;
      const next = ring(
        { x: end.x + d.x * out, y: end.y + d.y * out }, d, side,
        radius * Math.cos(angle), Math.sin(angle) * way, 1, u,
      );
      if (way < 0) join(next, previous);
      else join(previous, next);
      previous = next;
    }
    const pole = vertex(end.x + d.x * radius * way, end.y + d.y * radius * way, 0, d.x * way, d.y * way, 0, u, 0);
    for (let k = 0; k < sides; k++) {
      if (way < 0) mesh.indices.push(pole, previous + k + 1, previous + k);
      else mesh.indices.push(previous + k, previous + k + 1, pole);
    }
  };

  const pieces = line.length === 1
    ? [{ points: line, closed: false, starts: false, ends: false }]
    : split(line, closed && line.length > 2);
  let travelled = 0;
  for (const piece of pieces) {
    const path = piece.points.slice();
    const n = path.length;
    // A square end reaches past the last point by half the thickness
    if (cap === "square" && n > 1) {
      if (piece.starts) {
        const d = direction(path[0], path[1]);
        path[0] = { x: path[0].x - d.x * radius, y: path[0].y - d.y * radius };
      }
      if (piece.ends) {
        const d = direction(path[n - 2], path[n - 1]);
        path[n - 1] = { x: path[n - 1].x + d.x * radius, y: path[n - 1].y + d.y * radius };
      }
    }
    const rings: number[] = [];
    let first: { d: Point; u: number } = { d: { x: 1, y: 0 }, u: 0 };
    let last = first;
    for (let i = 0; i < n; i++) {
      if (i > 0) travelled += Math.hypot(path[i].x - path[i - 1].x, path[i].y - path[i - 1].y);
      const before = i > 0 ? direction(path[i - 1], path[i]) : piece.closed ? direction(path[n - 1], path[0]) : null;
      const after = i < n - 1 ? direction(path[i], path[i + 1]) : piece.closed ? direction(path[n - 1], path[0]) : null;
      const from = before ?? after ?? { x: 1, y: 0 };
      const to = after ?? before ?? { x: 1, y: 0 };
      const half = turnAt(from, to) / 2;
      const cos = Math.cos(half);
      const sin = Math.sin(half);
      const d = { x: from.x * cos - from.y * sin, y: from.x * sin + from.y * cos };
      rings.push(ring(path[i], d, left(d), radius, 0, 1 / Math.max(0.5, cos), travelled / uvSize));
      if (i === 0) first = { d, u: travelled / uvSize };
      last = { d, u: travelled / uvSize };
    }
    for (let i = 1; i < rings.length; i++) join(rings[i - 1], rings[i]);
    if (piece.closed) {
      travelled += Math.hypot(path[0].x - path[n - 1].x, path[0].y - path[n - 1].y);
      const from = direction(path[n - 1], path[0]);
      const half = turnAt(from, direction(path[0], path[1])) / 2;
      const cos = Math.cos(half);
      const sin = Math.sin(half);
      const d = { x: from.x * cos - from.y * sin, y: from.x * sin + from.y * cos };
      join(rings[n - 1], ring(path[0], d, left(d), radius, 0, 1 / Math.max(0.5, cos), travelled / uvSize));
      continue;
    }
    // Corners are always rounded, so that the two rods meet cleanly
    close(path[0], first.d, -1, !piece.starts || cap === "round", rings[0], first.u);
    close(path[n - 1], last.d, 1, !piece.ends || cap === "round", rings[rings.length - 1], last.u);
  }
  return mesh;
}
