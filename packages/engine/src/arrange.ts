/**
 * =============================================================================
 * Modeling
 * =============================================================================
 *
 * Stretches and bends a shape (circle, cylinder, wave, twist, taper, dome,
 * swirl, pinch, along a drawn line) and repeats it (ring, carousel, grid,
 * mirror), independent from React. It works on any
 * mesh, so text, drawings, images and models all behave the same. The result
 * remembers where every point was before, so paint follows it.
 *
 * @packageDocumentation
 */

import * as THREE from "three";
import { Buffer32, cut } from "./cut";
import type { CopySettings, ShapeSettings } from "./types";

/** Copy k of part n is painted as part `n + k * PART_STRIDE` */
export const PART_STRIDE = 100_000;
/** Cuts across the width of a bent shape */
const BEND_STEPS = 96;
/** Most points of the line that a shape follows */
export const PATH_POINTS = 64;
/** Share of a closed line that the shape covers, so that its ends don't touch */
const LOOP_USED = 0.92;

export type ResolvedShape = Required<ShapeSettings>;
export type ResolvedCopies = Required<CopySettings>;

export const defaultShape: ResolvedShape = {
  circle: 0, wrap: 0, wave: 0, waves: 2, twist: 0, taper: 0, bulge: 0, keepParts: false,
  stretchX: 1, stretchY: 1, stretchZ: 1, lean: 0, swirl: 0, spin: 0, pinch: 0, path: [], pathSize: 1,
};
export const defaultCopies: ResolvedCopies = { layout: "none", count: 8, spacing: 0.15 };

const LAYOUTS = ["none", "ring", "carousel", "grid", "mirror"];
const within = (value: unknown, min: number, max: number, fallback: number) =>
  typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;

/** Every setting, inside its limits. */
export function fillShape(raw?: ShapeSettings | null): ResolvedShape {
  const shape = raw ?? {};
  return {
    circle: within(shape.circle, -360, 360, 0),
    wrap: within(shape.wrap, -360, 360, 0),
    wave: within(shape.wave, -1.5, 1.5, 0),
    waves: within(shape.waves, 0.5, 8, defaultShape.waves),
    twist: within(shape.twist, -720, 720, 0),
    taper: within(shape.taper, -0.9, 0.9, 0),
    bulge: within(shape.bulge, -2, 2, 0),
    keepParts: shape.keepParts === true,
    stretchX: within(shape.stretchX, 0.25, 4, 1),
    stretchY: within(shape.stretchY, 0.25, 4, 1),
    stretchZ: within(shape.stretchZ, 0.25, 4, 1),
    lean: within(shape.lean, -1, 1, 0),
    swirl: within(shape.swirl, -720, 720, 0),
    spin: within(shape.spin, -720, 720, 0),
    pinch: within(shape.pinch, -0.9, 0.9, 0),
    path: cleanPath(shape.path),
    pathSize: within(shape.pathSize, 0.25, 4, 1),
  };
}

/** Pairs of numbers from -1 to 1. A line too short to follow is no line. */
export function cleanPath(path: unknown): number[] {
  if (!Array.isArray(path)) return [];
  const points: number[] = [];
  let length = 0;
  for (let i = 0; i + 1 < path.length && points.length < PATH_POINTS * 2; i += 2) {
    if (!Number.isFinite(path[i]) || !Number.isFinite(path[i + 1])) continue;
    const x = within(path[i], -1, 1, 0);
    const y = within(path[i + 1], -1, 1, 0);
    if (points.length) length += Math.hypot(x - points[points.length - 2], y - points[points.length - 1]);
    points.push(x, y);
  }
  return length > 0.1 ? points : [];
}

const bends = (s: ResolvedShape) =>
  !!(s.circle || s.wrap || s.wave || s.twist || s.taper || s.bulge || s.swirl || s.spin || s.pinch || s.path.length);
const stretches = (s: ResolvedShape) => s.stretchX !== 1 || s.stretchY !== 1 || s.stretchZ !== 1 || s.lean !== 0;

export function fillCopies(raw?: CopySettings | null): ResolvedCopies {
  const copies = raw ?? {};
  return {
    layout: LAYOUTS.includes(copies.layout!) ? copies.layout! : "none",
    count: Math.round(within(copies.count, 2, 36, defaultCopies.count)),
    spacing: within(copies.spacing, 0, 2, defaultCopies.spacing),
  };
}

/** The settings of a shape that is modeled, or null when it is left as it is. */
export function resolveShape(shape?: ShapeSettings): ResolvedShape | null {
  const full = fillShape(shape);
  return bends(full) || stretches(full) ? full : null;
}

