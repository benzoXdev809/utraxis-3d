/**
 * =============================================================================
 * Skeleton Clock
 * =============================================================================
 *
 * A clock whose works can be seen: every pair of wheels really meshes, with the
 * distance and the turn that its teeth ask for. `test/scenes.test.ts` checks
 * that no tooth runs into another.
 */

import {
  arch, BONE, box, cone, CORAL, cylinder, dome, gear, GOLD, group, INK, LILAC, moved, NIGHT, PLINTH, plinth, prism, pyramid,
  radians, screw, SLATE, sphere, STEEL, times, torus, VIOLET, type Piece, type Point,
} from "./kit";

/** Every wheel has this module, in millimetres: that is what lets them mesh */
export const MODULE = 1.1;
const FACE: Point = [90, 0, 0];
/** Middle of the dial */
const HEART = { x: 0, z: PLINTH + 82 };
const DIAL = 92;

export interface Wheel {
  name: string;
  teeth: number;
  x: number;
  z: number;
  /** Depth of its plane: wheels only meet in the same one */
  layer: number;
  /** Turn seen from the front, clockwise, in degrees */
  turn: number;
  color: string;
}

const layerY = (layer: number) => 6 - layer * 4.6;
export const pitchRadius = (teeth: number) => (teeth * MODULE) / 2;

/** A wheel that meshes with another one, in the direction `angle`: 0 is up, 90 is right. */
function meshing(first: Wheel, name: string, teeth: number, angle: number, color: string): Wheel {
  const distance = pitchRadius(first.teeth) + pitchRadius(teeth);
  // Where the line between the middles falls among the teeth of the first wheel
  const phase = (((angle - first.turn) * first.teeth) / 360) % 1;
  // The other wheel turns the other way, and shows a gap where the first shows a tooth
  const turn = angle + 180 - ((0.5 - phase) * 360) / teeth;
  return {
    name, teeth, layer: first.layer, color, turn,
    x: first.x + distance * Math.sin(radians(angle)),
    z: first.z + distance * Math.cos(radians(angle)),
  };
}

/** Another wheel on the axle of the first. */
const onAxle = (first: Wheel, name: string, teeth: number, layer: number, color: string): Wheel => ({ ...first, name, teeth, layer, color });

/** The going train, from the spring to the escape wheel, and the ring that sets the hands. */
export function wheels(): Wheel[] {
  const center: Wheel = { name: "Center pinion", teeth: 12, x: HEART.x, z: HEART.z, layer: 0, turn: 4, color: STEEL };
  const barrel = meshing(center, "Barrel wheel", 42, 218, GOLD);
  const centerWheel = onAxle(center, "Center wheel", 40, 1, GOLD);
  const thirdPinion = meshing(centerWheel, "Third pinion", 10, 62, STEEL);
  const third = onAxle(thirdPinion, "Third wheel", 36, 2, CORAL);
  const fourthPinion = meshing(third, "Fourth pinion", 10, -62, STEEL);
  const fourth = onAxle(fourthPinion, "Fourth wheel", 32, 3, VIOLET);
  const escapePinion = meshing(fourth, "Escape pinion", 10, 262, STEEL);
  const escape = onAxle(escapePinion, "Escape wheel", 24, 4, CORAL);
  const ring: Wheel = { name: "Setting ring", teeth: 96, x: HEART.x, z: HEART.z, layer: -1, turn: 0, color: SLATE };
  return [
    center, barrel, centerWheel, thirdPinion, third, fourthPinion, fourth, escapePinion, escape, ring,
    meshing(ring, "Setting wheel", 18, 90, GOLD),
    meshing(ring, "Setting wheel", 18, 270, GOLD),
    meshing(ring, "Setting wheel", 14, 135, CORAL),
    meshing(ring, "Setting wheel", 14, 225, CORAL),
  ];
}

/** Seen from the front, a turn about the axis that faces the viewer. */
const facing = (degrees: number): Point => [90, degrees % 360, 0];

/** The gear alone. A tooth points up when the turn is 0. */
export function wheelBody({ name, teeth, x, z, layer, turn, color }: Wheel): Piece {
  const size = MODULE * (teeth + 2);
  const solid = teeth <= 14;
  return gear(name, [size, size, solid ? 3.6 : 2.6], [x, layerY(layer), z], color, {
    // The first tooth of a gear points to its right
    turn: facing(turn - 90),
    sides: teeth,
    ...(solid ? {} : { wall: teeth > 60 ? 3 : 2, open: "through" as const }),
  });
}

