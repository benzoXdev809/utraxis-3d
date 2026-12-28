import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { buildSurface, type SurfaceInput } from "../src/surface";
import { PaintLayer, encodePoint } from "../src/paint";
import { burstPieces, createMotion, resolveMosaic, scatterPieces, shedAmount, stepPieces, voxelize } from "../src/mosaic";
import { cubeShell, mergePieces } from "../src/pieces";
import { applyColors, applyShape, buildSvgGeometry, partOfVertex } from "../src/geometry";
import { inspect } from "./helpers";
import type { PaintOp } from "../src/types";

const RED = "#ff0000";
const BLUE = "#0000ff";

function input(geometry: THREE.BufferGeometry, color = "#ffffff", part = 0): SurfaceInput {
  return { geometry, matrix: new THREE.Matrix4(), material: new THREE.MeshStandardMaterial({ color }), partOf: () => part };
}
const box = (w: number, h: number, d: number) => buildSurface([input(new THREE.BoxGeometry(w, h, d))]);

/** A point of the surface, as a stroke stores it */
function at(surface: ReturnType<typeof box>, x: number, y: number, z: number, nz = 1, part = 0) {
  return encodePoint(surface, { position: new THREE.Vector3(x, y, z), normal: new THREE.Vector3(0, 0, nz), part });
}

/** Share of the front face that shows `color` */
function share(layer: PaintLayer, color: string, z = 0.2) {
  const { positions, normals } = layer.surface;
  const wanted = new THREE.Color(color);
  const current = new THREE.Color();
  let front = 0;
  let painted = 0;
  for (let v = 0; v < positions.length / 3; v++) {
    if (normals[v * 3 + 2] * Math.sign(z) < 0.9 || Math.abs(positions[v * 3 + 2] - z) > 1e-4) continue;
    front++;
    layer.colorAt(v, current);
    if (Math.abs(current.r - wanted.r) + Math.abs(current.g - wanted.g) + Math.abs(current.b - wanted.b) < 0.05) painted++;
  }
  return painted / front;
}

function watertight(geometry: THREE.BufferGeometry) {
  return inspect(geometry);
}

describe("surface", () => {
  it("cuts a mesh finely without opening it", () => {
    const surface = box(4, 4, 0.4);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(surface.positions, 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(surface.normals, 3));
    geometry.setIndex(new THREE.BufferAttribute(surface.index, 1));
    const report = watertight(geometry);
    expect(report.openEdges).toBe(0);
    expect(report.badNormals).toBe(0);
    expect(report.volume).toBeCloseTo(4 * 4 * 0.4, 3);
    expect(surface.spacing).toBeLessThan(4 / 100);
    expect(report.triangles).toBeGreaterThan(50_000);
    expect(report.triangles).toBeLessThan(600_000);
  });

  it("keeps the color and the part of each mesh", () => {
    const left = new THREE.BoxGeometry(1, 1, 1).translate(-2, 0, 0);
    const right = new THREE.BoxGeometry(1, 1, 1).translate(2, 0, 0);
    const surface = buildSurface([input(left, RED, 0), input(right, BLUE, 1)]);
    expect([...surface.boxes.keys()]).toEqual([0, 1]);
    expect(surface.boxes.get(1)!.min.x).toBeCloseTo(1.5, 5);
    expect([...surface.colors.subarray(0, 3)]).toEqual([1, 0, 0]);
  });
});

