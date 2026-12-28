import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { Changes, refreshAttribute } from "../src/changes";
import { SurfaceFinder } from "../src/finder";
import { PaintLayer, encodePoint } from "../src/paint";
import { SCULPT_MODES } from "../src/sculpt";
import { buildSurface } from "../src/surface";

const surfaceOf = (geometry: THREE.BufferGeometry) => buildSurface([{
  geometry,
  matrix: new THREE.Matrix4(),
  material: new THREE.MeshStandardMaterial(),
  partOf: () => 0,
}]);

/** The nearest hit, by trying every triangle */
function slowly(positions: Float32Array, index: Uint32Array, ray: THREE.Ray) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  return new THREE.Raycaster(ray.origin, ray.direction).intersectObject(mesh)[0]?.distance ?? null;
}

/** The same rays each time, from all around towards places near the middle */
const rays = Array.from({ length: 24 }, (_, i) => {
  const from = new THREE.Vector3().setFromSphericalCoords(9, 0.3 + ((i * 7) % 25) / 10, i * 2.4);
  const to = new THREE.Vector3(Math.sin(i * 1.7), Math.cos(i * 2.9), Math.sin(i * 0.9)).multiplyScalar(1.6);
  return new THREE.Ray(from, to.sub(from).normalize());
});

function compare(finder: SurfaceFinder, positions: Float32Array, index: Uint32Array) {
  let met = 0;
  for (const ray of rays) {
    const expected = slowly(positions, index, ray);
    const hit = finder.cast(ray);
    expect(hit === null).toBe(expected === null);
    if (!hit || expected === null) continue;
    met++;
    expect(hit.point.distanceTo(ray.origin)).toBeCloseTo(expected, 4);
  }
  expect(met).toBeGreaterThan(8);
}

describe("finding the surface under the pointer", () => {
  it.each([
    ["a thin box", new THREE.BoxGeometry(4, 4, 0.4)],
    ["a ring", new THREE.TorusGeometry(1.5, 0.5, 20, 60)],
    ["a flat sheet", new THREE.PlaneGeometry(4, 4, 8, 8)],
  ])("meets %s where trying every triangle does", (_, geometry) => {
    const surface = surfaceOf(geometry);
    compare(new SurfaceFinder(surface.positions, surface.index), surface.positions, surface.index);
  });

  it.each(SCULPT_MODES)("follows the surface while it is sculpted with %s", (mode) => {
    const surface = surfaceOf(new THREE.TorusGeometry(1.5, 0.5, 12, 36));
    const layer = new PaintLayer(surface);
    const stroke = layer.sculptStroke(mode, 0.2, 1);
    const finder = new SurfaceFinder(layer.positions, surface.index);
    let version = layer.shapeChanges!.version;
    compare(finder, layer.positions, surface.index);
    for (let i = 0; i < 9; i++) {
      const angle = i * 0.2;
      const normal = new THREE.Vector3(0, 0, 1);
      stroke.add([{ position: new THREE.Vector3(Math.cos(angle) * 1.5, Math.sin(angle) * 1.5, 0.5), normal, part: 0 }]);
      // Several changes may come between two looks
      if (i % 3 !== 2) continue;
      const moved = layer.shapeChanges!.since(version);
      expect(moved).not.toBeNull();
      finder.update(moved!.box);
      version = layer.shapeChanges!.version;
      compare(finder, layer.positions, surface.index);
    }
  });

  it("follows an undo, which can move anything", () => {
    const surface = surfaceOf(new THREE.BoxGeometry(4, 4, 0.4));
    const layer = new PaintLayer(surface);
    const at = (x: number) => encodePoint(surface, { position: new THREE.Vector3(x, 0, 0.2), normal: new THREE.Vector3(0, 0, 1), part: 0 });
    const ops = [-1, 1].map((x) => ({ tool: "sculpt" as const, mode: "pull" as const, size: 0.2, strength: 1, points: at(x) }));
    layer.sync(ops);
    const finder = new SurfaceFinder(layer.positions, surface.index);
    const { version } = layer.shapeChanges!;
    layer.sync(ops.slice(0, 1));
    expect(layer.shapeChanges!.since(version)).toBeNull();
    finder.update(null);
    compare(finder, layer.positions, surface.index);
  });
});

