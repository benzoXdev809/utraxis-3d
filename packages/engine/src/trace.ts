/**
 * =============================================================================
 * Image Tracing
 * =============================================================================
 *
 * Turns a bitmap into clean vector artwork for the extruder. Finds outlines
 * with sub-pixel accuracy, rebuilds sharp corners, and fits Bézier curves in
 * between. Pure functions on pixel data: no DOM, no Three.js.
 *
 * @packageDocumentation
 */

export interface PixelImage {
  width: number;
  height: number;
  /** RGBA, 8 bits per channel */
  data: Uint8ClampedArray;
}

export interface TraceOptions {
  /** "shape" and "photo" keep one silhouette, "colors" stacks one layer per color */
  mode?: "shape" | "photo" | "colors";
  /** Shape mode: how different from the background a pixel must be, 0–1. Default: automatic */
  threshold?: number;
  /** Shape mode: extrude the background instead of the subject */
  invert?: boolean;
  /** Colors mode: maximum number of colors, 2–16 */
  colors?: number;
  /** Colors mode: keep the background color instead of cutting it out */
  background?: boolean;
}

export interface TraceHooks {
  isCancelled?: () => boolean;
}

/** Images up to this size are pixel art: every pixel stays a sharp square */
const PIXEL_ART_SIZE = 64;
/** Shapes smaller than this many pixels are noise */
const MIN_AREA = 6;
/** Largest distance between the outline and the fitted curve, in pixels */
const FIT_ERROR = 0.4;
const CORNER_ANGLE = (50 * Math.PI) / 180;

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const clampInt = (n: number, min: number, max: number) => Math.min(max, Math.max(min, Math.round(n)));

// ---------------------------------------------------------------------------
// Pixels to fields
// ---------------------------------------------------------------------------

function isTransparent({ data }: PixelImage): boolean {
  let clear = 0;
  for (let i = 3; i < data.length; i += 4) if (data[i] < 128) clear++;
  return clear > (data.length / 4) * 0.005;
}

/** Color shared by most of the border, or null when the edges are busy. */
function findBackground({ data, width, height }: PixelImage): [number, number, number] | null {
  const border: number[] = [];
  for (let x = 0; x < width; x++) border.push(x, (height - 1) * width + x);
  for (let y = 1; y < height - 1; y++) border.push(y * width, y * width + width - 1);
  const median = [0, 1, 2].map((c) => {
    const values = border.map((i) => data[i * 4 + c]).sort((a, b) => a - b);
    return values[values.length >> 1];
  }) as [number, number, number];
  const near = border.filter((i) => colorDistance(data, i * 4, median) < 40).length;
  return near >= border.length * 0.7 ? median : null;
}

function colorDistance(data: Uint8ClampedArray, i: number, [r, g, b]: [number, number, number]): number {
  // "Redmean": close to perceived difference, at the price of a few products
  const mean = (data[i] + r) / 2;
  const dr = data[i] - r;
  const dg = data[i + 1] - g;
  const db = data[i + 2] - b;
  return Math.sqrt((2 + mean / 256) * dr * dr + 4 * dg * dg + (2 + (255 - mean) / 256) * db * db) / 3;
}

/** Threshold that best splits the values in two groups (Otsu's method). */
function otsu(field: Float32Array): number {
  const histogram = new Float64Array(256);
  let total = 0;
  for (const v of field) {
    histogram[Math.round(clamp01(v) * 255)]++;
    total += clamp01(v) * 255;
  }
  let best = -1;
  let from = 127;
  let to = 127;
  let weight = 0;
  let sum = 0;
  for (let t = 0; t < 255; t++) {
    weight += histogram[t];
    sum += t * histogram[t];
    const rest = field.length - weight;
    if (weight === 0 || rest === 0) continue;
    const difference = sum / weight - (total - sum) / rest;
    const score = weight * rest * difference * difference;
    // Any threshold in an empty gap scores the same: take its middle
    if (score > best * (1 + 1e-9)) {
      best = score;
      from = to = t;
    } else if (score >= best * (1 - 1e-9)) {
      to = t;
    }
  }
  return ((from + to) / 2 + 0.5) / 255;
}

