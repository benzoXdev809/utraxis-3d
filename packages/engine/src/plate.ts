/**
 * =============================================================================
 * Plate
 * =============================================================================
 *
 * A plate behind flat artwork, independent from React: the artwork stands on
 * it, is carved into it, or goes through it like a stencil. Works out the flat
 * outlines and where each one sits in depth; extruding them is left to the
 * geometry.
 *
 * @packageDocumentation
 */

import ClipperLib from "clipper-lib";
import type { PlateSettings } from "./types";

/** Flat [x0, y0, x1, y1, ...] ring. Outer rings are CCW, holes are CW. */
export interface Outline {
  outer: number[];
  holes: number[][];
}

export interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export type ResolvedPlate = Required<PlateSettings>;

/** The part of a shape that the plate is: it can be colored and hidden like any other */
export const PLATE_PART = 90_000;

export const defaultPlate: ResolvedPlate = {
  style: "none", shape: "rounded", margin: 0.2, thickness: 0.05, color: "#1f2030", keyring: false,
};

const STYLES = ["none", "raised", "engraved", "cut"];
const SHAPES = ["rounded", "circle", "hexagon", "heart", "shield"];
const within = (value: unknown, min: number, max: number, fallback: number) =>
  typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;

/** The settings of a plate, inside their limits. Null for no plate. */
export function resolvePlate(raw?: PlateSettings | null): ResolvedPlate | null {
  if (!raw || !STYLES.includes(raw.style!) || raw.style === "none") return null;
  return {
    style: raw.style!,
    shape: SHAPES.includes(raw.shape!) ? raw.shape! : defaultPlate.shape,
    margin: within(raw.margin, 0, 1, defaultPlate.margin),
    thickness: within(raw.thickness, 0.01, 0.3, defaultPlate.thickness),
    color: typeof raw.color === "string" && raw.color ? raw.color : defaultPlate.color,
    keyring: raw.keyring === true,
  };
}

export interface PlatePlan {
  /** Outlines in the color of the plate, each with its place in depth */
  slabs: { polygons: Outline[]; from: number; to: number }[];
  /** The artwork stands as usual, is left out, or lies thin at this depth */
  art: "raised" | "none" | { from: number; to: number };
  /** How far behind the artwork the plate reaches */
  back: number;
  box: Box;
}

// ---------------------------------------------------------------------------
// Outlines
// ---------------------------------------------------------------------------

type Point = [number, number];

const flat = (points: Point[]) => points.flat();

function arc(cx: number, cy: number, radius: number, from: number, to: number, steps: number): Point[] {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const angle = from + ((to - from) * i) / steps;
    return [cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius];
  });
}

const circle = (cx: number, cy: number, radius: number, steps = 128) => arc(cx, cy, radius, 0, Math.PI * 2, steps).slice(0, -1);

/** Outlines that fill the square from (-1, -1) to (1, 1), Y downwards */
function unitShape(shape: "heart" | "shield"): Point[] {
  if (shape === "heart") {
    return Array.from({ length: 144 }, (_, i) => {
      const t = (i / 144) * Math.PI * 2;
      const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
      return [Math.sin(t) ** 3, -(y + 2.55) / 14.5];
    });
  }
  const curve = (a: Point, b: Point, c: Point) =>
    Array.from({ length: 33 }, (_, i): Point => {
      const t = i / 32;
      return [
        (1 - t) ** 2 * a[0] + 2 * t * (1 - t) * b[0] + t * t * c[0],
        (1 - t) ** 2 * a[1] + 2 * t * (1 - t) * b[1] + t * t * c[1],
      ];
    });
  return [
    ...curve([-1, -0.86], [0, -1.12], [1, -0.86]),
    ...curve([1, -0.1], [0.94, 0.62], [0, 1]),
    ...curve([0, 1], [-0.94, 0.62], [-1, -0.1]).slice(1),
  ];
}

function inside(points: Point[], x: number, y: number): boolean {
  let found = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [ax, ay] = points[i];
    const [bx, by] = points[j];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) found = !found;
  }
  return found;
}

