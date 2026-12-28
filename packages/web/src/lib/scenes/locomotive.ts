/**
 * =============================================================================
 * Steam Locomotive
 * =============================================================================
 *
 * A steam locomotive and its tender on a piece of track: spoked wheels, rods,
 * pipes, rivets, and a cab one can look into. It runs to the left.
 */

import {
  around, BONE, box, chance, cone, CORAL, cylinder, dome, GOLD, group, INK, LILAC, moved, NIGHT, person, PLINTH, plinth, prism,
  radians, screw, SLATE, sphere, STEEL, STONE, times, torus, tree, VIOLET, wedge, type Piece, type Point,
} from "./kit";

/** Lying along X, or across the track */
const ALONG: Point = [0, 90, 0];
const ACROSS: Point = [90, 0, 0];

const RAIL = PLINTH + 7.4;
const GAUGE = 9;
const AXIS = RAIL + 24;
const COAL = "#2a2740";

const track = (length: number): Piece[] => {
  const sleepers = Math.floor(length / 5);
  return [
    box("Ballast", [length, 34, 3], [0, 0, PLINTH], STONE, { round: 0.6 }),
    ...times(sleepers, (i) => {
      const x = (i - (sleepers - 1) / 2) * 5;
      return [
        box("Sleeper", [2.6, 28, 2], [x, 0, PLINTH + 2.4], "#7a4a3a"),
        ...[-1, 1].flatMap((side) => [-1.7, 1.7].map((off) => cylinder("Bolt", [1, 1, 0.9], [x, side * GAUGE + off, PLINTH + 4.2], STEEL))),
      ];
    }),
    ...[-1, 1].flatMap((side) => [
      box("Rail", [length - 2, 2.6, 0.7], [0, side * GAUGE, PLINTH + 4.3], STEEL),
      box("Rail", [length - 2, 0.7, 2], [0, side * GAUGE, PLINTH + 4.8], STEEL),
      box("Rail", [length - 2, 1.4, 0.9], [0, side * GAUGE, PLINTH + 6.5], BONE),
    ]),
  ];
};

/** A wheel standing on the rail. `side` is 1 for the far one and -1 for the near one. */
const wheel = (x: number, side: number, size: number, spokes: number, start = 0): Piece[] => {
  const y = side * GAUGE;
  const z = RAIL + size / 2;
  const reach = size / 2 - 1.6;
  return [
    torus("Wheel rim", [size, size, 3], [x, y, z], CORAL, { turn: ACROSS }),
    cylinder("Tire", [size + 0.1, size + 0.1, 1.5], [x, y, z], STEEL, { turn: ACROSS, wall: 0.9, open: "through" }),
    cylinder("Flange", [size + 1.6, size + 1.6, 0.6], [x, y - side * 0.9, z], STEEL, { turn: ACROSS, wall: 1.8, open: "through" }),
    cylinder("Hub", [size * 0.2, size * 0.2, 3.4], [x, y, z], GOLD, { turn: ACROSS }),
    ...times(spokes, (i) => {
      const angle = start + (i / spokes) * 360;
      return box("Spoke", [size * 0.045 + 0.2, 1.1, reach], [
        x + Math.sin(radians(angle)) * (reach / 2 + 0.4), y, z + Math.cos(radians(angle)) * (reach / 2 + 0.4),
      ], CORAL, { turn: [0, angle || 360, 0] });
    }),
  ];
};

const AXLES = [-17, 9, 35];
const DRIVER = 25;
/** Where the rods hold the wheels, below and behind the axles */
const CRANK = { x: 3.4, z: -4.6 };

