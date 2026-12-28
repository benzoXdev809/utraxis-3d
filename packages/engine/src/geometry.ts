/**
 * =============================================================================
 * Geometry
 * =============================================================================
 *
 * SVG-to-mesh pipeline, independent from React. Reads the visible paths of an
 * SVG, flattens curves to a size-relative tolerance, resolves fills and strokes
 * into clean polygons, and extrudes them into one indexed, smooth-shaded
 * BufferGeometry. Depth is applied separately, so changing it never rebuilds.
 *
 * @packageDocumentation
 */

import * as THREE from "three";
import { SVGLoader } from "three/examples/jsm/loaders/SVGLoader.js";
import ClipperLib from "clipper-lib";
import { PLATE_PART, planPlate, resolvePlate } from "./plate";
import { buildRod } from "./rod";
import type { PartInfo, PartStyle, PartStyles, PlateSettings } from "./types";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Flat [x0, y0, x1, y1, ...] ring. Outer rings are CCW, holes are CW. */
type Ring = number[];

interface Polygon {
  outer: Ring;
  holes: Ring[];
}

/** One fill or one stroke of one SVG path. */
interface Paint {
  subPaths: THREE.Path[];
  /** CSS color, or null when the paint follows `currentColor` */
  color: string | null;
  stroke?: { width: number; join: string; cap: string; miterLimit: number };
  evenOdd: boolean;
  /** Part of the artwork this paint belongs to */
  part: number;
  label?: string;
  /** Edges asked for by the artwork itself (`data-edge`), in place of the shared bevel */
  edge?: PartEdge;
  /** Widest bevel the artwork has room for (`data-max-bevel`, in its own units) */
  maxBevel?: number;
}

/** "sharp" has no bevel, "round" has soft wide edges, "rod" makes a line round all over */
export type PartEdge = "sharp" | "round" | "rod";
const PART_EDGES: PartEdge[] = ["sharp", "round", "rod"];

/** Vertices and triangles of one paint inside the shared buffers. */
interface PaintRange {
  part: number;
  color: string | null;
  start: number;
  count: number;
  indexStart: number;
  indexCount: number;
  /** Center of the whole part, which sizes are relative to */
  centerX: number;
  centerY: number;
  /** Keeps its color whether the colors of the artwork are used or not */
  fixed?: boolean;
}

export interface SvgGeometryOptions {
  /** Curve and bevel quality, 0–1 */
  smoothness: number;
  /** Bevel size, 0–1. Undefined uses the automatic bevel. */
  bevel?: number;
  /** Stack paths slightly so overlapping colors never z-fight */
  layered?: boolean;
  /** A plate behind the artwork. Ignored for pictures */
  plate?: PlateSettings;
  /** Profile of the bevel. Default "round" */
  edge?: "round" | "flat" | "cove";
  /**
   * Rectangle covered by a picture, in SVG units. Texture coordinates then
   * project that picture straight through the shape.
   */
  picture?: { width: number; height: number };
}

export interface SvgGeometry {
  geometry: THREE.BufferGeometry;
  /** Largest side of the flat artwork, in SVG units */
  flatSize: number;
  /** Extent along Z on top of the depth itself (bevels and layers) */
  extraDepth: number;
  /** How far a plate reaches behind the artwork */
  back: number;
  /** The front stays where it is whatever the depth: engraved or cut through */
  level: boolean;
  /** Center of the artwork on X and Y */
  centerX: number;
  centerY: number;
  sizeX: number;
  sizeY: number;
  ranges: PaintRange[];
  parts: PartInfo[];
  /** X and Y of every vertex before part sizes */
  flat: Float32Array;
  /** X and Y of every normal before parts are turned */
  flatNormals: Float32Array;
  /** Every triangle, hidden parts included */
  triangles: Uint32Array;
  /** Texture coordinates come from a picture and never change */
  hasPicture: boolean;
  /** Per-vertex Z relative to the face it belongs to */
  zOffsets: Float32Array;
  /** Per-vertex flags: FRONT | SIDE | MIDDLE */
  flags: Uint8Array;
}

export interface BuildHooks {
  isCancelled?: () => boolean;
  onProgress?: (progress: number) => void;
}

const FRONT = 1;
const SIDE = 2;
/** Halfway through the depth, whatever it is: the rods */
const MIDDLE = 4;

/** Radius of the soft edges, relative to the width of a line or of the whole artwork */
const ROUND_STROKE = 0.35;
const ROUND_FILL = 0.025;

/** Main-thread work allowed before yielding, in ms */
const FRAME_BUDGET = 8;

/** Corners sharper than this stay hard edges */
const CREASE_COS = Math.cos((40 * Math.PI) / 180);
/** Between two long straight edges, a much smaller angle is already a corner */
const LONG_EDGE_CREASE_COS = Math.cos((15 * Math.PI) / 180);
const LONG_EDGE = 0.03;

/** Largest turn a single flattened segment may cover (radians) */
const MAX_SEGMENT_TURN = 0.45;

// ---------------------------------------------------------------------------
// SVG parsing
// ---------------------------------------------------------------------------

/** Containers whose children are definitions, not artwork */
const NON_RENDERED = new Set(["clipPath", "mask", "pattern", "marker"]);

function isPainted(value: string | undefined, opacity: number | undefined): boolean {
  return !!value && value !== "none" && value !== "transparent" && opacity !== 0;
}

function isHidden(node: Element | undefined, style: Record<string, unknown>): boolean {
  if (style.visibility === "hidden" || style.visibility === "collapse") return true;
  if (style.opacity === 0) return true;
  for (let el: Element | null = node ?? null; el; el = el.parentElement) {
    if (NON_RENDERED.has(el.nodeName)) return true;
    if (el.getAttribute("display") === "none") return true;
    if (/(^|;)\s*display\s*:\s*none/.test(el.getAttribute("style") ?? "")) return true;
  }
  return false;
}

/** SVGLoader transforms path points but not stroke widths, so recover the scale. */
function strokeScale(node: Element | undefined): number {
  let determinant = 1;
  for (let el: Element | null = node ?? null; el; el = el.parentElement) {
    const transform = el.getAttribute("transform");
    if (!transform) continue;
    for (const [, name, args] of transform.matchAll(/(matrix|scale)\s*\(([^)]*)\)/g)) {
      const n = args.trim().split(/[\s,]+/).map(Number);
      const d = name === "scale" ? n[0] * (n[1] ?? n[0]) : n[0] * n[3] - n[1] * n[2];
      if (Number.isFinite(d)) determinant *= Math.abs(d);
    }
  }
  return Math.sqrt(determinant) || 1;
}

/**
 * What a `fill="currentColor"` becomes before the file is read: black, written
 * in a way that nobody else would. The loader does not know the word, and says
 * so in the console for every path.
 */
const MAIN_COLOR = "hsl(360,0%,0%)";

