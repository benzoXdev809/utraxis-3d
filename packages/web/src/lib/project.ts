/**
 * =============================================================================
 * Project State
 * =============================================================================
 *
 * Everything that describes a design, in one serializable object. Provides
 * undo/redo, automatic saving in the browser, and JSON import/export with
 * validation, so a damaged or outdated file can never break the editor.
 */

"use client";

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { getAnimationCycle, type AnimationType, type EffectKind, type FillPattern, type FinishKind, type PaintOp, type PartStyle, type PartStyles, type SolidShape } from "utraxis3d/types";
import { fillSolid, MAX_SOLIDS } from "utraxis3d/solids";
import { defaultPlate, PLATE_PART, resolvePlate, type ResolvedPlate } from "utraxis3d/plate";
import { EFFECTS, FINISHES } from "utraxis3d/finish";
import { PATTERNS, PATTERN_SIZE } from "utraxis3d/patterns";
import { SCULPT_MODES } from "utraxis3d/sculpt";
import { defaultMosaic, resolveMosaic, type ResolvedMosaic } from "utraxis3d/mosaic";
import { defaultCopies, defaultShape, fillCopies, fillShape, PART_STRIDE, type ResolvedCopies, type ResolvedShape } from "utraxis3d/arrange";
import { isEmoji, splitLetters } from "utraxis3d/use-font";
import {
  defaultLightSettings,
  defaultMaterialSettings,
  defaultTextureSettings,
  materialPresets,
  type LightSettings,
  type MaterialSettings,
  type TextureSettings,
} from "@/lib/types";
import { loadAsset, saveAsset } from "@/lib/asset-store";
import { SKETCH_EDGES, parseSketch, type SketchEdge, type SketchItem } from "@/lib/sketch";
import { GRID_SIZES, LOGO_PIXELS } from "@/lib/logo-pixels";
import { defaultBackdrop, fillBackdrop, type BackdropSettings } from "@/lib/backdrop";
import { saveFile } from "@/lib/save-file";
import { tube } from "@/lib/solids";
import { STORAGE_KEYS, goOnNextTime, readStored, startsOver } from "@/lib/storage";

export type FileKind = "svg" | "image" | "model";
export type ImageMode = "photo" | "colors" | "shape" | "relief";
export type InputTab = "draw" | "text" | "code" | "file" | "build";
export type TextAlign = "left" | "center" | "right";

export interface Project {
  inputTab: InputTab;
  /** Whether the draw tool is the free pad or the pixel grid */
  sketchMode: "free" | "pixel";
  /** Strokes and shapes of the free pad */
  sketch: SketchItem[];
  /** Pixel art as one "0"/"1" per cell, row by row */
  pixels: string;
  /** Edges of the pixel drawing in 3D */
  pixelEdge: SketchEdge;
  customSvg: string;
  /** Basic solids and holes of the Shapes tool, in millimetres */
  solids: SolidShape[];
  /** What the "file" tab holds: SVG markup in fileSvg, anything else in fileData */
  fileKind: FileKind;
  fileSvg: string;
  /** Imported image or model, as a data URL */
  fileData: string;
  fileName: string;
  imageMode: ImageMode;
  /** -1 means automatic */
  imageThreshold: number;
  imageInvert: boolean;
  imageColors: number;
  imageBackground: boolean;
  /** Quarter turns that stand a model upright */
  modelTurns: { x: number; y: number; z: number };
  text: string;
  /** Built-in font name, or a data URL for an uploaded font */
  font: string;
  fontLabel: string;
  textAlign: TextAlign;
  letterSpacing: number;
  lineHeight: number;
  depth: number;
  smoothness: number;
  /** -1 means automatic */
  bevel: number;
  /** Profile of the bevel */
  edge: "round" | "flat" | "cove";
  /** A plate behind the artwork; its style "none" means no plate */
  plate: ResolvedPlate;
  color: string;
  svgColors: boolean;
  /** "neutral" shows the colors as picked, "filmic" softens them like a camera */
  toneMapping: "neutral" | "filmic";
  /** Changes to single letters, shapes or pieces, for each tool */
  partStyles: Record<InputTab, PartStyles>;
  /** Brush strokes, fills and invisible separations, for each tool */
  paint: Record<InputTab, PaintOp[]>;
  /** Whether the shape is rebuilt from small pieces */
  mosaic: boolean;
  mosaicSettings: ResolvedMosaic;
  /** Bent into a circle, a cylinder, a wave… */
  shape: ResolvedShape;
  /** Repeated in a ring, a grid, a mirror… */
  copies: ResolvedCopies;
  bgColor: string;
  transparentBg: boolean;
  /** A gradient, pattern or picture instead of the plain color */
  backdrop: BackdropSettings;
  textureUrl: string;
  textureSettings: TextureSettings;
  materialSettings: MaterialSettings;
  /** How the surface feels: brushed, leather, wood… */
  finish: FinishKind;
  finishScale: number;
  finishStrength: number;
  /** Motion of the surface itself */
  effect: EffectKind;
  effectStrength: number;
  animate: AnimationType;
  /** The animation of solids: they hold still unless asked to move */
  buildAnimate: AnimationType;
  animateSpeed: number;
  animateReverse: boolean;
  cursorOrbit: boolean;
  orbitStrength: number;
  resetOnIdle: boolean;
  resetDelay: number;
  zoom: number;
  lightSettings: LightSettings;
  /** Distance between the solids in the exploded view, from 0 to 2 */
  explode: number;
  /** Shadows of the shape on itself, and an image that is refined once nothing moves */
  studio: boolean;
}

