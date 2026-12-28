import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync, existsSync, readdirSync } from "node:fs";
import path from "node:path";
import * as opentype from "opentype.js";
import { applyColors, applyShape, buildSvgGeometry, getPartBounds, partOfVertex, type SvgGeometry } from "../src/geometry";
import { isEmoji, splitGraphemes } from "../src/glyphs";
import { loadMissingGlyphs, textToSvg } from "../src/use-font";
import { cleanPicture, traceImage } from "../src/trace";
import { draw, inspect } from "./helpers";

/** What is drawn: hidden parts are out of the draw range, not of the buffers */
function visible({ geometry }: SvgGeometry) {
  const copy = geometry.clone();
  copy.setIndex(Array.from(geometry.index!.array.slice(0, geometry.drawRange.count)));
  return inspect(copy);
}

const ROW = `<svg xmlns="http://www.w3.org/2000/svg">
  <rect id="left" x="0" y="0" width="10" height="10" fill="#ff0000"/>
  <circle cx="25" cy="5" r="5" fill="#00ff00" stroke="#0000ff" stroke-width="1"/>
  <rect x="40" y="0" width="10" height="10"/>
</svg>`;
const build = async (svg: string, options = {}) => (await buildSvgGeometry(svg, { smoothness: 0.4, layered: true, ...options }))!;

describe("parts", () => {
  it("makes one part per element, stroke included", async () => {
    const shape = await build(ROW);
    expect(shape.parts).toEqual([
      { id: 0, color: "#ff0000", label: "left" },
      { id: 1, color: "#00ff00", label: undefined },
      { id: 2, color: "#000", label: undefined },
    ]);
    expect(shape.ranges.map((r) => r.part)).toEqual([0, 1, 1, 2]);
  });

  it("changes the size, depth and visibility of one part only, and stays watertight", async () => {
    const shape = await build(ROW);
    applyShape(shape, 1);
    const before = [0, 1, 2].map((id) => getPartBounds(shape, id, 1));
    const styles = { 0: { size: 2, depth: 3 }, 1: { hidden: true } };
    applyShape(shape, 1, styles);
    const report = visible(shape);
    expect(report.openEdges).toBe(0);
    expect(report.badNormals).toBe(0);
    expect(report.volume).toBeGreaterThan(0);

    const grown = getPartBounds(shape, 0, 1, styles[0]);
    expect(grown.max.x - grown.min.x).toBeCloseTo(2 * (before[0].max.x - before[0].min.x), 4);
    expect(grown.max.z).toBeGreaterThan(before[0].max.z * 2);
    expect(grown.min.x + grown.max.x).toBeCloseTo(before[0].min.x + before[0].max.x, 4);
    expect(getPartBounds(shape, 2, 1).equals(before[2])).toBe(true);

    applyShape(shape, 1);
    expect(shape.geometry.drawRange.count).toBe(shape.triangles.length);
  });

  it("finds the part under a vertex", async () => {
    const shape = await build(ROW);
    for (const { part, start, count } of shape.ranges) {
      expect(partOfVertex(shape, start)).toBe(part);
      expect(partOfVertex(shape, start + count - 1)).toBe(part);
    }
    expect(partOfVertex(shape, shape.flags.length)).toBeNull();
  });

  it("colors parts over the original and the main color", async () => {
    const shape = await build(ROW);
    applyColors(shape, { original: false, main: "#ffffff", styles: { 2: { color: "#ff0000" } } });
    const color = shape.geometry.attributes.color;
    const at = (range: number) => [0, 1, 2].map((k) => color.array[shape.ranges[range].start * 3 + k]);
    expect(at(0)).toEqual([1, 1, 1]);
    expect(at(3)).toEqual([1, 0, 0]);
  });

  it("only lifts shapes that overlap", async () => {
    const row = Array.from({ length: 40 }, (_, i) => `<rect x="${i * 20}" width="10" height="10"/>`).join("");
    const flat = await build(`<svg xmlns="http://www.w3.org/2000/svg">${row}</svg>`);
    const alone = await build(`<svg xmlns="http://www.w3.org/2000/svg">${row}</svg>`, { layered: false });
    expect(flat.extraDepth).toBeCloseTo(alone.extraDepth, 6);
    const stacked = await build(`<svg xmlns="http://www.w3.org/2000/svg"><rect width="10" height="10"/><rect x="2" y="2" width="5" height="5"/></svg>`);
    expect(getPartBounds(stacked, 1, 1).max.z).toBeGreaterThan(getPartBounds(stacked, 0, 1).max.z);
  });
});

