/**
 * =============================================================================
 * Scene Kit
 * =============================================================================
 *
 * What the large ready structures are made with: a common palette, a common
 * plinth, and a few ways to place many parts at once. Lengths are in
 * millimetres, with X to the right, Y away from the viewer and Z up.
 */

import type { SolidKind, SolidShape } from "utraxis3d/types";

export type Point = [number, number, number];
export type Piece = Omit<SolidShape, "id">;
type Extra = Partial<Omit<Piece, "kind" | "name" | "size" | "at" | "color">>;

/** The colors every structure of the collection shares */
export const INK = "#17123a";
export const NIGHT = "#2c245f";
export const VIOLET = "#6961ff";
export const SLATE = "#4a40c4";
export const LILAC = "#b9b4ff";
export const BONE = "#f4efe3";
export const STONE = "#dcd3c2";
export const GOLD = "#ffc23d";
export const CORAL = "#ff5a4e";
export const MINT = "#3fd0a6";
export const STEEL = "#9298b3";

/** To the micrometre, and never a negative zero, which files do not keep */
const tidy = (value: number) => Math.round(value * 1000) / 1000 || 0;
export const radians = (degrees: number) => (degrees * Math.PI) / 180;

/**
 * One part. Upright parts are placed by the middle of their foot, which is how
 * things are stacked. Parts that lean or lie down are placed by their middle.
 */
function piece(kind: SolidKind, name: string, size: Point, at: Point, color: string, extra: Extra = {}): Piece {
  const leans = !!extra.turn && (extra.turn[0] !== 0 || extra.turn[1] !== 0);
  return {
    kind, name, color, ...extra,
    size: size.map((v) => tidy(Math.max(0.4, v))) as Point,
    at: [tidy(at[0]), tidy(at[1]), tidy(leans ? at[2] : at[2] + size[2] / 2)],
    ...(extra.turn ? { turn: extra.turn.map(tidy) as Point } : {}),
  };
}

type Maker = (name: string, size: Point, at: Point, color: string, extra?: Extra) => Piece;
const maker = (kind: SolidKind): Maker => (name, size, at, color, extra) => piece(kind, name, size, at, color, extra);
export const box = maker("box");
export const cylinder = maker("cylinder");
export const sphere = maker("sphere");
export const cone = maker("cone");
export const pyramid = maker("pyramid");
export const prism = maker("prism");
export const torus = maker("torus");
export const wedge = maker("wedge");
export const gear = maker("gear");
export const arch = maker("arch");
export const dome = maker("dome");
export const screw = maker("screw");

/** The same parts elsewhere. */
export const moved = (pieces: Piece[], [x, y, z]: Point): Piece[] =>
  pieces.map((part) => ({ ...part, at: [tidy(part.at[0] + x), tidy(part.at[1] + y), tidy(part.at[2] + z)] }));

/** The same parts, turned around the vertical through the origin. */
export function turned(pieces: Piece[], degrees: number): Piece[] {
  const [cos, sin] = [Math.cos(radians(degrees)), Math.sin(radians(degrees))];
  return pieces.map((part) => {
    const [x, y, z] = part.at;
    const [tx, ty, tz] = part.turn ?? [0, 0, 0];
    return { ...part, at: [tidy(x * cos - y * sin), tidy(x * sin + y * cos), z], turn: [tx, ty, tidy((tz + degrees) % 360)] };
  });
}

/** Parts made `count` times around the vertical through the origin. */
export const around = (count: number, make: (index: number) => Piece[], start = 0, sweep = 360): Piece[] =>
  Array.from({ length: count }, (_, i) => turned(make(i), start + (sweep * i) / (sweep === 360 ? count : Math.max(1, count - 1)))).flat();

/** Whole numbers from 0, to repeat things in a line. */
export const times = <T>(count: number, make: (index: number) => T | T[]): T[] => Array.from({ length: count }, (_, i) => make(i)).flat() as T[];

/** Parts that move together in the editor. */
export const group = (assembly: number, pieces: Piece[]): Piece[] => pieces.map((part) => ({ ...part, assembly }));

/** Numbers that look random and are the same on every device. */
export function chance(seed: number) {
  let state = seed;
  return (from = 0, to = 1) => {
    state = (state * 16807) % 2147483647;
    return from + ((state - 1) / 2147483646) * (to - from);
  };
}

/** Height of the top of the plinth */
export const PLINTH = 9;

/** The dark plinth with a gold line that every structure stands on. */
export const plinth = (width: number, depth: number): Piece[] => [
  box("Plinth", [width, depth, 6], [0, 0, 0], INK, { round: 0.5 }),
  box("Gold line", [width - 3, depth - 3, 1.6], [0, 0, 5.6], GOLD),
  box("Plinth top", [width - 5, depth - 5, 2], [0, 0, 7], NIGHT),
];

/** A small person, to show how large everything else is. */
export const person = (x: number, y: number, z: number, color: string): Piece[] => [
  cone("Visitor", [1.5, 1.5, 2.6], [x, y, z], color),
  sphere("Visitor", [1, 1, 1], [x, y, z + 2.1], BONE),
];

export const tree = (x: number, y: number, z: number, height: number): Piece[] => [
  cylinder("Trunk", [height * 0.09, height * 0.09, height * 0.3], [x, y, z], "#7a4a3a"),
  ...[0, 1, 2].map((i) => cone("Tree", [height * (0.5 - i * 0.11), height * (0.5 - i * 0.11), height * 0.42], [x, y, z + height * (0.2 + i * 0.2)], MINT)),
];
