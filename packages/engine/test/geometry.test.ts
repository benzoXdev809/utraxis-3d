import { describe, expect, it, vi } from "vitest";
import { applyShape, applyColors, buildSvgGeometry, getExtrusionDepth, type SvgGeometry } from "../src/geometry";
import { inspect } from "./helpers";

const svg = (content: string, attributes = 'viewBox="0 0 100 100"') =>
  `<svg xmlns="http://www.w3.org/2000/svg" ${attributes}>${content}</svg>`;

async function build(markup: string, options: { bevel?: number; smoothness?: number; layered?: boolean } = {}) {
  const shape = await buildSvgGeometry(markup, { smoothness: 0.6, bevel: 0, ...options });
  if (shape) applyShape(shape, 1);
  return shape as SvgGeometry;
}

const SHAPES: Record<string, string> = {
  square: '<rect x="20" y="20" width="60" height="60"/>',
  circle: '<circle cx="50" cy="50" r="40"/>',
  ring: '<path fill-rule="evenodd" d="M10 50a40 40 0 1 0 80 0a40 40 0 1 0-80 0M30 50a20 20 0 1 0 40 0a20 20 0 1 0-40 0"/>',
  star: '<path d="M50 5l13 28 31 4-23 21 6 31-27-15-27 15 6-31L6 37l31-4z"/>',
  stroke: '<path d="M20 80C20 20 80 20 80 80" fill="none" stroke="#000" stroke-width="8" stroke-linecap="round"/>',
  steps: '<path d="M10 10h20v20h20v20h20v20h20v20H10z"/>',
  pixels: '<path d="M10 10h10v10h-10zM20 10h10v10h-10zM10 20h30v10h-30zM30 30h10v10h-10zM50 10h30v10h-10v10h-10v-10h-10z"/>',
};

describe("extruded shapes", () => {
  for (const [name, content] of Object.entries(SHAPES)) {
    for (const bevel of [0, 0.4]) {
      it(`${name} (bevel ${bevel}) is a clean, watertight solid`, async () => {
        const report = inspect((await build(svg(content), { bevel })).geometry);
        expect(report.openEdges).toBe(0);
        expect(report.volume).toBeGreaterThan(0);
        expect(report.badNormals).toBe(0);
      });
    }
  }

  it("has the exact volume of a square", async () => {
    const shape = await build(svg(SHAPES.square));
    expect(inspect(shape.geometry).volume).toBeCloseTo(60 * 60 * getExtrusionDepth(shape, 1), 1);
  });

  it("is within 0.1% of a true circle", async () => {
    const shape = await build(svg(SHAPES.circle));
    const area = inspect(shape.geometry).volume / getExtrusionDepth(shape, 1);
    expect(Math.abs(area / (Math.PI * 1600) - 1)).toBeLessThan(0.001);
  });

  it("extrudes strokes at their real width", async () => {
    const line = '<path d="M10 50h80" stroke="#000" stroke-width="10"/>';
    const { size } = inspect((await build(svg(line))).geometry);
    expect(size.x).toBeCloseTo(80, 2);
    expect(size.y).toBeCloseTo(10, 2);
    const scaled = inspect((await build(svg(`<g transform="scale(.5)">${line}</g>`))).geometry).size;
    expect(scaled.y).toBeCloseTo(5, 2);
  });

  it("stretches a part across and up, and stays clean", async () => {
    const shape = await build(svg(SHAPES.circle), { bevel: 0.4 });
    const before = inspect(shape.geometry);
    applyShape(shape, 1, { 0: { stretchX: 2, stretchY: 0.5, turn: 0 } });
    const after = inspect(shape.geometry);
    expect(after.size.x).toBeCloseTo(before.size.x * 2, 3);
    expect(after.size.y).toBeCloseTo(before.size.y * 0.5, 3);
    expect(after.openEdges).toBe(0);
    expect(after.badNormals).toBe(0);
  });

  it("changes depth in place", async () => {
    const shape = await build(svg(SHAPES.square));
    const before = shape.geometry;
    applyShape(shape, 5);
    expect(shape.geometry).toBe(before);
    expect(inspect(before).size.z).toBeCloseTo(getExtrusionDepth(shape, 5), 3);
  });

  it("stays light: triangle budgets", async () => {
    expect(inspect((await build(svg(SHAPES.square))).geometry).triangles).toBe(12);
    expect(inspect((await build(svg(SHAPES.circle), { bevel: undefined })).geometry).triangles).toBeLessThan(4000);
  });
});