/** The drawing that projects used to start with: nobody drew it */
const FORMER_PIXELS = [
  "0".repeat(16 * 4),
  "0000100000010000",
  "0000010000100000",
  "0000111111110000",
  "0001101111011000",
  "0011111111111100",
  "0010111111110100",
  "0010100000010100",
  "0000011001100000",
  "0".repeat(16 * 4),
].join("");

const RED = "#ef233c";
const YELLOW = "#ffd60a";

export const NO_STYLES: Project["partStyles"] = { draw: {}, text: {}, code: {}, file: {}, build: {} };
export const NO_PAINT: Project["paint"] = { draw: [], text: [], code: [], file: [], build: [] };

export const defaultProject: Project = {
  inputTab: "draw",
  sketchMode: "pixel",
  sketch: [],
  pixels: LOGO_PIXELS,
  pixelEdge: "soft",
  customSvg: "",
  solids: [tube(0)],
  fileKind: "svg",
  fileSvg: "",
  fileData: "",
  fileName: "",
  imageMode: "photo",
  imageThreshold: -1,
  imageInvert: false,
  imageColors: 6,
  imageBackground: false,
  modelTurns: { x: 0, y: 0, z: 0 },
  text: "UTRAXIS\n3D",
  font: "Rubik Mono One",
  fontLabel: "",
  textAlign: "center",
  letterSpacing: 0,
  lineHeight: 1.1,
  depth: 1,
  smoothness: 0.6,
  bevel: -1,
  edge: "round",
  plate: defaultPlate,
  color: "#ffffff",
  svgColors: true,
  toneMapping: "neutral",
  partStyles: {
    ...NO_STYLES,
    text: {
      0: { color: RED }, 1: { color: YELLOW }, 2: { color: RED }, 3: { color: YELLOW }, 4: { color: RED }, 5: { color: YELLOW },
      6: { color: RED }, 8: { color: YELLOW, size: 1.8, depth: 1.6 }, 9: { color: RED, size: 1.8, depth: 1.6 },
    },
  },
  paint: NO_PAINT,
  mosaic: false,
  mosaicSettings: defaultMosaic,
  shape: { ...defaultShape, keepParts: true },
  copies: defaultCopies,
  bgColor: "#6961ff",
  transparentBg: false,
  backdrop: defaultBackdrop,
  textureUrl: "",
  textureSettings: defaultTextureSettings,
  materialSettings: defaultMaterialSettings,
  finish: "none",
  finishScale: 1,
  finishStrength: 0.6,
  effect: "none",
  effectStrength: 0.5,
  animate: "float",
  buildAnimate: "none",
  animateSpeed: 1,
  animateReverse: false,
  cursorOrbit: false,
  orbitStrength: 0.15,
  resetOnIdle: false,
  resetDelay: 2,
  zoom: 8,
  lightSettings: defaultLightSettings,
  studio: true,
  explode: 0,
};

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