/** The settings of repeated copies, or null for a single one. */
export function resolveCopies(copies?: CopySettings): ResolvedCopies | null {
  const full = fillCopies(copies);
  return full.layout === "none" ? null : full;
}

// ---------------------------------------------------------------------------
// Bending
// ---------------------------------------------------------------------------

type Field = (point: THREE.Vector3, out: THREE.Vector3) => THREE.Vector3;

const radians = (degrees: number) => (degrees * Math.PI) / 180;
const clamp = (value: number) => Math.min(1, Math.max(-1, value));

/** Where a circle runs, when it is not along the middle of the shape. */
interface Track {
  /** Height that follows the circle without stretching */
  y: number;
  radius: number;
  /** Width that turns by one radian. The radius itself keeps lengths as they are */
  perRadian: number;
}

/** A full turn keeps a gap between the last letter and the first one */
const radiusFor = (halfWidth: number, angle: number) =>
  (2 * halfWidth * (1 + 0.1 * Math.min(1, Math.abs(angle) / (2 * Math.PI)))) / Math.abs(angle);

/** The radius of the circle that a shape of this size is bent into. */
const circleRadius = (halfWidth: number, halfHeight: number, shape: ResolvedShape): number =>
  // Never so tight that the inside of the shape folds over itself
  Math.max(
    radiusFor(halfWidth, radians(shape.circle)),
    halfHeight * (1.15 + Math.abs(shape.wave) + Math.max(0, shape.taper))
  );

// ---------------------------------------------------------------------------
// Lines
// ---------------------------------------------------------------------------

/** A point of a line and the direction the line takes there */
interface Station {
  x: number;
  y: number;
  tx: number;
  ty: number;
  /** How fast it turns there, positive to the left */
  turn: number;
}

const catmull = (a: number, b: number, c: number, d: number, t: number) =>
  0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);

/**
 * A smooth line through the points, `span` long. Answers for a distance counted
 * from its middle. A line that ends where it starts is a loop.
 */
