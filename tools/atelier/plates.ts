/**
 * =============================================================================
 * Workshop Plates: what they say
 * =============================================================================
 *
 * One plate per structure of the gallery. Everything that can be measured
 * (sizes, number of parts, triangles, weight) is computed from the structure
 * itself and never written here.
 */

import type { DemoId } from "@/lib/demos";

export interface Plate {
  id: DemoId;
  title: string;
  /** What it is, in a few words */
  line: string;
  /** From where it is seen, in radians: tilt, then turn */
  angle: [number, number];
  /** Two colors of the light behind it */
  glow: [string, string];
}

export const PLATES: Plate[] = [
  { id: "cathedral", title: "The cathedral", line: "Two towers, three rose windows, flying buttresses and a crown of chapels", angle: [0.42, -0.72], glow: ["#6f63ff", "#2a1f78"] },
  { id: "locomotive", title: "The locomotive", line: "Spoked wheels, side rods, rivets and a tender full of coal", angle: [0.4, -0.5], glow: ["#ff8a66", "#5b2a78"] },
  { id: "clock", title: "The skeleton clock", line: "Gears that mesh, an anchor, a pendulum and a bell", angle: [0.2, -0.45], glow: ["#33b3a6", "#1b2f6b"] },
  { id: "city", title: "The floating city", line: "An island in the sky, its towers, its gardens and its hanging train", angle: [0.42, -0.5], glow: ["#a99bff", "#3b2c9e"] },
  { id: "launch-pad", title: "The launch pad", line: "A rocket on its table, its gantry and its tanks", angle: [0.4, -0.62], glow: ["#4b7bff", "#1c2a6b"] },
  { id: "moon-station", title: "The moon station", line: "A habitat, a laboratory and two solar wings", angle: [0.62, -0.55], glow: ["#b08bd0", "#3a2b66"] },
];

/** The parts pointed at on the exploded plate, by their name in the scene */
export const CALLOUTS = [
  "Chimney top", "Steam dome", "Boiler", "Smokebox", "Headlamp", "Cab roof", "Coal", "Tender", "Main rod", "Steam cylinder", "Wheel rim", "Sleeper", "Air pump", "Bogie",
];
