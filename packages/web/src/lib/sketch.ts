/**
 * =============================================================================
 * Sketch
 * =============================================================================
 *
 * Free drawing: strokes and shapes on a square pad, with smoothing, mirror and
 * radial symmetry. A drawing becomes SVG, where every stroke is one part, so
 * each one can be colored, raised or painted on its own.
 */

import type { PaintOp, PartStyles } from "utraxis3d/types";
import { PART_STRIDE } from "utraxis3d/arrange";

/** "poly" and "curve" are what recognized shapes are made with: their points are kept as they are */
export type SketchTool = "pen" | "line" | "rect" | "ellipse" | "polygon" | "star" | "lasso" | "poly" | "curve";

/** How the edges look in 3D. "soft" follows the bevel of the whole scene */
export type SketchEdge = "sharp" | "soft" | "round" | "rod";
export const SKETCH_EDGES: SketchEdge[] = ["sharp", "soft", "round", "rod"];

export interface SketchItem {
  tool: SketchTool;
  color: string;
  /** Thickness of the line, in pad units */
  width: number;
  /** Filled shape instead of a line */
  fill: boolean;
  /** Drawn a second time on the other side */
  mirror: boolean;
  /** Copies around the center, 1 for none */
  radial: number;
  /** Square ends and sharp corners. Default: round */
  tip?: "square";
  /** Default "soft" */
  edge?: Exclude<SketchEdge, "soft">;
  /** x and y in turn. Shapes have their first and last corner */
  points: number[];
}

/** Side of the pad */
export const PAD = 1000;
export const SKETCH_TOOLS: SketchTool[] = ["pen", "line", "rect", "ellipse", "polygon", "star", "lasso", "poly", "curve"];
export const WIDTH_RANGE = { min: 6, max: 160 };
export const MAX_RADIAL = 12;
/** A guard against broken files, far above what drawing by hand can reach: the editor must read back all it saves */
const MAX_ITEMS = 20_000;
const MAX_NUMBERS = 12_000;

type Point = [number, number];

const pairs = (points: number[]): Point[] =>
  Array.from({ length: points.length >> 1 }, (_, i) => [points[i * 2], points[i * 2 + 1]]);

// ---------------------------------------------------------------------------
// Smoothing
// ---------------------------------------------------------------------------

/** Drop the points that don't change the shape by more than `tolerance`. */
export function simplify(points: number[], tolerance = 2.5): number[] {
  const list = pairs(points);
  if (list.length <= 2) return points.slice();
  const keep = new Uint8Array(list.length);
  keep[0] = keep[list.length - 1] = 1;
  const stack: [number, number][] = [[0, list.length - 1]];
  while (stack.length > 0) {
    const [from, to] = stack.pop()!;
    const [ax, ay] = list[from];
    const [dx, dy] = [list[to][0] - ax, list[to][1] - ay];
    const length = dx * dx + dy * dy;
    let worst = tolerance * tolerance;
    let index = -1;
    for (let i = from + 1; i < to; i++) {
      const t = length ? Math.min(1, Math.max(0, ((list[i][0] - ax) * dx + (list[i][1] - ay) * dy) / length)) : 0;
      const [x, y] = [list[i][0] - ax - t * dx, list[i][1] - ay - t * dy];
      if (x * x + y * y > worst) { worst = x * x + y * y; index = i; }
    }
    if (index < 0) continue;
    keep[index] = 1;
    stack.push([from, index], [index, to]);
  }
  return list.filter((_, i) => keep[i]).flat();
}

/** A finished stroke: smoothed, and never too long to be read back from a file. */
export function compact(points: number[]): number[] {
  let result = simplify(points);
  for (let tolerance = 4; result.length > MAX_NUMBERS; tolerance *= 1.6) result = simplify(points, tolerance);
  return result;
}

// ---------------------------------------------------------------------------
// Outlines
// ---------------------------------------------------------------------------

interface Outline {
  points: Point[];
  closed: boolean;
  /** Drawn as a curve through the points */
  smooth: boolean;
}