function lineOf(flat: number[], span: number): (distance: number) => Station {
  const points: [number, number][] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) points.push([flat[i], flat[i + 1]]);
  const [start, end] = [points[0], points[points.length - 1]];
  const loop = points.length > 3 && Math.hypot(start[0] - end[0], start[1] - end[1]) < 0.05;
  if (loop) points.pop();
  const count = points.length;
  const at = (i: number) => points[loop ? ((i % count) + count) % count : Math.min(count - 1, Math.max(0, i))];

  const curve: [number, number][] = [];
  for (let s = 0; s < (loop ? count : count - 1); s++) {
    const [a, b, c, d] = [at(s - 1), at(s), at(s + 1), at(s + 2)];
    for (let j = 0; j < 8; j++) curve.push([catmull(a[0], b[0], c[0], d[0], j / 8), catmull(a[1], b[1], c[1], d[1], j / 8)]);
  }
  curve.push(loop ? curve[0] : at(count - 1));

  const lengths = [0];
  for (let i = 1; i < curve.length; i++) {
    lengths.push(lengths[i - 1] + Math.hypot(curve[i][0] - curve[i - 1][0], curve[i][1] - curve[i - 1][1]));
  }
  const total = lengths[lengths.length - 1];
  const xs = curve.map((p) => p[0]);
  const ys = curve.map((p) => p[1]);
  const middleX = (Math.min(...xs) + Math.max(...xs)) / 2;
  const middleY = (Math.min(...ys) + Math.max(...ys)) / 2;
  const length = loop ? span / LOOP_USED : span;
  const scale = length / total;

  // Points at equal distances, so that looking one up costs nothing
  const samples = 256;
  const places = new Float32Array((samples + 1) * 2);
  for (let i = 0, j = 1; i <= samples; i++) {
    const wanted = (total * i) / samples;
    while (j < curve.length - 1 && lengths[j] < wanted) j++;
    const part = lengths[j] - lengths[j - 1];
    const t = part > 0 ? (wanted - lengths[j - 1]) / part : 0;
    places[i * 2] = (curve[j - 1][0] + (curve[j][0] - curve[j - 1][0]) * t - middleX) * scale;
    places[i * 2 + 1] = (curve[j - 1][1] + (curve[j][1] - curve[j - 1][1]) * t - middleY) * scale;
  }
  /** A sample, past the ends too: a loop goes around, an open line has none */
  const index = (i: number) => (loop ? ((i % samples) + samples) % samples : Math.min(samples, Math.max(0, i)));
  // Hard corners are rounded off. Near the ends of an open line, less and less
  const smooth = (values: Float32Array, width: number, passes: number) => {
    for (let pass = 0; pass < passes; pass++) {
      const old = values.slice();
      for (let i = 0; i <= samples; i++) {
        const reach = loop ? width : Math.min(width, i, samples - i);
        for (let k = 0; k < values.length / (samples + 1); k++) {
          const size = values.length / (samples + 1);
          let sum = 0;
          for (let n = -reach; n <= reach; n++) sum += old[index(i + n) * size + k];
          values[i * size + k] = sum / (reach * 2 + 1);
        }
      }
    }
  };
  smooth(places, 4, 2);
  const directions = new Float32Array((samples + 1) * 2);
  for (let i = 0; i <= samples; i++) {
    const from = index(i - 1);
    const to = index(i + 1);
    const dx = places[to * 2] - places[from * 2];
    const dy = places[to * 2 + 1] - places[from * 2 + 1];
    const size = Math.hypot(dx, dy) || 1;
    directions[i * 2] = dx / size;
    directions[i * 2 + 1] = dy / size;
  }
  const turns = new Float32Array(samples + 1);
  const gap = length / samples;
  for (let i = 0; i <= samples; i++) {
    const from = index(i - 1);
    const to = index(i + 1);
    const ax = directions[from * 2], ay = directions[from * 2 + 1];
    const bx = directions[to * 2], by = directions[to * 2 + 1];
    turns[i] = Math.atan2(ax * by - ay * bx, ax * bx + ay * by) / (gap * 2);
  }
  smooth(turns, 4, 1);

  return (distance) => {
    let along = length / 2 + distance;
    // Past the ends, a loop goes on around and an open line goes straight
    let beyond = 0;
    if (loop) along = ((along % length) + length) % length;
    else {
      beyond = along < 0 ? along : Math.max(0, along - length);
      along -= beyond;
    }
    const position = (along / length) * samples;
    const i = Math.min(samples - 1, Math.floor(position));
    const t = position - i;
    const between = (values: Float32Array, size: number, k: number) =>
      values[i * size + k] + (values[(i + 1) * size + k] - values[i * size + k]) * t;
    let tx = between(directions, 2, 0);
    let ty = between(directions, 2, 1);
    const size = Math.hypot(tx, ty) || 1;
    tx /= size;
    ty /= size;
    return {
      x: between(places, 2, 0) + tx * beyond,
      y: between(places, 2, 1) + ty * beyond,
      tx,
      ty,
      turn: beyond ? 0 : between(turns, 1, 0),
    };
  };
}

/**
 * How far from a turning line a point can be drawn. Towards the inside of a
 * tight turn, points are pressed together so that the surface never folds.
 */
function clear(height: number, turn: number): number {
  const bent = height * turn;
  if (bent <= 0.5) return height;
  return (0.5 + 0.45 * (1 - Math.exp(-(bent - 0.5) / 0.45))) / turn;
}

/**
 * Where every point of the space goes. `up` is -1 when Y points down, as in
 * SVG drawings.
 */
