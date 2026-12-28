/**
 * =============================================================================
 * Patterns
 * =============================================================================
 *
 * Two colors instead of one in a filled area: stripes, dots, a checkerboard,
 * waves, a gradient or speckles. A pattern is placed where the surface was
 * before it was modeled, so it follows letters that are bent or moved.
 *
 * @packageDocumentation
 */

import * as THREE from "three";
import type { Surface } from "./surface";
import type { FillPattern, PatternKind } from "./types";

export const PATTERNS: PatternKind[] = ["stripes", "dots", "checker", "waves", "gradient", "speckle"];
export const PATTERN_SIZE = { min: 0.02, max: 0.6 };

/** A number from 0 to 1 that only depends on the cell it is asked for */
const hash = (x: number, y: number, z: number) => {
  const value = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return value - Math.floor(value);
};

/** Mix the second color into the painted vertices. Their coverage is kept. */
export function paintPattern(
  rgba: Float32Array,
  { rest, restNormals, size, spacing }: Surface,
  vertices: number[],
  first: THREE.Color,
  { kind, color, size: repeat, angle }: FillPattern
) {
  if (vertices.length === 0) return;
  const second = new THREE.Color(color);
  const step = Math.max(PATTERN_SIZE.min, Math.min(PATTERN_SIZE.max, repeat)) * size;
  const cos = Math.cos((angle * Math.PI) / 180);
  const sin = Math.sin((angle * Math.PI) / 180);
  /** How soft the borders are, in repeats: about one vertex */
  const soft = Math.min(0.5, spacing / step);

  /** Place of a vertex on the plane it mostly faces, turned by the angle */
  const flat = (v: number): [number, number] => {
    const x = rest[v * 3], y = rest[v * 3 + 1], z = rest[v * 3 + 2];
    const nx = Math.abs(restNormals[v * 3]), ny = Math.abs(restNormals[v * 3 + 1]), nz = Math.abs(restNormals[v * 3 + 2]);
    const [a, b] = nz >= nx && nz >= ny ? [x, y] : nx >= ny ? [z, y] : [x, z];
    return [a * cos + b * sin, b * cos - a * sin];
  };

  let low = Infinity;
  let high = -Infinity;
  if (kind === "gradient") {
    for (const v of vertices) {
      const [a] = flat(v);
      low = Math.min(low, a);
      high = Math.max(high, a);
    }
  }

  /** Share of the second color where `wave` goes over one half, with a soft border */
  const edge = (wave: number) => Math.min(1, Math.max(0, (wave - 0.5) / (soft * 2) + 0.5));

  for (const v of vertices) {
    const [a, b] = flat(v);
    let share: number;
    if (kind === "gradient") share = high > low ? (a - low) / (high - low) : 0;
    else if (kind === "speckle") {
      const grain = step * 0.25;
      share = hash(Math.floor(rest[v * 3] / grain), Math.floor(rest[v * 3 + 1] / grain), Math.floor(rest[v * 3 + 2] / grain)) > 0.7 ? 1 : 0;
    } else if (kind === "dots") {
      const dx = a / step - Math.floor(a / step) - 0.5;
      const dy = b / step - Math.floor(b / step) - 0.5;
      share = Math.min(1, Math.max(0, (0.3 - Math.hypot(dx, dy)) / soft + 0.5));
    } else if (kind === "checker") {
      share = edge(0.5 - 0.5 * Math.sin((2 * Math.PI * a) / step) * Math.sin((2 * Math.PI * b) / step) * 3);
    } else {
      const bent = kind === "waves" ? b + Math.sin((2 * Math.PI * a) / (step * 2)) * step * 0.35 : a;
      share = edge(0.5 + 0.8 * Math.sin((2 * Math.PI * bent) / step));
    }
    rgba[v * 4] = first.r + (second.r - first.r) * share;
    rgba[v * 4 + 1] = first.g + (second.g - first.g) * share;
    rgba[v * 4 + 2] = first.b + (second.b - first.b) * share;
  }
}