/** A picture without a plain background, like most photos, is kept whole. */
function hasSubject(image: PixelImage): boolean {
  return isTransparent(image) || findBackground(image) !== null;
}

/** How much every pixel belongs to the subject (0–1), and where to cut. */
function subjectField(image: PixelImage): { field: Float32Array; threshold: number } {
  const { data, width, height } = image;
  const field = new Float32Array(width * height);
  if (isTransparent(image)) {
    for (let i = 0; i < field.length; i++) field[i] = data[i * 4 + 3] / 255;
    return { field, threshold: 0.5 };
  }
  const background = findBackground(image);
  let max = 0;
  for (let i = 0; i < field.length; i++) {
    const k = i * 4;
    field[i] = background
      ? colorDistance(data, k, background)
      : 255 - (0.299 * data[k] + 0.587 * data[k + 1] + 0.114 * data[k + 2]);
    max = Math.max(max, field[i]);
  }
  // Compression noise on a plain picture is not a subject
  if (background && max < 12) return { field: field.fill(0), threshold: 0.5 };
  for (let i = 0; i < field.length; i++) field[i] /= max || 1;
  const threshold = otsu(field);
  // Pale parts of a multi-color subject must survive next to dark ones
  return { field, threshold: background ? Math.min(0.5, Math.max(0.12, threshold)) : threshold };
}

/** Soften with a 1-2-1 kernel, so outlines are smooth instead of stepped. */
function blur(field: Float32Array, width: number, height: number, passes: number): Float32Array {
  let source = field;
  for (let pass = 0; pass < passes; pass++) {
    const rows = new Float32Array(source.length);
    const out = new Float32Array(source.length);
    for (let y = 0; y < height; y++) {
      const row = y * width;
      for (let x = 0; x < width; x++) {
        const left = source[row + Math.max(0, x - 1)];
        const right = source[row + Math.min(width - 1, x + 1)];
        rows[row + x] = (left + 2 * source[row + x] + right) / 4;
      }
    }
    for (let y = 0; y < height; y++) {
      const up = Math.max(0, y - 1) * width;
      const row = y * width;
      const down = Math.min(height - 1, y + 1) * width;
      for (let x = 0; x < width; x++) out[row + x] = (rows[up + x] + 2 * rows[row + x] + rows[down + x]) / 4;
    }
    source = out;
  }
  return source;
}

// ---------------------------------------------------------------------------
// Colors
// ---------------------------------------------------------------------------

type Lab = [number, number, number];