/** Resolve a paint to a plain color. Gradients become the average of their stops. */
function resolvePaintColor(paint: string, node: Element | undefined): string | null {
  if (paint === MAIN_COLOR || /^(currentcolor|inherit|context-)/i.test(paint) || node?.hasAttribute("data-main-color")) return null;
  const ref = paint.match(/^url\(\s*["']?#([^"')]+)["']?\s*\)/);
  if (!ref) return paint;

  const doc = node?.ownerDocument;
  let gradient = doc?.getElementById(ref[1]) ?? null;
  for (let hops = 0; gradient && hops < 5; hops++) {
    const stops = Array.from(gradient.getElementsByTagName("stop"));
    if (stops.length > 0) {
      const sum = new THREE.Color(0, 0, 0);
      const stopColor = new THREE.Color();
      for (const stop of stops) {
        const inline = (stop.getAttribute("style") ?? "").match(/stop-color\s*:\s*([^;]+)/);
        const value = (inline?.[1] ?? stop.getAttribute("stop-color") ?? "#000").trim();
        sum.add(stopColor.set(/^currentcolor$/i.test(value) ? "#000" : value));
      }
      return `#${sum.multiplyScalar(1 / stops.length).getHexString()}`;
    }
    const href = gradient.getAttribute("href") ?? gradient.getAttribute("xlink:href");
    gradient = href?.startsWith("#") ? doc!.getElementById(href.slice(1)) : null;
  }
  return null;
}