/** A heart or a shield, just large enough to hold a box of this size */
function around(shape: "heart" | "shield", cx: number, cy: number, halfWidth: number, halfHeight: number): Point[] {
  const unit = unitShape(shape);
  const lift = shape === "heart" ? -0.14 : -0.16;
  const fits = (scale: number) => {
    for (let i = -1; i <= 1; i += 0.25) {
      const x = (i * halfWidth) / scale;
      for (const y of [lift - halfHeight / scale, lift + halfHeight / scale]) if (!inside(unit, x, y)) return false;
    }
    return inside(unit, -halfWidth / scale, lift) && inside(unit, halfWidth / scale, lift);
  };
  let low = Math.max(halfWidth, halfHeight);
  let high = low * 2;
  while (!fits(high) && high < low * 64) high *= 2;
  for (let i = 0; i < 24; i++) {
    const middle = (low + high) / 2;
    if (fits(middle)) high = middle;
    else low = middle;
  }
  return unit.map(([x, y]) => [cx + x * high, cy + (y - lift) * high]);
}

function plateRing(box: Box, { shape, margin }: ResolvedPlate, flatSize: number): Point[] {
  const cx = (box.minX + box.maxX) / 2;
  const cy = (box.minY + box.maxY) / 2;
  const room = Math.max(flatSize * 0.02, margin * (box.maxY - box.minY));
  const w = (box.maxX - box.minX) / 2 + room;
  const h = (box.maxY - box.minY) / 2 + room;
  if (shape === "circle") {
    return circle(cx, cy, Math.hypot((box.maxX - box.minX) / 2, (box.maxY - box.minY) / 2) + room);
  }
  if (shape === "hexagon") {
    const tip = h * Math.tan(Math.PI / 6);
    return [[cx - w, cy - h], [cx + w, cy - h], [cx + w + tip, cy], [cx + w, cy + h], [cx - w, cy + h], [cx - w - tip, cy]];
  }
  if (shape === "heart" || shape === "shield") return around(shape, cx, cy, w - room / 2, h - room / 2);
  const r = Math.min(w, h) * 0.3;
  const quarter = Math.PI / 2;
  return [
    ...arc(cx + w - r, cy - h + r, r, -quarter, 0, 12),
    ...arc(cx + w - r, cy + h - r, r, 0, quarter, 12),
    ...arc(cx - w + r, cy + h - r, r, quarter, quarter * 2, 12),
    ...arc(cx - w + r, cy - h + r, r, quarter * 2, quarter * 3, 12),
  ];
}

// ---------------------------------------------------------------------------
// Cutting outlines
// ---------------------------------------------------------------------------

/** Clipper works on whole numbers */
function operations(flatSize: number) {
  const scale = 1e7 / flatSize;
  const toPath = (ring: number[]): ClipperLib.Path => {
    const path: ClipperLib.Path = [];
    for (let i = 0; i < ring.length; i += 2) path.push({ X: Math.round(ring[i] * scale), Y: Math.round(ring[i + 1] * scale) });
    return path;
  };
  const toRing = (path: ClipperLib.Path, ccw: boolean) => {
    const ring: number[] = [];
    let area = 0;
    for (let i = 0; i < path.length; i++) {
      const next = path[(i + 1) % path.length];
      area += path[i].X * next.Y - next.X * path[i].Y;
      ring.push(path[i].X / scale, path[i].Y / scale);
    }
    if (area > 0 === ccw) return ring;
    const reversed: number[] = [];
    for (let i = ring.length - 2; i >= 0; i -= 2) reversed.push(ring[i], ring[i + 1]);
    return reversed;
  };
  const run = (type: ClipperLib.ClipType, subject: number[][], clip: number[][]): Outline[] => {
    const clipper = new ClipperLib.Clipper();
    // Keeps rings that only touch apart, so that every outline can be closed
    clipper.StrictlySimple = true;
    for (const ring of subject) clipper.AddPath(toPath(ring), ClipperLib.PolyType.ptSubject, true);
    for (const ring of clip) clipper.AddPath(toPath(ring), ClipperLib.PolyType.ptClip, true);
    const tree = new ClipperLib.PolyTree();
    clipper.Execute(type, tree, ClipperLib.PolyFillType.pftNonZero, ClipperLib.PolyFillType.pftNonZero);
    return ClipperLib.JS.PolyTreeToExPolygons(tree)
      .filter(({ outer }) => outer.length > 2)
      .map(({ outer, holes }) => ({ outer: toRing(outer, true), holes: holes.filter((h) => h.length > 2).map((h) => toRing(h, false)) }));
  };
  return {
    union: (rings: number[][]) => run(ClipperLib.ClipType.ctUnion, rings, []),
    minus: (rings: number[][], cut: number[][]) => run(ClipperLib.ClipType.ctDifference, rings, cut),
  };
}

const ringsOf = (polygons: Outline[]) => polygons.flatMap(({ outer, holes }) => [outer, ...holes]);