const running = (side: number): Piece[] => {
  const y = side * (GAUGE + 3);
  const z = RAIL + DRIVER / 2 + CRANK.z;
  const from = AXLES[0] + CRANK.x;
  const to = AXLES[2] + CRANK.x;
  const cylinderX = -42;
  const main: [number, number] = [AXLES[1] + CRANK.x, cylinderX + 13];
  const rise = 3.2;
  const length = Math.hypot(main[0] - main[1], rise);
  return [
    ...AXLES.flatMap((x) => [
      cylinder("Crank pin", [2.4, 2.4, 5], [x + CRANK.x, side * (GAUGE + 2.6), z], GOLD, { turn: ACROSS }),
      torus("Rod eye", [4.6, 4.6, 1.4], [x + CRANK.x, y, z], STEEL, { turn: ACROSS }),
    ]),
    box("Coupling rod", [to - from, 0.9, 1.6], [(from + to) / 2, y, z - 0.8], STEEL),
    box("Rod groove", [(to - from) * 0.42, 1.2, 0.5], [from + (to - from) * 0.25, y, z - 0.25], CORAL),
    box("Rod groove", [(to - from) * 0.42, 1.2, 0.5], [from + (to - from) * 0.75, y, z - 0.25], CORAL),
    box("Main rod", [length, 0.9, 1.9], [(main[0] + main[1]) / 2, y + side * 1.4, z + rise / 2], BONE, { turn: [0, (Math.atan2(rise, main[0] - main[1]) * 180) / Math.PI, 0] }),
    box("Crosshead", [4, 2.4, 4.6], [main[1], y + side * 0.9, z + rise - 2.3], GOLD),
    ...[-2.7, 2.7].map((off) => box("Slide bar", [15, 1.4, 0.7], [main[1] - 1, y + side * 0.9, z + rise + off - 0.35], STEEL)),
    cylinder("Piston rod", [1.2, 1.2, 14], [cylinderX + 7, y + side * 0.9, z + rise], BONE, { turn: ALONG }),
    // Cylinder and valve chest
    cylinder("Steam cylinder", [9, 9, 13], [cylinderX, y + side * 0.6, z + rise], VIOLET, { turn: ALONG, round: 0.15 }),
    ...[-6.4, 6.4].map((off) => cylinder("Cylinder cover", [10, 10, 1.2], [cylinderX + off, y + side * 0.6, z + rise], GOLD, { turn: ALONG })),
    ...around(8, () => [sphere("Rivet", [0.8, 0.8, 0.8], [4.1, 0, 0], STEEL)]).map((part): Piece =>
      ({ ...part, turn: undefined, at: [cylinderX - 7.1, y + side * 0.6 + part.at[0], z + rise + part.at[1]] })),
    cylinder("Valve chest", [5.4, 5.4, 12], [cylinderX, y - side * 0.4, z + rise + 6.6], SLATE, { turn: ALONG }),
    cylinder("Valve rod", [0.8, 0.8, 22], [cylinderX + 16, y, z + rise + 6.6], STEEL, { turn: ALONG }),
    box("Link", [1.2, 1, 9], [cylinderX + 27, y + side * 0.6, z + rise + 4.4], GOLD, { turn: [0, 14, 0] }),
    box("Brake hanger", [1, 1.4, 8], [22.4, side * GAUGE, RAIL + 9], STEEL, { turn: [0, -8, 0] }),
    box("Brake shoe", [1.6, 2, 6], [22, side * GAUGE, RAIL + 6.6], NIGHT, { turn: [0, -8, 0] }),
  ];
};