export function bendField(bounds: THREE.Box3, shape: ResolvedShape, up: 1 | -1, track?: Track): Field {
  const center = bounds.getCenter(new THREE.Vector3());
  const size = bounds.getSize(new THREE.Vector3());
  const halfWidth = Math.max(size.x / 2, 1e-6);
  const halfHeight = Math.max(size.y / 2, 1e-6);
  // A drawn line takes the place of the circle
  const line = shape.path.length ? lineOf(shape.path, 2 * halfWidth * shape.pathSize) : null;
  const circle = line ? 0 : radians(shape.circle);
  const swirl = radians(shape.swirl);
  const spin = radians(shape.spin);
  const wrap = radians(shape.wrap);
  const twist = radians(shape.twist);
  const ring = circle ? track?.radius ?? circleRadius(halfWidth, halfHeight, shape) : 0;
  const perRadian = track?.perRadian ?? ring;
  const lift = track ? (track.y - center.y) * up : 0;
  const wrapRadius = wrap ? Math.max(radiusFor(halfWidth, wrap), size.z * 0.75) : 0;

  return (point, out) => {
    let u = point.x - center.x;
    let v = (point.y - center.y) * up;
    let w = point.z - center.z;
    const across = u / halfWidth;
    const along = v / halfHeight;
    if (shape.pinch) {
      // Not clamped: the direction of the surface is measured a little past it
      const factor = Math.max(0.05, 1 + shape.pinch * (1 - along * along));
      u *= factor;
      w *= factor;
    }
    if (swirl) {
      // The middle turns the most, the farthest corners not at all
      const near = Math.max(0, 1 - (u * u + v * v) / (halfWidth * halfWidth + halfHeight * halfHeight));
      const angle = swirl * near * near;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      [u, v] = [u * cos - v * sin, u * sin + v * cos];
    }
    if (spin) {
      const angle = (spin * along) / 2;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      [u, w] = [u * cos + w * sin, w * cos - u * sin];
    }
    if (shape.taper) v *= Math.max(0.05, 1 + shape.taper * across);
    if (shape.bulge) {
      const dome = Math.cos((clamp(across) * Math.PI) / 2) * Math.cos((clamp(along) * Math.PI) / 2);
      w += shape.bulge * halfHeight * Math.max(0, dome);
    }
    // As many half waves as asked for, no higher than a wide shape can follow
    if (shape.wave) v += shape.wave * Math.min(halfHeight, halfWidth * 0.3) * Math.sin((across * Math.PI * shape.waves) / 2);
    if (twist) {
      const angle = (twist * across) / 2;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      [v, w] = [v * cos - w * sin, v * sin + w * cos];
    }
    if (line) {
      const { x, y, tx, ty, turn } = line(u * shape.pathSize);
      const height = clear(v, turn);
      u = x - ty * height;
      v = y + tx * height;
    } else if (circle) {
      const side = Math.sign(circle);
      const angle = u / perRadian;
      const radius = ring + (v - lift) * side;
      u = radius * Math.sin(angle);
      v = lift + side * (radius * Math.cos(angle) - ring);
    }
    if (wrap) {
      const side = Math.sign(wrap);
      const angle = u / wrapRadius;
      const radius = wrapRadius + w * side;
      u = radius * Math.sin(angle);
      w = side * (radius * Math.cos(angle) - wrapRadius);
    }
    return out.set(center.x + u, center.y + v * up, center.z + w);
  };
}

/** The directions that X, Y and Z take around a point. */
function axesAt(field: Field, point: THREE.Vector3, step: number) {
  const at = field(point, new THREE.Vector3());
  return [0, 1, 2].map((axis) => {
    const near = point.clone().setComponent(axis, point.getComponent(axis) + step);
    return field(near, new THREE.Vector3()).sub(at).divideScalar(step);
  });
}

/**
 * A rigid move that takes a part where its center goes, turned to follow. It
 * grows or shrinks as the field does there, unless `sized` says otherwise.
 */
function rigidMove(field: Field, center: THREE.Vector3, step: number, sized = true): THREE.Matrix4 {
  const [x, y] = axesAt(field, center, step);
  const stretch = sized ? y.length() : 1;
  const right = x.normalize();
  const upward = y.addScaledVector(right, -right.dot(y)).normalize();
  const front = new THREE.Vector3().crossVectors(right, upward);
  return new THREE.Matrix4()
    .makeBasis(right, upward, front)
    .scale(new THREE.Vector3(stretch, stretch, stretch))
    .setPosition(field(center, new THREE.Vector3()))
    .multiply(new THREE.Matrix4().makeTranslation(-center.x, -center.y, -center.z));
}

/** Parts grouped into rows, as lines of text are. */
function rowsOf(parts: Map<number, THREE.Box3>) {
  const height = (box: THREE.Box3) => box.max.y - box.min.y;
  const rows: { parts: number[]; box: THREE.Box3 }[] = [];
  // Tall parts first: small ones, such as dots, join the row around them
  for (const [part, box] of [...parts].sort((a, b) => height(b[1]) - height(a[1]))) {
    const middle = (box.min.y + box.max.y) / 2;
    const row = rows.find((other) => middle >= other.box.min.y && middle <= other.box.max.y);
    if (row) {
      row.parts.push(part);
      row.box.union(box);
    } else {
      rows.push({ parts: [part], box: box.clone() });
    }
  }
  return rows;
}

/**
 * Letters that follow a line keep their size, and the lines of a text follow on
 * from each other, in reading order, as one long line.
 */