/** Fix the markup quirks that make SVGLoader drop or crash on valid artwork. */
function normalizeMarkup(svg: string): string {
  let out = svg.trim().replace(/\b(fill|stroke)=(["'])currentcolor\2/gi, `$1=$2${MAIN_COLOR}$2`);
  // `<use href>` (SVG 2) is only understood by SVGLoader as `xlink:href`
  out = out.replace(/(<use\b[^>]*?\s)href=/g, "$1xlink:href=");
  // Symbols only render through `<use>`, but SVGLoader also draws them in place
  if (!/<defs\b[^>]*>[\s\S]*?<symbol\b/.test(out)) {
    out = out.replace(/<symbol\b/g, "<defs><symbol").replace(/<\/symbol>/g, "</symbol></defs>");
  }
  const root = out.match(/<svg\b[^>]*>/)?.[0];
  if (root) {
    let attrs = "";
    if (!/\sxmlns\s*=/.test(root)) attrs += ' xmlns="http://www.w3.org/2000/svg"';
    if (!/\sxmlns:xlink\s*=/.test(root) && out.includes("xlink:")) {
      attrs += ' xmlns:xlink="http://www.w3.org/1999/xlink"';
    }
    if (attrs) out = out.replace(/<svg\b/, `<svg${attrs}`);
  }
  return out;
}

/** Full-viewBox rectangles are background artifacts from export tools. */
function isBackground(paint: Paint, viewBox: number[] | null): boolean {
  if (!viewBox || paint.stroke || paint.subPaths.length !== 1) return false;
  const points = paint.subPaths[0].getPoints(4);
  if (points.length !== 4 && points.length !== 5) return false;
  const [x, y, w, h] = viewBox;
  const box = new THREE.Box2().setFromPoints(points);
  const tx = w * 0.01;
  const ty = h * 0.01;
  return (
    Math.abs(box.min.x - x) < tx &&
    Math.abs(box.min.y - y) < ty &&
    Math.abs(box.max.x - x - w) < tx &&
    Math.abs(box.max.y - y - h) < ty
  );
}

function parsePaints(svg: string): Paint[] {
  const { paths, xml } = new SVGLoader().parse(normalizeMarkup(svg)) as unknown as {
    paths: (THREE.ShapePath & { userData?: Record<string, unknown> })[];
    xml: Element;
  };
  const vb = svg.match(/viewBox\s*=\s*["']([^"']+)["']/)?.[1].trim().split(/[\s,]+/).map(Number);
  const viewBox = vb?.length === 4 && vb.every(Number.isFinite) && vb[2] > 0 && vb[3] > 0 ? vb : null;

  const visible: Paint[] = [];
  const unpainted: Paint[] = [];

  // Text marks the letter each path belongs to. Elsewhere, one element is one part.
  const elements = new Map<Element | undefined, number>();
  const partOf = (node: Element | undefined): Pick<Paint, "part" | "label" | "edge" | "maxBevel"> => {
    // Neighbors closer than twice the bevel would run into each other
    const room = Number(node?.closest("[data-max-bevel]")?.getAttribute("data-max-bevel") ?? NaN);
    const maxBevel = room >= 0 ? room * strokeScale(node) : undefined;
    const asked = node?.closest("[data-edge]")?.getAttribute("data-edge") as PartEdge | undefined;
    const edge = asked && PART_EDGES.includes(asked) ? asked : undefined;
    const marked = node?.closest("[data-part]");
    if (marked) {
      return { part: Number(marked.getAttribute("data-part")) || 0, label: marked.getAttribute("data-label") ?? undefined, edge, maxBevel };
    }
    if (!elements.has(node)) elements.set(node, elements.size);
    return { part: elements.get(node)!, label: node?.getAttribute("id") ?? undefined, edge, maxBevel };
  };

  for (const path of paths) {
    const { style = {}, node } = (path.userData ?? {}) as { style?: Record<string, any>; node?: Element };
    if (isHidden(node, style)) continue;

    const evenOdd = style.fillRule === "evenodd";
    const subPaths = path.subPaths;
    const hasFill = isPainted(style.fill, style.fillOpacity);
    const hasStroke = isPainted(style.stroke, style.strokeOpacity) && style.strokeWidth !== 0;

    const part = partOf(node);
    if (hasFill) {
      visible.push({ ...part, subPaths, evenOdd, color: resolvePaintColor(style.fill, node) });
    }
    if (hasStroke) {
      visible.push({
        ...part,
        subPaths,
        evenOdd: false,
        color: resolvePaintColor(style.stroke, node),
        stroke: {
          width: (style.strokeWidth ?? 1) * strokeScale(node),
          join: style.strokeLineJoin ?? "miter",
          cap: style.strokeLineCap ?? "butt",
          miterLimit: style.strokeMiterLimit ?? 4,
        },
      });
    }
    if (!hasFill && !hasStroke) unpainted.push({ ...part, subPaths, evenOdd, color: null });
  }

  // Prefer real artwork, but never end up with nothing: an icon that *is* a
  // full square, or a file with no paint at all, should still render.
  const artwork = visible.filter((p) => !isBackground(p, viewBox));
  if (artwork.length > 0) return artwork;
  if (visible.length > 0) return visible;
  if (unpainted.length === 0 && (xml.nodeName === "parsererror" || xml.getElementsByTagName("parsererror").length > 0)) {
    throw new Error("The SVG markup is not valid XML.");
  }
  return unpainted;
}

// ---------------------------------------------------------------------------
// Curve flattening
// ---------------------------------------------------------------------------

function turnAngle(...points: THREE.Vector2[]): number {
  let turn = 0;
  let previous: number | null = null;
  for (let i = 1; i < points.length; i++) {
    const dx = points[i].x - points[i - 1].x;
    const dy = points[i].y - points[i - 1].y;
    if (dx === 0 && dy === 0) continue;
    const angle = Math.atan2(dy, dx);
    if (previous !== null) {
      const delta = Math.abs(angle - previous);
      turn += delta > Math.PI ? 2 * Math.PI - delta : delta;
    }
    previous = angle;
  }
  return turn;
}

/** How far around an arc goes. Its angles alone don't tell: they can be a whole turn apart or not. */
function sweepOf({ aStartAngle, aEndAngle, aClockwise }: THREE.EllipseCurve): number {
  const whole = 2 * Math.PI;
  const ahead = (((aEndAngle - aStartAngle) % whole) + whole) % whole;
  return (aClockwise && ahead > 0 ? whole - ahead : ahead) || whole;
}

/** Segments needed to keep the chord error of a curve under `tolerance`. */
function segmentCount(curve: THREE.Curve<THREE.Vector2>, tolerance: number): number {
  let bySize: number;
  let turn: number;

  if (curve instanceof THREE.LineCurve) return 1;
  if (curve instanceof THREE.CubicBezierCurve) {
    const { v0, v1, v2, v3 } = curve;
    const a = Math.hypot(v0.x - 2 * v1.x + v2.x, v0.y - 2 * v1.y + v2.y);
    const b = Math.hypot(v1.x - 2 * v2.x + v3.x, v1.y - 2 * v2.y + v3.y);
    bySize = Math.sqrt((0.75 * Math.max(a, b)) / tolerance);
    turn = turnAngle(v0, v1, v2, v3);
  } else if (curve instanceof THREE.QuadraticBezierCurve) {
    const { v0, v1, v2 } = curve;
    bySize = Math.sqrt((0.25 * Math.hypot(v0.x - 2 * v1.x + v2.x, v0.y - 2 * v1.y + v2.y)) / tolerance);
    turn = turnAngle(v0, v1, v2);
  } else if (curve instanceof THREE.EllipseCurve) {
    const radius = Math.max(Math.abs(curve.xRadius), Math.abs(curve.yRadius));
    turn = sweepOf(curve);
    bySize = radius > tolerance ? turn / (2 * Math.acos(1 - tolerance / radius)) : 1;
  } else {
    return 24;
  }
  const count = Math.ceil(Math.max(bySize, turn / MAX_SEGMENT_TURN));
  return Math.min(512, Math.max(1, Number.isFinite(count) ? count : 1));
}

function flattenPath(path: THREE.Path, tolerance: number): THREE.Vector2[] {
  const points: THREE.Vector2[] = [];
  for (const curve of path.curves as THREE.Curve<THREE.Vector2>[]) {
    const n = segmentCount(curve, tolerance);
    for (let i = points.length === 0 ? 0 : 1; i <= n; i++) {
      const p = curve.getPoint(i / n);
      if (Number.isFinite(p.x) && Number.isFinite(p.y)) points.push(p);
    }
  }
  return points;
}

// ---------------------------------------------------------------------------
// Polygons — fills and strokes resolved with Clipper
// ---------------------------------------------------------------------------

/** Maps SVG coordinates to the integer grid Clipper works on. */
interface Grid {
  x: number;
  y: number;
  scale: number;
}

function toRing(path: ClipperLib.Path, grid: Grid, ccw: boolean, epsilon: number): Ring | null {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const p of path) {
    xs.push(p.X / grid.scale + grid.x);
    ys.push(p.Y / grid.scale + grid.y);
  }

  // Drop points that add nothing to the outline (duplicates and collinear ones)
  const ring: Ring = [];
  const n = xs.length;
  for (let i = 0; i < n; i++) {
    const prev = ring.length >= 2 ? [ring[ring.length - 2], ring[ring.length - 1]] : [xs[n - 1], ys[n - 1]];
    const next = (i + 1) % n;
    const ax = xs[i] - prev[0];
    const ay = ys[i] - prev[1];
    const bx = xs[next] - xs[i];
    const by = ys[next] - ys[i];
    const la = Math.hypot(ax, ay);
    const lb = Math.hypot(bx, by);
    if (la < epsilon) continue;
    const collinear = Math.abs(ax * by - ay * bx) < epsilon * (la + lb) && ax * bx + ay * by >= 0;
    if (collinear) continue;
    ring.push(xs[i], ys[i]);
  }
  if (ring.length < 6) return null;

  const area = ringArea(ring);
  if (Math.abs(area) < epsilon * epsilon) return null;
  if (area > 0 !== ccw) {
    const reversed: Ring = [];
    for (let i = ring.length - 2; i >= 0; i -= 2) reversed.push(ring[i], ring[i + 1]);
    return reversed;
  }
  return ring;
}

/**
 * Offsetting a flattened curve leaves a tiny join between every two segments,
 * which would shade as facets. Replace each one by the corner it cuts off.
 */
function mergeOffsetJoins(ring: Ring): Ring {
  const n = ring.length / 2;
  const dx: number[] = [];
  const dy: number[] = [];
  const length: number[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    dx.push(ring[j * 2] - ring[i * 2]);
    dy.push(ring[j * 2 + 1] - ring[i * 2 + 1]);
    length.push(Math.hypot(dx[i], dy[i]));
  }
  const dropped = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const p = (i + n - 1) % n;
    const q = (i + 1) % n;
    if (dropped[p] || dropped[q] || length[i] > 0.35 * Math.min(length[p], length[q])) continue;
    const cross = dx[p] * dy[q] - dy[p] * dx[q];
    const dot = dx[p] * dx[q] + dy[p] * dy[q];
    const turn = Math.abs(Math.atan2(cross, dot));
    if (turn > 1e-4 && turn < 0.3) dropped[i] = 1;
  }

  const merged: Ring = [];
  for (let i = 0; i < n; i++) {
    const p = (i + n - 1) % n;
    if (dropped[p]) continue; // end of a dropped join, handled at its start
    const x = ring[i * 2];
    const y = ring[i * 2 + 1];
    if (!dropped[i]) {
      merged.push(x, y);
      continue;
    }
    const q = (i + 1) % n;
    const cross = dx[p] * dy[q] - dy[p] * dx[q];
    const t = (dx[i] * dy[q] - dy[i] * dx[q]) / cross;
    merged.push(x + dx[p] * t, y + dy[p] * t);
  }
  return merged.length >= 6 ? merged : ring;
}

function ringArea(ring: Ring): number {
  let area = 0;
  for (let i = 0, j = ring.length - 2; i < ring.length; j = i, i += 2) {
    area += ring[j] * ring[i + 1] - ring[i] * ring[j + 1];
  }
  return area / 2;
}

const JOIN_TYPES: Record<string, ClipperLib.JoinType> = {
  round: ClipperLib.JoinType.jtRound,
  bevel: ClipperLib.JoinType.jtSquare,
};
const CAP_TYPES: Record<string, ClipperLib.EndType> = {
  round: ClipperLib.EndType.etOpenRound,
  square: ClipperLib.EndType.etOpenSquare,
};

/** The line that a stroke follows, and whether its end meets its start. */
function centerLine(subPath: THREE.Path, tolerance: number, epsilon: number): { points: THREE.Vector2[]; closed: boolean } {
  const points = flattenPath(subPath, tolerance);
  if (points.length === 0) return { points, closed: false };
  const first = points[0];
  const last = points[points.length - 1];
  const touching = Math.hypot(first.x - last.x, first.y - last.y) < epsilon;
  const closed = points.length > 2 && (subPath.autoClose || touching);
  if (closed && touching) points.pop();
  return { points, closed };
}

function paintToPolygons(paint: Paint, grid: Grid, tolerance: number, epsilon: number): Polygon[] {
  const tree = new ClipperLib.PolyTree();
  const toGrid = (points: THREE.Vector2[]): ClipperLib.Path =>
    points.map((p) => ({
      X: Math.round((p.x - grid.x) * grid.scale),
      Y: Math.round((p.y - grid.y) * grid.scale),
    }));

  if (paint.stroke) {
    const { width, join, cap, miterLimit } = paint.stroke;
    const offset = new ClipperLib.ClipperOffset(Math.max(1, miterLimit), tolerance * grid.scale);
    for (const subPath of paint.subPaths) {
      const { points, closed } = centerLine(subPath, tolerance, epsilon);
      if (points.length === 0) continue;
      offset.AddPath(
        toGrid(points),
        JOIN_TYPES[join] ?? ClipperLib.JoinType.jtMiter,
        closed ? ClipperLib.EndType.etClosedLine : CAP_TYPES[cap] ?? ClipperLib.EndType.etOpenButt
      );
    }
    offset.Execute(tree, (width / 2) * grid.scale);
  } else {
    const rule = paint.evenOdd ? ClipperLib.PolyFillType.pftEvenOdd : ClipperLib.PolyFillType.pftNonZero;
    const clipper = new ClipperLib.Clipper();
    for (const subPath of paint.subPaths) {
      const points = flattenPath(subPath, tolerance);
      if (points.length > 2) clipper.AddPath(toGrid(points), ClipperLib.PolyType.ptSubject, true);
    }
    clipper.Execute(ClipperLib.ClipType.ctUnion, tree, rule, rule);
  }

  const convert = (path: ClipperLib.Path, ccw: boolean): Ring | null => {
    const ring = toRing(path, grid, ccw, epsilon);
    return ring && paint.stroke ? mergeOffsetJoins(ring) : ring;
  };
  const polygons: Polygon[] = [];
  for (const { outer, holes } of ClipperLib.JS.PolyTreeToExPolygons(tree)) {
    const ring = convert(outer, true);
    if (!ring) continue;
    polygons.push({
      outer: ring,
      holes: holes.map((h) => convert(h, false)).filter((h): h is Ring => h !== null),
    });
  }
  return polygons;
}

// ---------------------------------------------------------------------------
// Extrusion
// ---------------------------------------------------------------------------

/** One cross-section of the extrusion profile. */
interface ProfileRing {
  z: number;
  flags: number;
  /** How far the outline is pushed outwards, relative to the bevel size */
  spread: number;
  normalXY: number;
  normalZ: number;
  /** Connect this ring to the next one */
  joined: boolean;
}

/** How far out and how far from the cap the bevel is, for an angle of its profile */
const EDGES = {
  round: (angle: number) => ({ out: Math.sin(angle), deep: Math.cos(angle), nx: Math.sin(angle), nz: Math.cos(angle) }),
  flat: (angle: number) => {
    const t = angle / (Math.PI / 2);
    return { out: t, deep: 1 - t, nx: Math.SQRT1_2, nz: Math.SQRT1_2 };
  },
  cove: (angle: number) => ({ out: 1 - Math.cos(angle), deep: 1 - Math.sin(angle), nx: Math.cos(angle), nz: Math.sin(angle) }),
};

function buildProfile(bevel: number, segments: number, edge: keyof typeof EDGES = "round"): ProfileRing[] {
  if (bevel <= 0) {
    return [
      { z: 0, flags: SIDE, spread: 0, normalXY: 1, normalZ: 0, joined: true },
      { z: 0, flags: SIDE | FRONT, spread: 0, normalXY: 1, normalZ: 0, joined: false },
    ];
  }
  // Quarter turn from the back cap to the wall, then mirrored on the front.
  // The 45° ring is doubled: planar UVs on the cap side, wrapped UVs on the wall.
  const half = segments / 2;
  const back: ProfileRing[] = [];
  const add = (k: number, flags: number, joined: boolean) => {
    const angle = (k / segments) * (Math.PI / 2);
    const { out, deep, nx, nz } = EDGES[edge](angle);
    back.push({ z: -bevel * deep, flags, spread: out, normalXY: nx, normalZ: -nz, joined });
  };
  for (let k = 0; k <= half; k++) add(k, 0, k < half);
  for (let k = half; k <= segments; k++) add(k, SIDE, true);

  const front = back.map((ring) => ({
    ...ring,
    z: -ring.z,
    normalZ: -ring.normalZ,
    flags: ring.flags | FRONT,
  }));
  front.reverse();
  front.forEach((ring, i) => {
    ring.joined = i < front.length - 1 && !(ring.flags & SIDE && !(front[i + 1].flags & SIDE));
  });
  return [...back, ...front];
}

/** Growable vertex and index buffers shared by every polygon. */
class MeshBuffers {
  positions: number[] = [];
  normals: number[] = [];
  uvs: number[] = [];
  zOffsets: number[] = [];
  flags: number[] = [];
  indices: number[] = [];

  get vertexCount(): number {
    return this.zOffsets.length;
  }

  vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, flags: number) {
    this.positions.push(x, y, z);
    this.normals.push(nx, ny, nz);
    this.uvs.push(u, v);
    this.zOffsets.push(z);
    this.flags.push(flags);
  }
}