function toOklab(r: number, g: number, b: number): Lab {
  const linear = (c: number) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const lr = linear(r);
  const lg = linear(g);
  const lb = linear(b);
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

const labDistance = (a: Lab, b: Lab) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
/** Closer colors than this look the same once extruded (squared) */
const SAME_COLOR = 0.04 ** 2;

interface Palette {
  /** Color index per pixel, 255 where transparent */
  labels: Uint8Array;
  colors: string[];
}

function quantize(image: PixelImage, maxColors: number): Palette {
  const { data, width, height } = image;
  // Edge pixels are blends of two colors: they must not create colors of their own
  const isFlat = (i: number, x: number, y: number) => {
    for (const j of [x > 0 ? i - 1 : i, x < width - 1 ? i + 1 : i, y > 0 ? i - width : i, y < height - 1 ? i + width : i]) {
      for (let c = 0; c < 3; c++) if (Math.abs(data[i * 4 + c] - data[j * 4 + c]) > 12) return false;
      if (data[j * 4 + 3] < 128) return false;
    }
    return true;
  };
  const collect = (flatOnly: boolean) => {
    const buckets = new Map<number, [number, number, number, number]>();
    let count = 0;
    for (let y = 0, i = 0; y < height; y++) {
      for (let x = 0; x < width; x++, i++) {
        if (data[i * 4 + 3] < 128 || (flatOnly && !isFlat(i, x, y))) continue;
        const [r, g, b] = [data[i * 4], data[i * 4 + 1], data[i * 4 + 2]];
        const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
        const bucket = buckets.get(key);
        if (bucket) {
          bucket[0] += r; bucket[1] += g; bucket[2] += b; bucket[3]++;
        } else buckets.set(key, [r, g, b, 1]);
        count++;
      }
    }
    return { buckets, count };
  };
  let { buckets, count } = collect(true);
  if (count < width * height * 0.05) ({ buckets, count } = collect(false));

  const samples = [...buckets.values()].map(([r, g, b, n]) => ({
    rgb: [r / n, g / n, b / n],
    lab: toOklab(r / n, g / n, b / n),
    n,
  }));
  const labels = new Uint8Array(width * height).fill(255);
  if (samples.length === 0) return { labels, colors: [] };

  // Start from the most common color, then add whichever is missing the most
  samples.sort((a, b) => b.n - a.n);
  let centers: Lab[] = [samples[0].lab];
  const nearest = samples.map((s) => labDistance(s.lab, centers[0]));
  while (centers.length < maxColors) {
    let best = -1;
    let score = 0;
    for (let i = 0; i < samples.length; i++) {
      const s = nearest[i] * Math.sqrt(samples[i].n);
      if (nearest[i] > SAME_COLOR && samples[i].n > count * 0.0005 && s > score) { score = s; best = i; }
    }
    if (best < 0) break;
    centers.push(samples[best].lab);
    for (let i = 0; i < samples.length; i++) nearest[i] = Math.min(nearest[i], labDistance(samples[i].lab, samples[best].lab));
  }
  const closest = (lab: Lab) => {
    let best = 0;
    for (let c = 1; c < centers.length; c++) if (labDistance(lab, centers[c]) < labDistance(lab, centers[best])) best = c;
    return best;
  };
  let colors: string[] = [];
  for (let round = 0; round < 8; round++) {
    const sums = centers.map(() => [0, 0, 0, 0]);
    for (const { rgb, lab, n } of samples) {
      const s = sums[closest(lab)];
      s[0] += rgb[0] * n; s[1] += rgb[1] * n; s[2] += rgb[2] * n; s[3] += n;
    }
    const used = sums.filter((s) => s[3] > 0).map(([r, g, b, n]) => [r / n, g / n, b / n]);
    centers = used.map(([r, g, b]) => toOklab(r, g, b));
    colors = used.map((rgb) => `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`);
  }

  const cache = new Map<number, number>();
  for (let i = 0; i < labels.length; i++) {
    if (data[i * 4 + 3] < 128) continue;
    const [r, g, b] = [data[i * 4], data[i * 4 + 1], data[i * 4 + 2]];
    const key = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
    let label = cache.get(key);
    if (label === undefined) cache.set(key, (label = closest(toOklab(r, g, b))));
    labels[i] = label;
  }
  return { labels, colors };
}

/** Give isolated pixels and one-pixel halos the color around them. */
function despeckle(labels: Uint8Array, width: number, height: number): Uint8Array {
  let source = labels;
  const counts = new Uint8Array(256);
  for (let pass = 0; pass < 2; pass++) {
    const out = source.slice();
    for (let y = 1; y < height - 1; y++) {
      for (let x = 1; x < width - 1; x++) {
        const i = y * width + x;
        let best = source[i];
        for (let dy = -width; dy <= width; dy += width) {
          for (let dx = -1; dx <= 1; dx++) {
            const label = source[i + dy + dx];
            if (++counts[label] > counts[best]) best = label;
          }
        }
        if (counts[best] >= 5) out[i] = best;
        for (let dy = -width; dy <= width; dy += width) {
          for (let dx = -1; dx <= 1; dx++) counts[source[i + dy + dx]] = 0;
        }
      }
    }
    source = out;
  }
  return source;
}

/** Label of the color that fills the border, or -1. */
function borderLabel(labels: Uint8Array, width: number, height: number): number {
  const counts = new Uint32Array(256);
  for (let x = 0; x < width; x++) { counts[labels[x]]++; counts[labels[(height - 1) * width + x]]++; }
  for (let y = 1; y < height - 1; y++) { counts[labels[y * width]]++; counts[labels[y * width + width - 1]]++; }
  const best = counts.indexOf(Math.max(...counts));
  return best !== 255 && counts[best] >= (2 * width + 2 * height - 4) * 0.7 ? best : -1;
}

// ---------------------------------------------------------------------------
// Outlines (marching squares)
// ---------------------------------------------------------------------------

/** Closed outline as [x0, y0, x1, y1, ...], in pixels. */
type Loop = number[];

/** Follow the `threshold` level of a field. Everything outside the image is empty. */
function findOutlines(field: Float32Array, width: number, height: number, threshold: number): Loop[] {
  // One empty pixel all around closes the shapes that touch the border
  const w = width + 2;
  const h = height + 2;
  const at = (x: number, y: number) =>
    x < 1 || y < 1 || x > width || y > height ? 0 : field[(y - 1) * width + x - 1];

  // Every crossed grid edge has one id (horizontal: even, vertical: odd) and
  // leads to the next one, keeping the inside on the same side.
  const next = new Int32Array(w * h * 2).fill(-1);
  for (let y = 0; y < h - 1; y++) {
    for (let x = 0; x < w - 1; x++) {
      const a = at(x, y);
      const b = at(x + 1, y);
      const c = at(x + 1, y + 1);
      const d = at(x, y + 1);
      const code = (a >= threshold ? 1 : 0) | (b >= threshold ? 2 : 0) | (c >= threshold ? 4 : 0) | (d >= threshold ? 8 : 0);
      if (code === 0 || code === 15) continue;
      const top = (y * w + x) * 2;
      const left = top + 1;
      const right = left + 2;
      const bottom = top + w * 2;
      switch (code) {
        case 1: next[top] = left; break;
        case 2: next[right] = top; break;
        case 3: next[right] = left; break;
        case 4: next[bottom] = right; break;
        case 6: next[bottom] = top; break;
        case 7: next[bottom] = left; break;
        case 8: next[left] = bottom; break;
        case 9: next[top] = bottom; break;
        case 11: next[right] = bottom; break;
        case 12: next[left] = right; break;
        case 13: next[top] = right; break;
        case 14: next[left] = top; break;
        case 5:
          if (a + b + c + d >= threshold * 4) { next[top] = right; next[bottom] = left; }
          else { next[top] = left; next[bottom] = right; }
          break;
        case 10:
          if (a + b + c + d >= threshold * 4) { next[right] = bottom; next[left] = top; }
          else { next[right] = top; next[left] = bottom; }
          break;
      }
    }
  }

  const loops: Loop[] = [];
  for (let start = 0; start < next.length; start++) {
    if (next[start] < 0) continue;
    const loop: Loop = [];
    for (let edge = start; next[edge] >= 0; ) {
      const cell = edge >> 1;
      const x = cell % w;
      const y = (cell - x) / w;
      const vertical = edge & 1;
      const from = at(x, y);
      const to = vertical ? at(x, y + 1) : at(x + 1, y);
      const t = (threshold - from) / (to - from);
      // Pixel centers sit at .5, and the grid starts one pixel before the image
      loop.push(x - 0.5 + (vertical ? 0 : t), y - 0.5 + (vertical ? t : 0));
      const following = next[edge];
      next[edge] = -1;
      edge = following;
    }
    if (loop.length >= 6 && Math.abs(loopArea(loop)) >= MIN_AREA) loops.push(loop);
  }
  return loops;
}

function loopArea(loop: Loop): number {
  let area = 0;
  for (let i = 0, j = loop.length - 2; i < loop.length; j = i, i += 2) {
    area += loop[j] * loop[i + 1] - loop[i] * loop[j + 1];
  }
  return area / 2;
}

// ---------------------------------------------------------------------------
// Corners and curves
// ---------------------------------------------------------------------------

type Point = [number, number];

const sub = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1]];
const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1];
const unit = ([x, y]: Point): Point => {
  const l = Math.hypot(x, y) || 1;
  return [x / l, y / l];
};