const boiler = (): Piece[] => {
  const middle = -4;
  const band = (x: number) => cylinder("Boiler band", [22.8, 22.8, 0.9], [x, 0, AXIS], GOLD, { turn: ALONG });
  return [
    cylinder("Boiler", [22, 22, 62], [middle, 0, AXIS], VIOLET, { turn: ALONG }),
    ...[-30, -17, -4, 9, 22].map(band),
    box("Firebox", [18, 21, 21], [34, 0, AXIS - 10], SLATE, { round: 0.25 }),
    ...times(4, (i) => times(5, (j) => [-1, 1].map((side) => sphere("Rivet", [0.9, 0.9, 0.9], [27.6 + i * 4, side * 10.4, AXIS - 7 + j * 3.2], GOLD))).flat()),
    cylinder("Smokebox", [23.4, 23.4, 14], [-41, 0, AXIS], INK, { turn: ALONG }),
    cylinder("Smokebox ring", [24.6, 24.6, 1.6], [-47.6, 0, AXIS], GOLD, { turn: ALONG }),
    ...times(20, (i) => sphere("Rivet", [1, 1, 1], [-48.4, 11.3 * Math.cos((i / 20) * Math.PI * 2), AXIS - 0.5 + 11.3 * Math.sin((i / 20) * Math.PI * 2)], BONE)),
    dome("Smokebox door", [19, 19, 3.4], [-49.6, 0, AXIS], SLATE, { turn: [0, -90, 0] }),
    torus("Door ring", [19.6, 19.6, 1], [-48.4, 0, AXIS], STEEL, { turn: ALONG }),
    box("Door handle", [0.9, 9, 0.9], [-51.6, 0, AXIS], STEEL, { turn: [40, 0, 0] }),
    box("Door handle", [0.9, 6, 0.9], [-52, 0, AXIS], GOLD, { turn: [-20, 0, 0] }),
    ...[-4, 4].map((z) => box("Hinge", [1.2, 8, 1.2], [-49.8, 6.4, AXIS + z - 0.6], STEEL)),
    // Chimney
    cylinder("Chimney", [6.6, 6.6, 12], [-41, 0, AXIS + 10.4], INK),
    cylinder("Chimney foot", [9.4, 9.4, 2], [-41, 0, AXIS + 10.4], INK, { round: 0.6 }),
    cone("Chimney top", [15, 15, 11], [-41, 0, AXIS + 24.6], GOLD, { turn: [180, 0, 0] }),
    torus("Chimney lip", [15.6, 15.6, 2], [-41, 0, AXIS + 29.2], GOLD),
    // On the back of the boiler
    ...[[-22, GOLD, 9], [2, BONE, 8]].flatMap(([x, color, size]) => [
      cylinder("Dome foot", [Number(size) + 2.4, Number(size) + 2.4, 2], [Number(x), 0, AXIS + 9.8], SLATE, { round: 0.6 }),
      cylinder("Steam dome", [Number(size), Number(size), 7], [Number(x), 0, AXIS + 11], String(color)),
      dome("Steam dome", [Number(size), Number(size), 4.4], [Number(x), 0, AXIS + 18], String(color)),
    ]),
    ...[-1.6, 1.6].flatMap((y) => [
      cylinder("Safety valve", [1.8, 1.8, 5], [16, y, AXIS + 10], GOLD),
      sphere("Safety valve", [2, 2, 2], [16, y, AXIS + 14.4], CORAL),
    ]),
    cylinder("Whistle", [1.4, 1.4, 6.4], [22, 0, AXIS + 10], GOLD),
    dome("Whistle", [2.4, 2.4, 2], [22, 0, AXIS + 16.2], GOLD),
    // Bell on its frame
    ...[-3.4, 3.4].map((y) => box("Bell frame", [1, 0.9, 7.4], [-10, y, AXIS + 9], STEEL)),
    box("Bell frame", [1, 7.7, 0.9], [-10, 0, AXIS + 16], STEEL),
    dome("Bell", [5, 5, 4.4], [-10, 0, AXIS + 11.4], GOLD, { wall: 0.7, open: "through" }),
    sphere("Bell clapper", [1.2, 1.2, 1.2], [-10, 0, AXIS + 10.8], INK),
    // Lamp
    box("Lamp shelf", [6, 6, 0.8], [-51, 0, AXIS + 10.8], STEEL),
    cylinder("Headlamp", [6.4, 6.4, 5], [-51.4, 0, AXIS + 15], INK, { turn: ALONG }),
    torus("Lamp ring", [7, 7, 1.2], [-54, 0, AXIS + 15], GOLD, { turn: ALONG }),
    dome("Lamp glass", [5.4, 5.4, 1.4], [-54.6, 0, AXIS + 15], "#fff3b0", { turn: [0, -90, 0] }),
    cone("Lamp chimney", [2.4, 2.4, 2.4], [-51.4, 0, AXIS + 18], INK),
    // Handrails and pipes on both sides
    ...[-1, 1].flatMap((side) => [
      cylinder("Handrail", [0.8, 0.8, 74], [-11, side * 11.6, AXIS + 5.4], BONE, { turn: ALONG }),
      ...times(8, (i) => sphere("Handrail post", [1.5, 1.5, 1.5], [-46 + i * 10, side * 11.2, AXIS + 4.6], GOLD)),
      cylinder("Pipe", [1.4, 1.4, 50], [-6, side * 11.6, AXIS - 3], "#d1693c", { turn: ALONG }),
      ...times(4, (i) => cylinder("Pipe joint", [2.2, 2.2, 1.6], [-26 + i * 13, side * 11.6, AXIS - 3], GOLD, { turn: ALONG })),
      cylinder("Steam pipe", [3.4, 3.4, 14], [-41, side * 11, AXIS - 7.4], SLATE, { turn: [side * 14, 0, 0] }),
      box("Running board", [84, 5.4, 1], [-10, side * 12.6, AXIS - 8.6], INK),
      box("Board edge", [84, 0.7, 1.8], [-10, side * 15.3, AXIS - 9.2], CORAL),
      ...times(9, (i) => wedge("Bracket", [1, 4, 3.4], [-46 + i * 9, side * 12.4, AXIS - 12], STEEL)),
    ]),
    // Air pump on the near side
    cylinder("Air pump", [5, 5, 11], [-14, -13.6, AXIS - 7.6], STEEL),
    ...times(5, (i) => cylinder("Cooling fin", [6, 6, 0.6], [-14, -13.6, AXIS - 6 + i * 1.6], BONE)),
    dome("Air pump", [5, 5, 2], [-14, -13.6, AXIS + 3.4], GOLD),
  ];
};

