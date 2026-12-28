import { describe, expect, it } from "vitest";
import { buildSvgGeometry } from "../../engine/src/geometry";
import { inspect } from "../../engine/test/helpers";
import { defaultProject, parseProject } from "@/lib/project";
import {
  SKETCH_TOOLS, itemAt, parseSketch, removeItem, shapesOf, simplify, sketchToSvg, symmetryOf, type SketchItem,
} from "@/lib/sketch";

const item = (patch: Partial<SketchItem>): SketchItem => ({
  tool: "pen", color: "#ff0000", width: 40, fill: false, mirror: false, radial: 1, points: [100, 100, 300, 200], ...patch,
});
const WIGGLE = [100, 500, 200, 400, 300, 600, 400, 450, 450, 500];

const build = async (items: SketchItem[]) =>
  (await buildSvgGeometry(sketchToSvg(items), { smoothness: 0.4, layered: true }))!;

describe("a drawing as a shape", () => {
  it("gives every stroke its own part, whatever the tool, filled or not", async () => {
    const items = SKETCH_TOOLS.flatMap((tool, i) => [false, true].map((fill) => item({
      tool, fill,
      points: tool === "pen" || tool === "lasso" || tool === "poly" || tool === "curve"
        ? WIGGLE.map((value, k) => (k % 2 ? value - 350 + i * 100 : value + (fill ? 450 : 0)))
        : [100 + (fill ? 450 : 0), 60 + i * 130, 260 + (fill ? 450 : 0), 160 + i * 130],
    })));
    const shape = await build(items);
    expect(shape.parts).toHaveLength(items.length);
    const report = inspect(shape.geometry);
    expect(report.openEdges).toBe(0);
    expect(report.volume).toBeGreaterThan(0);
  });

  it("makes one part of a stroke and all of its reflections", async () => {
    const items = [item({ points: WIGGLE, mirror: true, radial: 5 }), item({ tool: "ellipse", fill: true, points: [450, 450, 550, 550] })];
    expect(shapesOf(items[0])).toHaveLength(10);
    const shape = await build(items);
    expect(shape.parts).toHaveLength(2);
    expect(inspect(shape.geometry).openEdges).toBe(0);
  });

  it("draws a click as a dot", async () => {
    const shape = await build([item({ points: [500, 500] }), item({})]);
    expect(shape.parts).toHaveLength(2);
    expect(inspect(shape.geometry).openEdges).toBe(0);
  });

  it("keeps a rectangle as large as the pad", async () => {
    const shape = await build([item({ tool: "rect", fill: true, points: [0, 0, 1000, 1000] }), item({})]);
    expect(shape.parts).toHaveLength(2);
  });

  it("builds square tips: ends that reach further, sharp corners and square dots", async () => {
    const corner = item({ points: [200, 200, 600, 200, 600, 600], tool: "poly" });
    const line = item({ tool: "line", points: [200, 800, 600, 800], width: 80 });
    const dot = item({ points: [800, 800], width: 80 });
    const area = async (items: SketchItem[]) => inspect((await build(items)).geometry).volume;
    for (const drawn of [corner, line, dot]) {
      const [round, square] = [await area([drawn, item({})]), await area([{ ...drawn, tip: "square" }, item({})])];
      expect(square).toBeGreaterThan(round);
    }
    const shape = await build([corner, line, dot].map((drawn) => ({ ...drawn, tip: "square" as const })));
    expect(shape.parts).toHaveLength(3);
    expect(inspect(shape.geometry).openEdges).toBe(0);
  });

  it("keeps the tip in a project file, and nothing else in its place", () => {
    const sketch = [item({ tip: "square" }), item({}), { ...item({}), tip: "oval" }];
    expect(parseSketch(JSON.parse(JSON.stringify(sketch))).map((entry) => entry.tip)).toEqual(["square", undefined, undefined]);
  });

  it("is empty without strokes", () => {
    expect(sketchToSvg([])).toBe("");
  });
});