function wheelParts(wheel: Wheel): Piece[] {
  const { teeth, x, z, layer, turn, color } = wheel;
  const y = layerY(layer);
  if (teeth <= 14) return [wheelBody(wheel), cylinder("Axle", [2, 2, 8], [x, y, z], STEEL, { turn: FACE })];
  if (teeth > 60) return [wheelBody(wheel)];
  const inner = (MODULE * (teeth - 2.5)) / 2 - 1;
  const spokes = teeth > 30 ? 6 : 5;
  return [
    wheelBody(wheel),
    ...times(spokes, (i) => {
      const angle = turn + (i / spokes) * 360;
      return box("Wheel spoke", [1.3, 1.6, inner], [x + (inner / 2) * Math.sin(radians(angle)), y, z + (inner / 2) * Math.cos(radians(angle))], color, { turn: [0, angle % 360 || 360, 0] });
    }),
    cylinder("Hub", [6, 6, 3.4], [x, y, z], GOLD, { turn: FACE }),
    cylinder("Axle", [2, 2, 14], [x, y, z], STEEL, { turn: FACE }),
    torus("Jewel setting", [4.4, 4.4, 1], [x, y - 2.2, z], GOLD, { turn: FACE }),
    sphere("Jewel", [2.4, 2, 2.4], [x, y - 2.6, z - 1.2], "#e5174f"),
  ];
}

const bolt = (x: number, y: number, z: number, size = 3.4): Piece[] => [
  cylinder("Screw head", [size, size, 1.4], [x, y, z], SLATE, { turn: FACE }),
  box("Screw slot", [size * 0.9, 0.5, 0.6], [x, y - 0.6, z], INK, { turn: [0, 35, 0] }),
];

/** Ring, minutes and hours. */
const dial = (): Piece[] => {
  const y = -17;
  const at = (radius: number, angle: number): Point => [HEART.x + radius * Math.sin(radians(angle)), y, HEART.z + radius * Math.cos(radians(angle))];
  const mark = (name: string, size: Point, radius: number, angle: number, color: string, forward = 0): Piece => {
    const [x, , z] = at(radius, angle);
    return box(name, size, [x, y - forward, z], color, { turn: [0, angle % 360 || 360, 0] });
  };
  // Roman numerals, made of sticks: how far each stick is from the middle, and how it leans
  const I = (x: number): [number, number][] => [[x, 0]];
  const V = (x: number): [number, number][] => [[x - 0.8, -16], [x + 0.8, 16]];
  const X = (x: number): [number, number][] => [[x, -24], [x, 24]];
  const NUMERALS = [
    [...X(-1.7), ...I(1), ...I(2.4)], I(0), [...I(-0.8), ...I(0.8)], [...I(-1.5), ...I(0), ...I(1.5)], [...I(-2), ...V(0.9)], V(0),
    [...V(-0.9), ...I(2)], [...V(-1.6), ...I(1), ...I(2.4)], [...V(-2.3), ...I(0.2), ...I(1.6), ...I(3)], [...I(-1.9), ...X(0.9)], X(0), [...X(-0.9), ...I(1.9)],
  ];
  return [
    cylinder("Dial", [DIAL, DIAL, 1.6], [HEART.x, y + 1, HEART.z], BONE, { turn: FACE, wall: 12, open: "through" }),
    torus("Dial edge", [DIAL + 2.4, DIAL + 2.4, 3], [HEART.x, y + 0.6, HEART.z], GOLD, { turn: FACE }),
    torus("Dial edge", [DIAL - 22.4, DIAL - 22.4, 1.8], [HEART.x, y + 0.6, HEART.z], GOLD, { turn: FACE }),
    ...times(60, (i) => mark("Minute", i % 5 ? [0.6, 1, 1.8] : [1, 1.4, 2.6], DIAL / 2 - 2, i * 6, i % 5 ? SLATE : CORAL)),
    ...times(12, (hour) => NUMERALS[hour].map(([across, lean]) => {
      const angle = hour * 30;
      const [x, , z] = at(DIAL / 2 - 7.4, angle);
      return box("Numeral", [0.8, 1.2, 5.6], [
        x + across * Math.cos(radians(angle)), y, z - across * Math.sin(radians(angle)),
      ], INK, { turn: [0, (angle + lean) % 360 || 360, 0] });
    })),
    ...times(4, (i) => bolt(...at(DIAL / 2 - 12.6, 45 + i * 90))),
  ];
};