const cab = (): Piece[] => {
  const x = 52;
  const floor = AXIS - 9;
  return [
    box("Cab floor", [22, 30, 1.4], [x, 0, floor - 1.4], INK),
    // Two sides, each with two windows
    ...[-1, 1].flatMap((side) => [
      box("Cab side", [20, 1.4, 11], [x, side * 14, floor], VIOLET),
      box("Cab side", [20, 1.4, 3], [x, side * 14, floor + 20], VIOLET),
      ...[-9.2, 0, 9.2].map((off) => box("Cab post", [1.8, 1.4, 9.4], [x + off, side * 14, floor + 10.8], VIOLET)),
      ...[-4.6, 4.6].map((off) => box("Window frame", [8, 2, 9.6], [x + off, side * 14, floor + 10.6], GOLD, { wall: 0.7, open: "through", turn: [90, 0, 0] })).map((part): Piece =>
        ({ ...part, size: [8, 10, 2], at: [part.at[0], part.at[1], floor + 15.6] })),
      box("Cab stripe", [20.4, 1.8, 0.8], [x, side * 14, floor + 8.6], GOLD),
      box("Number plate", [9, 2, 4.4], [x, side * 14, floor + 2.6], GOLD),
      ...times(3, (i) => box("Number", [1.2, 2.6, 2.8], [x - 2.6 + i * 2.6, side * 14, floor + 3.4], INK)),
      ...times(7, (i) => sphere("Rivet", [0.7, 0.7, 0.7], [x - 9 + i * 3, side * 14.8, floor + 0.8], GOLD)),
      cylinder("Handrail", [0.8, 0.8, 15], [x + 10.8, side * 14, floor], BONE),
      ...times(3, (i) => box("Step", [6, 3, 0.7], [x + 8, side * 13, floor - 5 - i * 3.6], STEEL)),
      ...[-2.6, 2.6].map((off) => box("Step", [0.6, 0.9, 12], [x + 8 + off, side * 13, floor - 13], STEEL)),
    ]),
    box("Cab front", [1.4, 28, 23], [x - 9.6, 0, floor], VIOLET),
    // Curved roof
    cylinder("Cab roof", [33, 10, 27], [x + 1, 0, floor + 22], CORAL, { turn: [90, 0, 90] }),
    ...[-12.6, 14.6].map((off) => cylinder("Roof edge", [34, 11, 1], [x + off, 0, floor + 22], GOLD, { turn: [90, 0, 90] })),
    box("Roof hatch", [8, 9, 1.6], [x, 0, floor + 26.4], INK),
    // Inside
    cylinder("Fire door", [8, 8, 1], [x - 8.4, 0, floor + 7], INK, { turn: ALONG }),
    cylinder("Fire", [5, 5, 1.4], [x - 8.3, 0, floor + 7], "#ff9a3d", { turn: ALONG }),
    ...[-6, 0, 6].flatMap((y) => [
      cylinder("Gauge", [4, 4, 1], [x - 8.4, y, floor + 16], GOLD, { turn: ALONG }),
      cylinder("Gauge", [3, 3, 1.3], [x - 8.3, y, floor + 16], BONE, { turn: ALONG }),
    ]),
    box("Regulator", [0.8, 9, 0.8], [x - 7.4, 2, floor + 12], CORAL, { turn: [25, 0, 0] }),
    ...person(x + 2, -6, floor, GOLD).map((part): Piece => ({ ...part, name: "Driver", size: part.size.map((v) => v * 4) as Point, at: [part.at[0], part.at[1], part.kind === "cone" ? floor + 5.2 : floor + 10.4] })),
  ];
};