/** Distances from a corner where its two sides are measured, in pixels */
const ARM_START = 2.5;
const ARM_END = 7;

/**
 * Split an outline at its corners. Smoothing rounds corners off, so each one is
 * put back where the straight sides around it meet.
 */
function splitAtCorners(points: Point[]): { runs: Point[][]; closed: boolean } {
  const n = points.length;
  let perimeter = 0;
  const step = points.map((p, i) => {
    const q = points[(i + 1) % n];
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    perimeter += l;
    return l;
  });
  if (perimeter < ARM_END * 4) return { runs: [points], closed: true };

  /** Point at `distance` along the outline from point i, in either direction */
  const walk = (i: number, distance: number, direction: 1 | -1): Point => {
    let k = i;
    for (let left = distance; ; ) {
      const edge = direction === 1 ? k : (k + n - 1) % n;
      const to = (k + direction + n) % n;
      if (step[edge] >= left) {
        const t = step[edge] ? left / step[edge] : 0;
        return [points[k][0] + (points[to][0] - points[k][0]) * t, points[k][1] + (points[to][1] - points[k][1]) * t];
      }
      left -= step[edge];
      k = to;
    }
  };

  const turns = points.map((_, i) => {
    const incoming = sub(walk(i, ARM_START, -1), walk(i, ARM_END, -1));
    const outgoing = sub(walk(i, ARM_END, 1), walk(i, ARM_START, 1));
    return Math.abs(Math.atan2(incoming[0] * outgoing[1] - incoming[1] * outgoing[0], dot(incoming, outgoing)));
  });

  const corners: { index: number; point: Point }[] = [];
  for (let i = 0; i < n; i++) {
    if (turns[i] < CORNER_ANGLE) continue;
    let isPeak = true;
    let travelled = 0;
    for (let k = 1; isPeak && k < n; k++) {
      travelled += step[(i + k - 1) % n];
      if (travelled > ARM_END) break;
      if (turns[(i + k) % n] >= turns[i]) isPeak = false;
    }
    travelled = 0;
    for (let k = 1; isPeak && k < n; k++) {
      travelled += step[(i + n - k) % n];
      if (travelled > ARM_END) break;
      if (turns[(i + n - k) % n] > turns[i]) isPeak = false;
    }
    if (!isPeak) continue;

    const a = walk(i, ARM_START, -1);
    const b = walk(i, ARM_START, 1);
    const da = unit(sub(a, walk(i, ARM_END, -1)));
    const db = unit(sub(walk(i, ARM_END, 1), b));
    const cross = da[0] * db[1] - da[1] * db[0];
    let point = points[i];
    if (Math.abs(cross) > 0.2) {
      const t = ((b[0] - a[0]) * db[1] - (b[1] - a[1]) * db[0]) / cross;
      const meeting: Point = [a[0] + da[0] * t, a[1] + da[1] * t];
      if (Math.hypot(meeting[0] - point[0], meeting[1] - point[1]) < ARM_START) point = meeting;
    }
    corners.push({ index: i, point });
  }
  if (corners.length === 0) return { runs: [points], closed: true };

  const runs = corners.map((corner, c) => {
    const end = corners[(c + 1) % corners.length];
    const run: Point[] = [corner.point];
    const span = (end.index - corner.index + n) % n || n;
    let fromStart = 0;
    let total = 0;
    for (let k = 0; k < span; k++) total += step[(corner.index + k) % n];
    for (let k = 1; k < span; k++) {
      fromStart += step[(corner.index + k - 1) % n];
      // The rounded part next to a corner has been replaced by the corner itself
      if (fromStart > ARM_START && total - fromStart > ARM_START) run.push(points[(corner.index + k) % n]);
    }
    run.push(end.point);
    return run;
  });
  return { runs, closed: false };
}