/** Ten past ten, as in every shop window. */
const hands = (): Piece[] => {
  const hand = (name: string, angle: number, length: number, y: number, width: number, color: string): Piece[] => {
    const along = (distance: number): Point => [HEART.x + distance * Math.sin(radians(angle)), y, HEART.z + distance * Math.cos(radians(angle))];
    const turn: Point = [0, angle % 360 || 360, 0];
    return [
      box(name, [width, 0.9, length * 0.72], along(length * 0.32), color, { turn }),
      torus(name, [width * 3.4, width * 3.4, 1], along(length * 0.7), color, { turn: FACE }),
      pyramid(name, [width * 1.7, 0.9, length * 0.26], along(length * 0.87), color, { turn, sides: 4 }),
    ];
  };
  return [
    ...hand("Hour hand", 305, 27, -20, 2, SLATE),
    ...hand("Minute hand", 60, 39, -21.4, 1.5, SLATE),
    box("Second hand", [0.6, 0.7, 48], [HEART.x + 13 * Math.sin(radians(200)), -22.6, HEART.z + 13 * Math.cos(radians(200))], CORAL, { turn: [0, 200, 0] }),
    cylinder("Hand axle", [2, 2, 26], [HEART.x, -10.6, HEART.z], STEEL, { turn: FACE }),
    cylinder("Hand cap", [5, 5, 1.2], [HEART.x, -23.2, HEART.z], GOLD, { turn: FACE }),
    sphere("Hand cap", [2.6, 2.6, 2.6], [HEART.x, -23.8, HEART.z - 1.3], CORAL),
  ];
};

const frame = (): Piece[] => [
  // A round arch, open from front to back, holds everything
  arch("Clock frame", [128, 5, 142], [0, 14, PLINTH + 6], NIGHT, { wall: 6, open: "through", round: 1 }),
  arch("Frame edge", [130, 1.4, 143], [0, 10.6, PLINTH + 6], GOLD, { wall: 1.6, open: "through", round: 1 }),
  arch("Frame edge", [116.4, 1.4, 136.2], [0, 10.6, PLINTH + 6], GOLD, { wall: 1.2, open: "through", round: 1 }),
  ...times(9, (i) => {
    const angle = -80 + i * 20;
    return [...bolt(61 * Math.sin(radians(angle)), 10.6, PLINTH + 84 + 61 * Math.cos(radians(angle)), 4)];
  }),
  // Bars that carry the axles
  ...[[0, 50], [62, 22], [-118, 40]].map(([angle, length]) => box("Bridge", [5, 2.4, length * 2], [HEART.x, 12, HEART.z], SLATE, { turn: [0, angle || 360, 0] })),
  cylinder("Bridge", [30, 30, 2.6], [HEART.x, 12, HEART.z], SLATE, { turn: FACE, wall: 5, open: "through" }),
  ...[-1, 1].flatMap((side) => [
    box("Column foot", [15, 15, 3], [side * 52, -10, PLINTH], GOLD, { round: 0.3 }),
    box("Column foot", [12, 12, 3], [side * 52, -10, PLINTH + 3], NIGHT),
    screw("Twisted column", [8, 8, 42], [side * 52, -10, PLINTH + 6], GOLD, { sides: 4 }),
    box("Capital", [11, 11, 2.4], [side * 52, -10, PLINTH + 48], NIGHT),
    dome("Capital", [10, 10, 6], [side * 52, -10, PLINTH + 50.4], GOLD),
    sphere("Finial", [4, 4, 4], [side * 52, -10, PLINTH + 55.4], CORAL),
  ]),
  // On top: a bell and its hammers
  box("Bell stand", [16, 9, 4], [0, 14, PLINTH + 147], NIGHT, { round: 0.3 }),
  cylinder("Bell post", [2.4, 2.4, 12], [0, 14, PLINTH + 150], STEEL),
  dome("Bell", [27, 27, 13], [0, 14, PLINTH + 156], GOLD, { wall: 1.6, open: "through" }),
  torus("Bell rim", [28.4, 28.4, 2], [0, 14, PLINTH + 155.4], GOLD),
  sphere("Finial", [4.4, 4.4, 4.4], [0, 14, PLINTH + 168], CORAL),
  cone("Finial", [2.4, 2.4, 7], [0, 14, PLINTH + 171.4], GOLD),
  ...[-1, 1].flatMap((side) => [
    cylinder("Hammer", [1.2, 1.2, 14], [side * 17.4, 14, PLINTH + 153], STEEL, { turn: [0, side * 8, 0] }),
    sphere("Hammer", [5, 5, 5], [side * 18.4, 14, PLINTH + 157.6], CORAL),
  ]),
];