const frontEnd = (): Piece[] => [
  box("Buffer beam", [2.4, 32, 5], [-53, 0, RAIL + 8.4], CORAL),
  ...[-10, 10].flatMap((y) => [
    cylinder("Buffer", [3, 3, 5], [-56, y, RAIL + 11], STEEL, { turn: ALONG }),
    cylinder("Buffer", [6, 6, 1.2], [-58.8, y, RAIL + 11], BONE, { turn: ALONG }),
  ]),
  torus("Coupling", [4.4, 4.4, 1.2], [-55.6, 0, RAIL + 9.4], STEEL, { turn: ACROSS }),
  // The bars that push things off the track
  ...times(11, (i) => {
    const y = (i - 5) * 2.7;
    const back = Math.abs(i - 5) * 1.5;
    return box("Cowcatcher", [12.6 - back * 0.7, 1.1, 1.1], [-59.6 + back * 0.7, y, RAIL + 4.6], i % 2 ? CORAL : BONE, { turn: [0, -38, 0] });
  }),
  box("Cowcatcher", [1.6, 27, 1.6], [-55, 0, RAIL + 7.2], STEEL),
  ...[-1, 1].map((side) => box("Cowcatcher", [17.6, 1.6, 1.4], [-60, side * 7.4, RAIL + 0.6], STEEL, { turn: [0, 0, side * 60] })),
];

const tender = (): Piece[] => {
  const x = 92;
  const floor = AXIS - 11;
  const random = chance(11);
  return [
    box("Tender frame", [46, 26, 3], [x, 0, floor - 3], INK),
    box("Tender", [44, 30, 17], [x, 0, floor], VIOLET, { round: 0.12 }),
    box("Tender edge", [45, 31, 1.4], [x, 0, floor + 16.4], GOLD),
    ...[3, 13].map((z) => box("Tender stripe", [44.6, 30.6, 0.7], [x, 0, floor + z], GOLD)),
    ...[-1, 1].flatMap((side) => [
      ...times(14, (i) => sphere("Rivet", [0.8, 0.8, 0.8], [x - 19.5 + i * 3, side * 15, floor + 1], GOLD)),
      ...times(14, (i) => sphere("Rivet", [0.8, 0.8, 0.8], [x - 19.5 + i * 3, side * 15, floor + 15], GOLD)),
      // The emblem: the three axes
      cylinder("Emblem", [8.4, 8.4, 1], [x, side * 15.1, floor + 8.6], INK, { turn: ACROSS }),
      ...[[0, CORAL], [120, GOLD], [240, LILAC]].map(([angle, color]) => box("Emblem", [1, 1.6, 3.6], [
        x + Math.sin(radians(Number(angle))) * 1.9, side * 15.1, floor + 8.6 + Math.cos(radians(Number(angle))) * 1.9,
      ], String(color), { turn: [0, Number(angle) || 360, 0] })),
    ]),
    box("Coal", [38, 25, 4], [x, 0, floor + 16], COAL, { round: 0.5 }),
    ...times(70, () => {
      const [px, py] = [random(-17, 17), random(-10.5, 10.5)];
      const size = random(3, 5.4);
      const pile = 5 * (1 - (px / 20) ** 2) * (1 - (py / 13) ** 2);
      return prism("Coal", [size, size, size * 0.8], [x + px, py, floor + 18.4 + pile], random() > 0.5 ? COAL : NIGHT, { sides: 5, turn: [random(10, 80), random(10, 80), random(0, 90)] });
    }),
    ...[-3, 3].map((y) => box("Ladder", [0.7, 0.7, 20], [x + 23, y, floor - 2], STEEL)),
    ...times(6, (i) => box("Ladder", [0.7, 6, 0.7], [x + 23, 0, floor + i * 3], STEEL)),
    box("Buffer beam", [2, 30, 4.4], [x + 23.4, 0, floor - 4], CORAL),
    ...[-14, 14].flatMap((bogie) => [
      ...[-4.8, 4.8].flatMap((off) => [
        ...wheel(x + bogie + off, -1, 9, 6),
        ...wheel(x + bogie + off, 1, 9, 6),
        cylinder("Axle", [1.6, 1.6, 22], [x + bogie + off, 0, RAIL + 4.5], STEEL, { turn: ACROSS }),
      ]),
      ...[-1, 1].flatMap((side) => [
        box("Bogie", [15, 1.6, 2.4], [x + bogie, side * 12, RAIL + 4.6], INK),
        ...[-4.8, 4.8].map((off) => cylinder("Axle box", [3.2, 3.2, 1.6], [x + bogie + off, side * 13, RAIL + 4.5], GOLD, { turn: ACROSS })),
        ...times(3, (i) => screw("Spring", [2.4, 2.4, 4.4], [x + bogie - 2 + i * 2, side * 12, RAIL + 6.4], BONE, { sides: 4 })),
      ]),
    ]),
  ];
};