type Bezier = [Point, Point, Point, Point];

function bezierAt([a, b, c, d]: Bezier, t: number): Point {
  const s = 1 - t;
  const [ka, kb, kc, kd] = [s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t];
  return [ka * a[0] + kb * b[0] + kc * c[0] + kd * d[0], ka * a[1] + kb * b[1] + kc * c[1] + kd * d[1]];
}

/** Least-squares curve through points[first..last] with fixed end tangents. */
function fitSingle(points: Point[], first: number, last: number, u: Float64Array, t1: Point, t2: Point): Bezier {
  const a = points[first];
  const d = points[last];
  let c00 = 0, c01 = 0, c11 = 0, x0 = 0, x1 = 0;
  for (let i = first; i <= last; i++) {
    const t = u[i - first];
    const s = 1 - t;
    const [b0, b1, b2, b3] = [s * s * s, 3 * s * s * t, 3 * s * t * t, t * t * t];
    const p1: Point = [t1[0] * b1, t1[1] * b1];
    const p2: Point = [t2[0] * b2, t2[1] * b2];
    c00 += dot(p1, p1);
    c01 += dot(p1, p2);
    c11 += dot(p2, p2);
    const rest: Point = [
      points[i][0] - (a[0] * (b0 + b1) + d[0] * (b2 + b3)),
      points[i][1] - (a[1] * (b0 + b1) + d[1] * (b2 + b3)),
    ];
    x0 += dot(p1, rest);
    x1 += dot(p2, rest);
  }
  const determinant = c00 * c11 - c01 * c01;
  const length = Math.hypot(d[0] - a[0], d[1] - a[1]);
  let alpha = determinant ? (x0 * c11 - x1 * c01) / determinant : 0;
  let beta = determinant ? (c00 * x1 - c01 * x0) / determinant : 0;
  // Degenerate or overshooting handles: use the usual third of the chord
  if (!(alpha > length * 1e-3) || !(beta > length * 1e-3) || alpha > length * 3 || beta > length * 3) {
    alpha = beta = length / 3;
  }
  return [a, [a[0] + t1[0] * alpha, a[1] + t1[1] * alpha], [d[0] + t2[0] * beta, d[1] + t2[1] * beta], d];
}