describe("drawing tools", () => {
  it("smooths a shaky line without moving its ends", () => {
    const shaky = Array.from({ length: 100 }, (_, i) => [i * 5, 500 + (i % 2)]).flat();
    const smooth = simplify(shaky);
    expect(smooth.length).toBeLessThan(10);
    expect(smooth.slice(0, 2)).toEqual([0, 500]);
    expect(smooth.slice(-2)).toEqual(shaky.slice(-2));
  });

  it("reflects and turns around the middle of the pad", () => {
    const points = symmetryOf({ mirror: true, radial: 4 }).map((move) => move([700, 350]).map(Math.round));
    expect(new Set(points.map(String)).size).toBe(8);
    expect(points).toContainEqual([300, 350]);
    expect(points).toContainEqual([300, 650]);
  });

  it("finds the stroke under the pointer, reflections and inside of filled shapes included", () => {
    const items = [item({ tool: "rect", fill: true, points: [100, 100, 400, 400] }), item({ points: [600, 600, 900, 600], mirror: true })];
    expect(itemAt(items, [250, 250])).toBe(0);
    expect(itemAt(items, [700, 605])).toBe(1);
    expect(itemAt(items, [250, 600])).toBe(1);
    expect(itemAt(items, [500, 900])).toBe(-1);
  });

  it("keeps colors and paint on their strokes when one is erased", () => {
    const at = (part: number) => [part, 0.5, 0.5, 1, 0, 0, 1];
    const styles = { 0: { color: "#111111" }, 1: { color: "#222222" }, 2: { color: "#333333" } };
    const paint = [{ tool: "cut" as const, points: [...at(1), ...at(2), ...at(100_002)] }, { tool: "cut" as const, points: at(1) }];
    const rest = removeItem([item({}), item({}), item({})], 1, styles, paint);
    expect(rest.items).toHaveLength(2);
    expect(rest.styles).toEqual({ 0: { color: "#111111" }, 1: { color: "#333333" } });
    expect(rest.paint).toEqual([{ tool: "cut", points: [...at(1), ...at(100_001)] }]);
  });
});

describe("drawings in a project", () => {
  it("rejects what is not a drawing", () => {
    const good = item({});
    expect(parseSketch([good, null, { tool: "spray" }, { ...good, color: "red" }, { ...good, points: [1] }, { ...good, points: [1, "2"] }])).toEqual([good]);
    expect(parseSketch([{ ...good, width: 1e9, radial: 99, points: [1e9, -1e9] }])[0]).toMatchObject({ width: 160, radial: 12, points: [2000, -1000] });
    expect(parseSketch("nope")).toEqual([]);
  });

  it("keeps the pixel grid for projects made before the free pad", () => {
    const { sketchMode, sketch, ...old } = defaultProject;
    expect(parseProject({ ...old, inputTab: "draw" }).sketchMode).toBe("pixel");
    expect(parseProject({ ...old, pixels: "1".repeat(256) }).sketchMode).toBe("pixel");
    expect(parseProject({ ...old, inputTab: "text" }).sketchMode).toBe("free");
  });
});

describe("edges of a drawing", () => {
  const stroke: SketchItem = { tool: "pen", color: "#ffffff", width: 40, fill: false, mirror: false, radial: 1, points: [100, 100, 400, 100] };

  it("says on each shape how its edges look, and keeps it in the project", () => {
    expect(sketchToSvg([stroke])).not.toContain("data-edge");
    expect(sketchToSvg([{ ...stroke, edge: "rod" }])).toContain('data-edge="rod"');
    expect(parseSketch([{ ...stroke, edge: "round" }])[0].edge).toBe("round");
    expect(parseSketch([{ ...stroke, edge: "soft" }])[0]).not.toHaveProperty("edge");
    expect(parseSketch([{ ...stroke, edge: "<script>" }])[0]).not.toHaveProperty("edge");
  });

  it("draws a dot of a rod as a line of no length, which becomes a ball", () => {
    const dot: SketchItem = { ...stroke, edge: "rod", points: [100, 100] };
    expect(sketchToSvg([dot])).toContain('<path data-part="0" data-label="Stroke 1" data-edge="rod" d="M100 100L100.1 100"');
    expect(sketchToSvg([{ ...dot, edge: "sharp" }])).toContain("<circle");
  });
});