function placeOnLine(
  partBoxes: Map<number, THREE.Box3>, bounds: THREE.Box3, shape: ResolvedShape, up: 1 | -1, step: number
): Map<number, THREE.Matrix4> {
  const rows = rowsOf(partBoxes).sort((a, b) => (b.box.min.y + b.box.max.y - a.box.min.y - a.box.max.y) * up);
  const tallest = Math.max(...rows.map((row) => row.box.max.y - row.box.min.y));
  const gap = tallest * 0.45;
  const middle = bounds.getCenter(new THREE.Vector3());
  const width = rows.reduce((sum, row) => sum + row.box.max.x - row.box.min.x, gap * (rows.length - 1));

  // Where each part would be if the rows were written one after the other
  let start = middle.x - width / 2;
  const places = rows.flatMap((row) => {
    const shift = new THREE.Vector3(start - row.box.min.x, middle.y - (row.box.min.y + row.box.max.y) / 2, 0);
    start += row.box.max.x - row.box.min.x + gap;
    return row.parts.map((part) => ({ part, shift }));
  });
  const flowed = bounds.clone();
  flowed.min.set(middle.x - width / 2, middle.y - tallest / 2, bounds.min.z);
  flowed.max.set(middle.x + width / 2, middle.y + tallest / 2, bounds.max.z);
  const field = bendField(flowed, shape, up);

  return new Map(places.map(({ part, shift }) => {
    const center = partBoxes.get(part)!.getCenter(new THREE.Vector3()).add(shift);
    const to = new THREE.Matrix4().makeTranslation(shift.x, shift.y, shift.z);
    return [part, rigidMove(field, center, step, false).multiply(to)];
  }));
}

/**
 * Where each part goes when the letters keep their form. On a circle, each line
 * of a text follows its own ring, so that its letters keep their spacing. A
 * line that is too long for its ring stays upright inside the widest one, as on
 * a badge.
 */
function placeParts(
  partBoxes: Map<number, THREE.Box3>, bounds: THREE.Box3, shape: ResolvedShape, up: 1 | -1, step: number
): Map<number, THREE.Matrix4> {
  const moves = new Map<number, THREE.Matrix4>();
  const middleOf = (box: THREE.Box3) => box.getCenter(new THREE.Vector3());
  const widthOf = (box: THREE.Box3) => box.max.x - box.min.x;
  const move = (part: number, field: Field) => moves.set(part, rigidMove(field, middleOf(partBoxes.get(part)!), step));
  if (shape.path.length) return placeOnLine(partBoxes, bounds, shape, up, step);
  if (!shape.circle) {
    const field = bendField(bounds, shape, up);
    for (const part of partBoxes.keys()) move(part, field);
    return moves;
  }

  const rows = rowsOf(partBoxes);
  const main = rows.reduce((best, row) => (widthOf(row.box) > widthOf(best.box) ? row : best));
  const halfOf = (box: THREE.Box3) => (box.max.y - box.min.y) / 2;
  const halfHeight = halfOf(main.box);
  /** Letters that don't bend need room at their inner side, where the circle is shortest */
  const inset = (box: THREE.Box3) => halfOf(box) * 0.85;
  const turn = circleRadius(widthOf(main.box) / 2, halfHeight, shape);
  const tight = turn + inset(main.box);
  const span = widthOf(main.box) / turn;
  const side = Math.sign(shape.circle);
  const line = middleOf(main.box).y;
  /** How far a row is from the widest one, towards the outside of the circle */
  const outward = (row: (typeof rows)[number]) => (middleOf(row.box).y - line) * up * side;

  const inside = new THREE.Box3();
  const kept: { row: (typeof rows)[number]; radius: number }[] = [];
  const squeezed: number[] = [];
  for (const row of rows) {
    const radius = tight + outward(row);
    const fits = row === main || (radius > halfOf(row.box) * 2 && widthOf(row.box) / (radius - inset(row.box)) <= span * 1.1);
    if (fits) kept.push({ row, radius });
    else {
      squeezed.push(...row.parts);
      inside.union(row.box);
    }
  }

  // A closed ring grows until what goes inside it fits
  const closed = squeezed.length > 0 && Math.abs(shape.circle) >= 270;
  const innerRadius = squeezed.length > 0 ? inside.getSize(new THREE.Vector3()).setZ(0).length() / 2 : 0;
  const radius = closed ? Math.max(tight, halfHeight * 1.2 + innerRadius * 0.8) : tight;

  for (const { row, radius: own } of kept) {
    const perRadian = row === main ? turn : own + radius - tight - inset(row.box);
    const field = bendField(bounds, shape, up, { y: line, radius, perRadian });
    for (const part of row.parts) move(part, field);
  }
  if (squeezed.length === 0) return moves;

  // Under the widest line, as far down as its ends come, and no further than the hub
  const center = middleOf(bounds);
  const middle = middleOf(inside);
  const drop = radius * (1 - Math.cos(Math.min(Math.PI / 2, widthOf(inside) / 2 / radius)));
  const distance = closed ? radius : Math.min(radius, Math.abs(middle.y - line) + drop);
  const fit = closed ? Math.min(1, (radius - halfHeight * 1.2) / Math.max(innerRadius, 1e-6)) : 1;
  const target = new THREE.Vector3(center.x, line - side * distance * up, center.z);
  const placed = rigidMove(bendField(bounds, { ...shape, circle: 0 }, up), target, step)
    .multiply(new THREE.Matrix4().makeTranslation(target.x, target.y, target.z))
    .multiply(new THREE.Matrix4().makeScale(fit, fit, fit))
    .multiply(new THREE.Matrix4().makeTranslation(-middle.x, -middle.y, -center.z));
  for (const part of squeezed) moves.set(part, placed);
  return moves;
}

