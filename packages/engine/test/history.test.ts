import { describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { PaintLayer, encodePoint } from "../src/paint";
import { buildSurface } from "../src/surface";
import type { PaintOp } from "../src/types";

const box = () => buildSurface([{
  geometry: new THREE.BoxGeometry(4, 4, 0.4, 2, 2),
  matrix: new THREE.Matrix4(),
  material: new THREE.MeshStandardMaterial({ color: "#ffffff" }),
  partOf: () => 0,
}]);
type Built = ReturnType<typeof box>;

const at = (surface: Built, x: number, y: number) =>
  encodePoint(surface, { position: new THREE.Vector3(x, y, 0.2), normal: new THREE.Vector3(0, 0, 1), part: 0 });
const line = (surface: Built, y: number) => Array.from({ length: 11 }, (_, i) => at(surface, -1 + i / 5, y)).flat();

/** One step of every kind, each changing what the one before it did */
const steps = (surface: Built): PaintOp[] => [
  { tool: "brush", color: "#ff0000", size: 0.1, points: line(surface, 0) },
  { tool: "fill", color: "#00ff00", tolerance: 0.1, face: true, pattern: { kind: "stripes", color: "#0000ff", size: 0.2, angle: 30 }, points: at(surface, 1.5, 1.5) },
  { tool: "cut", points: line(surface, 0.8) },
  { tool: "fill", color: "#ffff00", tolerance: 1, face: true, points: at(surface, 0, 1.5) },
  { tool: "sculpt", mode: "pull", size: 0.1, strength: 1, points: line(surface, -0.5) },
  { tool: "erase", size: 0.15, points: line(surface, 0) },
  { tool: "sculpt", mode: "smooth", size: 0.2, strength: 0.7, points: line(surface, -0.5) },
  { tool: "brush", color: "#ff00ff", size: 0.08, points: line(surface, -1.2) },
];

function expectSame(layer: PaintLayer, ops: PaintOp[], surface: Built) {
  const fresh = new PaintLayer(surface);
  fresh.sync(ops);
  expect(layer.rgba).toEqual(fresh.rgba);
  expect(layer.positions).toEqual(fresh.positions);
  expect(layer.normals).toEqual(fresh.normals);
  expect(layer.sculpted).toBe(fresh.sculpted);
  expect(layer.separations.length).toBe(fresh.separations.length);
}

/** Calls of the slow way back: replaying everything */
const replays = (layer: PaintLayer) => vi.spyOn(layer as unknown as { reset: () => void }, "reset");

describe("instant undo", () => {
  it("goes back to exactly what a replay would show, from every step", () => {
    const surface = box();
    const ops = steps(surface);
    const layer = new PaintLayer(surface);
    layer.sync(ops);
    const slow = replays(layer);
    for (let count = ops.length - 1; count >= 0; count--) {
      layer.sync(ops.slice(0, count));
      expectSame(layer, ops.slice(0, count), surface);
    }
    expect(slow).not.toHaveBeenCalled();
  });

  it("redoes after undoing, and goes another way", () => {
    const surface = box();
    const ops = steps(surface);
    const layer = new PaintLayer(surface);
    layer.sync(ops);
    layer.sync(ops.slice(0, 3));
    layer.sync(ops.slice(0, 6));
    expectSame(layer, ops.slice(0, 6), surface);
    const other = [...ops.slice(0, 2), ops[7], ops[3]];
    layer.sync(other);
    expectSame(layer, other, surface);
  });

  it("keeps a filled area one area after undoing what came over it", () => {
    const surface = box();
    const ops = steps(surface);
    const layer = new PaintLayer(surface);
    layer.sync(ops.slice(0, 2));
    layer.sync([...ops.slice(0, 2), { tool: "fill", color: "#000000", tolerance: 0.1, face: true, points: at(surface, 1.5, 1.5) }]);
    const again: PaintOp = { tool: "fill", color: "#ff8800", tolerance: 0.1, face: true, points: at(surface, 1.5, 1.5) };
    layer.sync([...ops.slice(0, 2), again]);
    expectSame(layer, [...ops.slice(0, 2), again], surface);
  });

  it("takes back together what was drawn together", () => {
    const surface = box();
    const [first, second] = [line(surface, 0.3), line(surface, -0.3)].map(
      (points): PaintOp => ({ tool: "brush", color: "#ff0000", size: 0.1, points }),
    );
    const layer = new PaintLayer(surface);
    // A mirrored stroke: both sides are on the surface before either is a step
    const stroke = layer.stroke(0.1, "#ff0000");
    const twin = layer.stroke(0.1, "#ff0000");
    for (let i = 0; i <= 10; i++) {
      stroke.add([{ position: new THREE.Vector3(-1 + i / 5, 0.3, 0.2), normal: new THREE.Vector3(0, 0, 1), part: 0 }]);
      twin.add([{ position: new THREE.Vector3(-1 + i / 5, -0.3, 0.2), normal: new THREE.Vector3(0, 0, 1), part: 0 }]);
    }
    layer.adopt(first, second);
    layer.sync([first]);
    expectSame(layer, [first], surface);
  });

  it("still goes back further than it remembers, after a long painting is loaded", () => {
    const surface = box();
    const ops = Array.from({ length: 50 }, (_, i): PaintOp =>
      ({ tool: "brush", color: i % 2 ? "#ff0000" : "#00ff00", size: 0.05, points: at(surface, -1.5 + i * 0.06, 0) }));
    const layer = new PaintLayer(surface);
    layer.sync(ops);
    const slow = replays(layer);
    layer.sync(ops.slice(0, 40));
    expect(slow).not.toHaveBeenCalled();
    expectSame(layer, ops.slice(0, 40), surface);
    layer.sync(ops.slice(0, 3));
    expect(slow).toHaveBeenCalled();
    expectSame(layer, ops.slice(0, 3), surface);
  });
});
