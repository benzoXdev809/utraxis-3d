/**
 * =============================================================================
 * Fallback Glyphs
 * =============================================================================
 *
 * Draws the characters a font does not have. Emoji come from Twemoji, as true
 * vector shapes. Anything else (symbols, Arabic, Chinese…) is written with the
 * fonts of the system, then traced, so every character works without a download.
 *
 * @packageDocumentation
 */

import { assetPaths } from "./asset-paths";
import { traceImage } from "./trace";

/** A character as SVG markup, placed relative to the baseline, in em. */
export interface GlyphArt {
  markup: string;
  /** Size of one unit of the markup */
  scale: number;
  /** Where the origin of the markup goes */
  x: number;
  y: number;
  /** Left, top, right and bottom of the drawing */
  box: [number, number, number, number];
  /** Space taken in the line */
  advance: number;
}

export type GlyphKind = "font" | "emoji" | "system";

/** Scripts whose letters change shape with their neighbors, so words stay whole. */
const JOINED_SCRIPT = /[\u0590-\u08FF\u0900-\u109F\u1780-\u17FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
const EMOJI = /\p{Emoji_Presentation}|\uFE0F/u;

export const isJoined = (text: string) => JOINED_SCRIPT.test(text);
export const isEmoji = (text: string) => EMOJI.test(text);

/** Split text the way people count letters: accents and emoji stay whole. */
export function splitGraphemes(text: string): string[] {
  if (typeof Intl === "undefined" || !("Segmenter" in Intl)) return Array.from(text);
  return Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text), (s) => s.segment);
}

// ---------------------------------------------------------------------------
// Emoji
// ---------------------------------------------------------------------------

const EMOJI_SIZE = 1.1;
/** Emoji are centered on capital letters, which are about 0.7 em high */
const EMOJI_TOP = -0.35 - EMOJI_SIZE / 2;

async function loadEmoji(text: string): Promise<GlyphArt | null> {
  const points = Array.from(text, (c) => c.codePointAt(0)!.toString(16));
  const plain = points.filter((p) => p !== "fe0f");
  // File names only keep the variation selector inside joined emoji
  const names = new Set([(points.includes("200d") ? points : plain).join("-"), plain.join("-")]);
  for (const name of names) {
    const response = await fetch(`${assetPaths.emoji}${name}.svg`).catch(() => null);
    if (!response?.ok) continue;
    const markup = (await response.text()).match(/<svg[^>]*viewBox="0 0 36 36"[^>]*>([\s\S]*)<\/svg>/)?.[1];
    if (!markup) continue;
    return {
      markup,
      scale: EMOJI_SIZE / 36,
      x: 0.05,
      y: EMOJI_TOP,
      box: [0.05, EMOJI_TOP, 0.05 + EMOJI_SIZE, EMOJI_TOP + EMOJI_SIZE],
      advance: EMOJI_SIZE + 0.1,
    };
  }
  return null;
}

// ---------------------------------------------------------------------------
// System fonts
// ---------------------------------------------------------------------------

/** Font size of the drawing that is traced, in pixels */
const DRAWN_SIZE = 320;
const MAX_WIDTH = 4096;
const MARGIN = 8;

async function drawWithSystem(text: string, monospace: boolean): Promise<GlyphArt | null> {
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) return null;
  const setFont = (size: number) => {
    context.font = `${monospace ? "" : "700 "}${size}px ${monospace ? '"Cascadia Mono", Consolas, Menlo, monospace' : '"Segoe UI", system-ui, sans-serif'}`;
    context.textBaseline = "alphabetic";
  };
  setFont(DRAWN_SIZE);
  const size = Math.min(DRAWN_SIZE, (DRAWN_SIZE * MAX_WIDTH) / Math.max(1, context.measureText(text).width));
  setFont(size);
  const m = context.measureText(text);
  const left = Math.ceil(m.actualBoundingBoxLeft) + MARGIN;
  const top = Math.ceil(m.actualBoundingBoxAscent) + MARGIN;
  const width = left + Math.ceil(m.actualBoundingBoxRight) + MARGIN;
  const height = top + Math.ceil(m.actualBoundingBoxDescent) + MARGIN;
  if (!(width > 2 * MARGIN) || !(height > 2 * MARGIN)) return null;

  // Resizing a canvas resets its font
  canvas.width = width;
  canvas.height = height;
  setFont(size);
  context.fillStyle = "#000000";
  context.fillText(text, left, top);
  const image = { width, height, data: context.getImageData(0, 0, width, height).data };

  // Black ink comes out in color only when the system draws a color emoji
  let colored = false;
  for (let i = 0; i < image.data.length && !colored; i += 4) {
    colored = image.data[i + 3] > 128 && Math.max(image.data[i], image.data[i + 1], image.data[i + 2]) > 40;
  }
  const svg = await traceImage(image, colored ? { mode: "colors", colors: 12 } : { mode: "shape" });
  const markup = svg.match(/<svg[^>]*>([\s\S]*)<\/svg>/)?.[1];
  if (!markup) return null;
  return {
    markup: colored ? markup : markup.replace(/<path /g, "<path data-main-color=\"\" "),
    scale: 1 / size,
    x: -left / size,
    y: -top / size,
    box: [(MARGIN - left) / size, (MARGIN - top) / size, (width - MARGIN - left) / size, (height - MARGIN - top) / size],
    advance: m.width / size,
  };
}

// ---------------------------------------------------------------------------
// Cache
// ---------------------------------------------------------------------------

const cache = new Map<string, Promise<GlyphArt | null>>();

/** Get the drawing of a character, or of a whole word for joined scripts. */
export function loadGlyphArt(text: string, kind: Exclude<GlyphKind, "font">, monospace = false): Promise<GlyphArt | null> {
  const key = `${kind}${monospace} ${text}`;
  let art = cache.get(key);
  if (!art) {
    art = (async () => (kind === "emoji" && (await loadEmoji(text))) || drawWithSystem(text, monospace))();
    cache.set(key, art);
    art.catch(() => cache.delete(key));
  }
  return art;
}