/** Move every parameter to the closest place on the curve (one Newton step). */
function refine(curve: Bezier, points: Point[], first: number, u: Float64Array) {
  const [a, b, c, d] = curve;
  for (let i = 0; i < u.length; i++) {
    const t = u[i];
    const s = 1 - t;
    const off = sub(bezierAt(curve, t), points[first + i]);
    const d1: Point = [0, 1].map((k) => 3 * (s * s * (b[k] - a[k]) + 2 * s * t * (c[k] - b[k]) + t * t * (d[k] - c[k]))) as Point;
    const d2: Point = [0, 1].map((k) => 6 * (s * (c[k] - 2 * b[k] + a[k]) + t * (d[k] - 2 * c[k] + b[k]))) as Point;
    const slope = dot(d1, d1) + dot(off, d2);
    if (slope) u[i] = clamp01(t - dot(off, d1) / slope);
  }
}

/** Fit as few curves as possible to a run of points (Schneider's algorithm). */
function fitCurves(points: Point[], startTangent?: Point, endTangent?: Point): Bezier[] {
  const REACH = 4;
  const tangentAt = (from: number, to: number): Point => unit(sub(points[to], points[from]));
  const out: Bezier[] = [];

  const pending: { first: number; last: number; t1: Point; t2: Point }[] = [{
    first: 0,
    last: points.length - 1,
    t1: startTangent ?? tangentAt(0, Math.min(REACH, points.length - 1)),
    t2: endTangent ?? tangentAt(points.length - 1, Math.max(0, points.length - 1 - REACH)),
  }];
  while (pending.length) {
    const { first, last, t1, t2 } = pending.pop()!;
    if (last - first < 2) {
      const a = points[first];
      const d = points[last];
      const k = Math.hypot(d[0] - a[0], d[1] - a[1]) / 3;
      out.push([a, [a[0] + t1[0] * k, a[1] + t1[1] * k], [d[0] + t2[0] * k, d[1] + t2[1] * k], d]);
      continue;
    }
    const u = new Float64Array(last - first + 1);
    for (let i = 1; i < u.length; i++) {
      const [p, q] = [points[first + i - 1], points[first + i]];
      u[i] = u[i - 1] + Math.hypot(q[0] - p[0], q[1] - p[1]);
    }
    const total = u[u.length - 1] || 1;
    for (let i = 0; i < u.length; i++) u[i] /= total;

    let curve = fitSingle(points, first, last, u, t1, t2);
    let worst = 0;
    let split = (first + last) >> 1;
    for (let attempt = 0; attempt < 5; attempt++) {
      worst = 0;
      for (let i = 1; i < u.length - 1; i++) {
        const off = sub(bezierAt(curve, u[i]), points[first + i]);
        const error = dot(off, off);
        if (error > worst) { worst = error; split = first + i; }
      }
      if (worst < FIT_ERROR ** 2 || worst > (FIT_ERROR * 6) ** 2) break;
      refine(curve, points, first, u);
      curve = fitSingle(points, first, last, u, t1, t2);
    }
    if (worst < FIT_ERROR ** 2) {
      out.push(curve);
      continue;
    }
    const middle = tangentAt(Math.max(first, split - REACH), Math.min(last, split + REACH));
    // Last in, first out: the first half has to come out first
    pending.push({ first: split, last, t1: middle, t2 });
    pending.push({ first, last: split, t1, t2: [-middle[0], -middle[1]] });
  }
  return out;
}

