/**
 * =============================================================================
 * Floating City
 * =============================================================================
 *
 * An island in the sky with its city: towers of every shape around a twisted
 * one, gardens under glass, an overhead train and small ships.
 */

import {
  around, BONE, box, chance, cone, CORAL, cylinder, dome, GOLD, group, INK, LILAC, MINT, moved, NIGHT, prism, pyramid,
  radians, screw, SLATE, sphere, STEEL, times, torus, tree, turned, VIOLET, wedge, type Piece, type Point,
} from "./kit";

const GROUND = 62;
const ISLAND = 150;
const SKY = "#8fd8ff";

/** Rock hanging under the city. */
const rock = (): Piece[] => {
  const random = chance(3);
  return [
    cylinder("Island", [ISLAND, ISLAND, 6], [0, 0, GROUND - 6], NIGHT, { round: 0.4 }),
    torus("Island edge", [ISLAND + 2, ISLAND + 2, 3], [0, 0, GROUND - 4.4], GOLD),
    prism("Rock", [ISLAND - 6, ISLAND - 6, 9], [0, 0, GROUND - 14], "#5b4a8a", { sides: 11 }),
    prism("Rock", [ISLAND - 34, ISLAND - 30, 12], [4, -2, GROUND - 25], "#4c3d78", { sides: 9 }),
    pyramid("Rock", [ISLAND - 60, ISLAND - 60, 44], [2, 0, 24], "#3f3268", { sides: 9, turn: [180, 0, 0] }),
    ...times(26, (i) => {
      const angle = (i / 26) * 360 + random(-6, 6);
      const radius = random(26, 66);
      const height = random(12, 34) * (1.25 - radius / 90);
      const width = random(9, 18);
      return pyramid("Rock", [width, width, height], [
        radius * Math.cos(radians(angle)), radius * Math.sin(radians(angle)), GROUND - 13 - height / 2 - (66 - radius) * 0.12,
      ], ["#5b4a8a", "#4c3d78", "#6a589c"][i % 3], { sides: 5, turn: [180, random(-10, 10), random(0, 90)] });
    }),
    // Crystals that keep it in the air
    ...times(9, (i) => {
      const angle = radians(i * 40 + 12);
      return prism("Crystal", [3.4, 3.4, random(10, 19)], [Math.cos(angle) * 21, Math.sin(angle) * 21, 24 + (i % 3) * 3], i % 2 ? SKY : LILAC, { sides: 6, turn: [180 + 16 * Math.sin(angle), 16 * Math.cos(angle), 0] });
    }),
    ...[-1, 0, 1].map((i) => torus("Lifting ring", [40 - Math.abs(i) * 12, 40 - Math.abs(i) * 12, 2], [0, 0, 10 + i * 7], [SKY, GOLD, SKY][i + 1])),
  ];
};

const roads = (): Piece[] => [
  cylinder("Square", [46, 46, 0.8], [0, 0, GROUND], LILAC),
  torus("Canal", [66, 66, 1.6], [0, 0, GROUND - 0.4], SKY),
  torus("Road", [104, 104, 1.6], [0, 0, GROUND - 0.6], STEEL),
  ...around(6, () => [
    box("Road", [46, 5, 0.6], [47, 0, GROUND], INK),
    ...times(9, (i) => box("Road mark", [2.4, 0.6, 0.9], [28 + i * 5, 0, GROUND], GOLD)),
  ]),
  ...around(24, (i) => tree(30.5, 0, GROUND, 6 + (i % 3) * 1.4)),
];

/** Rows of lit windows on the four faces of a tower. */
const lights = (width: number, depth: number, from: number, to: number, step: number, color: string): Piece[] =>
  times(Math.max(1, Math.floor((to - from) / step)), (i) => box("Lit floor", [width + 0.6, depth + 0.6, step * 0.34], [0, 0, from + i * step], color));

const antenna = (z: number, height: number): Piece[] => [
  cylinder("Antenna", [1, 1, height], [0, 0, z], STEEL),
  cylinder("Antenna", [2.6, 2.6, 0.6], [0, 0, z + height * 0.5], STEEL),
  sphere("Beacon", [1.8, 1.8, 1.8], [0, 0, z + height - 0.6], CORAL),
];