// ---------------------------------------------------------------------------
// Copies
// ---------------------------------------------------------------------------

/** Where each copy goes, for a shape that fills `bounds`. */
export function copyMatrices(bounds: THREE.Box3, copies: ResolvedCopies, up: 1 | -1): THREE.Matrix4[] {
  const center = bounds.getCenter(new THREE.Vector3());
  const size = bounds.getSize(new THREE.Vector3());
  const { layout, count, spacing } = copies;
  // Placed as seen on screen, around the center of the shape
  const flip = new THREE.Matrix4().makeScale(1, up, 1);
  const place = (matrix: THREE.Matrix4) =>
    new THREE.Matrix4().makeTranslation(center.x, center.y, center.z)
      .multiply(flip).multiply(matrix).multiply(flip)
      .multiply(new THREE.Matrix4().makeTranslation(-center.x, -center.y, -center.z));
  const move = (x: number, y: number, z: number) => new THREE.Matrix4().makeTranslation(x, y, z);
  // Far enough from the middle that neighbors don't touch
  const around = count > 2 ? size.x / (2 * Math.sin(Math.PI / count)) : size.x / 2;

  if (layout === "mirror") {
    const offset = size.x * (0.5 + spacing / 2);
    return [place(move(-offset, 0, 0)), place(move(offset, 0, 0).multiply(new THREE.Matrix4().makeScale(-1, 1, 1)))];
  }
  if (layout === "grid") {
    const columns = Math.ceil(Math.sqrt(count));
    const rows = Math.ceil(count / columns);
    return Array.from({ length: count }, (_, k) => place(move(
      ((k % columns) - (columns - 1) / 2) * size.x * (1 + spacing),
      ((rows - 1) / 2 - Math.floor(k / columns)) * size.y * (1 + spacing),
      0
    )));
  }
  const radius = layout === "carousel" ? Math.max(around, size.x / 2) * (1 + spacing) : Math.max(around, size.y) * (1 + spacing);
  return Array.from({ length: count }, (_, k) => {
    const angle = (2 * Math.PI * k) / count;
    return place(layout === "carousel"
      ? new THREE.Matrix4().makeRotationY(angle).multiply(move(0, 0, radius))
      : new THREE.Matrix4().makeRotationZ(-angle).multiply(move(0, radius, 0)));
  });
}

// ---------------------------------------------------------------------------
// Arranging
// ---------------------------------------------------------------------------

/** Stretching and leaning around the middle of `box`, or null for none. */
function affineOf(box: THREE.Box3, shape: ResolvedShape, up: 1 | -1): THREE.Matrix4 | null {
  if (!stretches(shape)) return null;
  const { x, y, z } = box.getCenter(new THREE.Vector3());
  return new THREE.Matrix4()
    .makeTranslation(x, y, z)
    .multiply(new THREE.Matrix4().set(
      shape.stretchX, shape.lean * up * shape.stretchY, 0, 0,
      0, shape.stretchY, 0, 0,
      0, 0, shape.stretchZ, 0,
      0, 0, 0, 1
    ))
    .multiply(new THREE.Matrix4().makeTranslation(-x, -y, -z));
}

/** One mesh of the shape, before it is modeled. */
export interface ArrangeInput {
  geometry: THREE.BufferGeometry;
  /** From the geometry to the shape */
  matrix?: THREE.Matrix4;
  partOf: (vertex: number) => number;
}

/** Sends a point of the shape, and the direction it faces, where they are now. */
export type Placement = (part: number, position: THREE.Vector3, normal: THREE.Vector3) => void;

export interface Arranged {
  /** One bent geometry per input, in the coordinates of the shape */
  geometries: { geometry: THREE.BufferGeometry; partOf: (vertex: number) => number }[];
  /** Where each copy of the geometries goes */
  copies: THREE.Matrix4[];
  place: Placement;
  /** Middle and largest side of everything */
  center: THREE.Vector3;
  largest: number;
}

