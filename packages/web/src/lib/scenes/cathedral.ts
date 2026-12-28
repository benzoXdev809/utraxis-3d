/**
 * =============================================================================
 * Cathedral
 * =============================================================================
 *
 * A gothic cathedral: two towers with their belfries, a nave held by flying
 * buttresses, a transept, a choir with its ring of chapels, and rose windows.
 */

import {
  arch, around, BONE, box, cone, CORAL, cylinder, GOLD, group, LILAC, moved, person, PLINTH, plinth, prism, pyramid,
  SLATE, sphere, STONE, times, torus, tree, turned, VIOLET, wedge, type Piece, type Point,
} from "./kit";

/** Half the width of the nave, and of the nave with its aisles */
const NAVE = 13;
const AISLE = 26;
const FLOOR = PLINTH + 2;
/** Top of the walls, above the floor */
const WALL = 56;
const AISLE_WALL = 28;
const ROOF = 17;
const TOWER = { x: 17.5, y: -53, side: 18 };
const CROSSING = 14;
const APSE = 42;

/** Turn parts made for a wall that faces the viewer, then hang them at a point of another wall. */
const onWall = (pieces: Piece[], at: Point, facing: number) => moved(turned(pieces, facing), at);

const window = (width: number, height: number): Piece[] => [
  arch("Window", [width, 1, height], [0, 0, 0], VIOLET),
  arch("Window frame", [width + 1.6, 2, height + 0.8], [0, 0, 0], BONE, { wall: 0.8, open: "through" }),
  box("Mullion", [0.5, 1.5, height * 0.86], [0, 0, 0], BONE),
];

const pinnacle = (x: number, y: number, z: number, height: number, width = 2.6): Piece[] => [
  box("Pinnacle", [width, width, height * 0.4], [x, y, z], BONE),
  pyramid("Pinnacle", [width * 1.15, width * 1.15, height * 0.6], [x, y, z + height * 0.4], STONE, { sides: 4 }),
  sphere("Finial", [width * 0.42, width * 0.42, width * 0.42], [x, y, z + height * 0.96], GOLD),
];

/** A rose window, seen from the front, around the origin. */
const rose = (size: number): Piece[] => {
  const petals = 12;
  const flat: Point = [90, 0, 0];
  const at = (radius: number, i: number): Point => {
    const angle = (i / petals) * Math.PI * 2;
    return [radius * Math.sin(angle), -0.7, radius * Math.cos(angle)];
  };
  return [
    cylinder("Rose glass", [size, size, 1.4], [0, 0, 0], VIOLET, { turn: flat }),
    torus("Rose window", [size + 2.4, size + 2.4, 2.4], [0, -0.4, 0], BONE, { turn: flat }),
    torus("Rose window", [size * 0.42, size * 0.42, 1.2], [0, -0.8, 0], GOLD, { turn: flat }),
    sphere("Rose heart", [size * 0.14, size * 0.14, size * 0.14], [0, -0.8, -size * 0.07], CORAL),
    ...times(petals, (i) => box("Tracery", [0.6, 1.2, size * 0.36], [...at(size * 0.33, i)] as Point, BONE, { turn: [0, (i / petals) * 360 || 360, 0] })),
    ...times(petals, (i) => torus("Rose petal", [size * 0.2, size * 0.2, 1], at(size * 0.38, i + 0.5), LILAC, { turn: flat })),
  ];
};

/** Two slopes that meet at a ridge along Y. */
const roof = (half: number, length: number, height: number, at: Point): Piece[] => moved([
  wedge("Roof", [half, length, height], [half / 2, 0, 0], SLATE),
  wedge("Roof", [half, length, height], [-half / 2, 0, 0], SLATE, { turn: [0, 0, 180] }),
], at);

const crest = (length: number, at: Point): Piece[] => moved([
  box("Ridge", [0.8, length, 0.9], [0, 0, 0], GOLD),
  ...times(Math.floor(length / 3), (i) => pyramid("Ridge crest", [0.9, 0.9, 2], [0, -length / 2 + 1.5 + i * 3, 0.7], GOLD, { sides: 4 })),
], at);