type Tower = (height: number, random: ReturnType<typeof chance>, main: string, glow: string) => Piece[];
const TOWERS: Tower[] = [
  // Stepped
  (height, random, main, glow) => [
    box("Tower", [13, 13, height * 0.5], [0, 0, 0], main),
    ...lights(13, 13, 4, height * 0.48, 4, glow),
    box("Tower", [10, 10, height * 0.3], [0, 0, height * 0.5], main),
    ...lights(10, 10, height * 0.5 + 3, height * 0.78, 4, glow),
    box("Tower", [6, 6, height * 0.2], [0, 0, height * 0.8], GOLD),
    ...antenna(height, random(7, 13)),
  ],
  // Six sides, with fins
  (height, random, main, glow) => [
    prism("Tower", [14, 14, height * 0.86], [0, 0, 0], main, { sides: 6 }),
    ...times(Math.floor(height / 6), (i) => prism("Lit floor", [14.8, 14.8, 1.5], [0, 0, 4 + i * 5], glow, { sides: 6 })),
    ...around(6, () => [box("Facade fin", [2.4, 0.9, height * 0.94], [7.4, 0, 0], BONE)]),
    pyramid("Tower top", [13, 13, height * 0.2], [0, 0, height * 0.86], GOLD, { sides: 6 }),
    sphere("Beacon", [2.4, 2.4, 2.4], [0, 0, height * 1.05], CORAL),
  ],
  // Round, with a garden under a dome
  (height, _, main, glow) => [
    cylinder("Tower", [13, 13, height * 0.82], [0, 0, 0], main),
    ...times(Math.floor(height / 7), (i) => cylinder("Lit floor", [13.8, 13.8, 1.6], [0, 0, 4 + i * 6], glow)),
    cylinder("Terrace", [18, 18, 1.4], [0, 0, height * 0.82], BONE),
    torus("Terrace", [19, 19, 1.4], [0, 0, height * 0.82 + 1], GOLD),
    dome("Garden dome", [12, 12, 7], [0, 0, height * 0.82 + 1.4], MINT),
    ...around(6, () => [cylinder("Dome rib", [0.8, 0.8, 7.4], [5, 0, height * 0.82 + 3.8], BONE, { turn: [0, -40, 0] })]),
    ...around(4, () => tree(7.6, 0, height * 0.82 + 1.4, 4), 45),
  ],
  // Twisted
  (height, random, main, glow) => [
    screw("Twisted tower", [13, 13, height * 0.9], [0, 0, 0], main, { sides: 2 }),
    ...times(5, (i) => cylinder("Lit floor", [12.4, 12.4, 1], [0, 0, height * (0.12 + i * 0.17)], glow)),
    cylinder("Landing pad", [13, 13, 1.2], [0, 0, height * 0.9], BONE),
    torus("Landing pad", [9, 9, 0.8], [0, 0, height * 0.9 + 0.8], CORAL),
    ...antenna(height * 0.9, random(6, 10)),
  ],
  // Two leaning on each other
  (height, _, main, glow) => [
    ...[-1, 1].flatMap((side) => [
      box("Tower", [5.6, 11, height * (side > 0 ? 1 : 0.84)], [side * 4.4, 0, 0], main),
      wedge("Tower top", [5.6, 11, 7], [side * 4.4, 0, height * (side > 0 ? 1 : 0.84)], GOLD, side > 0 ? { turn: [0, 0, 180] } : {}),
      ...times(Math.floor(height / 5), (i) => box("Lit floor", [6.2, 11.6, 1.2], [side * 4.4, 0, 3 + i * 4], glow)),
    ]),
    ...[0.3, 0.55, 0.78].map((share) => box("Sky bridge", [6, 4, 2.4], [0, 0, height * share], BONE)),
  ],
];

const districts = (): Piece[][] => {
  const random = chance(20);
  const mains = [VIOLET, SLATE, NIGHT, "#7d6bff", LILAC];
  const glows = [GOLD, SKY, BONE, GOLD];
  return times(6, (sector) => [times(4, (i) => {
    const angle = sector * 60 + 30 + [-15, 14, -13, 12][i];
    const radius = [41, 43, 62, 61][i];
    const height = random(30, 52) * (i < 2 ? 1.25 : 0.72);
    const pick = (sector + i * 2) % TOWERS.length;
    return moved(turned(TOWERS[pick](height, random, mains[(sector * 2 + i) % mains.length], glows[(sector + i) % glows.length]), angle),
      [radius * Math.cos(radians(angle)), radius * Math.sin(radians(angle)), GROUND]);
  }).flat()]);
};

