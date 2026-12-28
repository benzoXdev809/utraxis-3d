import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { applyShape, buildSvgGeometry, getExtrusionDepth, getPartBounds, type SvgGeometry } from "../src/geometry";
import { buildRod, type RodOptions } from "../src/rod";
import { inspect } from "./helpers";

function solid(points: { x: number; y: number }[], options: RodOptions) {
  const rod = buildRod(points, options);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(rod.positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(rod.normals, 3));
  geometry.setIndex(rod.indices);
  return geometry;
}

const straight = [{ x: 0, y: 0 }, { x: 50, y: 0 }];
const bent = [{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 40 }];
const circle = Array.from({ length: 64 }, (_, i) => ({
  x: 40 * Math.cos((i / 64) * 2 * Math.PI), y: 40 * Math.sin((i / 64) * 2 * Math.PI),
}));
const back = [{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 5, y: 1 }];

const svg = (content: string) => `<svg xmlns="http://www.w3.org/2000/svg">${content}</svg>`;
const line = (edge: string, extra = "") =>
  svg(`<path data-edge="${edge}" d="M10 50L90 50" fill="none" stroke="#000" stroke-width="10" stroke-linecap="round" ${extra}/>`);

async function build(markup: string, options: Partial<Parameters<typeof buildSvgGeometry>[1]> = {}) {
  const shape = (await buildSvgGeometry(markup, { smoothness: 0.6, bevel: 0, ...options })) as SvgGeometry;
  applyShape(shape, 1);
  return shape;
}

describe("rods", () => {
  it.each([
    ["a straight line", straight, {}],
    ["a line with flat ends", straight, { cap: "butt" as const }],
    ["a line with square ends", straight, { cap: "square" as const }],
    ["a bent line", bent, {}],
    ["a closed loop", circle, { closed: true }],
    ["a closed square", [...bent, { x: 0, y: 40 }], { closed: true }],
    ["a line folded back", back, {}],
    ["a single point", [{ x: 3, y: 4 }], {}],
  ])("makes %s a closed solid facing outwards", (_, points, options) => {
    const report = inspect(solid(points, { radius: 4, ...options }));
    expect(report.openEdges).toBe(0);
    expect(report.volume).toBeGreaterThan(0);
    expect(report.badNormals).toBeLessThanOrEqual(report.triangles * 0.02);
  });

  it("is as thick as asked, and round", () => {
    const report = inspect(solid(straight, { radius: 5, sides: 64 }));
    expect(report.size.x).toBeCloseTo(60, 1);
    expect(report.size.y).toBeCloseTo(10, 1);
    expect(report.size.z).toBeCloseTo(10, 1);
    // A cylinder with a ball cut in two
    const exact = Math.PI * 25 * 50 + (4 / 3) * Math.PI * 125;
    expect(Math.abs(report.volume / exact - 1)).toBeLessThan(0.01);
  });

  it("keeps a square end flat, half a width further", () => {
    expect(inspect(solid(straight, { radius: 5, cap: "square" })).size.x).toBeCloseTo(60, 6);
    expect(inspect(solid(straight, { radius: 5, cap: "butt" })).size.x).toBeCloseTo(50, 6);
  });

  it("gives nothing for nothing", () => {
    expect(buildRod([], { radius: 4 }).indices).toHaveLength(0);
    expect(buildRod(straight, { radius: 0 }).indices).toHaveLength(0);
  });
});

describe("edges asked for by the artwork", () => {
  it("makes a rod as thick as the line, whatever the depth", async () => {
    const shape = await build(line("rod"));
    for (const depth of [0.5, 3]) {
      applyShape(shape, depth);
      const report = inspect(shape.geometry);
      expect(report.openEdges).toBe(0);
      expect(report.badNormals).toBe(0);
      expect(report.size.y).toBeCloseTo(10, 1);
      expect(report.size.z).toBeCloseTo(10, 1);
      // Halfway through the depth, like everything else
      const box = shape.geometry.boundingBox!;
      expect((box.min.z + box.max.z) / 2).toBeCloseTo(getExtrusionDepth(shape, depth) / 2, 4);
      expect(getPartBounds(shape, 0, depth)!.getSize(new THREE.Vector3()).z).toBeCloseTo(10, 0);
    }
  });

  it("keeps a sharp edge sharp beside a shared bevel", async () => {
    const soft = await build(line("none"), { bevel: 1 });
    const sharp = await build(line("sharp"), { bevel: 1 });
    expect(inspect(sharp.geometry).size.y).toBeCloseTo(10, 2);
    expect(inspect(soft.geometry).size.y).toBeGreaterThan(11);
  });

  it("rounds the edges of a line without making it wider", async () => {
    const report = inspect((await build(line("round"))).geometry);
    expect(report.openEdges).toBe(0);
    expect(report.badNormals).toBe(0);
    expect(report.size.y).toBeCloseTo(10, 1);
    expect(report.size.x).toBeCloseTo(90, 1);
  });

  it("rounds a filled shape, and a rod that is not a line", async () => {
    for (const edge of ["round", "rod"]) {
      const report = inspect((await build(svg(`<rect data-edge="${edge}" x="10" y="10" width="80" height="80" fill="#000"/>`))).geometry);
      expect(report.openEdges).toBe(0);
      expect(report.size.x).toBeGreaterThan(82);
    }
  });

  it("leaves a carved plate flat", async () => {
    const plate = { style: "engraved" as const };
    const plain = await build(line("none"), { plate });
    const asked = await build(line("rod"), { plate });
    expect(asked.geometry.attributes.position.count).toBe(plain.geometry.attributes.position.count);
  });
});

describe("room for the bevel", () => {
  it("never bevels wider than the artwork allows", async () => {
    const square = (room: string) => svg(`<rect ${room} x="10" y="10" width="80" height="80" fill="#000"/>`);
    const free = inspect((await build(square(""), { bevel: 1 })).geometry);
    const tight = inspect((await build(square('data-max-bevel="1"'), { bevel: 1 })).geometry);
    expect(free.size.x).toBeGreaterThan(83);
    expect(tight.size.x).toBeCloseTo(82, 1);
    expect(tight.openEdges).toBe(0);
  });
});