/** Keep only known fields whose type matches the reference object. */
function pickValid<T extends object>(reference: T, raw: unknown): T {
  const result = { ...reference };
  if (typeof raw !== "object" || raw === null) return result;
  for (const key of Object.keys(reference) as (keyof T)[]) {
    const expected = reference[key];
    const value = (raw as T)[key];
    if (typeof value !== typeof expected) continue;
    if (typeof value === "number" && !Number.isFinite(value)) continue;
    // A list is kept as one: what it holds is checked by the reader of its field
    if (Array.isArray(expected)) {
      if (Array.isArray(value)) result[key] = value;
      continue;
    }
    result[key] = typeof expected === "object" ? pickValid(expected as object, value) as T[keyof T] : value;
  }
  return result;
}

const HEX_COLOR = /^#[0-9a-f]{6}$/i;
/** Limits of the size and height sliders of a part */
export const PART_RANGE = { min: 0.2, max: 4 };
/** How far a part can be moved, relative to the largest side of the shape */
export const PART_MOVE = 1;
/** Limits of stretching a part with its handles */
export const STRETCH = { min: 0.1, max: 10 };

const isNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const within = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function parseStyles(raw: unknown): PartStyles {
  const styles: PartStyles = {};
  if (typeof raw !== "object" || raw === null) return styles;
  for (const [id, value] of Object.entries(raw)) {
    if (!/^\d{1,6}$/.test(id) || typeof value !== "object" || value === null) continue;
    const { color, size, depth, hidden, x, y, turn, stretchX, stretchY } = value as Record<string, unknown>;
    const style: PartStyle = {};
    if (typeof color === "string" && HEX_COLOR.test(color)) style.color = color;
    if (isNumber(size)) style.size = within(size, PART_RANGE.min, PART_RANGE.max);
    if (isNumber(depth)) style.depth = within(depth, PART_RANGE.min, PART_RANGE.max);
    if (isNumber(x) && x !== 0) style.x = within(x, -PART_MOVE, PART_MOVE);
    if (isNumber(y) && y !== 0) style.y = within(y, -PART_MOVE, PART_MOVE);
    if (isNumber(turn) && turn !== 0) style.turn = within(turn, -180, 180);
    if (isNumber(stretchX) && stretchX !== 1) style.stretchX = within(stretchX, STRETCH.min, STRETCH.max);
    if (isNumber(stretchY) && stretchY !== 1) style.stretchY = within(stretchY, STRETCH.min, STRETCH.max);
    if (hidden === true) style.hidden = true;
    if (Object.keys(style).length > 0) styles[Number(id)] = style;
  }
  return styles;
}

// ---------------------------------------------------------------------------
// Paint
// ---------------------------------------------------------------------------

/** Numbers per point of a stroke: part, place in its box, normal */
const POINT_SIZE = 7;
const MAX_POINTS = 6000;
/** A guard against broken files, far above what painting by hand can reach: the editor must read back all it saves */
const MAX_STEPS = 100_000;

function parsePattern(raw: unknown): FillPattern | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const { kind, color, size, angle } = raw as Record<string, unknown>;
  if (!PATTERNS.includes(kind as FillPattern["kind"]) || typeof color !== "string" || !HEX_COLOR.test(color)) return undefined;
  if (!isNumber(size) || !isNumber(angle)) return undefined;
  return { kind: kind as FillPattern["kind"], color, size: within(size, PATTERN_SIZE.min, PATTERN_SIZE.max), angle: within(angle, -360, 360) };
}

const isStroke = (points: unknown): points is number[] =>
  Array.isArray(points) && points.length > 0 && points.length % POINT_SIZE === 0
  && points.length <= MAX_POINTS * POINT_SIZE && points.every(isNumber);

