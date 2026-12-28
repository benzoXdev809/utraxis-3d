import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { PaintLayer, encodePoint } from "../src/paint";
import { PATTERNS } from "../src/patterns";
import { SCULPT_MODES } from "../src/sculpt";
import { outlineOf } from "../src/stroke-shapes";
import { buildSurface } from "../src/surface";
import type { PaintOp } from "../src/types";
import { inspect } from "./helpers";

const box = () => buildSurface([{
  geometry: new THREE.BoxGeometry(4, 4, 0.4),
  matrix: new THREE.Matrix4(),
  material: new THREE.MeshStandardMaterial({ color: "#ffffff" }),
  partOf: () => 0,
}]);
type Built = ReturnType<typeof box>;

const at = (surface: Built, x: number, y: number, z = 0.2) =>
  encodePoint(surface, { position: new THREE.Vector3(x, y, z), normal: new THREE.Vector3(0, 0, Math.sign(z)), part: 0 });
const across = (surface: Built) => Array.from({ length: 21 }, (_, i) => at(surface, -1 + i / 10, 0)).flat();

function shapeOf(layer: PaintLayer) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(layer.positions, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(layer.normals, 3));
  geometry.setIndex(new THREE.BufferAttribute(layer.surface.index, 1));
  return geometry;
}

/** Height of the front face where it was at (x, y) */
function height(layer: PaintLayer, x: number, y: number) {
  const v = layer.nearest({ position: new THREE.Vector3(x, y, 0.2), normal: new THREE.Vector3(0, 0, 1), part: 0 });
  return layer.positions[v * 3 + 2];
}

const stroke = (surface: Built, mode: (typeof SCULPT_MODES)[number], more?: Partial<PaintOp>): PaintOp =>
  ({ tool: "sculpt", mode, size: 0.12, strength: 1, points: across(surface), ...more }) as PaintOp;