/** What repeats along the nave, on its right side. */
const bay = (y: number): Piece[] => [
  ...onWall(window(3.6, 14), [NAVE, y, FLOOR + 39], 90),
  ...onWall(window(4, 15), [AISLE, y, FLOOR + 8], 90),
  box("Aisle rail", [1, 9.4, 1.6], [AISLE - 0.3, y, FLOOR + AISLE_WALL], BONE),
];
const buttress = (y: number): Piece[] => [
  box("Buttress", [6, 2.6, 24], [AISLE + 2, y, FLOOR], STONE),
  box("Buttress", [4.6, 2.2, 14], [AISLE + 1.6, y, FLOOR + 24], STONE),
  wedge("Buttress slope", [1.8, 2.6, 4], [AISLE + 4.4, y, FLOOR + 24], BONE),
  ...pinnacle(AISLE + 1.6, y, FLOOR + 38, 13),
  // Two arms that lean on the nave
  box("Flying buttress", [18.4, 1.6, 2], [NAVE + 7.4, y, FLOOR + 46], BONE, { turn: [0, 33, 0] }),
  box("Flying buttress", [17, 1.4, 1.4], [NAVE + 7, y, FLOOR + 37.5], BONE, { turn: [0, 33, 0] }),
  box("Gargoyle", [4, 0.9, 0.9], [AISLE + 6, y, FLOOR + 22.6], STONE, { turn: [0, 14, 0] }),
];
const bothSides = (pieces: Piece[], middle: number) => [
  ...pieces,
  // The left side is the right side turned about the middle of the nave
  ...moved(turned(moved(pieces, [0, -middle, 0]), 180), [0, middle, 0]),
];

const portal = (width: number, height: number): Piece[] => [
  ...times(4, (i) => arch("Portal", [width - i * 2, 6.4 - i * 1.3, height - i * 1.3], [0, -i * -0.65, 0], i % 2 ? STONE : BONE, { wall: 1.1, open: "through" })),
  arch("Door", [width - 7.8, 1, height - 5], [0, 1.6, 0], CORAL),
  box("Door post", [0.8, 1.8, height * 0.52], [0, 1.2, 0], BONE),
  ...[-1, 1].flatMap((side) => times(3, (i) => [
    cylinder("Statue", [1.1, 1.1, 4.4], [side * (width / 2 + 0.7 + i * 1.5), -2.4 + i * 0.5, 4], LILAC, { round: 0.6 }),
    sphere("Statue", [1, 1, 1], [side * (width / 2 + 0.7 + i * 1.5), -2.4 + i * 0.5, 8.1], LILAC),
    box("Pedestal", [1.4, 1.4, 4], [side * (width / 2 + 0.7 + i * 1.5), -2.4 + i * 0.5, 0], STONE),
  ])),
];

const tower = (): Piece[] => {
  const { side } = TOWER;
  const half = side / 2;
  const top = 88;
  return [
    box("Tower", [side, side, top], [0, 0, 0], STONE),
    ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].flatMap(([sx, sy]) => [
      box("Corner pier", [3.6, 3.6, top + 1], [sx * half, sy * half, 0], BONE),
      ...pinnacle(sx * half, sy * half, top + 1, 17, 3),
    ]),
    ...[30, 42, 59, top - 1].map((z) => box("Cornice", [side + 2.6, side + 2.6, 1.6], [0, 0, z], BONE)),
    // Belfry openings with their louvres, on the four faces
    ...around(4, () => [-3.6, 3.6].flatMap((x) => moved([
      arch("Belfry opening", [4.4, 1.6, 23], [0, 0, 0], "#241c55"),
      arch("Window frame", [6, 2.6, 24], [0, 0, 0], BONE, { wall: 0.9, open: "through" }),
      ...times(6, (i) => box("Louvre", [4.4, 1.6, 0.6], [0, -0.7, 2.6 + i * 2.8], LILAC, { turn: [35, 0, 0] })),
    ], [x, -half, 61]))),
    ...around(4, () => moved(window(3.4, 13), [0, -half, 44])),
    ...around(4, () => times(5, (i) => arch("Blind arcade", [2.6, 1.8, 8], [-5.6 + i * 2.8, -half, 32], BONE, { wall: 0.5, open: "through" }))),
    prism("Spire base", [15, 15, 5], [0, 0, top], BONE, { sides: 8 }),
    pyramid("Spire", [14, 14, 48], [0, 0, top + 5], SLATE, { sides: 8 }),
    ...times(3, (level) => prism("Spire band", [11.6 - level * 3.3, 11.6 - level * 3.3, 0.9], [0, 0, top + 13 + level * 11.4], GOLD, { sides: 8 })),
    // Small ornaments that climb along the edges
    ...times(5, (level) => around(8, () => [
      sphere("Crocket", [1.1, 1.1, 1.1], [(7.3 * (43 - level * 8)) / 48, 0, top + 9.6 + level * 8], BONE),
    ], 22.5)),
    ...around(4, () => [
      arch("Dormer", [3.2, 3, 7], [0, -5.4, top + 5], BONE),
      arch("Dormer", [1.8, 3.4, 5], [0, -5.6, top + 5], "#241c55"),
    ]),
    sphere("Finial", [2.4, 2.4, 2.4], [0, 0, top + 51.4], GOLD),
    box("Cross", [0.8, 0.8, 7], [0, 0, top + 53], GOLD),
    box("Cross", [3.6, 0.8, 0.8], [0, 0, top + 56.6], GOLD),
  ];
};