const format = (n: number) => String(Math.round(n * 100) / 100);

/** Straight when both handles lie on the chord. */
function isStraight([a, b, c, d]: Bezier): boolean {
  const chord = unit(sub(d, a));
  const off = (p: Point) => Math.abs((p[0] - a[0]) * chord[1] - (p[1] - a[1]) * chord[0]);
  return off(b) < 0.12 && off(c) < 0.12;
}

function outlineToPath(loop: Loop): string {
  const points: Point[] = [];
  for (let i = 0; i < loop.length; i += 2) {
    const last = points[points.length - 1];
    if (last && Math.hypot(last[0] - loop[i], last[1] - loop[i + 1]) < 1e-3) continue;
    points.push([loop[i], loop[i + 1]]);
  }
  if (points.length < 3) return "";

  const { runs, closed } = splitAtCorners(points);
  let path = "";
  for (const run of runs) {
    let curves: Bezier[];
    if (closed) {
      // A smooth loop starts and ends at the same place, in the same direction
      const n = run.length;
      const reach = Math.min(4, n >> 2);
      const tangent = unit(sub(run[reach], run[(n - reach) % n]));
      curves = fitCurves([...run, run[0]], tangent, [-tangent[0], -tangent[1]]);
    } else {
      curves = fitCurves(run);
    }
    for (const curve of curves) {
      const [a, b, c, d] = curve;
      if (!path) path = `M${format(a[0])} ${format(a[1])}`;
      path += isStraight(curve)
        ? `L${format(d[0])} ${format(d[1])}`
        : `C${[...b, ...c, ...d].map(format).join(" ")}`;
    }
  }
  return `${path}Z`;
}

/** Rows of pixels as rectangles, which the extruder merges into exact outlines. */
function pixelsToPath(isInside: (i: number) => boolean, width: number, height: number): string {
  let path = "";
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!isInside(y * width + x)) continue;
      const start = x;
      while (x < width && isInside(y * width + x)) x++;
      path += `M${start} ${y}h${x - start}v1h${start - x}z`;
    }
  }
  return path;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/**
 * Trace an image into SVG markup. Resolves to "" when the image has nothing to
 * extrude or when cancelled. Yields between layers so the page stays responsive.
 */