const pendulum = (): Piece[] => {
  const x = 0;
  const y = -4;
  return [
    ...[-3, 0, 3].map((off) => cylinder("Pendulum rod", [1, 1, 42], [x + off, y, PLINTH + 26], off ? GOLD : STEEL)),
    ...[34, 48, 62].map((z) => box("Pendulum bar", [9, 1.8, 1.8], [x, y, PLINTH + z], STEEL)),
    cylinder("Pendulum bob", [27, 27, 4], [x, y, PLINTH + 19], GOLD, { turn: FACE, round: 0.5 }),
    torus("Pendulum ring", [28, 28, 2.2], [x, y, PLINTH + 19], CORAL, { turn: FACE }),
    // The three axes of the logo
    ...[[0, CORAL], [120, VIOLET], [240, SLATE]].map(([angle, color]) => box("Emblem", [2.2, 1.6, 9], [
      x + Math.sin(radians(Number(angle))) * 4.6, y - 2.2, PLINTH + 19 + Math.cos(radians(Number(angle))) * 4.6,
    ], String(color), { turn: [0, Number(angle) || 360, 0] })),
    sphere("Emblem", [4, 4, 4], [x, y - 2.4, PLINTH + 17], BONE),
  ];
};

/** The balance: a wheel with its small weights and its hairspring. */
const balance = (): Piece[] => {
  const at = { x: -28, z: PLINTH + 31, y: -9 };
  const size = 24;
  return [
    torus("Balance wheel", [size, size, 2], [at.x, at.y, at.z], GOLD, { turn: FACE }),
    ...[20, 110].map((angle) => box("Balance arm", [1.4, 1.2, size - 2], [at.x, at.y, at.z], GOLD, { turn: [0, angle, 0] })),
    ...times(14, (i) => {
      const angle = radians((i / 14) * 360);
      return sphere("Balance weight", [2, 2, 2], [at.x + (size / 2 + 0.7) * Math.sin(angle), at.y, at.z - 1 + (size / 2 + 0.7) * Math.cos(angle)], CORAL);
    }),
    ...[6, 9, 12, 15].map((ring) => torus("Hairspring", [ring, ring, 0.6], [at.x, at.y - 1.4, at.z], SLATE, { turn: FACE })),
    cylinder("Axle", [1.8, 1.8, 24], [at.x, 2, at.z], STEEL, { turn: FACE }),
    sphere("Jewel", [2.6, 2.6, 2.6], [at.x, at.y - 2, at.z - 1.3], "#e5174f"),
    box("Bridge", [4, 2.4, 34], [at.x - 3, 12, PLINTH + 26], SLATE, { turn: [0, 12, 0] }),
  ];
};

/** What lets the escape wheel go one tooth at a time. */
const anchor = (escape: Wheel): Piece[] => {
  const y = layerY(escape.layer);
  const reach = pitchRadius(escape.teeth) + MODULE;
  const top = escape.z + reach + 5;
  return [
    cylinder("Anchor axle", [2, 2, 18], [escape.x, y + 3, top], STEEL, { turn: FACE }),
    cylinder("Anchor", [5, 5, 3], [escape.x, y, top], VIOLET, { turn: FACE }),
    ...[-1, 1].flatMap((side) => [
      box("Anchor", [2, 2.4, 15], [escape.x + side * 6.4, y, top - 3.4], VIOLET, { turn: [0, side * 118, 0] }),
      box("Pallet", [1.6, 2.4, 4.4], [escape.x + side * 12.8, y, top - 7.4], "#e5174f", { turn: [0, side * -20, 0] }),
    ]),
  ];
};

export function clock(): Piece[] {
  const train = wheels();
  const crown = train.find(({ x }) => x > 40)!;
  return [
    ...plinth(148, 66),
    ...moved([
      box("Base", [136, 52, 5], [0, 2, 0], NIGHT, { round: 0.25 }),
      ...times(9, (i) => prism("Gem", [4.4, 4.4, 2], [-56 + i * 14, -25, 2.4], i % 2 ? CORAL : GOLD, { sides: 6, turn: [90, 0, 0] })),
    ], [0, 0, PLINTH]),
    ...group(0, [...frame(), ...dial(), ...hands(), ...train.flatMap(wheelParts), ...anchor(train.find(({ name }) => name === "Escape wheel")!), ...balance()]),
    ...group(1, pendulum()),
    // The key that winds it
    ...group(2, [
      cylinder("Key", [3, 3, 26], [crown.x, 2, crown.z], STEEL, { turn: FACE }),
      torus("Key", [9, 9, 2.4], [crown.x - 4, -13, crown.z], LILAC, { turn: FACE }),
      torus("Key", [9, 9, 2.4], [crown.x + 4, -13, crown.z], LILAC, { turn: FACE }),
    ]),
  ];
}