describe("sculpting", () => {
  it.each(SCULPT_MODES)("keeps the solid closed with %s", (mode) => {
    const surface = box();
    const layer = new PaintLayer(surface);
    layer.apply(stroke(surface, "pull"));
    layer.apply(stroke(surface, mode));
    const report = inspect(shapeOf(layer), 0.001);
    expect(report.openEdges).toBe(0);
    expect(report.volume).toBeGreaterThan(0);
    expect(report.badNormals).toBeLessThan(report.triangles * 0.01);
    for (const value of layer.positions) expect(Number.isFinite(value)).toBe(true);
  });

  it("pulls out, pushes in, and leaves the rest where it was", () => {
    const surface = box();
    const pulled = new PaintLayer(surface);
    pulled.apply(stroke(surface, "pull"));
    expect(height(pulled, 0, 0)).toBeGreaterThan(0.4);
    expect(height(pulled, 0, 1.8)).toBeCloseTo(0.2, 6);
    const pushed = new PaintLayer(surface);
    pushed.apply(stroke(surface, "push"));
    expect(height(pushed, 0, 0)).toBeLessThan(0);
  });

  it("grabs: the held point follows the pointer, the rest stays", () => {
    const surface = box();
    const grab = (points: number[], more?: Partial<PaintOp>) => {
      const layer = new PaintLayer(surface);
      layer.apply(stroke(surface, "grab", { size: 0.2, points, ...more }));
      return layer;
    };
    const taken = [...at(surface, 0, 0), ...at(surface, 0, 0, 1)];
    const layer = grab(taken);
    expect(height(layer, 0, 0)).toBeCloseTo(1, 1);
    expect(height(layer, 0, 1.8)).toBeCloseTo(0.2, 6);
    // Only where the pointer ends up counts, not the way it took
    const wandered = grab([...at(surface, 0, 0), ...at(surface, 0.4, 0.2, 2), ...at(surface, 0, 0, 1)]);
    expect(Array.from(wandered.positions)).toEqual(Array.from(layer.positions));
    // A mirrored grab of one spot moves it once, not twice
    const mirrored = grab(taken, { mirrored: taken } as Partial<PaintOp>);
    expect(height(mirrored, 0, 0)).toBeCloseTo(height(layer, 0, 0), 6);
  });

  it("grabs live as it replays", () => {
    const surface = box();
    const live = new PaintLayer(surface);
    const drawn = live.sculptStroke("grab", 0.2, 1);
    const from = { position: new THREE.Vector3(0, 0, 0.2), normal: new THREE.Vector3(0, 0, 1), part: 0 };
    const to = (z: number) => ({ ...from, position: new THREE.Vector3(0, 0, z) });
    drawn.add([from]);
    drawn.add([to(1.6)]);
    drawn.add([to(0.9)]);
    const replayed = new PaintLayer(surface);
    replayed.apply(stroke(surface, "grab", { size: 0.2, points: [...at(surface, 0, 0), ...at(surface, 0, 0, 0.9)] }));
    live.positions.forEach((value, i) => expect(value).toBeCloseTo(replayed.positions[i], 3));
  });

  it("leaves an even ridge, without the marks of single dabs", () => {
    const surface = box();
    const layer = new PaintLayer(surface);
    layer.apply(stroke(surface, "pull", { points: [at(surface, -1, 0), at(surface, 1, 0)].flat() }));
    const radius = 0.12 * surface.size;
    let checked = 0;
    for (let v = 0; v < surface.positions.length / 3; v++) {
      const [x, y, z] = surface.positions.subarray(v * 3, v * 3 + 3);
      if (z < 0.19 || surface.normals[v * 3 + 2] < 0.9 || Math.abs(x) > 1 || Math.abs(y) >= radius) continue;
      // The height depends on the distance to the line alone
      expect(layer.positions[v * 3 + 2] - z).toBeCloseTo(0.8 * radius * (1 - (y / radius) ** 2) ** 2, 3);
      checked++;
    }
    expect(checked).toBeGreaterThan(50);
  });

  it("does not dig deeper for being drawn slowly", () => {
    const surface = box();
    const once = new PaintLayer(surface);
    once.apply(stroke(surface, "pull"));
    const slowly = new PaintLayer(surface);
    slowly.apply(stroke(surface, "pull", { points: [...across(surface), ...across(surface), ...across(surface)] }));
    expect(height(slowly, 0, 0)).toBeCloseTo(height(once, 0, 0), 6);
  });

  it("counts a line and its mirror image as one stroke where they meet", () => {
    const surface = box();
    const middle = [at(surface, 0, 0)].flat();
    const single = new PaintLayer(surface);
    single.apply(stroke(surface, "pull", { points: middle }));
    const twice = new PaintLayer(surface);
    twice.apply(stroke(surface, "pull", { points: middle, mirrored: middle }));
    expect(height(twice, 0, 0)).toBeCloseTo(height(single, 0, 0), 6);
  });

  it("gives the same shape live and replayed, and undoes", () => {
    const surface = box();
    const live = new PaintLayer(surface);
    const drawn = live.sculptStroke("pull", 0.12, 1);
    for (let i = 0; i <= 20; i++) {
      drawn.add([{ position: new THREE.Vector3(-1 + i / 10, 0, 0.2), normal: new THREE.Vector3(0, 0, 1), part: 0 }]);
    }
    const replayed = new PaintLayer(surface);
    replayed.sync([stroke(surface, "pull")]);
    expect(height(replayed, 0.3, 0)).toBeCloseTo(height(live, 0.3, 0), 3);
    replayed.sync([]);
    expect(replayed.sculpted).toBe(false);
    expect(replayed.positions).toBe(surface.positions);
    expect(height(replayed, 0, 0)).toBeCloseTo(0.2, 6);
  });

  it("tells where a point of the shape is seen", () => {
    const surface = box();
    const layer = new PaintLayer(surface);
    const point = { position: new THREE.Vector3(0, 0, 0.2), normal: new THREE.Vector3(0, 0, 1), part: 0 };
    expect(layer.shownAt(point).position.z).toBeCloseTo(0.2, 6);
    layer.apply(stroke(surface, "pull"));
    expect(layer.shownAt(point).position.z).toBeCloseTo(height(layer, 0, 0), 2);
  });
});