describe("what changed lately", () => {
  it("covers every point that a stroke moved or lit differently", () => {
    const surface = surfaceOf(new THREE.BoxGeometry(4, 4, 0.4));
    const layer = new PaintLayer(surface);
    const stroke = layer.sculptStroke("inflate", 0.15, 1);
    const before = { positions: layer.positions.slice(), normals: layer.normals.slice() };
    const { version } = layer.shapeChanges!;
    for (const x of [-1, -0.6, 0, 0.4]) {
      stroke.add([{ position: new THREE.Vector3(x, 0.3, 0.2), normal: new THREE.Vector3(0, 0, 1), part: 0 }]);
    }
    const { spans, box } = layer.shapeChanges!.since(version)!;
    const listed = (v: number) => spans.some(([from, to]) => v >= from && v < to);
    let moved = 0;
    for (let v = 0; v < layer.positions.length / 3; v++) {
      const place = [0, 1, 2].some((k) => layer.positions[v * 3 + k] !== before.positions[v * 3 + k]);
      const light = [0, 1, 2].some((k) => layer.normals[v * 3 + k] !== before.normals[v * 3 + k]);
      if (place || light) expect(listed(v)).toBe(true);
      if (!place) continue;
      moved++;
      expect(box.containsPoint(new THREE.Vector3().fromArray(layer.positions, v * 3))).toBe(true);
      expect(box.containsPoint(new THREE.Vector3().fromArray(before.positions, v * 3))).toBe(true);
    }
    expect(moved).toBeGreaterThan(50);
  });

  it("gives up on whoever is too far behind", () => {
    const changes = new Changes();
    for (let i = 0; i < 100; i++) changes.record(new THREE.Box3(), Uint32Array.of(i * 1000));
    expect(changes.since(100)!.spans).toEqual([]);
    expect(changes.since(98)!.spans).toEqual([[98000, 98001], [99000, 99001]]);
    expect(changes.since(10)).toBeNull();
    changes.recordAll();
    expect(changes.since(100)).toBeNull();
    expect(changes.since(101)!.spans).toEqual([]);
  });

  it("sends the changed part of one mesh, and everything when it is not known", () => {
    const attribute = new THREE.BufferAttribute(new Float32Array(30), 3);
    const box = new THREE.Box3();
    refreshAttribute(attribute, { box, spans: [[0, 50]] }, 100);
    expect(attribute.version).toBe(0);
    refreshAttribute(attribute, { box, spans: [[95, 104], [108, 200]] }, 100);
    expect(attribute.updateRanges).toEqual([{ start: 0, count: 12 }, { start: 24, count: 6 }]);
    refreshAttribute(attribute, null);
    refreshAttribute(attribute, { box, spans: [[1, 2]] });
    expect(attribute.updateRanges[0]).toEqual({ start: 0, count: 30 });
  });
});

describe("getting ready for sculpting", () => {
  it("changes nothing, and the first stroke is the same with or without it", () => {
    const surface = surfaceOf(new THREE.BoxGeometry(4, 4, 0.4));
    const [ready, plain] = [new PaintLayer(surface), new PaintLayer(surface)];
    for (const _ of ready.prepareSculpting()) expect(ready.sculpted).toBe(false);
    expect(ready.sculpted).toBe(false);
    expect(ready.positions).toBe(surface.positions);
    const point = { position: new THREE.Vector3(0, 0, 0.2), normal: new THREE.Vector3(0, 0, 1), part: 0 };
    for (const layer of [ready, plain]) layer.sculptStroke("pull", 0.2, 1).add([point]);
    expect(ready.positions).toEqual(plain.positions);
    expect(ready.normals).toEqual(plain.normals);
  });
});