/** Keep the painting and sculpting steps of a project file that make sense. */
function parsePaint(raw: unknown): PaintOp[] {
  if (!Array.isArray(raw)) return [];
  return raw.slice(-MAX_STEPS).flatMap((op: unknown): PaintOp[] => {
    if (typeof op !== "object" || op === null) return [];
    const { tool, color, size, tip, tolerance, face, pattern, mode, strength, points, mirrored } = op as Record<string, unknown>;
    if (!isStroke(points)) return [];
    const radius = isNumber(size) ? within(size, 0.002, 0.5) : null;
    const hex = typeof color === "string" && HEX_COLOR.test(color) ? color : null;
    const square = tip === "square" ? { tip: "square" as const } : {};
    if (tool === "brush" && radius !== null && hex) return [{ tool, color: hex, size: radius, ...square, points }];
    if (tool === "erase" && radius !== null) return [{ tool, size: radius, ...square, points }];
    if (tool === "fill" && hex && isNumber(tolerance)) {
      const filled = parsePattern(pattern);
      return [{ tool, color: hex, tolerance: within(tolerance, 0, 1), face: face !== false, ...(filled ? { pattern: filled } : {}), points }];
    }
    if (tool === "cut") return [{ tool, points }];
    if (tool === "sculpt" && radius !== null && isNumber(strength) && SCULPT_MODES.includes(mode as (typeof SCULPT_MODES)[number])) {
      return [{
        tool, mode: mode as (typeof SCULPT_MODES)[number], size: radius, strength: within(strength, 0, 1), points,
        ...(isStroke(mirrored) ? { mirrored } : {}),
      }];
    }
    return [];
  });
}

/** The solids of a project file that make sense, each with a number of its own. */
function parseSolids(raw: unknown): SolidShape[] {
  if (!Array.isArray(raw)) return [];
  const taken = new Set<number>();
  return raw.slice(0, MAX_SOLIDS).flatMap((entry: unknown) => {
    const solid = fillSolid(entry);
    if (!solid || taken.has(solid.id)) return [];
    taken.add(solid.id);
    return [solid];
  });
}

/** A plate with every setting inside its limits, kept even while it is off */
function parsePlate(raw: ResolvedPlate): ResolvedPlate {
  const look = resolvePlate({ ...raw, style: "raised" })!;
  return { ...look, style: ["raised", "engraved", "cut"].includes(raw.style) ? raw.style : "none" };
}

/** The starting design under the former name of the app: left untouched, it takes the new one. */
const FORMER_DEFAULT = {
  text: "ULTIMA\n3D",
  styles: JSON.stringify({
    0: { color: RED }, 1: { color: YELLOW }, 2: { color: RED }, 3: { color: YELLOW }, 4: { color: RED }, 5: { color: YELLOW },
    7: { color: YELLOW, size: 1.8, depth: 1.6 }, 8: { color: RED, size: 1.8, depth: 1.6 },
  }),
};

function renameDefault(p: Project) {
  if (p.text !== FORMER_DEFAULT.text || JSON.stringify(p.partStyles.text) !== FORMER_DEFAULT.styles) return;
  if (p.paint.text.length > 0) return;
  p.text = defaultProject.text;
  p.partStyles = { ...p.partStyles, text: defaultProject.partStyles.text };
}

/** Projects from before parts could be styled keep the look they had. */
function upgrade(raw: unknown, p: Project) {
  if (typeof raw !== "object" || raw === null || "partStyles" in raw) return;
  p.toneMapping = "filmic";
  // The switch had no effect on drawings and text, which now need it for emoji
  if (p.inputTab === "draw" || p.inputTab === "text") p.svgColors = true;
  if (p.fileKind !== "image") p.imageMode = defaultProject.imageMode;
}

/** The animation of what is on screen. */
export const animationOf = (project: Pick<Project, "inputTab" | "animate" | "buildAnimate">): AnimationType =>
  project.inputTab === "build" ? project.buildAnimate : project.animate;