/** Share of the front face that shows `color` */
function share(layer: PaintLayer, color: string) {
  const wanted = new THREE.Color(color);
  const current = new THREE.Color();
  let front = 0;
  let found = 0;
  for (let v = 0; v < layer.surface.positions.length / 3; v++) {
    if (layer.surface.normals[v * 3 + 2] < 0.9) continue;
    front++;
    layer.colorAt(v, current);
    if (Math.abs(current.r - wanted.r) + Math.abs(current.g - wanted.g) + Math.abs(current.b - wanted.b) < 0.05) found++;
  }
  return found / front;
}

describe("patterns", () => {
  const fill = (surface: Built, color: string, kind?: (typeof PATTERNS)[number]): PaintOp => ({
    tool: "fill", color, tolerance: 0.1, face: true, points: at(surface, 0.3, 0.3),
    ...(kind ? { pattern: { kind, color: "#0000ff", size: 0.2, angle: 30 } } : {}),
  });

  it.each(PATTERNS)("fills with two colors: %s", (kind) => {
    const surface = box();
    const layer = new PaintLayer(surface);
    layer.apply(fill(surface, "#ff0000", kind));
    const color = new THREE.Color();
    let front = 0, red = 0, blue = 0;
    for (let v = 0; v < surface.positions.length / 3; v++) {
      if (surface.normals[v * 3 + 2] < 0.9) continue;
      front++;
      layer.colorAt(v, color);
      expect(color.g).toBeLessThan(0.05);
      if (color.r > 0.6) red++;
      if (color.b > 0.6) blue++;
    }
    expect(red / front).toBeGreaterThan(0.04);
    expect(blue / front).toBeGreaterThan(0.04);
  });

  it("fills a patterned area again as one area", () => {
    const surface = box();
    const layer = new PaintLayer(surface);
    layer.apply(fill(surface, "#ff0000", "stripes"));
    layer.apply(fill(surface, "#00ff00"));
    expect(share(layer, "#00ff00")).toBeGreaterThan(0.99);
  });

  it("can be painted over and undone", () => {
    const surface = box();
    const layer = new PaintLayer(surface);
    const ops: PaintOp[] = [fill(surface, "#ff0000", "checker"), { tool: "brush", color: "#00ff00", size: 2, points: at(surface, 0, 0) }];
    layer.sync(ops);
    expect(share(layer, "#00ff00")).toBeGreaterThan(0.99);
    layer.sync([]);
    expect(layer.painted).toBe(false);
  });
});

describe("square tip", () => {
  const painted = (tip: "round" | "square") => {
    const surface = box();
    const layer = new PaintLayer(surface);
    layer.apply({ tool: "brush", color: "#ff0000", size: 0.25, ...(tip === "square" ? { tip } : {}), points: at(surface, 0, 0) });
    return share(layer, "#ff0000");
  };

  it("covers the corners that a round one leaves", () => {
    // A square of side 2r against a circle of radius r: 4 to pi
    expect(painted("square") / painted("round")).toBeGreaterThan(1.15);
    expect(painted("square") / painted("round")).toBeLessThan(1.4);
  });
});

describe("outlines", () => {
  const from = { x: 100, y: 100 };
  const to = { x: 300, y: 220 };

  it.each(["rect", "ellipse", "star", "heart"] as const)("closes and fits the drag: %s", (shape) => {
    const points = outlineOf(shape, from, to, 4);
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    expect(points[0].x).toBeCloseTo(points[points.length - 1].x, 6);
    expect(points[0].y).toBeCloseTo(points[points.length - 1].y, 6);
    expect(Math.min(...xs)).toBeGreaterThan(from.x - 1);
    expect(Math.max(...xs)).toBeLessThan(to.x + 1);
    expect(Math.min(...ys)).toBeGreaterThan(from.y - 3);
    expect(Math.max(...ys)).toBeLessThan(to.y + 3);
    // Wide enough to be that shape
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(150);
    for (let i = 1; i < points.length; i++) {
      expect(Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y)).toBeLessThan(4.1);
    }
  });

  it("keeps proportions when asked", () => {
    const square = outlineOf("rect", from, to, 4, true);
    expect(Math.max(...square.map((p) => p.y))).toBeCloseTo(300, 6);
    const line = outlineOf("line", from, { x: 300, y: 110 }, 4, true);
    expect(line[line.length - 1].y).toBeCloseTo(100, 6);
  });
});