/** Beyond this, smaller pieces would cost more than they show */
const MAX_SPREAD = 4;

/**
 * How many times wider the copies are than one of them. Sizes counted across a
 * shape, like those of mosaic pieces, stay those of one copy.
 */
export function copySpread(boxes: { box: THREE.Box3; first: boolean }[]): number {
  const all = new THREE.Box3();
  const one = new THREE.Box3();
  for (const { box, first } of boxes) {
    all.union(box);
    if (first) one.union(box);
  }
  const largest = (box: THREE.Box3) => (box.isEmpty() ? 0 : Math.max(...box.getSize(new THREE.Vector3()).toArray()));
  const single = largest(one);
  return single > 0 ? Math.min(MAX_SPREAD, Math.max(1, largest(all) / single)) : 1;
}

/** position, normal, uv, color, position before, normal before */
const STRIDE = 17;

/** Read the drawn triangles of a mesh, in the coordinates of the shape. */
function read({ geometry, matrix, partOf }: ArrangeInput) {
  const { position, normal, uv, color } = geometry.attributes as Record<string, THREE.BufferAttribute | undefined>;
  const count = geometry.index
    ? Math.min(geometry.index.count, geometry.drawRange.start + geometry.drawRange.count)
    : position!.count;
  const renumber = new Int32Array(position!.count).fill(-1);
  const vertices = new Buffer32(Float32Array, position!.count * STRIDE);
  const parts: number[] = [];
  const index: number[] = [];
  const point = new THREE.Vector3();
  const normalMatrix = matrix && new THREE.Matrix3().getNormalMatrix(matrix);
  for (let i = geometry.drawRange.start; i < count; i++) {
    const old = geometry.index ? geometry.index.getX(i) : i;
    if (renumber[old] < 0) {
      vertices.reserve(STRIDE);
      const out = vertices.data;
      const at = vertices.length;
      point.fromBufferAttribute(position!, old);
      if (matrix) point.applyMatrix4(matrix);
      point.toArray(out, at);
      if (normal) {
        point.fromBufferAttribute(normal, old);
        if (normalMatrix) point.applyMatrix3(normalMatrix);
        point.normalize().toArray(out, at + 3);
      }
      out[at + 6] = uv ? uv.getX(old) : 0;
      out[at + 7] = uv ? uv.getY(old) : 0;
      out[at + 8] = color ? color.getX(old) : 1;
      out[at + 9] = color ? color.getY(old) : 1;
      out[at + 10] = color ? color.getZ(old) : 1;
      for (let k = 0; k < 6; k++) out[at + 11 + k] = out[at + k];
      vertices.length += STRIDE;
      renumber[old] = parts.length;
      parts.push(partOf(old));
    }
    index.push(renumber[old]);
  }
  // A mirrored mesh turns its triangles inside out
  if (matrix && matrix.determinant() < 0) {
    for (let t = 0; t < index.length; t += 3) [index[t + 1], index[t + 2]] = [index[t + 2], index[t + 1]];
  }
  return { vertices, parts, index: new Uint32Array(index), hasUv: !!uv, hasColor: !!color };
}