describe("paint", () => {
  const surface = box(4, 4, 0.4);
  const brush: PaintOp = { tool: "brush", color: RED, size: 0.125, points: at(surface, 0, 0, 0.2) };

  it("paints a round spot on the face that was touched, not through it", () => {
    const layer = new PaintLayer(surface);
    layer.sync([brush]);
    // A disc of radius 0.5 on a 4 × 4 face
    expect(share(layer, RED)).toBeCloseTo((Math.PI * 0.25) / 16, 1.6);
    expect(share(layer, RED, -0.2)).toBe(0);
    expect(layer.painted).toBe(true);
  });

  it("erases, and replays to the same result", () => {
    const layer = new PaintLayer(surface);
    layer.sync([brush, { tool: "erase", size: 0.2, points: brush.points }]);
    expect(share(layer, RED)).toBe(0);
    const again = new PaintLayer(surface);
    again.sync([brush]);
    layer.sync([brush]);
    expect(layer.rgba).toEqual(again.rgba);
  });

  it("draws live exactly what it replays", () => {
    const points = [at(surface, -1, 0, 0.2), at(surface, 0, 0.3, 0.2), at(surface, 1, 0, 0.2)];
    const replayed = new PaintLayer(surface);
    replayed.sync([{ tool: "brush", color: BLUE, size: 0.05, points: points.flat() }]);
    const live = new PaintLayer(surface);
    const stroke = live.stroke(0.05, BLUE);
    for (const [x, y] of [[-1, 0], [0, 0.3], [1, 0]]) {
      stroke.add([{ position: new THREE.Vector3(x, y, 0.2), normal: new THREE.Vector3(0, 0, 1), part: 0 }]);
    }
    expect(live.rgba).toEqual(replayed.rgba);
  });

  const fill = (color: string, x: number, face = true): PaintOp =>
    ({ tool: "fill", color, tolerance: 0.12, face, points: at(surface, x, 0, 0.2) });
  /** A line drawn from the bottom to the top of the front face */
  const line: PaintOp = { tool: "cut", points: [-1.9, -0.9, 0, 0.9, 1.9].flatMap((y) => at(surface, 0.5, y, 0.2)) };

  it("fills the face like a bucket, and only that face", () => {
    const layer = new PaintLayer(surface);
    layer.sync([fill(RED, 0)]);
    expect(share(layer, RED)).toBe(1);
    expect(share(layer, RED, -0.2)).toBe(0);
  });

  it("goes all around when asked to", () => {
    const layer = new PaintLayer(surface);
    layer.sync([fill(RED, 0, false)]);
    expect(share(layer, RED, -0.2)).toBe(1);
  });

  it("stops at an invisible separation, on either side", () => {
    const layer = new PaintLayer(surface);
    layer.sync([line, fill(RED, -1)]);
    // The line is at x = 0.5: 2.5 of the 4 units are on the left
    expect(share(layer, RED)).toBeCloseTo(2.5 / 4, 1.7);
    layer.sync([line, fill(RED, -1), fill(BLUE, 1.5)]);
    expect(share(layer, BLUE)).toBeCloseTo(1.5 / 4, 1.7);
    expect(share(layer, RED) + share(layer, BLUE)).toBeCloseTo(1, 2);
  });

  it("tells the view when a separation must be drawn or removed", () => {
    const layer = new PaintLayer(surface);
    const before = layer.version;
    layer.sync([line]);
    expect(layer.version).toBeGreaterThan(before);
    expect(layer.separations).toHaveLength(1);
    const drawn = layer.version;
    layer.sync([]);
    expect(layer.version).toBeGreaterThan(drawn);
    expect(layer.separations).toHaveLength(0);
  });

  it("keeps the bucket inside a closed loop", () => {
    const circle = Array.from({ length: 41 }, (_, i) => (i / 40) * Math.PI * 2)
      .flatMap((a) => at(surface, Math.cos(a), Math.sin(a), 0.2));
    const layer = new PaintLayer(surface);
    layer.sync([{ tool: "cut", points: circle }, fill(RED, 0)]);
    expect(share(layer, RED)).toBeCloseTo(Math.PI / 16, 1.6);
  });

  it("stops the bucket where another color starts", () => {
    const layer = new PaintLayer(surface);
    layer.sync([{ tool: "brush", color: BLUE, size: 0.03, points: [-2, -1, 0, 1, 2].flatMap((y) => at(surface, 0.5, y, 0.2)) }, fill(RED, -1)]);
    expect(share(layer, RED)).toBeGreaterThan(0.55);
    expect(share(layer, RED)).toBeLessThan(0.65);
    expect(share(layer, BLUE)).toBeGreaterThan(0.03);
  });

  it("follows a part that moves, grows or turns", async () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg"><rect width="40" height="20" fill="#ffffff"/></svg>`;
    const shape = (await buildSvgGeometry(svg, { smoothness: 0.4 }))!;
    const make = (styles: Parameters<typeof applyShape>[2]) => {
      applyShape(shape, 1, styles);
      return buildSurface([{
        ...input(shape.geometry),
        partOf: (v) => partOfVertex(shape, v)!,
        turnOf: () => -((styles?.[0]?.turn ?? 0) * Math.PI) / 180,
      }]);
    };
    const first = make({});
    // A spot near the right end of the front face
    const spot = { position: new THREE.Vector3(32, 10, first.bounds.max.z), normal: new THREE.Vector3(0, 0, 1), part: 0 };
    const points = encodePoint(first, spot);
    const painted = (surface: typeof first) => {
      const layer = new PaintLayer(surface);
      layer.sync([{ tool: "brush", color: RED, size: 0.08, points }]);
      const mean = new THREE.Vector3();
      let count = 0;
      for (let v = 0; v < surface.positions.length / 3; v++) {
        if (layer.rgba[v * 4 + 3] < 0.5) continue;
        mean.add(new THREE.Vector3().fromArray(surface.positions, v * 3));
        count++;
      }
      return mean.divideScalar(count);
    };
    expect(painted(first).x).toBeCloseTo(32, 0);
    expect(painted(make({ 0: { x: 0.5 } })).x).toBeCloseTo(32 + 20, 0);
    // A quarter turn anticlockwise on screen brings the right end to the top
    const turned = painted(make({ 0: { turn: 90 } }));
    expect(turned.x).toBeCloseTo(20, 0);
    expect(turned.y).toBeCloseTo(10 - 12, 0); // SVG coordinates point down
  });

  it("ignores steps about parts that are gone", () => {
    const layer = new PaintLayer(surface);
    layer.sync([{ tool: "brush", color: RED, size: 0.1, points: [7, 0.5, 0.5, 1, 0, 0, 1] }]);
    expect(layer.painted).toBe(false);
  });
});

