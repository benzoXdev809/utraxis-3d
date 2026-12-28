/**
 * =============================================================================
 * Font Loader
 * =============================================================================
 *
 * Font loading and text-to-SVG conversion. Resolves built-in Google Fonts and
 * custom font URLs, caches parsed opentype.Font instances, and converts text
 * (multi-line included) into SVG where every letter is a part of its own.
 * Characters missing from the font, emoji included, come from glyphs.ts.
 *
 * @packageDocumentation
 */

import { useState, useEffect, useMemo, useRef } from "react";
import * as opentype from "opentype.js";
import { isEmoji, isJoined, loadGlyphArt, splitGraphemes, type GlyphArt, type GlyphKind } from "./glyphs";
import type { PartStyles } from "./types";

export { isEmoji };

/** Built-in Google Fonts, usable by name. */
export const fonts = [
  { name: "DM Sans", url: "https://fonts.gstatic.com/s/dmsans/v17/rP2tp2ywxg089UriI5-g4vlH9VoD8CmcqZG40F9JadbnoEwARZthTg.ttf" },
  { name: "Bebas Neue", url: "https://fonts.gstatic.com/s/bebasneue/v16/JTUSjIg69CK48gW7PXooxW4.ttf" },
  { name: "Playfair Display", url: "https://fonts.gstatic.com/s/playfairdisplay/v40/nuFvD-vYSZviVYUb_rj3ij__anPXJzDwcbmjWBN2PKfsukDQ.ttf" },
  { name: "Righteous", url: "https://fonts.gstatic.com/s/righteous/v18/1cXxaUPXBpj2rGoU7C9mjw.ttf" },
  { name: "Black Ops One", url: "https://fonts.gstatic.com/s/blackopsone/v21/qWcsB6-ypo7xBdr6Xshe96H3WDw.ttf" },
  { name: "Permanent Marker", url: "https://fonts.gstatic.com/s/permanentmarker/v16/Fh4uPib9Iyv2ucM6pGQMWimMp004Hao.ttf" },
  { name: "Rubik Mono One", url: "https://fonts.gstatic.com/s/rubikmonoone/v20/UqyJK8kPP3hjw6ANTdfRk9YSN-8w.ttf" },
  { name: "Pacifico", url: "https://fonts.gstatic.com/s/pacifico/v23/FwZY7-Qmy14u9lezJ96A.ttf" },
  { name: "Oswald", url: "https://fonts.gstatic.com/s/oswald/v57/TK3_WkUHHAIjg75cFRf3bXL8LICs1xZogUE.ttf" },
  { name: "Archivo Black", url: "https://fonts.gstatic.com/s/archivoblack/v23/HTxqL289NzCGg4MzN6KJ7eW6OYs.ttf" },
  { name: "Anton", url: "https://fonts.gstatic.com/s/anton/v27/1Ptgg87LROyAm0K0.ttf" },
  { name: "Audiowide", url: "https://fonts.gstatic.com/s/audiowide/v22/l7gdbjpo0cum0ckerWCtkQ.ttf" },
  { name: "Bungee", url: "https://fonts.gstatic.com/s/bungee/v17/N0bU2SZBIuF2PU_ECg.ttf" },
  { name: "Cinzel", url: "https://fonts.gstatic.com/s/cinzel/v26/8vIU7ww63mVu7gtR-kwKxNvkNOjw-lbgTYo.ttf" },
  { name: "Fredoka", url: "https://fonts.gstatic.com/s/fredoka/v17/X7nP4b87HvSqjb_WIi2yDCRwoQ_k7367_B-i2yQag0-mac3OFiXMFg.ttf" },
  { name: "Lobster", url: "https://fonts.gstatic.com/s/lobster/v32/neILzCirqoswsqX9_oU.ttf" },
  { name: "Orbitron", url: "https://fonts.gstatic.com/s/orbitron/v35/yMJMMIlzdpvBhQQL_SC3X9yhF25-T1nymymxpg.ttf" },
  { name: "Poppins", url: "https://fonts.gstatic.com/s/poppins/v24/pxiByp8kv8JHgFVrLDD4V1s.ttf" },
  { name: "Press Start 2P", url: "https://fonts.gstatic.com/s/pressstart2p/v16/e3t4euO8T-267oIAQAu6jDQyK0nS.ttf" },
  { name: "JetBrains Mono", url: "https://fonts.gstatic.com/s/jetbrainsmono/v24/tDbY2o-flEEny0FZhsfKu5WU4zr3E_BX0PnT8RD8SKtjPQ.ttf" },
];

