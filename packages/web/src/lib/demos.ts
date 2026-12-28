/**
 * =============================================================================
 * Demo Scenes
 * =============================================================================
 *
 * The structures of the gallery, and how each one is shown.
 */

import type { SolidKind, SolidShape } from "utraxis3d/types";
import { cathedral } from "@/lib/scenes/cathedral";
import { city } from "@/lib/scenes/city";
import { clock } from "@/lib/scenes/clock";
import { locomotive } from "@/lib/scenes/locomotive";

export type DemoId = "cathedral" | "locomotive" | "clock" | "city" | "launch-pad" | "moon-station";

const navy = "#273654";
const ice = "#e4eeff";
const blue = "#3d80ff";
const orange = "#ff7348";
const gold = "#ffc263";

type DemoPart = Omit<SolidShape, "id">;
type Point = SolidShape["at"];

function part(kind: SolidKind, name: string, size: Point, at: Point, color: string, extra: Partial<DemoPart> = {}): DemoPart {
  return { kind, name, size, at, color, ...extra };
}

const box = (name: string, size: Point, at: Point, color: string, extra?: Partial<DemoPart>) =>
  part("box", name, size, at, color, extra);
const cylinder = (name: string, size: Point, at: Point, color: string, extra?: Partial<DemoPart>) =>
  part("cylinder", name, size, at, color, extra);

function launchPad(): DemoPart[] {
  return [
    box("Foundation", [168, 128, 8], [0, 0, 4], navy, { round: 0.65 }),
    cylinder("Launch deck", [62, 62, 7], [-14, 3, 11], blue),
    cylinder("Engine bell", [21, 21, 16], [-14, 3, 22], navy, { assembly: 0 }),
    cylinder("Core stage", [32, 32, 62], [-14, 3, 59], ice, { assembly: 0 }),
    cylinder("Mission band", [33, 33, 9], [-14, 3, 79], orange, { assembly: 0 }),
    part("cone", "Nose cone", [32, 32, 29], [-14, 3, 104], ice, { assembly: 0 }),
    ...([-17, 17] as const).map((x) => cylinder("Booster", [13, 13, 42], [x - 14, 3, 39], orange, { assembly: 0, round: 0.45 })),
    ...([0, 90, 180, 270] as const).map((angle) => {
      const a = angle * Math.PI / 180;
      return part("wedge", "Fin", [20, 4, 24], [-14 + 21 * Math.cos(a), 3 + 21 * Math.sin(a), 30],
        blue, { turn: [0, 0, angle], assembly: 0 });
    }),
    ...([[-6, -8], [6, -8], [-6, 8], [6, 8]] as const).map(([x, y]) =>
      box("Gantry leg", [4, 4, 88], [48 + x, 17 + y, 52], navy, { assembly: 1 })),
    ...([18, 40, 62, 84, 98] as const).map((z) =>
      box("Gantry platform", [22, 24, 3], [48, 17, z], gold, { assembly: 1 })),
    box("Service arm", [40, 7, 4], [26, 16, 79], gold, { assembly: 1 }),
    ...([-38, -15] as const).map((y) =>
      cylinder("Fuel tank", [17, 17, 24], [55, y, 20], ice, { round: 0.7 })),
  ];
}

function moonStation(): DemoPart[] {
  const solarWings = [-1, 1].flatMap((side, wing) => {
    const x = side * 65;
    const assembly = 10 + wing;
    return [
      box("Solar boom", [55, 4, 4], [side * 48, 0, 29], gold, { assembly }),
      box("Solar wing frame", [47, 51, 3], [x, 0, 31], navy, { assembly, round: 0.55 }),
      ...[-16, 0, 16].flatMap((y) => [-15, 0, 15].map((offset) =>
        box("Solar cell", [13.8, 14.6, 2], [x + offset, y, 33], blue, { assembly, round: 0.75 }))),
    ];
  });
  return [
    part("prism", "Terrain tile", [182, 125, 11], [0, 0, 5.5], "#54486a", { sides: 8 }),
    cylinder("Habitat module", [35, 35, 54], [0, 0, 30], ice, { round: 0.42, turn: [0, 90, 0], assembly: 0 }),
    ...([-21, 21] as const).map((x) =>
      cylinder("Habitat collar", [37, 37, 5], [x, 0, 30], orange, { turn: [0, 90, 0], assembly: 0 })),
    box("Habitat plinth", [45, 24, 9], [0, 0, 14], navy, { assembly: 0 }),
    ...([-14, 0, 14] as const).map((x) =>
      cylinder("Porthole", [8, 8, 2], [x, -17, 33], navy, { turn: [90, 0, 0], assembly: 0 })),
    cylinder("Airlock", [15, 15, 15], [0, -20, 23], ice, { turn: [90, 0, 0], assembly: 0 }),
    box("Airlock steps", [15, 19, 5], [0, -29, 13.5], gold),
    cylinder("Antenna mast", [4, 4, 32], [0, 5, 55], gold, { assembly: 0 }),
    part("cone", "High-gain antenna", [26, 26, 9], [0, 5, 72], ice, { turn: [28, 0, 0], assembly: 0 }),
    box("Laboratory", [38, 23, 19], [31, 37, 20.5], ice, { round: 0.42 }),
    box("Laboratory stripe", [37, 24, 4], [31, 37, 23], orange),
    ...solarWings,
  ];
}

interface DemoScene {
  parts: () => DemoPart[];
  /** The two colors behind it */
  background: [string, string];
  /** Distance of the camera */
  zoom?: number;
}

export const DEMOS: Record<DemoId, DemoScene> = {
  cathedral: { parts: cathedral, background: ["#5a4fd0", "#120e2e"], zoom: 7 },
  locomotive: { parts: locomotive, background: ["#ff9d7a", "#3a1a5e"], zoom: 5.6 },
  clock: { parts: clock, background: ["#2f9c95", "#0d1b3d"], zoom: 6.8 },
  city: { parts: city, background: ["#c3b8ff", "#4b3bb0"], zoom: 7 },
  "launch-pad": { parts: launchPad, background: ["#294475", "#10142a"] },
  "moon-station": { parts: moonStation, background: ["#634d76", "#10142a"] },
};

/** The parts of a structure, named in the language of the editor. */
export function demoSolids(id: DemoId, t: (text: string) => string): SolidShape[] {
  return DEMOS[id].parts().map((solid, index) => ({ ...solid, ...(solid.name ? { name: t(solid.name) } : {}), id: index }));
}