export function parseProject(raw: unknown): Project {
  const p = pickValid(defaultProject, raw);
  const styles = typeof raw === "object" && raw !== null ? (raw as Partial<Project>).partStyles : undefined;
  p.partStyles = {
    draw: parseStyles(styles?.draw),
    text: parseStyles(styles?.text),
    code: parseStyles(styles?.code),
    file: parseStyles(styles?.file),
    build: parseStyles(styles?.build),
  };
  const paint = typeof raw === "object" && raw !== null ? (raw as Partial<Project>).paint : undefined;
  p.sketch = parseSketch(typeof raw === "object" && raw !== null ? (raw as Partial<Project>).sketch : undefined);
  p.paint = {
    draw: parsePaint(paint?.draw),
    text: parsePaint(paint?.text),
    code: parsePaint(paint?.code),
    file: parsePaint(paint?.file),
    build: parsePaint(paint?.build),
  };
  p.solids = typeof raw === "object" && raw !== null && "solids" in raw ? parseSolids(raw.solids) : defaultProject.solids;
  p.mosaicSettings = resolveMosaic(p.mosaicSettings)!;
  p.shape = fillShape(p.shape);
  p.copies = fillCopies(p.copies);
  p.backdrop = fillBackdrop(p.backdrop);
  p.plate = parsePlate(p.plate);
  if (!["round", "flat", "cove"].includes(p.edge)) p.edge = defaultProject.edge;
  if (!FINISHES.includes(p.finish)) p.finish = defaultProject.finish;
  if (!EFFECTS.includes(p.effect)) p.effect = defaultProject.effect;
  p.finishScale = within(p.finishScale, 0.25, 4);
  p.finishStrength = within(p.finishStrength, 0, 1);
  p.effectStrength = within(p.effectStrength, 0, 1);
  p.explode = within(p.explode, 0, 2);
  if (p.pixels === FORMER_PIXELS) p.pixels = LOGO_PIXELS;
  // Projects from before studio rendering keep the look they had
  if (typeof raw === "object" && raw !== null && !("studio" in raw)) p.studio = false;
  upgrade(raw, p);
  renameDefault(p);
  // Projects from before the free pad keep showing their pixel drawing
  if (typeof raw === "object" && raw !== null && !("sketchMode" in raw)) {
    p.sketchMode = p.pixels !== defaultProject.pixels || p.inputTab === "draw" ? "pixel" : "free";
  }
  if (!["free", "pixel"].includes(p.sketchMode)) p.sketchMode = defaultProject.sketchMode;
  if (!SKETCH_EDGES.includes(p.pixelEdge) || p.pixelEdge === "rod") p.pixelEdge = defaultProject.pixelEdge;
  if (!["neutral", "filmic"].includes(p.toneMapping)) p.toneMapping = defaultProject.toneMapping;
  if (!["draw", "text", "code", "file", "build"].includes(p.inputTab)) p.inputTab = defaultProject.inputTab;
  if (!["left", "center", "right"].includes(p.textAlign)) p.textAlign = defaultProject.textAlign;
  if (!["svg", "image", "model"].includes(p.fileKind)) p.fileKind = defaultProject.fileKind;
  if (!["photo", "shape", "colors", "relief"].includes(p.imageMode)) p.imageMode = defaultProject.imageMode;
  // Only files stored inside the project: never fetch an address found in one
  if (p.fileData && !p.fileData.startsWith("data:")) p.fileData = "";
  p.imageColors = Math.min(16, Math.max(2, Math.round(p.imageColors)));
  if (typeof p.pixels !== "string" || !/^[01]+$/.test(p.pixels) || !(GRID_SIZES as readonly number[]).includes(Math.sqrt(p.pixels.length))) {
    p.pixels = defaultProject.pixels;
  }
  if (p.animate !== "none" && getAnimationCycle(p.animate) === null) p.animate = defaultProject.animate;
  if (getAnimationCycle(p.buildAnimate) === null) p.buildAnimate = defaultProject.buildAnimate;
  if (!(p.materialSettings.preset in materialPresets)) p.materialSettings = defaultMaterialSettings;
  for (const key of ["color", "bgColor"] as const) {
    if (!HEX_COLOR.test(p[key])) p[key] = defaultProject[key];
  }
  p.depth = Math.min(10, Math.max(0.1, p.depth));
  p.zoom = Math.min(20, Math.max(2, p.zoom));
  return p;
}