describe("mosaic", () => {
  it("cuts a square into a square of pieces, hollow inside", () => {
    const pieces = voxelize(box(4, 4, 4), 8);
    // The shell of an 8 × 8 × 8 cube
    expect(pieces.count).toBe(8 ** 3 - 6 ** 3);
    expect(pieces.cell).toBeCloseTo(0.5, 6);
  });

  it("gives a thin plate one layer of pieces", () => {
    expect(voxelize(box(4, 4, 0.2), 16).count).toBe(16 * 16);
  });

  it("covers a flat sheet, which has no volume", () => {
    const sheet = buildSurface([input(new THREE.PlaneGeometry(4, 4))]);
    expect(voxelize(sheet, 16).count).toBeGreaterThanOrEqual(16 * 16);
  });

  it("takes its colors from the shape and from the paint", () => {
    const surface = box(4, 4, 0.4);
    const layer = new PaintLayer(surface);
    layer.sync([{ tool: "fill", color: RED, tolerance: 0.1, face: true, points: at(surface, 0, 0, 0.2) }]);
    const pieces = voxelize(surface, 16);
    const color = new THREE.Color();
    const red = [...pieces.vertex].filter((v) => layer.colorAt(v, color).g === 0).length;
    // Two layers of pieces: the front one is painted, the back one is not
    expect(pieces.count).toBe(2 * 16 * 16);
    expect(red).toBe(16 * 16);
  });

  it("takes the color that is seen where layers overlap", async () => {
    // A traced picture: one color laid on top of another, barely higher
    const svg = `<svg xmlns="http://www.w3.org/2000/svg"><rect width="100" height="100" fill="#00ff00"/><rect x="25" y="25" width="50" height="50" fill="#ff0000"/></svg>`;
    const shape = (await buildSvgGeometry(svg, { smoothness: 0.4, layered: true }))!;
    applyShape(shape, 1);
    applyColors(shape, { original: true, main: "#ffffff" });
    const surface = buildSurface([{
      ...input(shape.geometry),
      material: new THREE.MeshStandardMaterial({ vertexColors: true }),
      partOf: (v) => partOfVertex(shape, v)!,
    }], 1 / 64);
    const pieces = voxelize(surface, 20);
    const front = Math.max(...Array.from({ length: pieces.count }, (_, n) => pieces.home[n * 3 + 2]));
    let inner = 0;
    for (let n = 0; n < pieces.count; n++) {
      const [x, y, z] = pieces.home.subarray(n * 3, n * 3 + 3);
      if (z < front || x < 30 || x > 70 || y < 30 || y > 70) continue;
      expect([...surface.colors.subarray(pieces.vertex[n] * 3, pieces.vertex[n] * 3 + 3)]).toEqual([1, 0, 0]);
      inner++;
    }
    expect(inner).toBeGreaterThan(30);
  });

  it("gives border pieces the color of the face, not of its rounded edge", async () => {
    // The small square shifts the grid, so columns fall anywhere on the border of the large one
    const svg = `<svg xmlns="http://www.w3.org/2000/svg"><rect x="13.7" width="100" height="100" fill="#ffffff"/><rect width="7" height="7" fill="#ffffff"/></svg>`;
    const shape = (await buildSvgGeometry(svg, { smoothness: 0.6, bevel: 1 }))!;
    applyShape(shape, 1);
    const surface = buildSurface([{ ...input(shape.geometry), partOf: (v) => partOfVertex(shape, v)! }]);
    const layer = new PaintLayer(surface);
    const front = surface.bounds.max.z;
    layer.sync([{ tool: "fill", color: RED, tolerance: 0.1, face: true, points: encodePoint(surface, { position: new THREE.Vector3(60, 50, front), normal: new THREE.Vector3(0, 0, 1), part: 0 }) }]);
    const color = new THREE.Color();
    // The fill stays on the front face: the sides and the far end of the rounded edge keep their color
    for (let count = 12; count <= 64; count += 2) {
      const pieces = voxelize(surface, count);
      const nearest = Math.max(...Array.from({ length: pieces.count }, (_, n) => pieces.home[n * 3 + 2]));
      const plain = [...pieces.vertex].filter((v, n) =>
        pieces.home[n * 3 + 2] === nearest && surface.parts[v] === 0 && layer.colorAt(v, color).g > 0.5);
      expect(plain.length, `${count} across`).toBe(0);
    }
  });

  it("stays within the budget", () => {
    expect(voxelize(box(4, 4, 4), 96, 2000).count).toBeLessThanOrEqual(2000);
  });

  it("merges into solids that can be printed", () => {
    const pieces = voxelize(box(4, 4, 2), 8);
    const colors = new Float32Array(pieces.count * 3).fill(1);
    const shell = watertight(cubeShell(pieces, colors));
    expect(shell.openEdges).toBe(0);
    expect(shell.badNormals).toBe(0);
    expect(shell.volume).toBeCloseTo(32, 3);
    for (const shape of ["cube", "sphere", "brick", "pin", "crystal"] as const) {
      const report = watertight(mergePieces(pieces, shape, pieces.cell * 0.9, colors));
      expect(report.openEdges, shape).toBe(0);
      expect(report.volume, shape).toBeGreaterThan(0);
    }
  });
});