/** Where the upright line at `x` crosses these rings */
function crossings(rings: number[][], x: number): number[] {
  const found: number[] = [];
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i += 2) {
      const j = (i + 2) % ring.length;
      const [ax, ay, bx, by] = [ring[i], ring[i + 1], ring[j], ring[j + 1]];
      if (ax > x !== bx > x) found.push(ay + ((x - ax) / (bx - ax)) * (by - ay));
    }
  }
  return found;
}

/**
 * The artwork as a stencil: a thin bridge through it holds every part of the
 * plate that it surrounds, such as the middle of an O. Surrounded parts too
 * small to hold are cut away with the rest.
 */
export function stencil(art: Outline[], flatSize: number): Outline[] {
  const clip = operations(flatSize);
  const width = flatSize * 0.012;
  const whole = clip.union(ringsOf(art));
  const rings = ringsOf(whole);
  const bridges: number[][] = [];
  const shapes = whole.map(({ outer, holes }) => ({
    outer,
    holes: holes.filter((hole) => {
      const xs = hole.filter((_, i) => i % 2 === 0);
      const ys = hole.filter((_, i) => i % 2 === 1);
      const low = Math.min(...ys);
      const high = Math.max(...ys);
      if (Math.max(...xs) - Math.min(...xs) < width * 2 || high - low < width * 2) return false;
      // Through the middle of its upper (or lower) end, whichever way out is shorter
      const ways = ([[low, -1], [high, 1]] as const).map(([end, direction]) => {
        const ends = xs.filter((_, i) => Math.abs(ys[i] - end) < width / 2);
        const x = ends.reduce((sum, value) => sum + value, 0) / ends.length;
        const beyond = crossings(rings, x).filter((y) => (y - end) * direction > width * 0.01);
        const out = beyond.length ? (direction < 0 ? Math.max(...beyond) : Math.min(...beyond)) : end + direction * width;
        return { x, end, out, direction, length: Math.abs(out - end) };
      });
      const { x, end, out, direction } = ways[1].length < ways[0].length * 0.8 ? ways[1] : ways[0];
      const [a, b] = [end - direction * width, out + direction * width];
      const [top, bottom] = a < b ? [a, b] : [b, a];
      bridges.push([x - width / 2, top, x + width / 2, top, x + width / 2, bottom, x - width / 2, bottom]);
      return true;
    }),
  }));
  return clip.minus(ringsOf(shapes), bridges);
}

// ---------------------------------------------------------------------------
// Plan
// ---------------------------------------------------------------------------

/** What to extrude, and where, for artwork that fills `box`. */
export function planPlate(art: Outline[], box: Box, flatSize: number, settings: ResolvedPlate): PlatePlan {
  const clip = operations(flatSize);
  let ring = flat(plateRing(box, settings, flatSize));
  let plate = clip.union([ring]);
  const thickness = settings.thickness * flatSize;
  if (settings.keyring) {
    const radius = Math.max(flatSize * 0.04, thickness * 0.8);
    const cx = (box.minX + box.maxX) / 2;
    const top = Math.min(...crossings([ring], cx + radius * 0.01));
    const cy = top - radius * 0.5;
    const lug = clip.union([...ringsOf(plate), clip.union([flat(circle(cx, cy, radius, 64))])[0].outer]);
    plate = clip.minus(ringsOf(lug), [clip.union([flat(circle(cx, cy, radius * 0.5, 48))])[0].outer]);
    ring = lug[0].outer;
  }
  const xs = ringsOf(plate).flatMap((r) => r.filter((_, i) => i % 2 === 0));
  const ys = ringsOf(plate).flatMap((r) => r.filter((_, i) => i % 2 === 1));
  const bounds = { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };

  /** Enough for solids to meet rather than only touch */
  const overlap = flatSize * 0.0008;
  if (settings.style === "raised") {
    return { slabs: [{ polygons: plate, from: overlap - thickness, to: overlap }], art: "raised", back: thickness - overlap, box: bounds };
  }
  if (settings.style === "engraved") {
    const depth = Math.min(thickness * 0.5, flatSize * 0.02);
    return {
      slabs: [
        { polygons: plate, from: -thickness, to: -depth },
        { polygons: clip.minus(ringsOf(plate), ringsOf(clip.union(ringsOf(art)))), from: -depth - overlap, to: 0 },
      ],
      art: { from: -depth - overlap, to: -depth + overlap },
      back: thickness,
      box: bounds,
    };
  }
  const holed = clip.minus(ringsOf(plate), ringsOf(stencil(art, flatSize)));
  return { slabs: [{ polygons: holed.length ? holed : plate, from: -thickness, to: 0 }], art: "none", back: thickness, box: bounds };
}