interface ExtrudeSettings {
  bevel: number;
  profile: ProfileRing[];
  /** Z shift that separates stacked layers */
  lift: number;
  uvX: number;
  uvY: number;
  uvSize: number;
  picture?: { width: number; height: number };
}

/** Walls sample a picture this far inside the outline, where colors are clean */
const PICTURE_INSET = 0.004;

const MAX_FOLD_PASSES = 12;

function extrudeWalls(out: MeshBuffers, ring: Ring, isHole: boolean, s: ExtrudeSettings) {
  const n = ring.length / 2;
  const nx = new Float64Array(n);
  const ny = new Float64Array(n);
  const length = new Float64Array(n);
  let perimeter = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const dx = ring[j * 2] - ring[i * 2];
    const dy = ring[j * 2 + 1] - ring[i * 2 + 1];
    const l = Math.hypot(dx, dy) || 1;
    nx[i] = dy / l;
    ny[i] = -dx / l;
    length[i] = l;
    perimeter += l;
  }

  // Bevels grow into holes: never let one swallow a hole smaller than itself
  const bevel = isHole ? Math.min(s.bevel, (0.9 * Math.abs(ringArea(ring))) / perimeter) : s.bevel;

  // Per-vertex: outward push for the bevel, and a shared normal unless creased
  const pushX = new Float64Array(n);
  const pushY = new Float64Array(n);
  const smoothX = new Float64Array(n);
  const smoothY = new Float64Array(n);
  const crease = new Uint8Array(n);
  const longEdge = s.uvSize * LONG_EDGE;
  for (let i = 0; i < n; i++) {
    const p = (i + n - 1) % n;
    const cos = nx[p] * nx[i] + ny[p] * ny[i];
    let mx = nx[p] + nx[i];
    let my = ny[p] + ny[i];
    const m = Math.hypot(mx, my);
    if (m < 1e-6) {
      // The outline folds back on itself: push along the incoming edge
      mx = -ny[p];
      my = nx[p];
    } else {
      mx /= m;
      my /= m;
    }
    const miter = Math.min(1.5, 2 / Math.max(m, 1e-6));
    pushX[i] = mx * miter;
    pushY[i] = my * miter;

    const bothLong = length[p] > longEdge && length[i] > longEdge;
    crease[i] = cos < (bothLong ? LONG_EDGE_CREASE_COS : CREASE_COS) ? 1 : 0;
    // Longer edges weigh more, so flats next to rounded corners stay flat
    const ax = nx[p] * length[p] + nx[i] * length[i];
    const ay = ny[p] * length[p] + ny[i] * length[i];
    const a = Math.hypot(ax, ay) || 1;
    smoothX[i] = ax / a;
    smoothY[i] = ay / a;
  }

  // In tight notches, the bevel is wider than the edges: hold it back there, or
  // the surface would fold over itself
  for (let pass = 0; pass < MAX_FOLD_PASSES; pass++) {
    let folded = false;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      // Ends pushed very differently would turn a short edge sideways
      const outI = (pushX[i] * nx[i] + pushY[i] * ny[i]) * bevel;
      const outJ = (pushX[j] * nx[i] + pushY[j] * ny[i]) * bevel;
      const gap = 0.6 * length[i];
      if (Math.abs(outI - outJ) > gap * 1.001) {
        const far = outI > outJ ? i : j;
        const k = (Math.min(outI, outJ) + gap) / Math.max(outI, outJ);
        pushX[far] *= k;
        pushY[far] *= k;
        folded = true;
      }
      const growth = ((pushX[j] - pushX[i]) * -ny[i] + (pushY[j] - pushY[i]) * nx[i]) * bevel;
      const limit = -0.8 * length[i];
      if (growth >= limit * 1.001) continue;
      const k = limit / growth;
      pushX[i] *= k; pushY[i] *= k;
      pushX[j] *= k; pushY[j] *= k;
      folded = true;
    }
    if (!folded) break;
  }

  // Columns run around the outline; creases and the UV seam get two of them
  const columnPoint: number[] = [];
  const columnNX: number[] = [];
  const columnNY: number[] = [];
  const columnU: number[] = [];
  const edgeColumns: number[] = [];
  let distance = 0;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    if (i === 0 || crease[i]) {
      columnPoint.push(i);
      columnNX.push(crease[i] ? nx[i] : smoothX[i]);
      columnNY.push(crease[i] ? ny[i] : smoothY[i]);
      columnU.push(distance / s.uvSize);
    }
    const start = columnPoint.length - 1;
    distance += length[i];
    columnPoint.push(j);
    columnNX.push(crease[j] ? nx[i] : smoothX[j]);
    columnNY.push(crease[j] ? ny[i] : smoothY[j]);
    columnU.push(distance / s.uvSize);
    edgeColumns.push(start);
  }

  const base = out.vertexCount;
  const columns = columnPoint.length;
  for (const r of s.profile) {
    const lift = r.flags & FRONT ? s.lift : -s.lift;
    for (let c = 0; c < columns; c++) {
      const i = columnPoint[c];
      const x = ring[i * 2] + pushX[i] * bevel * r.spread;
      const y = ring[i * 2 + 1] + pushY[i] * bevel * r.spread;
      const planar = !(r.flags & SIDE);
      if (s.picture) {
        const inset = s.uvSize * PICTURE_INSET;
        const u = (ring[i * 2] - pushX[i] * inset) / s.picture.width;
        const v = 1 - (ring[i * 2 + 1] - pushY[i] * inset) / s.picture.height;
        out.vertex(x, y, r.z + lift, columnNX[c] * r.normalXY, columnNY[c] * r.normalXY, r.normalZ, u, v, r.flags);
        continue;
      }
      out.vertex(
        x,
        y,
        r.z + lift,
        columnNX[c] * r.normalXY,
        columnNY[c] * r.normalXY,
        r.normalZ,
        planar ? (x - s.uvX) / s.uvSize : columnU[c],
        planar ? 1 - (y - s.uvY) / s.uvSize : 0,
        r.flags
      );
    }
  }
  for (let k = 0; k < s.profile.length - 1; k++) {
    if (!s.profile[k].joined) continue;
    const low = base + k * columns;
    const high = low + columns;
    for (const c of edgeColumns) {
      out.indices.push(low + c, low + c + 1, high + c + 1, low + c, high + c + 1, high + c);
    }
  }
}