/** The line that a stroke or shape follows, before symmetry. */
export function outlineOf({ tool, fill, points }: SketchItem): Outline {
  const list = pairs(points);
  if (tool === "pen" || tool === "lasso") return { points: list, closed: (fill || tool === "lasso") && list.length > 2, smooth: true };
  if (tool === "poly" || tool === "curve") return { points: list, closed: list.length > 2, smooth: tool === "curve" };
  const [[ax, ay], [bx, by]] = [list[0], list[list.length - 1]];
  if (tool === "line") return { points: [[ax, ay], [bx, by]], closed: false, smooth: false };
  if (tool === "rect") return { points: [[ax, ay], [bx, ay], [bx, by], [ax, by]], closed: true, smooth: false };
  const [cx, cy, rx, ry] = [(ax + bx) / 2, (ay + by) / 2, Math.abs(bx - ax) / 2, Math.abs(by - ay) / 2];
  const around = (count: number, radius: (i: number) => number): Point[] =>
    Array.from({ length: count }, (_, i) => {
      const angle = (2 * Math.PI * i) / count - Math.PI / 2;
      return [cx + rx * radius(i) * Math.cos(angle), cy + ry * radius(i) * Math.sin(angle)];
    });
  if (tool === "ellipse") return { points: around(32, () => 1), closed: true, smooth: true };
  if (tool === "polygon") return { points: around(6, () => 1), closed: true, smooth: false };
  return { points: around(10, (i) => (i % 2 ? 0.45 : 1)), closed: true, smooth: false };
}

/** Where a point goes in every copy made by the symmetry. */
export function symmetryOf({ mirror, radial }: Pick<SketchItem, "mirror" | "radial">): ((point: Point) => Point)[] {
  const center = PAD / 2;
  return Array.from({ length: radial }, (_, k) => {
    const angle = (2 * Math.PI * k) / radial;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    return (mirror ? [1, -1] : [1]).map((side) => ([x, y]: Point): Point => {
      const [u, v] = [(x - center) * side, y - center];
      return [center + u * cos - v * sin, center + u * sin + v * cos];
    });
  }).flat();
}

const round = (value: number) => Math.round(value * 10) / 10;

/** SVG path data of an outline. */
export function pathOf({ points, closed, smooth }: Outline): string {
  const at = (i: number) => points[closed ? (i + points.length) % points.length : Math.min(points.length - 1, Math.max(0, i))];
  let path = `M${round(points[0][0])} ${round(points[0][1])}`;
  const count = closed ? points.length : points.length - 1;
  for (let i = 0; i < count; i++) {
    const [b, c] = [at(i), at(i + 1)];
    if (!smooth || points.length < 3) {
      path += `L${round(c[0])} ${round(c[1])}`;
      continue;
    }
    // Catmull-Rom: the curve goes through every point
    const [a, d] = [at(i - 1), at(i + 2)];
    path += `C${round(b[0] + (c[0] - a[0]) / 6)} ${round(b[1] + (c[1] - a[1]) / 6)} `
      + `${round(c[0] - (d[0] - b[0]) / 6)} ${round(c[1] - (d[1] - b[1]) / 6)} ${round(c[0])} ${round(c[1])}`;
  }
  return closed ? `${path}Z` : path;
}

export interface SketchShape {
  path: string;
  /** A single point: drawn as a disc, or a square with a square tip */
  dot?: Point;
  fill: boolean;
}

/** Everything one item draws, symmetry included. */
export function shapesOf(item: SketchItem): SketchShape[] {
  const outline = outlineOf(item);
  const single = outline.points.every(([x, y]) => Math.hypot(x - outline.points[0][0], y - outline.points[0][1]) < 1);
  return symmetryOf(item).map((move) => {
    if (single) return { path: "", dot: move(outline.points[0]), fill: true };
    const fill = (item.fill || item.tool === "lasso") && outline.points.length > 2 && item.tool !== "line";
    return { path: pathOf({ ...outline, points: outline.points.map(move) }), fill };
  });
}

/**
 * The drawing as SVG, or an empty string. Item `i` is part `i`.
 * A file saved for other programs asks for the `frame` of the pad.
 */
export function sketchToSvg(items: SketchItem[], frame = false): string {
  if (items.length === 0) return "";
  const elements = items.flatMap((item, part) => shapesOf(item).map(({ path, dot, fill }) => {
    const edge = item.edge ? ` data-edge="${item.edge}"` : "";
    const mark = `data-part="${part}" data-label="Stroke ${part + 1}"${edge}`;
    const half = item.width / 2;
    // A rod of no length is a ball (a short cylinder with a square tip)
    if (dot && item.edge === "rod") {
      const reach = item.tip === "square" ? half : 0.05;
      return `<path ${mark} d="M${round(dot[0] - reach)} ${round(dot[1])}L${round(dot[0] + reach)} ${round(dot[1])}" fill="none" stroke="${item.color}" stroke-width="${item.width}" stroke-linecap="${item.tip === "square" ? "butt" : "round"}"/>`;
    }
    if (dot) {
      return item.tip === "square"
        ? `<rect ${mark} x="${round(dot[0] - half)}" y="${round(dot[1] - half)}" width="${item.width}" height="${item.width}" fill="${item.color}"/>`
        : `<circle ${mark} cx="${round(dot[0])}" cy="${round(dot[1])}" r="${half}" fill="${item.color}"/>`;
    }
    const ends = item.tip === "square" ? `stroke-linecap="square" stroke-linejoin="miter"` : `stroke-linecap="round" stroke-linejoin="round"`;
    const paint = fill
      ? `fill="${item.color}"`
      : `fill="none" stroke="${item.color}" stroke-width="${item.width}" ${ends}`;
    return `<path ${mark} d="${path}" ${paint}/>`;
  }));
  // No viewBox in the scene: a shape as large as the pad must not be taken for a background
  const box = frame ? ` viewBox="0 0 ${PAD} ${PAD}" width="${PAD}" height="${PAD}"` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg"${box}>${elements.join("")}</svg>`;
}

