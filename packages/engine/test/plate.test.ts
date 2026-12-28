import { describe, expect, it } from "vitest";
import { applyColors, applyShape, buildSvgGeometry, partOfVertex, type SvgGeometry } from "../src/geometry";
import { PLATE_PART, planPlate, resolvePlate, stencil } from "../src/plate";
import type { PlateSettings } from "../src/types";
import { inspect } from "./helpers";

/** A ring with a dot inside, a letter B made of boxes, and a bar */
const ART = `<svg xmlns="http://www.w3.org/2000/svg">
  <path fill-rule="evenodd" fill="#ff0000" d="M0 20a20 20 0 1 0 40 0a20 20 0 1 0 -40 0M8 20a12 12 0 1 0 24 0a12 12 0 1 0 -24 0"/>
  <circle cx="20" cy="20" r="4" fill="#00ff00"/>
  <path fill-rule="evenodd" d="M50 0h30v40h-30z M56 6h18v11h-18z M56 23h18v11h-18z"/>
  <rect x="90" y="0" width="8" height="40" fill="#0000ff"/>
</svg>`;

const build = async (plate: PlateSettings, edge?: "round" | "flat" | "cove") =>
  (await buildSvgGeometry(ART, { smoothness: 0.4, layered: true, plate, edge }))!;

/** Separate pieces of the solid, among the triangles of these parts */
function pieces(source: SvgGeometry, wanted: (part: number) => boolean) {
  const { geometry, triangles } = source;
  const position = geometry.attributes.position;
  const ids = new Map<string, number>();
  const point = Array.from({ length: position.count }, (_, i) => {
    const key = [position.getX(i), position.getY(i), position.getZ(i)].map((v) => Math.round(v * 1000)).join();
    if (!ids.has(key)) ids.set(key, ids.size);
    return ids.get(key)!;
  });
  const parent = Array.from({ length: ids.size }, (_, i) => i);
  const root = (i: number): number => (parent[i] === i ? i : (parent[i] = root(parent[i])));
  const used = new Set<number>();
  for (let t = 0; t < triangles.length; t += 3) {
    if (!wanted(partOfVertex(source, triangles[t])!)) continue;
    const [a, b, c] = [0, 1, 2].map((k) => point[triangles[t + k]]);
    parent[root(a)] = root(b);
    parent[root(b)] = root(c);
    used.add(a); used.add(b); used.add(c);
  }
  return new Set([...used].map(root)).size;
}

const STYLES = ["raised", "engraved", "cut"] as const;
const SHAPES = ["rounded", "circle", "hexagon", "heart", "shield"] as const;

describe("plate settings", () => {
  it("is off unless a style is asked for", () => {
    expect(resolvePlate()).toBeNull();
    expect(resolvePlate({ shape: "heart" })).toBeNull();
    expect(resolvePlate({ style: "nope" as never })).toBeNull();
  });

  it("keeps every value inside its limits", () => {
    expect(resolvePlate({ style: "cut", margin: 9, thickness: -1, shape: "egg" as never, color: "" }))
      .toEqual({ style: "cut", shape: "rounded", margin: 1, thickness: 0.01, color: "#1f2030", keyring: false });
  });
});

describe("plate", () => {
  it.each(STYLES.flatMap((style) => SHAPES.map((shape) => [style, shape] as const)))(
    "stays closed: %s on a %s",
    async (style, shape) => {
      const source = await build({ style, shape, keyring: true });
      applyShape(source, 2);
      const report = inspect(source.geometry);
      expect(report.openEdges).toBe(0);
      expect(report.volume).toBeGreaterThan(0);
      expect(report.badNormals).toBeLessThan(report.triangles * 0.01);
    }
  );

  it.each(["flat", "cove"] as const)("stays closed with %s edges", async (edge) => {
    for (const plate of [{ style: "none" as const }, { style: "raised" as const }]) {
      const source = await build(plate, edge);
      applyShape(source, 2);
      const report = inspect(source.geometry);
      expect(report.openEdges).toBe(0);
      expect(report.badNormals).toBeLessThan(report.triangles * 0.01);
    }
  });

  it("is one more part, with its own color", async () => {
    const source = await build({ style: "raised", color: "#123456" });
    expect(source.parts.map(({ id }) => id)).toContain(PLATE_PART);
    applyColors(source, { original: false, main: "#ffffff" });
    const range = source.ranges.find(({ part }) => part === PLATE_PART)!;
    expect(source.geometry.attributes.color.getZ(range.start)).toBeGreaterThan(source.geometry.attributes.color.getX(range.start));
  });

  it("holds the artwork in front, and only raised artwork follows the depth", async () => {
    for (const style of STYLES) {
      const source = await build({ style, thickness: 0.1 });
      const depthOf = (depth: number) => {
        applyShape(source, depth);
        source.geometry.computeBoundingBox();
        return source.geometry.boundingBox!.clone();
      };
      const [shallow, deep] = [depthOf(1), depthOf(3)];
      expect(shallow.min.z).toBeLessThan(-source.flatSize * 0.09);
      expect(deep.min.z).toBeCloseTo(shallow.min.z, 4);
      if (style === "raised") expect(deep.max.z).toBeGreaterThan(shallow.max.z + source.flatSize * 0.1);
      else expect(deep.max.z).toBeCloseTo(shallow.max.z, 4);
    }
  });

  it("cuts the artwork through without any piece falling out", async () => {
    const source = await build({ style: "cut" });
    applyShape(source, 2);
    expect(source.parts.map(({ id }) => id)).toEqual([PLATE_PART]);
    expect(pieces(source, (part) => part === PLATE_PART)).toBe(1);
  });

  it("makes bridges only where something is surrounded", () => {
    const square = (x: number, y: number, size: number) => [x, y, x + size, y, x + size, y + size, x, y + size];
    const hole = (x: number, y: number, size: number) => [x, y, x, y + size, x + size, y + size, x + size, y];
    const solid = stencil([{ outer: square(0, 0, 10), holes: [] }], 10);
    expect(solid).toHaveLength(1);
    expect(solid[0].holes).toHaveLength(0);
    // An O opens into one outline: its middle now belongs to the outside
    const ring = stencil([{ outer: square(0, 0, 10), holes: [hole(3, 3, 4)] }], 10);
    expect(ring).toHaveLength(1);
    expect(ring[0].holes).toHaveLength(0);
  });

  it("leaves pictures alone", async () => {
    const source = (await buildSvgGeometry(ART, { smoothness: 0.4, plate: { style: "raised" }, picture: { width: 100, height: 40 } }))!;
    expect(source.parts.map(({ id }) => id)).not.toContain(PLATE_PART);
  });

  it("plans a plate around the artwork", () => {
    const box = { minX: 0, minY: 0, maxX: 100, maxY: 40 };
    const art = [{ outer: [0, 0, 100, 0, 100, 40, 0, 40], holes: [] }];
    for (const shape of SHAPES) {
      const plan = planPlate(art, box, 100, resolvePlate({ style: "raised", shape })!);
      expect(plan.box.minX).toBeLessThan(box.minX);
      expect(plan.box.maxX).toBeGreaterThan(box.maxX);
      expect(plan.box.minY).toBeLessThan(box.minY);
      expect(plan.box.maxY).toBeGreaterThan(box.maxY);
    }
  });
});