type Face = [number, number, number];

/** Sum up directed edges: opposite ones cancel out, so what is left is open. */
function findOpenEdges(faces: Face[], rings: number[][], ids: ArrayLike<number>, count: number): Map<number, number> {
  const edges = new Map<number, number>();
  const add = (a: number, b: number, amount: number) => {
    const from = ids[a];
    const to = ids[b];
    if (from === to) return;
    const key = from < to ? from * count + to : to * count + from;
    const sum = (edges.get(key) ?? 0) + (from < to ? amount : -amount);
    if (sum === 0) edges.delete(key);
    else edges.set(key, sum);
  };
  for (const [a, b, c] of faces) {
    add(a, b, 1);
    add(b, c, 1);
    add(c, a, 1);
  }
  for (const ring of rings) ring.forEach((point, i) => add(point, ring[(i + 1) % ring.length], -1));
  return edges;
}

/**
 * Triangulate a polygon so that its border has exactly the points of the
 * walls. Earcut skips points that are aligned with others, which leaves
 * hairline cracks: split the triangles that run past such a point.
 */
function triangulate(points: THREE.Vector2[], outer: THREE.Vector2[], holes: THREE.Vector2[][]): Face[] {
  const cross = (a: number, b: number, c: number) =>
    (points[b].x - points[a].x) * (points[c].y - points[a].y) - (points[b].y - points[a].y) * (points[c].x - points[a].x);
  const distance = (a: number, b: number) => points[a].distanceTo(points[b]);
  /** Height of the flattest corner, relative to the longest side */
  const isFlat = ([a, b, c]: Face) => {
    const longest = Math.max(distance(a, b), distance(b, c), distance(c, a));
    return Math.abs(cross(a, b, c)) <= longest * longest * 1e-9;
  };

  const faces = (THREE.ShapeUtils.triangulateShape(outer, holes) as Face[])
    .map((face): Face => (cross(...face) < 0 ? [face[0], face[2], face[1]] : face));
  let first = 0;
  const rings = [outer, ...holes].map((ring) => ring.map(() => first++));
  const order = points.map((_, i) => i);
  if (findOpenEdges(faces, rings, order, points.length).size === 0) return faces;

  // Outlines can touch themselves: from here on, points at one place are one
  const seen = new Map<string, number>();
  const ids = points.map((p, i) => {
    const key = `${p.x},${p.y}`;
    if (!seen.has(key)) seen.set(key, i);
    return seen.get(key)!;
  });
  const solid = faces.filter((face) => !isFlat(face));
  const open = findOpenEdges(solid, rings, ids, points.length);
  const candidates = [...new Set([...open.keys()].flatMap((key) => [Math.floor(key / points.length), key % points.length]))];

  const pointsOn = (a: number, b: number): number[] => {
    const [from, to] = [Math.min(ids[a], ids[b]), Math.max(ids[a], ids[b])];
    if (!open.has(from * points.length + to)) return [];
    const length = distance(a, b);
    return candidates
      .filter((p) => p !== from && p !== to
        && Math.abs(cross(a, b, p)) <= length * length * 1e-6
        && distance(a, p) < length && distance(b, p) < length)
      .sort((p, q) => distance(a, p) - distance(a, q));
  };
  const result: Face[] = [];
  while (solid.length > 0) {
    const [a, b, c] = solid.pop()!;
    const sides: Face[] = [[a, b, c], [b, c, a], [c, a, b]];
    const side = sides.find(([from, to]) => pointsOn(from, to).length > 0);
    if (!side) {
      result.push([a, b, c]);
      continue;
    }
    const line = [side[0], ...pointsOn(side[0], side[1]), side[1]];
    for (let i = 0; i < line.length - 1; i++) solid.push([line[i], line[i + 1], side[2]]);
  }
  return result;
}