/** Puffs that grow as the wind takes them, each one made of a few balls. */
const smoke = (): Piece[] => {
  const random = chance(5);
  return times(7, (i) => {
    const size = 5 + i * 1.7;
    const [x, z] = [-40 + i * 9 + i * i * 0.75, AXIS + 32 + i * 4.4 - i * i * 0.2];
    return [
      sphere("Steam", [size, size, size * 0.9], [x, 0, z], BONE),
      ...times(6, (k) => {
        const angle = radians(k * 60 + random(-20, 20));
        const ball = size * random(0.5, 0.78);
        return sphere("Steam", [ball, ball, ball], [
          x + Math.cos(angle) * size * 0.46, Math.sin(angle) * size * 0.42, z + size * random(0, 0.42),
        ], k % 3 === 1 ? LILAC : BONE);
      }),
    ];
  });
};

const signal = (x: number, y: number): Piece[] => [
  box("Signal foot", [5, 5, 2], [x, y, PLINTH], STONE),
  cylinder("Signal post", [1.8, 1.8, 52], [x, y, PLINTH + 2], BONE),
  box("Signal arm", [14, 0.8, 3], [x - 6, y - 1.4, PLINTH + 47], CORAL),
  box("Signal arm", [2, 1.2, 3.2], [x - 10, y - 1.4, PLINTH + 46.9], BONE),
  ...[["Signal light", CORAL, 41], ["Signal light", "#3fd0a6", 37]].map(([name, color, z]) => sphere(String(name), [2.6, 2.6, 2.6], [x, y - 1.6, PLINTH + Number(z)], String(color))),
  sphere("Finial", [2.6, 2.6, 2.6], [x, y, PLINTH + 53.4], GOLD),
  ...times(12, (i) => box("Ladder", [2.8, 0.5, 0.5], [x + 1.8, y, PLINTH + 5 + i * 3.2], STEEL)),
];

export function locomotive(): Piece[] {
  const shift: Point = [-26, 0, 0];
  return [
    ...plinth(206, 78),
    ...track(198),
    ...group(0, moved([
      ...AXLES.flatMap((x, i) => [
        ...wheel(x, -1, DRIVER, 14, i * 9),
        ...wheel(x, 1, DRIVER, 14, i * 9),
        cylinder("Axle", [3, 3, 20], [x, 0, RAIL + DRIVER / 2], STEEL, { turn: ACROSS }),
        // Balance weight, across from the crank
        ...[-1, 1].map((side) => cylinder("Balance weight", [8, 8, 2.2], [x - 5, side * GAUGE, RAIL + DRIVER / 2 + 5.6], CORAL, { turn: ACROSS })),
      ]),
      ...[-50, -36].flatMap((x) => [
        ...wheel(x, -1, 11, 8),
        ...wheel(x, 1, 11, 8),
        cylinder("Axle", [2, 2, 20], [x, 0, RAIL + 5.5], STEEL, { turn: ACROSS }),
      ]),
      box("Frame", [112, 13, 6], [4, 0, RAIL + 9.4], INK),
      ...running(-1),
      ...running(1),
      ...boiler(),
      ...cab(),
      ...frontEnd(),
    ], shift)),
    ...group(1, moved(tender(), shift)),
    ...group(2, moved(smoke(), shift)),
    ...group(3, signal(-78, 28)),
    ...[[-92, 30, 18], [-60, 31, 15], [-20, 32, 20], [12, 31, 16], [44, 32, 22], [70, 30, 17], [93, 31, 14], [-94, -31, 11], [92, -31, 12]]
      .flatMap(([x, y, height]) => tree(x, y, PLINTH, height)),
    ...[[-40, -32], [-36, -33], [6, -32], [52, -33], [56, -31.6]].flatMap(([x, y], i) => person(x, y, PLINTH, [CORAL, GOLD, VIOLET, SLATE][i % 4]).map((part): Piece =>
      ({ ...part, size: part.size.map((v) => v * 2) as Point, at: [part.at[0], part.at[1], part.kind === "cone" ? PLINTH + 2.6 : PLINTH + 5.2] }))),
  ];
}