// ---------------------------------------------------------------------------
// Parts
// ---------------------------------------------------------------------------

/** Change some parts, and forget the settings that are back to normal. */
export function restyle(styles: PartStyles, ids: number[], change: PartStyle): PartStyles {
  const next = { ...styles };
  for (const id of ids) {
    const style: PartStyle = { ...next[id], ...change };
    if (!style.color) delete style.color;
    if (style.size === undefined || style.size === 1) delete style.size;
    if (style.depth === undefined || style.depth === 1) delete style.depth;
    if (!style.x) delete style.x;
    if (!style.y) delete style.y;
    if (!style.turn) delete style.turn;
    if (style.stretchX === undefined || style.stretchX === 1) delete style.stretchX;
    if (style.stretchY === undefined || style.stretchY === 1) delete style.stretchY;
    if (!style.hidden) delete style.hidden;
    if (Object.keys(style).length > 0) next[id] = style;
    else delete next[id];
  }
  return next;
}

/** Text as it is shown: empty lines around it are ignored, but not its indentation. */
export const visibleText = (text: string) => text.replace(/^(?:[^\S\n]*\n)+/, "").trimEnd();

/** The letters of a text before and after a change, and where each one comes from. */
function compareLetters(before: string, after: string) {
  const old = splitLetters(visibleText(before));
  const now = splitLetters(visibleText(after));
  const shortest = Math.min(old.length, now.length);
  let start = 0;
  while (start < shortest && old[start] === now[start]) start++;
  let end = 0;
  while (end < shortest - start && old[old.length - 1 - end] === now[now.length - 1 - end]) end++;
  /** For every letter now, its place before. Null when it is new */
  const from = now.map((_, i): number | null => {
    if (i >= now.length - end) return i - now.length + old.length;
    return i < old.length - end ? i : null;
  });
  return { old, now, from };
}

/**
 * Keep the paint on its letters while the text around them changes. A text
 * written anew starts clean, as strokes made on one letter do not fit another.
 */
export function movePaint(before: string, after: string, ops: PaintOp[]): PaintOp[] {
  if (ops.length === 0) return ops;
  const { old, now, from } = compareLetters(before, after);
  const to = new Map<number, number>();
  if (now.some((letter, i) => from[i] !== null && old[from[i]] === letter)) {
    from.forEach((wasAt, i) => { if (wasAt !== null) to.set(wasAt, i); });
  }
  const follow = (stroke: number[]) => {
    const points: number[] = [];
    for (let i = 0; i < stroke.length; i += POINT_SIZE) {
      // The same letter in another copy of the shape moves with it
      const base = stroke[i] % PART_STRIDE;
      // The plate is not a letter: what is on it stays
      const part = base >= PLATE_PART ? base : to.get(base);
      if (part !== undefined) points.push(stroke[i] - base + part, ...stroke.slice(i + 1, i + POINT_SIZE));
    }
    return points;
  };
  return ops.flatMap((op): PaintOp[] => {
    const points = follow(op.points);
    if (op.tool !== "sculpt" || !op.mirrored) return points.length > 0 ? [{ ...op, points }] : [];
    // A mirrored stroke lives on while one of its sides still has a letter
    const { mirrored: old, ...rest } = op;
    const mirrored = follow(old);
    if (points.length === 0) return mirrored.length > 0 ? [{ ...rest, points: mirrored }] : [];
    return [{ ...rest, points, ...(mirrored.length > 0 ? { mirrored } : {}) }];
  });
}