export async function traceImage(
  image: PixelImage,
  { mode = "shape", threshold, invert = false, colors = 6, background = false }: TraceOptions = {},
  { isCancelled }: TraceHooks = {}
): Promise<string> {
  const { width, height } = image;
  if (!(width > 0) || !(height > 0) || image.data.length < width * height * 4) return "";
  const pixelArt = Math.max(width, height) <= PIXEL_ART_SIZE;
  const layers: { path: string; color: string; evenOdd: boolean }[] = [];

  if (mode === "photo" && !hasSubject(image)) {
    layers.push({ path: `M0 0H${width}V${height}H0Z`, color: "#000000", evenOdd: false });
  } else if (mode === "shape" || mode === "photo") {
    const subject = subjectField(image);
    const cut = threshold === undefined ? subject.threshold : Math.min(0.98, Math.max(0.02, threshold));
    const field = invert ? subject.field.map((v) => 1 - v) : subject.field;
    // Keep the outline in place: inverting flips both the field and the cut
    const level = invert ? 1 - cut : cut;
    const path = pixelArt
      ? pixelsToPath((i) => field[i] >= level, width, height)
      : findOutlines(blur(field, width, height, 1), width, height, level).map(outlineToPath).join("");
    if (path) layers.push({ path, color: "#000000", evenOdd: !pixelArt });
  } else {
    const palette = quantize(image, clampInt(colors, 2, 16));
    const labels = pixelArt ? palette.labels : despeckle(palette.labels, width, height);
    const removed = background ? -1 : borderLabel(labels, width, height);
    const areas = new Uint32Array(256);
    for (const label of labels) areas[label]++;
    const order = palette.colors
      .map((_, i) => i)
      .filter((i) => i !== removed && areas[i] > 0)
      .sort((a, b) => areas[b] - areas[a]);

    // Every layer also covers the ones above it where they touch, so no gap can
    // show in between
    const rank = new Int16Array(256).fill(-1);
    order.forEach((label, i) => { rank[label] = i; });
    for (let i = 0; i < order.length; i++) {
      await pause();
      if (isCancelled?.()) return "";
      let path: string;
      const covered = layerArea(labels, rank, i, width, height);
      if (pixelArt) {
        path = pixelsToPath((k) => covered[k] === 1, width, height);
      } else {
        const mask = Float32Array.from(covered);
        path = findOutlines(blur(mask, width, height, 2), width, height, 0.5).map(outlineToPath).join("");
      }
      if (path) layers.push({ path, color: palette.colors[order[i]], evenOdd: !pixelArt });
    }
  }

  if (layers.length === 0 || isCancelled?.()) return "";
  // No viewBox: the extruder would take a full-size layer for a background
  const paths = layers.map(({ path, color, evenOdd }) =>
    `<path fill="${color}"${evenOdd ? ' fill-rule="evenodd"' : ""} d="${path}"/>`
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${paths.join("")}</svg>`;
}

/**
 * The pixels of layer `i`: its own color and the colors above it, without the
 * areas that hold none of its own color. Those would hide under the upper
 * layers for nothing, and flicker where their sides meet.
 */
function layerArea(labels: Uint8Array, rank: Int16Array, i: number, width: number, height: number): Uint8Array {
  const area = new Uint8Array(labels.length);
  const seen = new Uint8Array(labels.length);
  const region = new Int32Array(labels.length);
  for (let start = 0; start < labels.length; start++) {
    if (seen[start] || rank[labels[start]] < i) continue;
    let size = 1;
    let own = 0;
    region[0] = start;
    seen[start] = 1;
    for (let next = 0; next < size; next++) {
      const k = region[next];
      if (rank[labels[k]] === i) own++;
      const x = k % width;
      const y = (k - x) / width;
      // Corners count as touching
      for (let j = Math.max(0, y - 1); j <= Math.min(height - 1, y + 1); j++) {
        for (let n = Math.max(0, x - 1); n <= Math.min(width - 1, x + 1); n++) {
          const to = j * width + n;
          if (seen[to] || rank[labels[to]] < i) continue;
          seen[to] = 1;
          region[size++] = to;
        }
      }
    }
    if (own === 0) continue;
    for (let n = 0; n < size; n++) area[region[n]] = 1;
  }
  return area;
}

/** How far the colors of the subject are spread over its surroundings, in pixels */
const SPREAD = 8;

/**
 * Prepare a picture to be shown on its own cut-out: pixels on the outline are
 * blended with the background, so replace them by the closest clean color.
 */
export function cleanPicture(image: PixelImage, { threshold, invert = false }: TraceOptions = {}): PixelImage {
  const { width, height } = image;
  const data = new Uint8ClampedArray(image.data);
  const pixels = new Uint32Array(data.buffer);
  if (hasSubject(image)) {
    const subject = subjectField(image);
    const cut = threshold ?? subject.threshold;
    const isInside = (i: number) => (invert ? subject.field[i] < cut : subject.field[i] >= cut);
    const done = new Uint8Array(pixels.length);
    let edge: number[] = [];
    for (let y = 1, i = width + 1; y < height - 1; y++, i += 2) {
      for (let x = 1; x < width - 1; x++, i++) {
        const near = +isInside(i - 1) + +isInside(i + 1) + +isInside(i - width) + +isInside(i + width);
        if (near < 4 || !isInside(i)) continue;
        done[i] = 1;
      }
    }
    for (let i = width; i < pixels.length - width; i++) {
      if (done[i] && !(done[i - 1] && done[i + 1] && done[i - width] && done[i + width])) edge.push(i);
    }
    for (let step = 0; step < SPREAD && edge.length; step++) {
      const next: number[] = [];
      for (const i of edge) {
        for (const k of [i - 1, i + 1, i - width, i + width]) {
          if (k < 0 || k >= pixels.length || done[k]) continue;
          done[k] = 1;
          pixels[k] = pixels[i];
          next.push(k);
        }
      }
      edge = next;
    }
  }
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  return { width, height, data };
}