describe("pictures", () => {
  // A red disc on white, antialiased
  const disc = draw(200, 200, (x, y) => (Math.hypot(x - 100, y - 100) < 60 ? [220, 20, 20] : [255, 255, 255]));

  it("replaces blended pixels around the subject by its own color", () => {
    const { data } = cleanPicture(disc);
    for (let a = 0; a < 360; a += 5) {
      const x = Math.round(100 + 61 * Math.cos((a * Math.PI) / 180));
      const y = Math.round(100 + 61 * Math.sin((a * Math.PI) / 180));
      expect([...data.slice((y * 200 + x) * 4, (y * 200 + x) * 4 + 4)]).toEqual([220, 20, 20, 255]);
    }
  });

  it("cuts a subject out, but keeps a full photo whole", async () => {
    const cut = await build(await traceImage(disc, { mode: "photo" }), { picture: { width: 200, height: 200 } });
    expect(cut.sizeX).toBeLessThan(130);
    const photo = draw(120, 80, (x, y) => [128 + 120 * Math.sin(x / 5), 128 + 120 * Math.cos(y / 7), 128 + 120 * Math.sin((x + y) / 9)]);
    const whole = await build(await traceImage(photo, { mode: "photo" }), { picture: { width: 120, height: 80 }, bevel: 0 });
    expect(whole.sizeX).toBeCloseTo(120, 3);
    const uv = whole.geometry.attributes.uv.array;
    expect(Math.min(...uv)).toBeGreaterThan(-0.01);
    expect(Math.max(...uv)).toBeLessThan(1.01);
  });
});

/** Downloaded by the desktop build */
const FONTS = path.resolve("../desktop/.cache/fonts");
const hasFonts = existsSync(FONTS);
const load = (name: string) => {
  const file = readFileSync(path.join(FONTS, name));
  return opentype.parse(file.buffer.slice(file.byteOffset, file.byteOffset + file.length) as ArrayBuffer);
};
const labels = (svg: string) => [...svg.matchAll(/data-part="(\d+)" data-label="([^"]*)"/g)].map(([, id, label]) => `${id}${label}`);

describe("characters", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("counts letters like people do", () => {
    expect(splitGraphemes("e\u0301👨‍👩‍👧🇫🇷")).toHaveLength(3);
    expect(isEmoji("🚀")).toBe(true);
    expect(isEmoji("❤️")).toBe(true);
    expect(["A", "3", "#", "é", "★", "©"].some(isEmoji)).toBe(false);
  });

  it.runIf(hasFonts)("gives every letter its own part, across lines", () => {
    const font = load("Rubik-Mono-One.ttf");
    expect(labels(textToSvg("AB C\nD", font))).toEqual(["0A", "1B", "3C", "5D"]);
  });

  it.runIf(hasFonts)("keeps ligatures in one part and the next letters in place", () => {
    const font = load("DM-Sans.ttf");
    const found = labels(textToSvg("office", font));
    expect(found.map((f) => f.slice(1)).join("")).toBe("office");
    expect(found.at(-1)).toBe("5e");
    expect(found.length).toBeLessThan(6);
  });

  it.runIf(hasFonts)("makes one letter bigger and moves the others away", async () => {
    const font = load("Rubik-Mono-One.ttf");
    const box = async (styles = {}) => {
      const shape = await build(textToSvg("III", font, { styles }));
      return [0, 1, 2].map((id) => getPartBounds(shape, id, 1));
    };
    const [a, b, c] = await box({ 1: { size: 2 } });
    const width = (r: typeof a) => r.max.x - r.min.x;
    expect(width(b) / width(a)).toBeGreaterThan(1.8);
    expect(b.min.x).toBeGreaterThan(a.max.x);
    expect(c.min.x).toBeGreaterThan(b.max.x);
    expect(b.max.y).toBeCloseTo(a.max.y, 0);
  });

  it.runIf(hasFonts)("draws emoji from their vector files, in color", async () => {
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      asked.push(url.split("/").at(-1)!);
      return new Response('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36"><circle cx="18" cy="18" r="18" fill="#FFCC4D"/><circle cx="12" cy="14" r="3" fill="#664500"/></svg>');
    });
    const font = load("Rubik-Mono-One.ttf");
    const glyphs = await loadMissingGlyphs("A❤️👩‍🚀🇫🇷", font);
    expect(asked.sort()).toEqual(["1f1eb-1f1f7.svg", "1f469-200d-1f680.svg", "2764.svg"]);
    const shape = await build(textToSvg("A❤️", font, { glyphs }));
    expect(shape.parts).toEqual([{ id: 0, color: null, label: "A" }, { id: 1, color: "#FFCC4D", label: "❤️" }]);
    applyShape(shape, 1);
    expect(visible(shape).openEdges).toBe(0);
  });

  it.runIf(hasFonts)("extrudes the whole keyboard with every built-in font", async () => {
    const ascii = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i));
    const text = [0, 24, 48, 72].map((i) => ascii.slice(i, i + 24).join("")).join("\n");
    for (const name of readdirSync(FONTS)) {
      const font = load(name);
      const svg = textToSvg(text, font);
      const shape = await build(svg, { smoothness: 0 });
      applyShape(shape, 1);
      const report = visible(shape);
      expect(report.openEdges, name).toBe(0);
      expect(report.badNormals, name).toBeLessThan(report.triangles / 1000);
      expect(labels(svg).length, name).toBeGreaterThan(80);
    }
  }, 60_000);
});