/** The tower in the middle, which everything looks at. */
const spire = (): Piece[] => [
  ...times(3, (i) => cylinder("Steps", [34 - i * 5, 34 - i * 5, 1.4], [0, 0, i * 1.4], i % 2 ? GOLD : BONE)),
  ...around(8, () => [
    box("Facade fin", [11, 1.6, 20], [9.6, 0, 4], SLATE, { round: 0.2 }),
    wedge("Facade fin", [9, 1.6, 26], [8.6, 0, 24], SLATE),
    sphere("Lamp", [2, 2, 2], [15, 0, 23.6], GOLD),
  ]),
  screw("Great tower", [19, 19, 96], [0, 0, 4], VIOLET, { sides: 3 }),
  ...times(7, (i) => torus("Lit ring", [20.4 - i * 0.4, 20.4 - i * 0.4, 1.6], [0, 0, 18 + i * 12], i % 2 ? GOLD : SKY)),
  cylinder("Observatory", [30, 30, 2], [0, 0, 100], BONE),
  torus("Observatory", [31, 31, 2], [0, 0, 101], GOLD),
  cylinder("Observatory", [24, 24, 6], [0, 0, 102], SLATE),
  ...around(20, () => [box("Observatory window", [0.8, 2.2, 3.6], [12, 0, 103.2], SKY)]),
  cylinder("Observatory", [27, 27, 1.4], [0, 0, 108], GOLD),
  dome("Great dome", [21, 21, 11], [0, 0, 109.4], LILAC),
  ...around(10, () => times(4, (i) => {
    const lift = 12 + i * 20;
    return [sphere("Dome lamp", [1.2, 1.2, 1.2], [10.6 * Math.cos(radians(lift)), 0, 109 + 11 * Math.sin(radians(lift))], GOLD)];
  })),
  cone("Great mast", [4, 4, 34], [0, 0, 119], GOLD),
  ...[126, 133, 140].map((z, i) => torus("Mast ring", [11 - i * 3, 11 - i * 3, 1], [0, 0, z], i % 2 ? BONE : CORAL)),
  sphere("Beacon", [4, 4, 4], [0, 0, 151], CORAL),
];

/** The overhead railway around the city, with two trains. */
const railway = (): Piece[] => {
  const radius = 71;
  const height = 17;
  return [
    ...around(18, () => [
      box("Pylon", [1.6, 2.2, height], [radius, 0, 0], BONE),
      box("Pylon", [4, 3, 1.2], [radius, 0, height - 1.2], GOLD),
    ]),
    torus("Rail", [radius * 2 + 1.8, radius * 2 + 1.8, 1.8], [0, 0, height], STEEL),
    ...[200, 330].flatMap((start, train) => times(5, (i) => turned([
      box("Train", [3.8, 7, 4], [radius, 0, height + 1.4], train ? CORAL : VIOLET, { round: 0.5 }),
      box("Train window", [4.2, 5.4, 1.3], [radius, 0, height + 3], SKY),
      box("Train stripe", [4.1, 7.1, 0.5], [radius, 0, height + 2.1], GOLD),
    ], start + i * 6.4)).flat()),
  ];
};

const ship = (at: Point, heading: number, color: string): Piece[] => moved(turned([
  sphere("Ship", [13, 6, 4.4], [0, 0, 0], color),
  sphere("Ship cabin", [5, 3.4, 3.4], [-2, 0, 2], SKY),
  ...[-1, 1].flatMap((side) => [
    box("Ship wing", [5, 7, 0.8], [2, side * 4.6, 1.8], BONE),
    cylinder("Ship engine", [2, 2, 5.4], [3.4, side * 7.6, 2.2], STEEL, { turn: [0, 90, 0] }),
    sphere("Ship light", [1.8, 1.8, 1.8], [6.4, side * 7.6, 1.3], GOLD),
  ]),
  wedge("Ship tail", [4, 0.8, 4], [4.4, 0, 3.4], GOLD, { turn: [0, 0, 180] }),
], heading), at);

/** Platforms that stick out of the island, with a ship on each. */
const harbors = (): Piece[] => [15, 135, 255].flatMap((angle, i) => turned([
  box("Pier", [22, 5, 1.6], [83, 0, -1.6], BONE),
  prism("Landing pad", [24, 24, 2.4], [100, 0, -2], SLATE, { sides: 6 }),
  prism("Landing pad", [25, 25, 0.8], [100, 0, -1.4], GOLD, { sides: 6 }),
  torus("Landing circle", [15, 15, 0.8], [100, 0, 0.1], BONE),
  ...around(6, () => [sphere("Lamp", [1.4, 1.4, 1.4], [10.6, 0, 0.4], CORAL)]).map((part): Piece => ({ ...part, at: [part.at[0] + 100, part.at[1], part.at[2]] })),
  cone("Pier foot", [9, 9, 14], [98, 0, -9], NIGHT, { turn: [180, 0, 0] }),
  ...ship([100, 0, 2.4], 90, [CORAL, VIOLET, GOLD][i]),
], angle));

export function city(): Piece[] {
  return [
    ...group(0, [...rock(), ...roads()]),
    ...group(1, moved(spire(), [0, 0, GROUND])),
    ...districts().flatMap((tower, i) => group(2 + i, tower)),
    ...group(8, moved(railway(), [0, 0, GROUND])),
    ...group(9, moved(harbors(), [0, 0, GROUND])),
    ...group(10, ship([-70, -52, 128], 205, BONE)),
    ...group(11, ship([66, -48, 146], 330, CORAL)),
    ...group(12, ship([30, 70, 170], 60, GOLD)),
  ];
}