function extrudeCaps(out: MeshBuffers, polygon: Polygon, s: ExtrudeSettings) {
  const toVectors = (ring: Ring) => {
    const points: THREE.Vector2[] = [];
    for (let i = 0; i < ring.length; i += 2) points.push(new THREE.Vector2(ring[i], ring[i + 1]));
    return points;
  };
  const outer = toVectors(polygon.outer);
  const holes = polygon.holes.map(toVectors);
  const points = outer.concat(...holes);
  const faces = triangulate(points, outer, holes);

  for (const front of [false, true]) {
    const base = out.vertexCount;
    const z = front ? s.bevel + s.lift : -s.bevel - s.lift;
    for (const p of points) {
      out.vertex(
        p.x, p.y, z,
        0, 0, front ? 1 : -1,
        s.picture ? p.x / s.picture.width : (p.x - s.uvX) / s.uvSize,
        1 - (s.picture ? p.y / s.picture.height : (p.y - s.uvY) / s.uvSize),
        front ? FRONT : 0
      );
    }
    for (const [a, b, c] of faces) {
      if (front) out.indices.push(base + a, base + b, base + c);
      else out.indices.push(base + a, base + c, base + b);
    }
  }
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/** Give a finished solid its own place in depth, which the depth no longer changes */
function seat(mesh: MeshBuffers, start: number, s: ExtrudeSettings, from: number, to: number) {
  for (let i = start; i < mesh.vertexCount; i++) {
    const front = mesh.flags[i] & FRONT;
    const z = mesh.positions[i * 3 + 2];
    const seated = front ? to + (z - s.bevel - s.lift) : from + (z + s.bevel + s.lift);
    mesh.positions[i * 3 + 2] = seated;
    mesh.zOffsets[i] = seated;
    mesh.flags[i] &= ~FRONT;
  }
}

/** Most layers compared with each other. Beyond that, they are simply stacked. */
const MAX_COMPARED_LAYERS = 3000;

/**
 * How many layers lie under each one. Shapes that sit side by side, like the
 * letters of a word, stay at the same height.
 */
function stackLayers(boxes: THREE.Box2[]): number[] {
  if (boxes.length > MAX_COMPARED_LAYERS) return boxes.map((_, i) => i);
  const levels: number[] = [];
  for (let i = 0; i < boxes.length; i++) {
    let level = 0;
    for (let j = 0; j < i; j++) {
      if (levels[j] >= level && boxes[j].intersectsBox(boxes[i])) level = levels[j] + 1;
    }
    levels.push(level);
  }
  return levels;
}

const yieldToMain = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * Build the extruded geometry of an SVG. Runs on the main thread in short
 * slices, so it finishes synchronously for simple artwork and never blocks for
 * complex artwork. Resolves to null when cancelled or when nothing is visible.
 */
export async function buildSvgGeometry(
  svg: string,
  { smoothness, bevel, layered = false, picture, plate, edge = "round" }: SvgGeometryOptions,
  { isCancelled, onProgress }: BuildHooks = {}
): Promise<SvgGeometry | null> {
  let sliceStart = performance.now();
  /** Returns true when the build should stop */
  const checkpoint = async (progress: number): Promise<boolean> => {
    if (performance.now() - sliceStart > FRAME_BUDGET) {
      onProgress?.(Math.round(progress));
      await yieldToMain();
      sliceStart = performance.now();
    }
    return isCancelled?.() ?? false;
  };

  const paints = parsePaints(svg);
  const bounds = new THREE.Box2();
  for (const paint of paints) {
    const reach = (paint.stroke?.width ?? 0) / 2;
    for (const subPath of paint.subPaths) {
      for (const p of subPath.getPoints(4)) {
        if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
        bounds.expandByPoint(p);
        if (reach > 0) {
          bounds.expandByPoint(new THREE.Vector2(p.x - reach, p.y - reach));
          bounds.expandByPoint(new THREE.Vector2(p.x + reach, p.y + reach));
        }
      }
    }
  }
  if (bounds.isEmpty()) return null;

  const size = bounds.getSize(new THREE.Vector2());
  const extent = Math.max(size.x, size.y);
  if (!(extent > 0)) return null;

  // Chord error relative to the artwork: 0.06% at smoothness 0, 0.01% at 1
  const quality = Math.min(1, Math.max(0, smoothness));
  const tolerance = extent * 0.0006 * Math.pow(1 / 6, quality);
  const epsilon = extent * 1e-6;
  const center = bounds.getCenter(new THREE.Vector2());
  // Stay inside the integer range where Clipper keeps full precision
  const grid: Grid = { x: center.x, y: center.y, scale: 3e7 / extent };

  // A plate that the artwork is carved into keeps its own flat edges
  const plateSettings = picture ? null : resolvePlate(plate);
  const ownEdges = !plateSettings || plateSettings.style === "raised";

  const layers: { polygons: Polygon[]; paint: Paint; box: THREE.Box2; soft: number; rod: boolean }[] = [];
  const whole = new THREE.Box2();
  const partBoxes = new Map<number, THREE.Box2>();
  const point = new THREE.Vector2();
  for (let i = 0; i < paints.length; i++) {
    let paint = paints[i];
    const rod = ownEdges && paint.edge === "rod" && !!paint.stroke;
    let soft = 0;
    if (ownEdges && !rod && (paint.edge === "round" || paint.edge === "rod")) {
      if (paint.stroke) {
        // The soft edge grows outwards: draw the line thinner by as much
        soft = paint.stroke.width * ROUND_STROKE;
        paint = { ...paint, stroke: { ...paint.stroke, width: paint.stroke.width - soft * 2 } };
      } else {
        soft = extent * ROUND_FILL;
      }
    }
    // The thinned line keeps round ends as fine as those of the line it stands for
    const polygons = paintToPolygons(paint, grid, soft > 0 && paint.stroke ? tolerance / 4 : tolerance, epsilon);
    if (polygons.length > 0) {
      const box = new THREE.Box2();
      for (const { outer } of polygons) {
        for (let k = 0; k < outer.length; k += 2) box.expandByPoint(point.set(outer[k], outer[k + 1]));
      }
      layers.push({ polygons, paint, box, soft, rod });
      whole.union(box);
      partBoxes.set(paint.part, (partBoxes.get(paint.part) ?? new THREE.Box2()).union(box));
    }
    if (await checkpoint((i / paints.length) * 50)) return null;
  }
  if (layers.length === 0) return null;
  const { min: { x: minX, y: minY }, max: { x: maxX, y: maxY } } = whole;
  const flatSize = Math.max(maxX - minX, maxY - minY);

  const bevelSize =
    bevel === undefined
      ? Math.min(flatSize * 0.02, 1) * (0.15 + quality * 0.2)
      : Math.min(1, Math.max(0, bevel)) * flatSize * 0.05;
  // Rounder bevels need more steps to keep a clean silhouette (always even)
  const bevelSegments = 4 + 2 * Math.round(quality + Math.min(2, (bevelSize / flatSize) * 60));
  const levels = layered ? stackLayers(layers.map(({ box }) => box)) : [];
  const topLevel = levels.reduce((a, b) => Math.max(a, b), 0);
  const layerStep = Math.min(0.0015, 0.05 / (topLevel + 1)) * flatSize;

  const shape = edge in EDGES ? edge : "round";
  const settings: ExtrudeSettings = {
    bevel: bevelSize,
    profile: buildProfile(bevelSize, bevelSegments, shape),
    lift: 0,
    uvX: minX - bevelSize,
    uvY: minY - bevelSize,
    uvSize: flatSize + bevelSize * 2,
    picture,
  };

  const mesh = new MeshBuffers();
  const ranges: PaintRange[] = [];
  const parts = new Map<number, PartInfo>();
  const plan = plateSettings && planPlate(
    layers.flatMap(({ polygons }) => polygons), { minX, minY, maxX, maxY }, flatSize, plateSettings
  );
  /** Carved artwork is a thin inlay with sharp edges */
  const inlay = plan && typeof plan.art === "object" ? plan.art : null;
  const thin: ExtrudeSettings = { ...settings, bevel: 0, profile: buildProfile(0, 0) };
  const sharp: ExtrudeSettings = { ...settings, bevel: 0, profile: buildProfile(0, 0) };
  /** How far the widest rod or soft edge reaches past the shared bevel */
  let reach = bevelSize;
  for (let i = 0; plan?.art !== "none" && i < layers.length; i++) {
    const { polygons, paint: { part, color, label, edge, maxBevel, stroke, subPaths }, soft, rod } = layers[i];
    const start = mesh.vertexCount;
    const indexStart = mesh.indices.length;
    const lift = (levels[i] ?? 0) * layerStep;
    if (rod) {
      const radius = stroke!.width / 2;
      reach = Math.max(reach, radius);
      for (const subPath of subPaths) {
        const { points, closed } = centerLine(subPath, tolerance, epsilon);
        const cap = stroke!.cap === "round" || stroke!.cap === "square" ? stroke!.cap : "butt";
        const tube = buildRod(points, { radius, closed, cap, sides: 16 + 8 * Math.round(quality * 2), uvSize: settings.uvSize });
        const base = mesh.vertexCount;
        for (let v = 0; v < tube.positions.length / 3; v++) {
          mesh.vertex(
            tube.positions[v * 3], tube.positions[v * 3 + 1], tube.positions[v * 3 + 2],
            tube.normals[v * 3], tube.normals[v * 3 + 1], tube.normals[v * 3 + 2],
            tube.uvs[v * 2], tube.uvs[v * 2 + 1], MIDDLE
          );
        }
        for (const index of tube.indices) mesh.indices.push(base + index);
        if (await checkpoint(50 + (i / layers.length) * 50)) return null;
      }
    } else {
      let own = inlay ? thin : settings;
      if (!inlay && ownEdges && edge === "sharp") own = sharp;
      else if (!inlay && soft > 0) {
        reach = Math.max(reach, soft);
        const steps = 6 + 2 * Math.round(quality * 2);
        own = { ...settings, bevel: soft, profile: buildProfile(soft, steps, "round") };
      }
      if (!inlay && maxBevel !== undefined && own.bevel > maxBevel) {
        own = { ...own, bevel: maxBevel, profile: buildProfile(maxBevel, bevelSegments, soft > 0 ? "round" : shape) };
      }
      own.lift = inlay ? 0 : lift;
      for (const polygon of polygons) {
        extrudeCaps(mesh, polygon, own);
        extrudeWalls(mesh, polygon.outer, false, own);
        for (const hole of polygon.holes) extrudeWalls(mesh, hole, true, own);
        if (await checkpoint(50 + (i / layers.length) * 50)) return null;
      }
      if (inlay) seat(mesh, start, own, inlay.from, inlay.to + lift);
    }
    const center = partBoxes.get(part)!.getCenter(new THREE.Vector2());
    ranges.push({
      part,
      color,
      start,
      count: mesh.vertexCount - start,
      indexStart,
      indexCount: mesh.indices.length - indexStart,
      centerX: center.x,
      centerY: center.y,
    });
    if (!parts.has(part)) parts.set(part, { id: part, color, label });
  }

  if (plan && plateSettings) {
    const { color } = plateSettings;
    const start = mesh.vertexCount;
    const indexStart = mesh.indices.length;
    for (const { polygons, from, to } of plan.slabs) {
      const soft = Math.min(bevelSize, (to - from) * 0.3);
      const own: ExtrudeSettings = { ...settings, lift: 0, bevel: soft, profile: buildProfile(soft, bevelSegments, shape) };
      const first = mesh.vertexCount;
      for (const polygon of polygons) {
        extrudeCaps(mesh, polygon, own);
        extrudeWalls(mesh, polygon.outer, false, own);
        for (const hole of polygon.holes) extrudeWalls(mesh, hole, true, own);
        if (await checkpoint(100)) return null;
      }
      seat(mesh, first, own, from, to);
    }
    ranges.push({
      part: PLATE_PART,
      color,
      start,
      count: mesh.vertexCount - start,
      indexStart,
      indexCount: mesh.indices.length - indexStart,
      centerX: (plan.box.minX + plan.box.maxX) / 2,
      centerY: (plan.box.minY + plan.box.maxY) / 2,
      fixed: true,
    });
    parts.set(PLATE_PART, { id: PLATE_PART, color, label: "Plate" });
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(mesh.positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(mesh.normals, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(mesh.uvs, 2));
  const triangles = new Uint32Array(mesh.indices);
  geometry.setIndex(new THREE.BufferAttribute(triangles.slice(), 1));
  const flat = new Float32Array(mesh.vertexCount * 2);
  const flatNormals = new Float32Array(mesh.vertexCount * 2);
  for (let i = 0; i < mesh.vertexCount; i++) {
    flat[i * 2] = mesh.positions[i * 3];
    flat[i * 2 + 1] = mesh.positions[i * 3 + 1];
    flatNormals[i * 2] = mesh.normals[i * 3];
    flatNormals[i * 2 + 1] = mesh.normals[i * 3 + 1];
  }
  geometry.computeBoundingBox();
  const box = geometry.boundingBox!;

  return {
    geometry,
    flatSize,
    extraDepth: 2 * (reach + layerStep * topLevel),
    back: plan?.back ?? 0,
    level: !!plan && plan.art !== "raised",
    centerX: (box.min.x + box.max.x) / 2,
    centerY: (box.min.y + box.max.y) / 2,
    sizeX: box.max.x - box.min.x,
    sizeY: box.max.y - box.min.y,
    ranges,
    parts: [...parts.values()],
    flat,
    triangles,
    flatNormals,
    hasPicture: !!picture,
    zOffsets: new Float32Array(mesh.zOffsets),
    flags: new Uint8Array(mesh.flags),
  };
}

/** Extrusion length in SVG units for a given `depth` prop. */
export function getExtrusionDepth(source: SvgGeometry, depth: number): number {
  return Math.max(0.001, depth / 10) * source.flatSize;
}

/**
 * Where a part is put: its size and stretch around its own center, then turned
 * around that center, then moved. SVG coordinates point down, so angles and `y`
 * are mirrored.
 */
function placement(flatSize: number, { size = 1, x = 0, y = 0, turn = 0, stretchX = 1, stretchY = 1 }: PartStyle) {
  const angle = (turn * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return { scaleX: size * stretchX, scaleY: size * stretchY, stretchX, stretchY, cos, sin, moveX: x * flatSize, moveY: -y * flatSize };
}

/** Set the depth of the mesh, and the size, place and visibility of its parts, in place. */
export function applyShape(source: SvgGeometry, depth: number, styles: PartStyles = {}): void {
  const { geometry, zOffsets, flags, flatSize, flat, flatNormals, ranges, triangles, hasPicture } = source;
  const length = getExtrusionDepth(source, depth);
  const normal = geometry.attributes.normal as THREE.BufferAttribute;
  const position = geometry.attributes.position as THREE.BufferAttribute;
  const uv = geometry.attributes.uv as THREE.BufferAttribute;
  const index = geometry.index!;
  let used = 0;
  for (const { part, start, count, indexStart, indexCount, centerX, centerY } of ranges) {
    const style = styles[part] ?? {};
    const { depth: thickness = 1, hidden = false } = style;
    const { scaleX, scaleY, stretchX, stretchY, cos, sin, moveX, moveY } = placement(flatSize, style);
    for (let i = start; i < start + count; i++) {
      const z = zOffsets[i] + (flags[i] & FRONT ? length * thickness : flags[i] & MIDDLE ? (length * thickness) / 2 : 0);
      const dx = (flat[i * 2] - centerX) * scaleX;
      const dy = (flat[i * 2 + 1] - centerY) * scaleY;
      position.setXYZ(i, centerX + moveX + dx * cos + dy * sin, centerY + moveY - dx * sin + dy * cos, z);
      let nx = flatNormals[i * 2];
      let ny = flatNormals[i * 2 + 1];
      if (stretchX !== stretchY) {
        // Stretching tips the faces over: keep the light right
        const before = Math.hypot(nx, ny);
        nx /= stretchX;
        ny /= stretchY;
        const after = before / (Math.hypot(nx, ny) || 1);
        nx *= after;
        ny *= after;
      }
      normal.setXY(i, nx * cos + ny * sin, -nx * sin + ny * cos);
      if (flags[i] & SIDE && !hasPicture) uv.setY(i, z / flatSize);
    }
    if (hidden) continue;
    (index.array as Uint32Array).set(triangles.subarray(indexStart, indexStart + indexCount), used);
    used += indexCount;
  }
  geometry.setDrawRange(0, used);
  index.needsUpdate = true;
  position.needsUpdate = true;
  normal.needsUpdate = true;
  uv.needsUpdate = true;
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
}

export interface PaintColors {
  /** Use the colors of the SVG */
  original: boolean;
  /** Color of everything that has none of its own */
  main: string;
  styles?: PartStyles;
}

/** Write one color per vertex, or remove them all when `colors` is null. */
export function applyColors(source: SvgGeometry, colors: PaintColors | null): void {
  const { geometry, ranges, flags } = source;
  if (!colors) {
    geometry.deleteAttribute("color");
    return;
  }
  const values = new Float32Array(flags.length * 3);
  const color = new THREE.Color();
  for (const range of ranges) {
    const own = colors.styles?.[range.part]?.color ?? (colors.original || range.fixed ? range.color : null);
    color.set(colors.main);
    if (own) color.setStyle(own);
    for (let i = range.start; i < range.start + range.count; i++) color.toArray(values, i * 3);
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(values, 3));
}

/** Part that a vertex belongs to. */
export function partOfVertex({ ranges }: SvgGeometry, vertex: number): number | null {
  let low = 0;
  let high = ranges.length - 1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    const { start, count, part } = ranges[middle];
    if (vertex < start) high = middle - 1;
    else if (vertex >= start + count) low = middle + 1;
    else return part;
  }
  return null;
}

/** Space taken by one part, in the coordinates of the geometry. */
export function getPartBounds(source: SvgGeometry, part: number, depth: number, style: PartStyle = {}): THREE.Box3 {
  const { ranges, flat, zOffsets, flags, flatSize } = source;
  const length = getExtrusionDepth(source, depth) * (style.depth ?? 1);
  const { scaleX, scaleY, cos, sin, moveX, moveY } = placement(flatSize, style);
  const box = new THREE.Box3();
  const point = new THREE.Vector3();
  for (const range of ranges) {
    if (range.part !== part) continue;
    const { centerX, centerY } = range;
    for (let i = range.start; i < range.start + range.count; i++) {
      const dx = (flat[i * 2] - centerX) * scaleX;
      const dy = (flat[i * 2 + 1] - centerY) * scaleY;
      box.expandByPoint(point.set(
        centerX + moveX + dx * cos + dy * sin,
        centerY + moveY - dx * sin + dy * cos,
        zOffsets[i] + (flags[i] & FRONT ? length : flags[i] & MIDDLE ? length / 2 : 0)
      ));
    }
  }
  return box;
}
