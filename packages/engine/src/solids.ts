/**
 * =============================================================================
 * Basic Solids
 * =============================================================================
 *
 * The settings of the solids of solid modeling, their defaults and the checks
 * on what a file says about them. No Three.js, so that an editor can use them
 * without loading it.
 *
 * Lengths are in millimetres: X to the right, Y away from the viewer, Z up.
 *
 * @packageDocumentation
 */

import type { SolidKind, SolidShape } from "./types";

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export const SOLID_KINDS: SolidKind[] = ["box", "cylinder", "sphere", "cone", "pyramid", "prism", "torus", "wedge", "gear", "arch", "dome", "screw"];
/** Shortest and longest side of one solid */
export const SOLID_SIZE = { min: 0.4, max: 1000 };
export const MAX_SOLIDS = 1500;
/** The ways out that the hollow of each kind can have */
export const OPENINGS: Partial<Record<SolidKind, ("closed" | "top" | "through")[]>> = {
  box: ["closed", "top", "through"],
  cylinder: ["closed", "top", "through"],
  prism: ["closed", "top", "through"],
  gear: ["closed", "through"],
  arch: ["closed", "through"],
  dome: ["closed", "through"],
};
/** What `sides` counts for the kinds that use it: sides, teeth or turns */
export const SIDES: Partial<Record<SolidKind, { min: number; max: number; usual: number }>> = {
  pyramid: { min: 3, max: 24, usual: 4 },
  prism: { min: 3, max: 24, usual: 6 },
  gear: { min: 6, max: 120, usual: 20 },
  screw: { min: 1, max: 60, usual: 8 },
};

/**
 * The module of a gear: its outer diameter over its teeth, plus two. Gears of
 * the same module turn each other when their middles are half of
 * module × (teeth + teeth) apart.
 */
export const gearModule = ({ size, sides = SIDES.gear!.usual }: Pick<SolidShape, "size" | "sides">) => size[0] / (sides + 2);

/**
 * The thickest wall a hollow solid can have before nothing is left inside. Only
 * the directions in which the wall is there count: a flat ring can be wide.
 */
export function thickestWall({ kind, size: [x, y, z], open, sides }: Pick<SolidShape, "kind" | "size" | "open" | "sides">): number {
  if (kind === "gear") return Math.min((x - gearModule({ size: [x, y, z], sides }) * 4.5) / 2, open === "through" ? Infinity : z / 2);
  if (!open || open === "closed") return Math.min(x, y, z) / 2;
  if (kind === "arch") return Math.min(x / 2, z);
  return Math.min(x / 2, y / 2, open === "top" || kind === "dome" ? z : Infinity);
}

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

const SIZES: Record<SolidKind, [number, number, number]> = {
  box: [30, 30, 20],
  cylinder: [30, 30, 30],
  sphere: [30, 30, 30],
  cone: [30, 30, 30],
  pyramid: [30, 30, 24],
  prism: [30, 30, 20],
  torus: [40, 40, 10],
  wedge: [30, 30, 20],
  gear: [44, 44, 8],
  arch: [24, 12, 36],
  dome: [40, 40, 20],
  screw: [16, 16, 32],
  art: [60, 30, 6],
};

/** A new solid, resting on the floor. */
export function defaultSolid(kind: SolidKind, id: number): SolidShape {
  const size: [number, number, number] = [...SIZES[kind]];
  return {
    id,
    kind,
    at: [0, 0, size[2] / 2],
    size,
    ...(SIDES[kind] ? { sides: SIDES[kind].usual } : {}),
  };
}

const HEX = /^#[0-9a-f]{6}$/i;
const numbers = (value: unknown, min: number, max: number, fallback: [number, number, number]): [number, number, number] =>
  Array.isArray(value) && value.length === 3 && value.every((v) => typeof v === "number" && Number.isFinite(v))
    ? [clamp(value[0], min, max), clamp(value[1], min, max), clamp(value[2], min, max)]
    : fallback;

/** A solid read from a file, with every value inside its limits. Null when it makes no sense. */
export function fillSolid(raw: unknown): SolidShape | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { id, kind, hole, hidden, at, size, turn, color, wall, open, round, sides, svg, name, assembly } = raw as Record<string, unknown>;
  if (typeof id !== "number" || !Number.isInteger(id) || id < 0) return null;
  if (kind !== "art" && !SOLID_KINDS.includes(kind as SolidKind)) return null;
  if (kind === "art" && (typeof svg !== "string" || !svg)) return null;
  const base = defaultSolid(kind as SolidKind, id);
  const solid: SolidShape = {
    ...base,
    at: numbers(at, -SOLID_SIZE.max, SOLID_SIZE.max, base.at),
    size: numbers(size, SOLID_SIZE.min, SOLID_SIZE.max, base.size),
  };
  if (hole === true) solid.hole = true;
  if (hidden === true) solid.hidden = true;
  if (turn !== undefined) solid.turn = numbers(turn, -360, 360, [0, 0, 0]);
  if (typeof color === "string" && HEX.test(color)) solid.color = color;
  if (typeof wall === "number" && wall > 0) solid.wall = clamp(wall, 0.4, SOLID_SIZE.max);
  if (open === "top" || open === "through" || open === "closed") solid.open = open;
  if (typeof round === "number" && round > 0) solid.round = clamp(round, 0, 1);
  const count = SIDES[kind as SolidKind] ?? { min: 3, max: 24 };
  if (typeof sides === "number" && Number.isFinite(sides)) solid.sides = clamp(Math.round(sides), count.min, count.max);
  if (kind === "art") solid.svg = svg as string;
  if (typeof name === "string") solid.name = name.slice(0, 60);
  if (typeof assembly === "number" && Number.isSafeInteger(assembly) && assembly >= 0 && assembly < Number.MAX_SAFE_INTEGER) {
    solid.assembly = assembly;
  }
  return solid;
}

/** The number for a new solid. */
export const nextSolidId = (solids: SolidShape[]) => solids.reduce((highest, { id }) => Math.max(highest, id), -1) + 1;
