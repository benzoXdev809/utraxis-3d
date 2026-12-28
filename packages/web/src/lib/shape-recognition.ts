/**
 * =============================================================================
 * Shape Recognition
 * =============================================================================
 *
 * Turns a hand drawn stroke into the shape it was meant to be: line, circle,
 * ellipse, square, rectangle, triangle, regular polygon or star. A stroke that
 * is none of these stays as it was drawn.
 */

export type ShapeKind = "line" | "circle" | "ellipse" | "square" | "rectangle" | "triangle" | "polygon" | "star";

export interface Recognized {
  kind: ShapeKind;
  /** The drawing tool that makes this shape */
  tool: "line" | "rect" | "ellipse" | "poly" | "curve";
  points: number[];
}

type Point = [number, number];

/** A stroke smaller than this is left as drawn, in pad units */
const SMALLEST = 50;
/** Points a stroke is measured with */
const SAMPLES = 96;
/** Samples to each side that the turning of a corner is measured over */
const REACH = 4;
/** Turning above this is a corner */
const CORNER = (34 * Math.PI) / 180;
const DEGREE = Math.PI / 180;

const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const mean = (values: number[]) => values.reduce((total, value) => total + value, 0) / values.length;
const center = (points: Point[]): Point => [mean(points.map((p) => p[0])), mean(points.map((p) => p[1]))];
const spread = (values: number[]) => {
  const middle = mean(values);
  return Math.max(...values.map((value) => Math.abs(value - middle))) / middle;
};
const turned = ([x, y]: Point, [cx, cy]: Point, angle: number): Point => {
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  return [cx + (x - cx) * cos - (y - cy) * sin, cy + (x - cx) * sin + (y - cy) * cos];
};
/** How far `angle` is from the nearest multiple of `step`, with its sign */
const offStep = (angle: number, step: number) => angle - Math.round(angle / step) * step;
const flat = (points: Point[]) => points.flat().map((value) => Math.round(value * 10) / 10);

function lengthOf(points: Point[]): number {
  let length = 0;
  for (let i = 1; i < points.length; i++) length += distance(points[i - 1], points[i]);
  return length;
}

function distanceToSegment([x, y]: Point, [ax, ay]: Point, [bx, by]: Point): number {
  const [dx, dy] = [bx - ax, by - ay];
  const length = dx * dx + dy * dy;
  const t = length ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / length)) : 0;
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}

/** `count` points at even distances along a closed line. */
function resample(points: Point[], count: number): Point[] {
  const path = [...points, points[0]];
  const step = lengthOf(path) / count;
  const result: Point[] = [];
  let travelled = 0;
  let i = 1;
  for (let k = 0; k < count; k++) {
    const target = k * step;
    while (i < path.length - 1 && travelled + distance(path[i - 1], path[i]) < target) {
      travelled += distance(path[i - 1], path[i]);
      i++;
    }
    const part = distance(path[i - 1], path[i]);
    const t = part ? (target - travelled) / part : 0;
    result.push([
      path[i - 1][0] + (path[i][0] - path[i - 1][0]) * t,
      path[i - 1][1] + (path[i][1] - path[i - 1][1]) * t,
    ]);
  }
  return result;
}

/** The direction in which points are spread the most, and their middle. */
function axisOf(points: Point[]): { middle: Point; angle: number } {
  const middle = center(points);
  let xx = 0, yy = 0, xy = 0;
  for (const [x, y] of points) {
    xx += (x - middle[0]) ** 2;
    yy += (y - middle[1]) ** 2;
    xy += (x - middle[0]) * (y - middle[1]);
  }
  return { middle, angle: 0.5 * Math.atan2(2 * xy, xx - yy) };
}

// ---------------------------------------------------------------------------
// Line
// ---------------------------------------------------------------------------

function lineOf(points: Point[]): Recognized | null {
  const [from, to] = [points[0], points[points.length - 1]];
  const chord = distance(from, to);
  if (chord < SMALLEST || lengthOf(points) > chord * 1.2) return null;
  if (points.some((point) => distanceToSegment(point, from, to) > Math.max(12, chord * 0.05))) return null;
  // Nearly level, upright or diagonal lines become exactly that
  let angle = Math.atan2(to[1] - from[1], to[0] - from[0]);
  const off = offStep(angle, Math.PI / 4);
  if (Math.abs(off) < 5 * DEGREE) angle -= off;
  const end: Point = [from[0] + chord * Math.cos(angle), from[1] + chord * Math.sin(angle)];
  return { kind: "line", tool: "line", points: flat([from, end]) };
}