describe("piece movement", () => {
  const surface = box(4, 4, 0.4);
  const pieces = voxelize(surface, 16);
  const ray = { origin: { x: 0, y: 0, z: 10 }, direction: { x: 0, y: 0, z: -1 } };
  const settings = resolveMosaic({})!;
  const farthest = (offset: Float32Array) => offset.reduce((max, v) => Math.max(max, Math.abs(v)), 0);
  const run = (motion: ReturnType<typeof createMotion>, seconds: number, pointer: typeof ray | null, frame = 1 / 60, s = settings) => {
    let moving = true;
    for (let t = 0; t < seconds - 1e-9; t += frame) moving = stepPieces(pieces, motion, s, pointer, frame, surface.size);
    return moving;
  };

  it("rests when nobody touches it", () => {
    expect(run(createMotion(pieces.count), 0.1, null)).toBe(false);
  });

  it("moves away from the pointer, then comes back and rests", () => {
    const motion = createMotion(pieces.count);
    expect(run(motion, 0.3, ray)).toBe(true);
    expect(farthest(motion.offset)).toBeGreaterThan(0.2);
    expect(run(motion, 3, null)).toBe(false);
    expect(farthest(motion.offset)).toBe(0);
  });

  it("goes quiet under a pointer that does not move", () => {
    const motion = createMotion(pieces.count);
    expect(run(motion, 4, ray)).toBe(false);
    expect(farthest(motion.offset)).toBeGreaterThan(0.2);
  });

  it("moves the same at 30, 60 and 144 images a second", () => {
    const results = [1 / 30, 1 / 60, 1 / 144].map((frame) => {
      const motion = createMotion(pieces.count);
      run(motion, 0.5, ray, frame);
      return farthest(motion.offset);
    });
    expect(results[0]).toBeCloseTo(results[1], 1);
    expect(results[2]).toBeCloseTo(results[1], 1);
  });

  it("never runs away, at any setting and after a long pause", () => {
    for (const reaction of ["repel", "attract", "swirl", "lift", "grow"] as const) {
      const s = resolveMosaic({ reaction, strength: 1, radius: 0.8, elasticity: 1 })!;
      const motion = createMotion(pieces.count);
      run(motion, 2, ray, 0.5, s);
      expect(farthest(motion.offset), reaction).toBeLessThan(surface.size * 4);
      expect(Number.isFinite(farthest(motion.offset)), reaction).toBe(true);
    }
  });

  it("flies apart and into place again", () => {
    const motion = createMotion(pieces.count);
    burstPieces(pieces, motion, surface.size, { x: 0, y: 0, z: 0 });
    run(motion, 0.15, null);
    expect(farthest(motion.offset)).toBeGreaterThan(0.5);
    run(motion, 4, null);
    expect(farthest(motion.offset)).toBe(0);
    scatterPieces(pieces, motion, surface.size);
    expect(farthest(motion.offset)).toBeGreaterThan(1);
    run(motion, 4, null);
    expect(farthest(motion.offset)).toBe(0);
  });

  it("repairs settings that make no sense", () => {
    expect(resolveMosaic(false)).toBeNull();
    expect(resolveMosaic({ piece: "star" as never, count: 1e9, gap: -3, strength: NaN })).toMatchObject({
      piece: "cube", count: 160, gap: 0, strength: 0.5,
    });
  });
});