/** Keep every letter's style while the text around it changes. New letters look like the one before, but emojis keep their colors. */
export function moveStyles(before: string, after: string, styles: PartStyles): PartStyles {
  if (Object.keys(styles).length === 0) return styles;
  const { old, now, from } = compareLetters(before, after);

  const moved: PartStyles = {};
  // The style of the plate does not belong to a letter
  for (const [id, style] of Object.entries(styles)) {
    if (Number(id) >= PLATE_PART) moved[Number(id)] = style;
  }
  now.forEach((letter, i) => {
    const wasAt = from[i];
    let style = wasAt === null ? moved[i - 1] : styles[wasAt];
    if (style && (wasAt === null || old[wasAt] !== letter)) {
      const { hidden: _hidden, color, ...rest } = style;
      style = color && !isEmoji(letter) ? { ...rest, color } : rest;
    }
    if (style && Object.keys(style).length > 0) moved[i] = style;
  });
  return moved;
}

// ---------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------

const HISTORY_LIMIT = 100;
/** Changes to the same field within this delay count as one undo step */
const MERGE_DELAY = 600;

interface HistoryState {
  project: Project;
  past: Project[];
  future: Project[];
  lastKeys: string;
  lastTime: number;
}

type HistoryAction =
  | { type: "update"; patch: Partial<Project>; time: number }
  | { type: "restore"; project: Project }
  | { type: "undo" }
  | { type: "redo" };

const stepsOf = (paint: Project["paint"]) => Object.values(paint).reduce((total, ops) => total + ops.length, 0);

/** Undo and redo. Exported for the tests. */
export function reducer(state: HistoryState, action: HistoryAction): HistoryState {
  switch (action.type) {
    case "update": {
      const keys = Object.keys(action.patch) as (keyof Project)[];
      if (keys.every((key) => Object.is(state.project[key], action.patch[key]))) return state;
      const lastKeys = keys.join();
      // Sliders send many small changes; each stroke drawn or painted is a step of its own
      // Paint that only follows letters as they are typed keeps its number of steps
      const stroke = keys.includes("sketch")
        || (!!action.patch.paint && stepsOf(action.patch.paint) !== stepsOf(state.project.paint));
      const merge = !stroke && lastKeys === state.lastKeys && action.time - state.lastTime < MERGE_DELAY;
      return {
        project: { ...state.project, ...action.patch },
        past: merge ? state.past : [...state.past, state.project].slice(-HISTORY_LIMIT),
        future: [],
        lastKeys,
        lastTime: action.time,
      };
    }
    case "restore":
      return { project: action.project, past: [], future: [], lastKeys: "", lastTime: 0 };
    case "undo": {
      const previous = state.past.at(-1);
      if (!previous) return state;
      return {
        project: previous,
        past: state.past.slice(0, -1),
        future: [state.project, ...state.future],
        lastKeys: "",
        lastTime: 0,
      };
    }
    case "redo": {
      const [next, ...future] = state.future;
      if (!next) return state;
      return { project: next, past: [...state.past, state.project], future, lastKeys: "", lastTime: 0 };
    }
  }
}