// ---------------------------------------------------------------------------
// Closed shapes
// ---------------------------------------------------------------------------

/** The stroke as a loop: what goes past its own start is cut off. Null if it stays open. */
function loopOf(points: Point[]): Point[] | null {
  const length = lengthOf(points);
  let end = points.length - 1;
  let gap = distance(points[0], points[end]);
  let travelled = 0;
  for (let i = points.length - 1; i > 0 && travelled < length * 0.2; i--) {
    travelled += distance(points[i], points[i - 1]);
    const near = distance(points[0], points[i - 1]);
    if (near < gap) { gap = near; end = i - 1; }
  }
  return gap <= length * 0.11 ? points.slice(0, end + 1) : null;
}

interface Corner {
  /** The sample it is at */
  at: number;
  /** How much the line turns there, with its sign */
  turn: number;
}

function cornersOf(samples: Point[]): Corner[] {
  const count = samples.length;
  const wrap = (i: number) => ((i % count) + count) % count;
  // Without the shake of the hand
  const smooth = samples.map((_, i): Point => center([samples[wrap(i - 1)], samples[i], samples[wrap(i + 1)]]));
  const turns = smooth.map((point, i) => {
    const before = smooth[wrap(i - REACH)];
    const after = smooth[wrap(i + REACH)];
    const [ax, ay] = [point[0] - before[0], point[1] - before[1]];
    const [bx, by] = [after[0] - point[0], after[1] - point[1]];
    return Math.atan2(ax * by - ay * bx, ax * bx + ay * by);
  });
  const corners: Corner[] = [];
  for (let i = 0; i < count; i++) {
    const size = Math.abs(turns[i]);
    if (size < CORNER) continue;
    let highest = true;
    for (let k = 1; k <= REACH; k++) {
      if (Math.abs(turns[wrap(i - k)]) >= size || Math.abs(turns[wrap(i + k)]) > size) { highest = false; break; }
    }
    if (highest) corners.push({ at: i, turn: turns[i] });
  }
  return corners;
}

/** Sharp corners, where the straight lines fitted to the sides meet. */
function verticesOf(samples: Point[], corners: Corner[], size: number): Point[] {
  const count = samples.length;
  const sides = corners.map((corner, i) => {
    const next = corners[(i + 1) % corners.length];
    const length = (next.at - corner.at + count) % count;
    const inner: Point[] = [];
    for (let k = 2; k <= length - 2; k++) inner.push(samples[(corner.at + k) % count]);
    if (inner.length < 3) {
      const [a, b] = [samples[corner.at], samples[next.at]];
      return { middle: a, angle: Math.atan2(b[1] - a[1], b[0] - a[0]) };
    }
    return axisOf(inner);
  });
  return corners.map((corner, i) => {
    const a = sides[(i + sides.length - 1) % sides.length];
    const b = sides[i];
    const [ux, uy, vx, vy] = [Math.cos(a.angle), Math.sin(a.angle), Math.cos(b.angle), Math.sin(b.angle)];
    const cross = ux * vy - uy * vx;
    const rounded = samples[corner.at];
    if (Math.abs(cross) < 0.05) return rounded;
    const t = ((b.middle[0] - a.middle[0]) * vy - (b.middle[1] - a.middle[1]) * vx) / cross;
    const met: Point = [a.middle[0] + ux * t, a.middle[1] + uy * t];
    return distance(met, rounded) < size * 0.25 ? met : rounded;
  });
}

function rectangleOf(vertices: Point[]): Recognized | null {
  // Every corner near a right angle
  for (let i = 0; i < 4; i++) {
    const [a, b, c] = [vertices[(i + 3) % 4], vertices[i], vertices[(i + 1) % 4]];
    const [ux, uy, vx, vy] = [a[0] - b[0], a[1] - b[1], c[0] - b[0], c[1] - b[1]];
    const angle = Math.acos((ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1));
    if (Math.abs(angle - Math.PI / 2) > 20 * DEGREE) return null;
  }
  // The turn of the rectangle: the mean of its sides, a quarter turn apart or not
  let sin = 0, cos = 0;
  for (let i = 0; i < 4; i++) {
    const [a, b] = [vertices[i], vertices[(i + 1) % 4]];
    const angle = 4 * Math.atan2(b[1] - a[1], b[0] - a[0]);
    sin += Math.sin(angle);
    cos += Math.cos(angle);
  }
  let angle = Math.atan2(sin, cos) / 4;
  const middle = center(vertices);
  const level = vertices.map((vertex) => turned(vertex, middle, -angle));
  const sorted = (axis: 0 | 1) => level.map((point) => point[axis]).sort((a, b) => a - b);
  const [xs, ys] = [sorted(0), sorted(1)];
  let width = (xs[2] + xs[3] - xs[0] - xs[1]) / 2;
  let height = (ys[2] + ys[3] - ys[0] - ys[1]) / 2;
  const square = Math.abs(width - height) < 0.12 * Math.max(width, height);
  if (square) width = height = (width + height) / 2;
  const kind = square ? "square" : "rectangle";
  const box: Point[] = [
    [middle[0] - width / 2, middle[1] - height / 2],
    [middle[0] + width / 2, middle[1] - height / 2],
    [middle[0] + width / 2, middle[1] + height / 2],
    [middle[0] - width / 2, middle[1] + height / 2],
  ];
  if (Math.abs(angle) < 7 * DEGREE) angle = 0;
  if (angle === 0) return { kind, tool: "rect", points: flat([box[0], box[2]]) };
  return { kind, tool: "poly", points: flat(box.map((point) => turned(point, middle, angle))) };
}