// ---------------------------------------------------------------------------
// Erasing
// ---------------------------------------------------------------------------

function distanceToSegment([x, y]: Point, [ax, ay]: Point, [bx, by]: Point): number {
  const [dx, dy] = [bx - ax, by - ay];
  const length = dx * dx + dy * dy;
  const t = length ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / length)) : 0;
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}

function contains(points: Point[], [x, y]: Point): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [ax, ay] = points[i];
    const [bx, by] = points[j];
    if (ay > y !== by > y && x < ax + ((y - ay) * (bx - ax)) / (by - ay)) inside = !inside;
  }
  return inside;
}

/** The topmost item under a point, or -1. */
export function itemAt(items: SketchItem[], point: Point, reach = 14): number {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    const outline = outlineOf(item);
    for (const move of symmetryOf(item)) {
      const points = outline.points.map(move);
      const filled = (item.fill || item.tool === "lasso") && item.tool !== "line";
      if (filled && contains(points, point)) return i;
      const near = Math.max(reach, item.width / 2);
      const count = outline.closed ? points.length : points.length - 1;
      if (points.length === 1 && Math.hypot(point[0] - points[0][0], point[1] - points[0][1]) <= near) return i;
      for (let k = 0; k < count; k++) {
        if (distanceToSegment(point, points[k], points[(k + 1) % points.length]) <= near) return i;
      }
    }
  }
  return -1;
}

/** Remove one item, and keep the colors and paint of the others on them. */
export function removeItem(items: SketchItem[], index: number, styles: PartStyles, paint: PaintOp[]) {
  const nextStyles: PartStyles = {};
  for (const [key, style] of Object.entries(styles)) {
    const part = Number(key);
    if (part !== index) nextStyles[part > index ? part - 1 : part] = style;
  }
  const nextPaint = paint.flatMap((op) => {
    const points: number[] = [];
    for (let i = 0; i < op.points.length; i += 7) {
      const part = op.points[i] % PART_STRIDE;
      if (part !== index) points.push(op.points[i] - (part > index ? 1 : 0), ...op.points.slice(i + 1, i + 7));
    }
    return points.length > 0 ? [{ ...op, points }] : [];
  });
  return { items: items.filter((_, i) => i !== index), styles: nextStyles, paint: nextPaint };
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

const HEX = /^#[0-9a-f]{6}$/i;
const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const within = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Keep the strokes of a project file that make sense. */
export function parseSketch(raw: unknown): SketchItem[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX_ITEMS).flatMap((entry: unknown): SketchItem[] => {
    if (typeof entry !== "object" || entry === null) return [];
    const { tool, color, width, fill, mirror, radial, tip, edge, points } = entry as Record<string, unknown>;
    if (!SKETCH_TOOLS.includes(tool as SketchTool) || typeof color !== "string" || !HEX.test(color)) return [];
    if (!Array.isArray(points) || points.length < 2 || points.length % 2 !== 0 || points.length > MAX_NUMBERS) return [];
    if (!points.every(isNumber)) return [];
    return [{
      tool: tool as SketchTool,
      color,
      width: within(isNumber(width) ? width : 40, WIDTH_RANGE.min, WIDTH_RANGE.max),
      fill: fill === true,
      mirror: mirror === true,
      radial: isNumber(radial) ? Math.round(within(radial, 1, MAX_RADIAL)) : 1,
      ...(tip === "square" ? { tip: "square" as const } : {}),
      ...(edge !== "soft" && SKETCH_EDGES.includes(edge as SketchEdge) ? { edge: edge as Exclude<SketchEdge, "soft"> } : {}),
      points: points.map((value) => within(value, -PAD, PAD * 2)),
    }];
  });
}