const front = (): Piece[] => {
  const y = TOWER.y - TOWER.side / 2;
  return [
    box("Front", [18, 14, 74], [0, TOWER.y + 1, FLOOR], STONE),
    ...moved(portal(15, 25), [0, y - 0.6, FLOOR]),
    ...[-1, 1].flatMap((side) => moved(portal(12, 20).slice(0, 6), [side * TOWER.x, y - 1.4, FLOOR])),
    // The gallery of kings, across the whole front
    box("Cornice", [54, 3, 1.4], [0, y - 0.4, FLOOR + 28], BONE),
    ...times(17, (i) => [
      arch("Gallery", [2.8, 2.2, 7.4], [-24 + i * 3, y - 1, FLOOR + 29.4], BONE, { wall: 0.5, open: "through" }),
      cylinder("King", [1, 1, 4], [-24 + i * 3, y - 0.9, FLOOR + 29.4], GOLD, { round: 0.7 }),
      sphere("King", [0.9, 0.9, 0.9], [-24 + i * 3, y - 0.9, FLOOR + 33.1], GOLD),
    ]),
    ...moved(rose(16.5), [0, TOWER.y - 6.2, FLOOR + 50]),
    ...times(6, (i) => arch("Open gallery", [3.2, 2, 11], [-7.5 + i * 3, TOWER.y - 5.6, FLOOR + 61], BONE, { wall: 0.6, open: "through" })),
    box("Cornice", [18, 3, 1.4], [0, TOWER.y - 5.6, FLOOR + 72], BONE),
    ...roof(7, 3, 11, [0, TOWER.y - 4.8, FLOOR + 73]).map((part) => ({ ...part, name: "Gable", color: BONE })),
    ...pinnacle(0, TOWER.y - 4.8, FLOOR + 82, 9, 2),
  ];
};

const choir = (): Piece[] => [
  cylinder("Apse", [NAVE * 2, NAVE * 2, WALL], [0, APSE, FLOOR], STONE),
  cone("Apse roof", [NAVE * 2 + 2, NAVE * 2 + 2, ROOF], [0, APSE, FLOOR + WALL], SLATE),
  cylinder("Ambulatory", [AISLE * 2, AISLE * 2, 24], [0, APSE, FLOOR], STONE),
  cylinder("Cornice", [AISLE * 2 + 1.6, AISLE * 2 + 1.6, 1.4], [0, APSE, FLOOR + 24], BONE),
  cone("Ambulatory roof", [AISLE * 2, AISLE * 2, 17], [0, APSE, FLOOR + 25.2], SLATE),
  ...moved(around(5, () => [
    cylinder("Chapel", [14, 14, 18], [AISLE + 1, 0, 0], STONE),
    cylinder("Cornice", [15, 15, 1.2], [AISLE + 1, 0, 18], BONE),
    cone("Chapel roof", [15, 15, 13], [AISLE + 1, 0, 19], SLATE),
    sphere("Finial", [1.6, 1.6, 1.6], [AISLE + 1, 0, 31], GOLD),
    ...[-48, 0, 48].flatMap((angle) => moved(turned(moved(window(3, 11), [0, -7, 0]), 90 + angle), [AISLE + 1, 0, 3])),
  ], 10, 160), [0, APSE, FLOOR]),
  ...moved(around(6, () => [
    box("Buttress", [4, 2.2, 36], [AISLE - 1, 0, 0], STONE),
    ...pinnacle(AISLE - 1, 0, 36, 12, 2.4),
    box("Flying buttress", [15, 1.5, 1.8], [NAVE + 5.6, 0, 43.6], BONE, { turn: [0, 33, 0] }),
  ], -6, 192), [0, APSE, FLOOR]),
  ...moved(around(5, () => moved(turned(window(3.4, 14), 90), [NAVE, 0, 39]), 10, 160), [0, APSE, FLOOR]),
];

