/**
 * =============================================================================
 * Ready Models
 * =============================================================================
 *
 * Complete projects to start from: each one is a real object that can be
 * changed like any other work, and printed as it is. No React, so that it can
 * be tested on its own.
 */

import { defaultPlate, type ResolvedPlate } from "utraxis3d/plate";
import { defaultSolid } from "utraxis3d/solids";
import type { Translate } from "@/lib/i18n";
import { LOGO_PIXELS } from "@/lib/logo-pixels";
import { defaultProject, type Project } from "@/lib/project";
import { DEMOS, demoSolids, type DemoId } from "@/lib/demos";

export type TemplateId = "keyring" | "nameplate" | "medal" | "cup" | "stencil" | DemoId;

export const TEMPLATES: { id: TemplateId; label: string; hint: string }[] = [
  { id: "cathedral", label: "Cathedral", hint: "Two towers, rose windows, flying buttresses and a ring of chapels." },
  { id: "locomotive", label: "Steam locomotive", hint: "Spoked wheels, rods, rivets and a tender full of coal." },
  { id: "clock", label: "Skeleton clock", hint: "Wheels that really mesh, an anchor, a pendulum and a bell." },
  { id: "city", label: "Floating city", hint: "An island in the sky with its towers, gardens and overhead train." },
  { id: "launch-pad", label: "Launch pad", hint: "A rocket on a launch pad with its gantry and fuel tanks." },
  { id: "moon-station", label: "Moon station", hint: "A small lunar outpost with a habitat, antenna and solar arrays." },
  { id: "keyring", label: "Keychain", hint: "A first name on a plate, with its ring." },
  { id: "nameplate", label: "Door plate", hint: "Two words standing on a rounded plate." },
  { id: "medal", label: "Medal", hint: "The logo on a disc to hang." },
  { id: "cup", label: "Pencil cup", hint: "A hollow cylinder, open at the top." },
  { id: "stencil", label: "Stencil", hint: "Letters cut through a plate, to paint with." },
];

const plate = (changes: Partial<ResolvedPlate>): ResolvedPlate => ({ ...defaultPlate, ...changes });

/**
 * The project of a ready model. The scene around it (background, light) stays
 * as it was: only the object changes.
 */
export function fromTemplate(id: TemplateId, current: Project, t: Translate): Project {
  const { bgColor, backdrop, transparentBg, toneMapping, lightSettings } = current;
  const base: Project = {
    ...defaultProject,
    partStyles: { ...defaultProject.partStyles, text: {} },
    animate: "none",
    bgColor,
    backdrop,
    transparentBg,
    toneMapping,
    lightSettings,
  };
  if (id in DEMOS) {
    const { background: [inner, outer], zoom = defaultProject.zoom } = DEMOS[id as DemoId];
    return {
      ...base,
      inputTab: "build",
      solids: demoSolids(id as DemoId, t),
      bgColor: inner,
      backdrop: { ...defaultProject.backdrop, kind: "gradient", radial: true, color2: outer },
      transparentBg: false,
      lightSettings: defaultProject.lightSettings,
      zoom,
      studio: true,
    };
  }
  switch (id as Exclude<TemplateId, DemoId>) {
    case "keyring":
      return {
        ...base,
        inputTab: "text",
        text: "ALEX",
        font: "Fredoka",
        color: "#ffd60a",
        depth: 0.6,
        plate: plate({ style: "raised", margin: 0.3, thickness: 0.06, color: "#2b2350", keyring: true }),
      };
    case "nameplate":
      return {
        ...base,
        inputTab: "text",
        text: `${t("Welcome")}\n12`,
        font: "Poppins",
        color: "#ffffff",
        depth: 0.5,
        plate: plate({ style: "raised", margin: 0.45, thickness: 0.05, color: "#14103d" }),
      };
    case "medal":
      return {
        ...base,
        inputTab: "draw",
        sketchMode: "pixel",
        pixels: LOGO_PIXELS,
        depth: 0.6,
        plate: plate({ style: "raised", shape: "circle", margin: 0.2, thickness: 0.06, color: "#ffd60a", keyring: true }),
      };
    case "cup":
      return {
        ...base,
        inputTab: "build",
        solids: [{ ...defaultSolid("cylinder", 0), size: [80, 80, 95], at: [0, 0, 47.5], wall: 3, open: "top", round: 0.15, color: "#6961ff" }],
      };
    case "stencil":
      return {
        ...base,
        inputTab: "text",
        text: t("OPEN"),
        font: "Black Ops One",
        color: "#ffd60a",
        plate: plate({ style: "cut", margin: 0.35, thickness: 0.04, color: "#e5484d" }),
      };
  }
}