/** A polygon with equal sides around the same middle, or null when they are not. */
function regularOf(vertices: Point[]): Point[] | null {
  const count = vertices.length;
  const sides = vertices.map((vertex, i) => distance(vertex, vertices[(i + 1) % count]));
  const middle = center(vertices);
  const radii = vertices.map((vertex) => distance(vertex, middle));
  if (spread(sides) > 0.25 || spread(radii) > 0.15) return null;
  const around = mean(vertices.map((vertex, i) => offStep(
    Math.atan2(vertex[1] - middle[1], vertex[0] - middle[0]) - Math.atan2(vertices[0][1] - middle[1], vertices[0][0] - middle[0])
    - (i * 2 * Math.PI) / count * direction(vertices),
    2 * Math.PI
  )));
  let start = Math.atan2(vertices[0][1] - middle[1], vertices[0][0] - middle[0]) + around;
  // A corner at the top, or a flat top, when it nearly is
  const step = Math.PI / count;
  const off = offStep(start + Math.PI / 2, step);
  if (Math.abs(off) < 9 * DEGREE) start -= off;
  const radius = mean(radii);
  return vertices.map((_, i): Point => {
    const angle = start + ((i * 2 * Math.PI) / count) * direction(vertices);
    return [middle[0] + radius * Math.cos(angle), middle[1] + radius * Math.sin(angle)];
  });
}

/** 1 when the corners go one way around, -1 the other way. */
function direction(vertices: Point[]): 1 | -1 {
  let area = 0;
  for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
    area += vertices[j][0] * vertices[i][1] - vertices[i][0] * vertices[j][1];
  }
  return area >= 0 ? 1 : -1;
}

function polygonOf(vertices: Point[]): Recognized {
  if (vertices.length === 4) {
    const rectangle = rectangleOf(vertices);
    if (rectangle) return rectangle;
    return { kind: "polygon", tool: "poly", points: flat(vertices) };
  }
  let result = regularOf(vertices) ?? vertices;
  if (vertices.length === 3) {
    // A side that is nearly level becomes level
    const middle = center(result);
    for (let i = 0; i < 3; i++) {
      const [a, b] = [result[i], result[(i + 1) % 3]];
      const off = offStep(Math.atan2(b[1] - a[1], b[0] - a[0]), Math.PI);
      if (Math.abs(off) < 7 * DEGREE) {
        result = result.map((point) => turned(point, middle, -off));
        break;
      }
    }
  }
  return { kind: vertices.length === 3 ? "triangle" : "polygon", tool: "poly", points: flat(result) };
}

/** Corners that turn one way and the other in turn, as those of a star do. */
function starOf(samples: Point[], corners: Corner[]): Recognized | null {
  if (corners.length < 8 || corners.length > 16 || corners.length % 2 !== 0) return null;
  if (!corners.every((corner, i) => corner.turn * corners[(i + 1) % corners.length].turn < 0)) return null;
  const middle = center(corners.map((corner) => samples[corner.at]));
  const radii = corners.map((corner) => distance(samples[corner.at], middle));
  const odd = mean(radii.filter((_, i) => i % 2 === 1));
  const even = mean(radii.filter((_, i) => i % 2 === 0));
  const [outer, inner] = even > odd ? [even, odd] : [odd, even];
  if (inner > outer * 0.75) return null;
  const first = even > odd ? 0 : 1;
  const points = corners.length / 2;
  const tip = samples[corners[first].at];
  const way = direction(corners.map((corner) => samples[corner.at]));
  const base = Math.atan2(tip[1] - middle[1], tip[0] - middle[0]);
  let start = base + mean(Array.from({ length: points }, (_, i) => {
    const vertex = samples[corners[first + i * 2].at];
    return offStep(Math.atan2(vertex[1] - middle[1], vertex[0] - middle[0]) - base - ((i * 2 * Math.PI) / points) * way, 2 * Math.PI);
  }));
  // A point at the top when it nearly is
  const off = offStep(start + Math.PI / 2, (2 * Math.PI) / points);
  if (Math.abs(off) < 12 * DEGREE) start -= off;
  const star = Array.from({ length: points * 2 }, (_, i): Point => {
    const radius = i % 2 ? inner : outer;
    const angle = start + ((i * Math.PI) / points) * way;
    return [middle[0] + radius * Math.cos(angle), middle[1] + radius * Math.sin(angle)];
  });
  return { kind: "star", tool: "poly", points: flat(star) };
}

