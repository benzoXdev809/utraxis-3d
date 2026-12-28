import { describe, expect, it } from "vitest";
import { applyShape, buildSvgGeometry, getExtrusionDepth } from "../src/geometry";
import { traceImage, type PixelImage, type TraceOptions } from "../src/trace";
import { draw, inspect } from "./helpers";

const WHITE: [number, number, number] = [255, 255, 255];
const BLACK: [number, number, number] = [0, 0, 0];

async function measure(image: PixelImage, options?: TraceOptions) {
  const markup = await traceImage(image, options);
  const shape = await buildSvgGeometry(markup, { smoothness: 1, bevel: 0 });
  if (!shape) return { markup, area: 0, width: 0, height: 0, report: null };
  applyShape(shape, 1);
  const report = inspect(shape.geometry);
  return { markup, area: report.volume / getExtrusionDepth(shape, 1), width: report.size.x, height: report.size.y, report };
}

const disc = (r: number, inside = BLACK, outside: [number, number, number, number?] = WHITE) =>
  draw(400, 300, (x, y) => (Math.hypot(x - 200, y - 150) < r ? inside : outside));

describe("shape mode", () => {
  it("traces a disc within 0.5% of its area, with few curves", async () => {
    const { area, markup, report } = await measure(disc(100));
    expect(Math.abs(area / (Math.PI * 1e4) - 1)).toBeLessThan(0.005);
    expect((markup.match(/[CL]/g) ?? []).length).toBeLessThan(24);
    expect(report!.openEdges).toBe(0);
  });

  it("keeps sharp corners sharp", async () => {
    const square = draw(300, 300, (x, y) => (x > 50 && x < 250 && y > 80 && y < 220 ? BLACK : WHITE));
    const { area, width, height, markup } = await measure(square);
    expect(width).toBeCloseTo(200, 0);
    expect(height).toBeCloseTo(140, 0);
    expect(Math.abs(area / 28000 - 1)).toBeLessThan(0.003);
    expect((markup.match(/L/g) ?? []).length).toBe(4);
    expect(markup).not.toMatch(/C[-\d]/);
  });

  it("works with any subject and background color", async () => {
    for (const image of [disc(100, WHITE, BLACK), disc(100, [250, 220, 40], WHITE), disc(100, [200, 30, 30], [20, 60, 200])]) {
      expect(Math.abs((await measure(image)).area / (Math.PI * 1e4) - 1)).toBeLessThan(0.01);
    }
  });

  it("uses transparency when there is some", async () => {
    const { area } = await measure(disc(100, WHITE, [255, 255, 255, 0]));
    expect(Math.abs(area / (Math.PI * 1e4) - 1)).toBeLessThan(0.01);
  });

  it("cuts holes and inverts", async () => {
    const ring = draw(400, 400, (x, y) => {
      const d = Math.hypot(x - 200, y - 200);
      return d < 150 && d > 60 ? BLACK : WHITE;
    });
    const expected = Math.PI * (150 ** 2 - 60 ** 2);
    expect(Math.abs((await measure(ring)).area / expected - 1)).toBeLessThan(0.005);
    expect(Math.abs((await measure(ring, { invert: true })).area / (160000 - expected) - 1)).toBeLessThan(0.005);
  });

  it("ignores specks, and plain or invalid images", async () => {
    const speck = draw(200, 200, (x, y) => (x > 50 && x < 52 && y > 50 && y < 52 ? BLACK : WHITE));
    expect(await traceImage(speck)).toBe("");
    expect(await traceImage(draw(100, 100, () => WHITE))).toBe("");
    expect(await traceImage({ width: 0, height: 0, data: new Uint8ClampedArray() })).toBe("");
  });

  it("keeps pixel art exact", async () => {
    const art = draw(16, 16, (x, y) => ((x | 0) % 4 < 2 && (y | 0) > 3 && y < 12 ? BLACK : WHITE));
    const { area, report } = await measure(art);
    expect(area).toBeCloseTo(8 * 8, 3);
    expect(report!.openEdges).toBe(0);
  });
});

it("traces the default pixel art into a watertight solid", async () => {
  const rows = ["0000100000010000", "0000010000100000", "0000111111110000", "0001101111011000", "0011111111111100", "0010111111110100", "0010100000010100", "0000011001100000"];
  const invader = draw(16, 8, (x, y) => (rows[y | 0][x | 0] === "1" ? BLACK : WHITE));
  const { area, report } = await measure(invader);
  expect(area).toBeCloseTo(rows.join("").replace(/0/g, "").length, 2);
  expect(report!.openEdges).toBe(0);
});

describe("colors mode", () => {
  it("does not lay a color under shapes it does not touch", async () => {
    const apart = draw(400, 200, (x, y) => {
      if (x > 30 && x < 180 && y > 30 && y < 170) return [0, 170, 68];
      return Math.hypot(x - 290, y - 100) < 60 ? [255, 136, 0] : WHITE;
    });
    const markup = await traceImage(apart, { mode: "colors" });
    const paths = [...markup.matchAll(/d="([^"]+)"/g)].map((m) => m[1]);
    expect(paths).toHaveLength(2);
    // One outline each: the square is not repeated under the disc, nor the disc under the square
    for (const path of paths) expect(path.match(/M/g)).toHaveLength(1);
  });

  const flag = draw(300, 200, (x) => (x < 100 ? [0, 85, 164] : x < 200 ? [255, 255, 255] : [239, 65, 53]));

  it("finds the right colors, without the blends between them", async () => {
    const markup = await traceImage(flag, { mode: "colors", colors: 8 });
    const colors = [...markup.matchAll(/fill="(#\w+)"/g)].map((m) => m[1]).sort();
    expect(colors).toEqual(["#0055a4", "#ef4135", "#ffffff"]);
  });

  it("cuts the background out, or keeps it", async () => {
    const logo = draw(300, 300, (x, y) =>
      Math.hypot(x - 110, y - 150) < 60 ? [220, 0, 0] : Math.hypot(x - 200, y - 150) < 40 ? [0, 0, 220] : WHITE);
    const cut = await measure(logo, { mode: "colors" });
    expect((cut.markup.match(/<path/g) ?? []).length).toBe(2);
    expect(cut.width).toBeLessThan(200);
    const kept = await measure(logo, { mode: "colors", background: true });
    expect((kept.markup.match(/<path/g) ?? []).length).toBe(3);
    expect(kept.width).toBeCloseTo(300, 0);
  });

  it("respects the color limit on photos and stops when cancelled", async () => {
    const photo = draw(200, 200, (x, y) => [x * 1.2, y * 1.2, 128 + 100 * Math.sin((x + y) / 20)]);
    const markup = await traceImage(photo, { mode: "colors", colors: 5 });
    const layers = (markup.match(/<path/g) ?? []).length;
    expect(layers).toBeGreaterThan(2);
    expect(layers).toBeLessThanOrEqual(5);
    expect(await traceImage(photo, { mode: "colors" }, { isCancelled: () => true })).toBe("");
  });
});