describe("svg support", () => {
  it.each([
    ["just short of a turn, clockwise", "M50 20a30 30 0 1 1-.01 0Z"],
    ["just short of a turn, the other way", "M50 20a30 30 0 1 0 .01 0Z"],
    ["in two halves", "M50 20a30 30 0 0 1 0 60a30 30 0 0 1 0-60Z"],
  ])("draws a circle written as an arc %s", async (_, d) => {
    const disc = Math.PI * 30 ** 2;
    const ring = Math.PI * (33 ** 2 - 27 ** 2);
    for (const [paint, area] of [['fill="#000"', disc], ['fill="none" stroke="#000" stroke-width="6"', ring]] as const) {
      const shape = await build(svg(`<path d="${d}" ${paint}/>`));
      const { volume, openEdges } = inspect(shape.geometry);
      expect(openEdges).toBe(0);
      expect(volume / getExtrusionDepth(shape, 1) / area).toBeCloseTo(1, 1);
    }
  });

  it("ignores hidden artwork, masks and backgrounds", async () => {
    const markup = svg(`
      <defs><clipPath id="c"><rect width="100" height="100"/></clipPath></defs>
      <mask id="m"><rect width="100" height="100" fill="#fff"/></mask>
      <rect width="100" height="100" fill="#fff"/>
      <g display="none"><rect x="0" y="0" width="99" height="99"/></g>
      <rect x="40" y="40" width="20" height="10"/>`);
    const { size } = inspect((await build(markup)).geometry);
    expect(size.x).toBeCloseTo(20, 3);
    expect(size.y).toBeCloseTo(10, 3);
  });

  it("keeps an icon that is a full square", async () => {
    expect(await build(svg('<rect width="100" height="100"/>'))).not.toBeNull();
  });

  it("reads flat colors, gradients and currentColor", async () => {
    const shape = await build(svg(`
      <linearGradient id="g"><stop stop-color="#ff0000"/><stop offset="1" stop-color="#ff0000"/></linearGradient>
      <rect width="10" height="10" fill="#0000ff"/><rect x="20" width="10" height="10" fill="url(#g)"/>
      <rect x="40" width="10" height="10" fill="currentColor"/>`), { layered: true });
    expect(shape.ranges.map((r) => r.color)).toEqual(["#0000ff", "#ff0000", null]);
    applyColors(shape, { original: true, main: "#00ff00" });
    const last = shape.ranges[2].start;
    expect(shape.geometry.attributes.color.getY(last)).toBeCloseTo(1);
    applyColors(shape, null);
    expect(shape.geometry.attributes.color).toBeUndefined();
  });

  it("returns nothing for empty artwork and rejects broken markup", async () => {
    expect(await build(svg(""))).toBeNull();
    await expect(build("<svg><path d='M0 0'")).rejects.toThrow(/not valid/);
  });

  it("stops when cancelled", async () => {
    expect(await buildSvgGeometry(svg(SHAPES.circle), { smoothness: 1 }, { isCancelled: () => true })).toBeNull();
  });
});

describe("the main color", () => {
  const colorsOf = async (content: string) => (await build(svg(content), { layered: true })).parts.map(({ color }) => color);

  it("is followed by currentColor, without a word in the console", async () => {
    const said = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await colorsOf('<rect x="5" y="5" width="30" height="30" fill="currentColor"/><path d="M50 50H90V60" fill="none" stroke=\'currentcolor\' stroke-width="4"/>')).toEqual([null, null]);
    expect(said).not.toHaveBeenCalled();
    said.mockRestore();
  });

  it("is followed through a style and a group, and black stays black", async () => {
    const square = (x: number, attributes: string) => `<rect x="${x}" y="5" width="20" height="30" ${attributes}/>`;
    expect(await colorsOf(`${square(5, 'style="fill:currentColor"')}<g fill="currentColor">${square(35, "")}</g>${square(65, 'fill="hsl(0,0%,0%)"')}`))
      .toEqual([null, null, "hsl(0,0%,0%)"]);
  });
});