export function useProject() {
  const [state, dispatch] = useReducer(reducer, {
    project: defaultProject,
    past: [],
    future: [],
    lastKeys: "",
    lastTime: 0,
  });
  const [ready, setReady] = useState(false);
  /** The browser refused to keep the project: too big, or storage blocked */
  const [settingsFailed, setSaveFailed] = useState(false);
  const [assetFailed, setAssetFailed] = useState(false);
  const saveFailed = settingsFailed || assetFailed;
  /** The project of the last visit, when the editor started over without it */
  const [earlier, setEarlier] = useState<Project | null>(null);
  const [startedOver, setStartedOver] = useState(false);
  /** Nothing was made yet: what was saved before stays as it is */
  const blank = startedOver && state.past.length === 0 && state.future.length === 0;

  // Find the last session. Done after mount so server and client HTML match.
  const savedAsset = useRef("");
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let restored: Project | null = null;
      try {
        const saved = readStored(STORAGE_KEYS.project);
        if (saved) restored = parseProject(JSON.parse(saved));
      } catch {
        // Storage blocked or unreadable: start from the defaults
      }
      if (restored && restored.fileKind !== "svg") {
        const fileData = await loadAsset();
        savedAsset.current = fileData;
        restored = fileData ? { ...restored, fileData } : { ...restored, fileKind: "svg", fileName: "" };
      }
      if (cancelled) return;
      const over = startsOver();
      goOnNextTime(false);
      if (over) {
        setStartedOver(true);
        // Somebody who only looked around has nothing to bring back
        if (restored && JSON.stringify(restored) !== JSON.stringify(parseProject(defaultProject))) setEarlier(restored);
      } else if (restored) {
        dispatch({ type: "restore", project: restored });
      }
      setReady(true);
    })();
    return () => { cancelled = true; };
  }, []);

  // The imported file is saved on its own, and only when it changes
  const { fileData } = state.project;
  useEffect(() => {
    if (!ready || blank || fileData === savedAsset.current) return;
    savedAsset.current = fileData;
    void saveAsset(fileData).then((saved) => {
      // An older write may finish after a newer one has started
      if (savedAsset.current === fileData) setAssetFailed(!saved);
    });
  }, [fileData, ready, blank]);

  // Save shortly after the last change, and right away when leaving the page
  const latest = useRef(state.project);
  latest.current = state.project;
  const dirty = useRef(false);
  /** Save what is not saved yet. False when the browser refuses. */
  const saveNow = useCallback((): boolean => {
    if (!dirty.current) return true;
    try {
      localStorage.setItem(STORAGE_KEYS.project, JSON.stringify({ ...latest.current, fileData: "" }));
      dirty.current = false;
      setSaveFailed(false);
      return true;
    } catch {
      // Quota exceeded (large texture, font or painting) or storage blocked
      setSaveFailed(true);
      return false;
    }
  }, []);
  useEffect(() => {
    if (!ready || blank) return;
    dirty.current = true;
    const timer = setTimeout(saveNow, 400);
    window.addEventListener("pagehide", saveNow);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pagehide", saveNow);
    };
  }, [state.project, ready, blank, saveNow]);

  /** Before a new version takes the place of this one: the project comes back in it */
  const keepForNextVersion = useCallback((): boolean => {
    if (!saveNow()) return false;
    goOnNextTime(!blank);
    return true;
  }, [saveNow, blank]);

  const update = useCallback((patch: Partial<Project>) => {
    dispatch({ type: "update", patch, time: Date.now() });
  }, []);
  const forgetEarlier = useCallback(() => setEarlier(null), []);
  /** Open the project of the last visit. Undo goes back to the present one */
  const bringBack = useCallback(() => {
    if (earlier) update(earlier);
    setEarlier(null);
  }, [earlier, update]);
  const undo = useCallback(() => dispatch({ type: "undo" }), []);
  const redo = useCallback(() => dispatch({ type: "redo" }), []);

  return {
    project: state.project,
    ready,
    saveFailed,
    keepForNextVersion,
    earlier,
    forgetEarlier,
    bringBack,
    update,
    undo,
    redo,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
  };
}

// ---------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------

export function downloadProject(project: Project): Promise<boolean> {
  const blob = new Blob([JSON.stringify(project, null, 2)], { type: "application/json" });
  return saveFile(blob, "project.utraxis3d.json");
}

/** Read a project file. Throws when it is something else. */
export async function readProjectFile(file: File): Promise<Project> {
  const raw: unknown = JSON.parse(await file.text());
  if (typeof raw !== "object" || raw === null || !("materialSettings" in raw)) {
    throw new Error("Not an Utraxis 3D project file");
  }
  return parseProject(raw);
}

export function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

/** Turn an image file into a data URL small enough to be saved with a project. */
export async function readImage(file: Blob, maxSize = 1024): Promise<string> {
  const original = await readAsDataUrl(file);
  const image = new Image();
  image.src = original;
  await image.decode();
  const scale = maxSize / Math.max(image.width, image.height);
  if (!(scale < 1)) return original;
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  const context = canvas.getContext("2d")!;
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/webp", 0.95);
}