export function arrange(
  inputs: ArrangeInput[],
  { shape, copies, up }: { shape: ResolvedShape | null; copies: ResolvedCopies | null; up: 1 | -1 }
): Arranged {
  const meshes = inputs.map(read);
  const point = new THREE.Vector3();
  const before = new THREE.Box3();
  for (const { vertices, parts } of meshes) {
    for (let i = 0; i < parts.length; i++) before.expandByPoint(point.fromArray(vertices.data, i * STRIDE));
  }
  if (before.isEmpty()) before.set(new THREE.Vector3(), new THREE.Vector3());
  // Stretched and leaned first, letters included. The position before stays as it was
  const affine = shape && affineOf(before, shape, up);
  const turned = affine && new THREE.Matrix3().getNormalMatrix(affine);

  const rest = new THREE.Box3();
  const partBoxes = new Map<number, THREE.Box3>();
  for (const { vertices, parts } of meshes) {
    for (let i = 0; i < parts.length; i++) {
      if (affine) {
        point.fromArray(vertices.data, i * STRIDE + 3).applyMatrix3(turned!).normalize().toArray(vertices.data, i * STRIDE + 3);
        point.fromArray(vertices.data, i * STRIDE).applyMatrix4(affine).toArray(vertices.data, i * STRIDE);
      }
      point.fromArray(vertices.data, i * STRIDE);
      rest.expandByPoint(point);
      let box = partBoxes.get(parts[i]);
      if (!box) partBoxes.set(parts[i], (box = new THREE.Box3()));
      box.expandByPoint(point);
    }
  }
  if (rest.isEmpty()) rest.set(new THREE.Vector3(), new THREE.Vector3());

  const extent = rest.getSize(new THREE.Vector3());
  const step = (Math.max(extent.x, extent.y, extent.z) || 1) * 1e-4;
  const field = shape && bends(shape) ? bendField(rest, shape, up) : null;
  // Letters keep their shape and only take their place, when there are enough of them
  const rigid = field && shape!.keepParts && partBoxes.size > 2 ? placeParts(partBoxes, rest, shape!, up, step) : null;
  // What changes from the bottom to the top needs cuts in that direction too
  const upright = !!shape && !!(shape.bulge || shape.pinch || shape.spin || shape.swirl || shape.path.length);
  const longest = upright ? Math.max(extent.x, extent.y) : extent.x;
  // A side that turns as it goes is not flat: it needs cuts across its depth too
  const turning = !!shape && !!(shape.twist || shape.spin);

  /** Bend one point and its normal, in place */
  const bend: Placement = (part, position, normal) => {
    if (!field) return;
    if (rigid) {
      const move = rigid.get(part);
      if (!move) return;
      position.applyMatrix4(move);
      normal.transformDirection(move);
      return;
    }
    const [x, y, z] = axesAt(field, position, step);
    // Normals follow the cofactors of the change, so they stay perpendicular
    const nx = normal.x, ny = normal.y, nz = normal.z;
    normal.crossVectors(y, z).multiplyScalar(nx)
      .addScaledVector(new THREE.Vector3().crossVectors(z, x), ny)
      .addScaledVector(new THREE.Vector3().crossVectors(x, y), nz)
      .normalize();
    field(position.clone(), position);
  };

  const bounds = new THREE.Box3();
  const normal = new THREE.Vector3();
  const geometries = meshes.map(({ vertices, parts, index, hasUv, hasColor }) => {
    let triangles: Uint32Array = index;
    if (field && !rigid && longest > 0) {
      triangles = cut(vertices, STRIDE, parts, index, longest / BEND_STEPS, [1, upright ? 1 : 0, turning ? 1 : 0]);
    }
    const count = parts.length;
    const data = vertices.data;
    const take = (offset: number, size: number) => {
      const values = new Float32Array(count * size);
      for (let i = 0; i < count; i++) {
        for (let k = 0; k < size; k++) values[i * size + k] = data[i * STRIDE + offset + k];
      }
      return new THREE.BufferAttribute(values, size);
    };
    const geometry = new THREE.BufferGeometry();
    const positions = take(0, 3);
    const normals = take(3, 3);
    for (let i = 0; i < count; i++) {
      point.fromBufferAttribute(positions, i);
      normal.fromBufferAttribute(normals, i);
      bend(parts[i], point, normal);
      positions.setXYZ(i, point.x, point.y, point.z);
      normals.setXYZ(i, normal.x, normal.y, normal.z);
    }
    geometry.setAttribute("position", positions);
    geometry.setAttribute("normal", normals);
    if (hasUv) geometry.setAttribute("uv", take(6, 2));
    if (hasColor) geometry.setAttribute("color", take(8, 3));
    geometry.setAttribute("rest", take(11, 3));
    geometry.setAttribute("restNormal", take(14, 3));
    geometry.setIndex(new THREE.BufferAttribute(triangles, 1));
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    if (count > 0) bounds.union(geometry.boundingBox!);
    return { geometry, partOf: (vertex: number) => parts[vertex] };
  });
  if (bounds.isEmpty()) bounds.set(new THREE.Vector3(), new THREE.Vector3());

  const matrices = copies ? copyMatrices(bounds, copies, up) : [new THREE.Matrix4()];
  const all = new THREE.Box3();
  for (const matrix of matrices) all.union(bounds.clone().applyMatrix4(matrix));
  const size = all.getSize(new THREE.Vector3());

  return {
    geometries,
    copies: matrices,
    place: (part, position, facing) => {
      if (affine) {
        position.applyMatrix4(affine);
        facing.applyMatrix3(turned!).normalize();
      }
      bend(part % PART_STRIDE, position, facing);
      const matrix = matrices[Math.floor(part / PART_STRIDE)];
      if (!matrix) return;
      position.applyMatrix4(matrix);
      facing.transformDirection(matrix);
    },
    center: all.getCenter(new THREE.Vector3()),
    largest: Math.max(size.x, size.y, size.z) || 1,
  };
}