const DEFAULT_FONT = "DM Sans";

const loadedFonts = new Map<string, opentype.Font>();
const pendingFonts = new Map<string, Promise<opentype.Font>>();

function isFontUrl(value: string): boolean {
  return /^(https?:\/\/|blob:|data:|\/|\.\.?\/)/.test(value);
}

/**
 * Load a font by built-in name or by URL (.ttf, .otf, .woff). Results are
 * cached and concurrent requests are shared; failures can be retried.
 */
export function loadFont(nameOrUrl: string): Promise<opentype.Font> {
  const pending = pendingFonts.get(nameOrUrl);
  if (pending) return pending;

  const promise = (async () => {
    const url = isFontUrl(nameOrUrl) ? nameOrUrl : fonts.find((f) => f.name === nameOrUrl)?.url;
    if (!url) throw new Error(`Font "${nameOrUrl}" is neither a built-in font nor a URL.`);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Font "${nameOrUrl}" could not be loaded (HTTP ${response.status}).`);
    const font = opentype.parse(await response.arrayBuffer());
    loadedFonts.set(nameOrUrl, font);
    return font;
  })();
  pendingFonts.set(nameOrUrl, promise);
  promise.catch(() => pendingFonts.delete(nameOrUrl));
  return promise;
}

/**
 * Load a font and return it once ready. Falls back to the default font when
 * the requested one fails. Pass "" to skip loading.
 */
export function useFont(fontName: string, onError?: (error: Error) => void): opentype.Font | null {
  // Starts empty even when cached, so server and client markup always match
  const [font, setFont] = useState<opentype.Font | null>(null);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  useEffect(() => {
    if (!fontName) return;
    let cancelled = false;
    const cached = loadedFonts.get(fontName);
    if (cached) {
      setFont(cached);
      return;
    }
    loadFont(fontName)
      .catch((error: Error) => {
        if (!cancelled) {
          console.warn(`[Utraxis 3D] ${error.message}`);
          onErrorRef.current?.(error);
        }
        if (fontName === DEFAULT_FONT) throw error;
        return loadFont(DEFAULT_FONT);
      })
      .then((loaded) => { if (!cancelled) setFont(loaded); })
      .catch(() => {}); // already reported above
    return () => { cancelled = true; };
  }, [fontName]);

  return font;
}

export interface TextLayoutOptions {
  align?: "left" | "center" | "right";
  /** Extra space between letters, in em */
  letterSpacing?: number;
  /** Line height, in em */
  lineHeight?: number;
  /** Letter sizes, by position in the text. The other settings do not move letters. */
  styles?: PartStyles;
  /** Characters that the font does not have, from `loadMissingGlyphs` */
  glyphs?: ReadonlyMap<string, GlyphArt>;
}

const CANVAS_SIZE = 200;
const TEXT_AREA = 180;

// ---------------------------------------------------------------------------
// Characters
// ---------------------------------------------------------------------------

/** One letter, or one word of a script whose letters are joined. */
interface Token {
  text: string;
  /** Position of its first letter in the whole text */
  id: number;
  kind: GlyphKind;
}

/** Composed accents and plain spaces, which every font has */
const cleanText = (text: string) => text.normalize("NFC").replace(/\r\n?/g, "\n").replace(/\t/g, "    ").replace(/[\u00A0\u2000-\u200A\u202F]/g, " ");

function hasGlyphs(font: opentype.Font, text: string): boolean {
  return Array.from(text).every((c) => /[\u200C-\u200F\uFE00-\uFE0F]/.test(c) || font.charToGlyphIndex(c) > 0);
}

/** The letters of a text, numbered like the parts of its 3D shape. */
export const splitLetters = (text: string): string[] => splitGraphemes(cleanText(text));

/** Split text into lines of tokens. Letters are numbered across the whole text. */
function tokenize(text: string, font: opentype.Font): Token[][] {
  let id = 0;
  return cleanText(text).split("\n").map((line) => {
    const tokens: Token[] = [];
    for (const grapheme of splitGraphemes(line)) {
      const kind: GlyphKind = isEmoji(grapheme) ? "emoji" : hasGlyphs(font, grapheme) ? "font" : "system";
      const token = { text: grapheme, id: id++, kind };
      const previous = tokens.at(-1);
      const beforeSpace = tokens.at(-2);
      if (kind === "system" && isJoined(grapheme) && previous) {
        if (previous.kind === "system" && isJoined(previous.text)) {
          previous.text += grapheme;
          continue;
        }
        if (previous.text === " " && beforeSpace?.kind === "system" && isJoined(beforeSpace.text)) {
          tokens.pop();
          beforeSpace.text += ` ${grapheme}`;
          continue;
        }
      }
      tokens.push(token);
    }
    id++; // the line break
    return tokens;
  });
}

function isMonospace(font: opentype.Font): boolean {
  return font.charToGlyph("i").advanceWidth === font.charToGlyph("M").advanceWidth;
}

/** Draw every character that `font` lacks. Fast when there is none. */
export async function loadMissingGlyphs(text: string, font: opentype.Font): Promise<Map<string, GlyphArt>> {
  const missing = tokenize(text, font).flat().filter((token) => token.kind !== "font");
  const monospace = missing.length > 0 && isMonospace(font);
  const glyphs = new Map<string, GlyphArt>();
  await Promise.all(missing.map(async ({ text: character, kind }) => {
    const art = await loadGlyphArt(character, kind as "emoji" | "system", monospace).catch(() => null);
    if (art) glyphs.set(character, art);
  }));
  return glyphs;
}

/** Find which letter each glyph comes from, since fonts may merge letters ("fi"). */
function findOwners(font: opentype.Font, letters: string[], glyphs: opentype.Glyph[]): number[] {
  const alone = letters.map((letter) => font.stringToGlyphs(letter).map((g) => g.index));
  const owners: number[] = [];
  let letter = 0;
  while (owners.length < glyphs.length) {
    const at = owners.length;
    const current = Math.min(letter, letters.length - 1);
    const own = alone[current] ?? [];
    if (own.every((index, i) => glyphs[at + i]?.index === index)) {
      owners.push(...own.map(() => current));
      letter++;
      continue;
    }
    owners.push(current);
    letter++;
    const next = glyphs[at + 1]?.index;
    while (letters.length - letter > glyphs.length - at - 1 && alone[letter]?.[0] !== next) letter++;
  }
  return owners;
}

// ---------------------------------------------------------------------------
// Layout
// ---------------------------------------------------------------------------

interface Placed {
  id: number;
  label: string;
  x: number;
  y: number;
  size: number;
  glyph?: opentype.Glyph;
  art?: GlyphArt;
}

const escapeAttribute = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

/** Convert text to an SVG with one part per letter. Line breaks start new lines. */
export function textToSvg(
  text: string,
  font: opentype.Font,
  { align = "center", letterSpacing = 0, lineHeight = 1.1, styles = {}, glyphs }: TextLayoutOptions = {}
): string {
  const em = 1 / (font.unitsPerEm || 1000);
  const cell = isMonospace(font) ? (font.charToGlyph("M").advanceWidth ?? 0) * em : 0;
  const sizeOf = (id: number) => Math.min(10, Math.max(0.05, styles[id]?.size ?? 1));

  // Lay everything out at size 1, then scale the whole block to fit
  let baseline = 0;
  const lines = tokenize(text, font).map((tokens, row) => {
    const placed: Placed[] = [];
    let x = 0;
    let tallest = 0;
    for (let i = 0; i < tokens.length; ) {
      const { id, kind, text: character } = tokens[i];
      const art = kind === "font" ? undefined : glyphs?.get(character);
      if (art) {
        const size = sizeOf(id);
        // Drawings follow the grid of monospace fonts, or ASCII art falls apart
        const advance = cell ? cell * Math.max(1, Math.round((art.advance * 0.8) / cell)) : art.advance;
        placed.push({ id, label: character, x: x + ((advance - art.advance) / 2) * size, y: 0, size, art });
        x += (advance + letterSpacing) * size;
        tallest = Math.max(tallest, size);
        i++;
        continue;
      }
      // Shape neighbors together, for kerning and ligatures
      let end = i + 1;
      while (end < tokens.length && !glyphs?.has(tokens[end].text)) end++;
      const run = tokens.slice(i, end);
      const letters = run.map((token) => token.text);
      const shaped = font.stringToGlyphs(letters.join(""));
      const owners = findOwners(font, letters, shaped);
      shaped.forEach((glyph, k) => {
        const owner = run[owners[k]];
        const size = sizeOf(owner.id);
        const label = letters.slice(owners[k], Math.max(owners[k] + 1, owners[k + 1] ?? letters.length)).join("");
        placed.push({ id: owner.id, label, x, y: 0, size, glyph });
        const kerning = k < shaped.length - 1 ? font.getKerningValue(glyph, shaped[k + 1]) * em : 0;
        x += ((glyph.advanceWidth || 0) * em + kerning + letterSpacing) * size;
        tallest = Math.max(tallest, size);
      });
      i = end;
    }
    if (row > 0) baseline += lineHeight * (tallest || 1);
    for (const item of placed) item.y = baseline;
    return { placed, width: x - (placed.length ? letterSpacing * placed[placed.length - 1].size : 0) };
  });
  const blockWidth = Math.max(...lines.map((l) => l.width));
  const shift = align === "left" ? 0 : align === "right" ? 1 : 0.5;

  const drawn: (Placed & { box: [number, number, number, number] })[] = [];
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const { placed, width } of lines) {
    for (const item of placed) {
      let box: [number, number, number, number];
      if (item.art) box = item.art.box;
      else {
        const path = item.glyph!.getPath(0, 0, 1000);
        if (path.commands.length === 0) continue;
        const b = path.getBoundingBox();
        box = [b.x1 / 1000, b.y1 / 1000, b.x2 / 1000, b.y2 / 1000];
      }
      const x = item.x + (blockWidth - width) * shift;
      drawn.push({ ...item, x, box });
      x1 = Math.min(x1, x + box[0] * item.size);
      y1 = Math.min(y1, item.y + box[1] * item.size);
      x2 = Math.max(x2, x + box[2] * item.size);
      y2 = Math.max(y2, item.y + box[3] * item.size);
    }
  }
  if (!(x2 > x1) || !(y2 > y1)) return "";

  const fontSize = Math.min(TEXT_AREA, TEXT_AREA / Math.max(x2 - x1, y2 - y1));
  const offsetX = CANVAS_SIZE / 2 - ((x1 + x2) / 2) * fontSize;
  const offsetY = CANVAS_SIZE / 2 - ((y1 + y2) / 2) * fontSize;
  const round = (n: number) => Math.round(n * 1e5) / 1e5;

  const letters = drawn.map(({ id, label, x, y, size, glyph, art }) => {
    const part = `data-part="${id}" data-label="${escapeAttribute(label)}"`;
    const scale = fontSize * size;
    if (glyph) {
      const d = glyph.getPath(x * fontSize + offsetX, y * fontSize + offsetY, scale).toPathData(3);
      return `<path ${part} data-main-color="" d="${d}" fill="#000000"/>`;
    }
    const left = x * fontSize + offsetX + art!.x * scale;
    const top = y * fontSize + offsetY + art!.y * scale;
    return `<g ${part} transform="translate(${round(left)} ${round(top)}) scale(${round(art!.scale * scale)})">${art!.markup}</g>`;
  });

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${CANVAS_SIZE}" height="${CANVAS_SIZE}" viewBox="0 0 ${CANVAS_SIZE} ${CANVAS_SIZE}">${letters.join("")}</svg>`;
}

/** Text as SVG, updated once its font and its missing characters are ready. */
export function useTextSvg(
  text: string,
  font: opentype.Font | null,
  { align, letterSpacing, lineHeight, styles }: Omit<TextLayoutOptions, "glyphs"> = {}
): string {
  const [loaded, setLoaded] = useState<{ text: string; font: opentype.Font; glyphs: Map<string, GlyphArt> } | null>(null);
  useEffect(() => {
    if (!font) return;
    let cancelled = false;
    void loadMissingGlyphs(text, font).then((glyphs) => {
      if (!cancelled) setLoaded({ text, font, glyphs });
    });
    return () => { cancelled = true; };
  }, [text, font]);

  // Only sizes move letters: a new color must not lay the text out again
  const sizes = JSON.stringify(Object.entries(styles ?? {}).flatMap(([id, { size }]) => (size === undefined ? [] : [[id, { size }]])));
  return useMemo(
    () => loaded
      ? textToSvg(loaded.text, loaded.font, { align, letterSpacing, lineHeight, glyphs: loaded.glyphs, styles: Object.fromEntries(JSON.parse(sizes)) })
      : "",
    [loaded, align, letterSpacing, lineHeight, sizes]
  );
}
