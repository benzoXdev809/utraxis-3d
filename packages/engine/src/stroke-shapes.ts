/**
 * =============================================================================
 * Stroke Shapes
 * =============================================================================
 *
 * The outline that a drag draws when the brush is set to a line, a rectangle,
 * an ellipse, a star or a heart. Worked out on the screen, then laid on the
 * shape.
 *
 * @packageDocumentation
 */

import type { StrokeShape } from "./types";

export interface ScreenPoint {
  x: number;
  y: number;
}

/** Most points of one outline */
const MOST = 900;

/** The corners of a shape that fills the box from (-1, -1) to (1, 1), Y downwards */
function corners(shape: Exclude<StrokeShape, "free" | "line">): ScreenPoint[] {
  if (shape === "rect") return [{ x: -1, y: -1 }, { x: 1, y: -1 }, { x: 1, y: 1 }, { x: -1, y: 1 }, { x: -1, y: -1 }];
  if (shape === "star") {
    return Array.from({ length: 11 }, (_, i) => {
      const angle = (i * Math.PI) / 5 - Math.PI / 2;
      const radius = i % 2 ? 0.42 : 1;
      return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
    });
  }
  return Array.from({ length: 73 }, (_, i) => {
    const t = (i / 72) * Math.PI * 2;
    if (shape === "ellipse") return { x: Math.cos(t), y: Math.sin(t) };
    const x = Math.sin(t) ** 3;
    const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    // The curve runs from 11.9 to -17: brought to 1 to -1
    return { x, y: -(y + 2.55) / 14.5 };
  });
}

/**
 * Points along the outline of a drag, no further apart than `spacing` pixels.
 * `even` keeps the width and the height equal, or a line at steps of 45°.
 */
export function outlineOf(
  shape: Exclude<StrokeShape, "free">,
  from: ScreenPoint,
  to: ScreenPoint,
  spacing: number,
  even = false
): ScreenPoint[] {
  let dx = to.x - from.x;
  let dy = to.y - from.y;
  if (even) {
    if (shape === "line") {
      const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
      const length = Math.hypot(dx, dy);
      dx = Math.cos(angle) * length;
      dy = Math.sin(angle) * length;
    } else {
      const side = Math.max(Math.abs(dx), Math.abs(dy));
      dx = side * (Math.sign(dx) || 1);
      dy = side * (Math.sign(dy) || 1);
    }
  }
  const outline = shape === "line"
    ? [from, { x: from.x + dx, y: from.y + dy }]
    : corners(shape).map(({ x, y }) => ({ x: from.x + ((x + 1) / 2) * dx, y: from.y + ((y + 1) / 2) * dy }));

  let total = 0;
  for (let i = 1; i < outline.length; i++) total += Math.hypot(outline[i].x - outline[i - 1].x, outline[i].y - outline[i - 1].y);
  const step = Math.max(spacing, total / MOST);
  const points = [outline[0]];
  for (let i = 1; i < outline.length; i++) {
    const a = outline[i - 1];
    const b = outline[i];
    const parts = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step));
    for (let k = 1; k <= parts; k++) points.push({ x: a.x + ((b.x - a.x) * k) / parts, y: a.y + ((b.y - a.y) * k) / parts });
  }
  return points;
}