interface Ellipse {
  middle: Point;
  angle: number;
  a: number;
  b: number;
  /** Mean distance of the samples to the ellipse, relative to its size */
  error: number;
}

function ellipseFit(samples: Point[]): Ellipse {
  const { middle, angle } = axisOf(samples);
  const level = samples.map((point) => turned(point, middle, -angle));
  const xs = level.map((point) => point[0]);
  const ys = level.map((point) => point[1]);
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const [cx, cy] = [(left + right) / 2, (top + bottom) / 2];
  const [a, b] = [(right - left) / 2, (bottom - top) / 2];
  const error = mean(level.map(([x, y]) => Math.abs(Math.hypot((x - cx) / (a || 1), (y - cy) / (b || 1)) - 1)));
  return { middle: turned([cx, cy], middle, angle), angle, a, b, error };
}

function ellipseOf({ middle: [x, y], angle, a, b }: Ellipse): Recognized {
  const box = (rx: number, ry: number) => flat([[x - rx, y - ry], [x + rx, y + ry]]);
  if (Math.max(a, b) < Math.min(a, b) * 1.18) {
    const radius = (a + b) / 2;
    return { kind: "circle", tool: "ellipse", points: box(radius, radius) };
  }
  const off = offStep(angle, Math.PI / 2);
  if (Math.abs(off) < 8 * DEGREE) {
    const upright = Math.abs(Math.sin(angle)) > 0.7;
    return { kind: "ellipse", tool: "ellipse", points: upright ? box(b, a) : box(a, b) };
  }
  const points = Array.from({ length: 24 }, (_, i): Point => {
    const around = (i * 2 * Math.PI) / 24;
    return turned([x + a * Math.cos(around), y + b * Math.sin(around)], [x, y], angle);
  });
  return { kind: "ellipse", tool: "curve", points: flat(points) };
}

function closedShapeOf(loop: Point[]): Recognized | null {
  const samples = resample(loop, SAMPLES);
  const ellipse = ellipseFit(samples);
  // A flat loop is a scribble, not a shape
  if (Math.min(ellipse.a, ellipse.b) < Math.max(ellipse.a, ellipse.b) * 0.12) return null;
  const size = (ellipse.a + ellipse.b) / 2;
  const corners = cornersOf(samples);

  const star = starOf(samples, corners);
  if (star) return star;

  let polygon: Point[] | null = null;
  let error = Infinity;
  if (corners.length >= 3 && corners.length <= 8 && corners.every((corner) => corner.turn * corners[0].turn > 0)) {
    polygon = verticesOf(samples, corners, size);
    error = mean(samples.map((sample) =>
      Math.min(...polygon!.map((vertex, i) => distanceToSegment(sample, vertex, polygon![(i + 1) % polygon!.length]))))) / size;
  }
  if (polygon && error < 0.055 && error < ellipse.error * 0.8) return polygonOf(polygon);
  if (ellipse.error < 0.065) return ellipseOf(ellipse);
  return polygon && error < 0.055 ? polygonOf(polygon) : null;
}

/**
 * The shape a stroke was meant to be, or null when it is a drawing of its own.
 * `area` is for strokes that are always closed, as those of the free shape tool.
 */
export function recognizeShape(stroke: number[], area = false): Recognized | null {
  const points: Point[] = [];
  for (let i = 0; i + 1 < stroke.length; i += 2) points.push([stroke[i], stroke[i + 1]]);
  if (points.length < 3) return null;
  const xs = points.map((point) => point[0]);
  const ys = points.map((point) => point[1]);
  if (Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) < SMALLEST) return null;
  const line = area ? null : lineOf(points);
  if (line) return line;
  const loop = loopOf(points) ?? (area ? points : null);
  return loop && loop.length > 2 ? closedShapeOf(loop) : null;
}