describe("moving and turning a part", () => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg"><rect width="40" height="20" fill="#ffffff"/><rect x="50" width="20" height="20" fill="#ffffff"/></svg>`;

  it("keeps the mesh closed, facing outwards and in its new place", async () => {
    const shape = (await buildSvgGeometry(svg, { smoothness: 0.4 }))!;
    applyShape(shape, 1);
    const before = inspect(shape.geometry);
    const rest = Float32Array.from(shape.geometry.attributes.position.array);
    applyShape(shape, 1, { 0: { x: 0.2, y: 0.5, turn: 37, size: 1.3 } });
    const after = inspect(shape.geometry);
    expect(after.openEdges).toBe(0);
    expect(after.badNormals).toBe(0);
    expect(after.volume).toBeGreaterThan(before.volume);
    // The other part did not move, and the first one goes back exactly
    applyShape(shape, 1);
    expect(Float32Array.from(shape.geometry.attributes.position.array)).toEqual(rest);
  });
});

describe("a shape kept whole", () => {
  it("shows nothing of a piece in its place, and all of one that left", () => {
    expect(shedAmount(0, 1, 2)).toBe(0);
    expect(shedAmount(2 * 0.4, 1, 2)).toBeCloseTo(0.55, 6);
    expect(shedAmount(2, 1, 2)).toBe(1);
    // A piece that only grows shows too
    expect(shedAmount(0, 1.5, 2)).toBe(1);
  });

  it("is asked for by name, and can be cut finer than before", () => {
    expect(resolveMosaic({ where: "pointer", count: 160 })).toMatchObject({ where: "pointer", count: 160 });
    expect(resolveMosaic({ where: "elsewhere" as never, count: 500 })).toMatchObject({ where: "all", count: 160 });
  });
});