const transept = (): Piece[] => {
  const half = 8;
  const reach = 39;
  const end = [
    ...moved(rose(11), [0, -reach, FLOOR + 40]),
    ...moved(portal(9, 16).slice(0, 6), [0, -reach - 1.4, FLOOR]),
    ...times(4, (i) => moved(window(1.8, 8), [-4.2 + i * 2.8, -reach, FLOOR + 21])).flat(),
    ...[-1, 1].flatMap((side) => [
      box("Corner pier", [3, 3, WALL + 2], [side * half, -reach, FLOOR], BONE),
      ...pinnacle(side * half, -reach, FLOOR + WALL + 2, 14),
    ]),
    ...pinnacle(0, -reach + 0.6, FLOOR + WALL + ROOF - 2, 8, 1.8),
  ];
  return moved([
    box("Transept", [reach * 2, half * 2, WALL], [0, 0, FLOOR], STONE),
    ...turned([...roof(half + 1, reach * 2 - 1, ROOF, [0, 0, FLOOR + WALL]), ...crest(reach * 2 - 8, [0, 0, FLOOR + WALL + ROOF - 0.4])], 90),
    ...turned(end, 90),
    ...turned(end, -90),
  ], [0, CROSSING, 0]);
};

/** The slender spire above the crossing. */
const lantern = (): Piece[] => moved([
  prism("Lantern base", [11, 11, 10], [0, 0, 0], BONE, { sides: 8 }),
  ...around(8, () => [
    cylinder("Lantern column", [1, 1, 9], [4.2, 0, 10], BONE),
    ...pinnacle(5, 0, 10, 8, 1.2),
  ]),
  prism("Lantern floor", [10, 10, 1.2], [0, 0, 19], GOLD, { sides: 8 }),
  pyramid("Lantern spire", [8.6, 8.6, 50], [0, 0, 20], SLATE, { sides: 8 }),
  ...times(4, (level) => prism("Spire band", [7.2 - level * 1.6, 7.2 - level * 1.6, 0.7], [0, 0, 27.6 + level * 9.2], GOLD, { sides: 8 })),
  sphere("Finial", [2, 2, 2], [0, 0, 68.4], GOLD),
  box("Cross", [0.7, 0.7, 7], [0, 0, 70], GOLD),
  box("Cross", [3.2, 0.7, 0.7], [0, 0, 73.6], GOLD),
], [0, CROSSING, FLOOR + WALL + 8]);

export function cathedral(): Piece[] {
  const bays = [-39, -29, -19, -9, 1].map((y) => y + 0.5);
  const choirBays = [27.5, 36.5];
  const length = APSE - (TOWER.y + 9);
  const middle = (APSE + TOWER.y + 9) / 2;
  return [
    ...plinth(124, 178),
    box("Steps", [96, 150, 1], [0, 2, PLINTH], STONE),
    box("Steps", [92, 146, 1], [0, 2, PLINTH + 1], BONE),
    ...group(0, [
      box("Nave", [NAVE * 2, length, WALL], [0, middle, FLOOR], STONE),
      box("Aisles", [AISLE * 2, length, AISLE_WALL], [0, middle, FLOOR], STONE),
      ...roof(NAVE + 1, length, ROOF, [0, middle, FLOOR + WALL]),
      ...crest(length - 6, [0, middle - 2, FLOOR + WALL + ROOF - 0.4]),
      ...bothSides([wedge("Aisle roof", [AISLE - NAVE, length, 8], [(AISLE + NAVE) / 2, middle, FLOOR + AISLE_WALL], SLATE)], middle),
      ...bothSides(bays.flatMap(bay), -19),
      ...bothSides(choirBays.flatMap(bay), 32),
      ...bothSides([-34, -24, -14, -4].flatMap(buttress), -19),
      ...bothSides(buttress(32), 32),
      ...transept(),
      ...lantern(),
      ...choir(),
    ]),
    ...[-1, 1].flatMap((side) => group(side < 0 ? 1 : 2, moved(tower(), [side * TOWER.x, TOWER.y, FLOOR]))),
    ...group(3, front()),
    // The square in front
    ...times(9, (i) => times(3, (j) => box("Paving", [9, 4.6, 0.8], [-40 + i * 10, -83 + j * 5.4, PLINTH - 0.2], (i + j) % 2 ? STONE : LILAC))).flat(),
    ...[-44, 44].flatMap((x) => [-80, -52, 40, 62].map((y) => [
      cylinder("Lamp post", [0.9, 0.9, 11], [x, y, PLINTH], "#241c55"),
      sphere("Lamp", [2.6, 2.6, 2.6], [x, y, PLINTH + 10.4], GOLD),
    ])).flat(),
    ...[-54, 54].flatMap((x) => [-62, -40, -18, 4, 48, 70].map((y, i) => tree(x, y, PLINTH, 15 + (i % 3) * 3))).flat(),
    ...[[-12, -78], [-9, -77], [6, -80], [20, -76], [23, -78], [-28, -79], [34, -81], [0, -74]].flatMap(([x, y], i) =>
      person(x, y, PLINTH + 0.6, [CORAL, VIOLET, GOLD, SLATE][i % 4])),
  ];
}
