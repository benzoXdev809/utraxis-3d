import { describe, expect, it } from "vitest";
import * as THREE from "three";
import {
  arrange, fillCopies, fillShape, resolveCopies, resolveShape, PART_STRIDE, type Arranged, copySpread } from "../src/arrange";
import { applyColors, applyShape, buildSvgGeometry, partOfVertex } from "../src/geometry";
import { buildSurface } from "../src/surface";
import { PaintLayer, decodePoints, encodePoint } from "../src/paint";
import type { CopySettings, ShapeSettings } from "../src/types";
import { inspect } from "./helpers";

const SQUARES = `<svg xmlns="http://www.w3.org/2000/svg">
  <rect x="0" y="0" width="20" height="20" fill="#ff0000"/>
  <rect x="30" y="0" width="20" height="20" fill="#00ff00"/>
  <rect x="60" y="0" width="20" height="20" fill="#0000ff"/>
  <circle cx="105" cy="10" r="12"/>
</svg>`;
const BAR = `<svg xmlns="http://www.w3.org/2000/svg"><rect width="100" height="20"/></svg>`;

async function extruded(svg: string) {
  const shape = (await buildSvgGeometry(svg, { smoothness: 0.3, layered: true }))!;
  applyShape(shape, 1);
  applyColors(shape, {}, { useSvgColors: true, color: "#ffffff" });
  return shape;
}

async function bent(svg: string, settings: ShapeSettings | null, copies?: CopySettings, up: 1 | -1 = -1) {
  const shape = await extruded(svg);
  return arrange(
    [{ geometry: shape.geometry, partOf: (v) => partOfVertex(shape, v)! }],
    { shape: settings && resolveShape(settings), copies: resolveCopies(copies), up }
  );
}

const sizeOf = ({ geometries }: Arranged) => {
  const box = new THREE.Box3();
  for (const { geometry } of geometries) box.union(geometry.boundingBox!);
  return box.getSize(new THREE.Vector3());
};

const DEFORMATIONS: [string, ShapeSettings][] = [
  ["half circle", { circle: 180 }],
  ["full circle", { circle: 360 }],
  ["circle the other way", { circle: -270 }],
  ["cylinder", { wrap: 300 }],
  ["wave", { wave: 0.8, waves: 3 }],
  ["twist", { twist: 270 }],
  ["taper", { taper: 0.6 }],
  ["dome", { bulge: 1 }],
  ["everything at once", { circle: 200, wrap: 90, wave: 0.4, twist: 90, taper: -0.3, bulge: 0.5 }],
  ["stretch and lean", { stretchX: 1.8, stretchY: 0.5, stretchZ: 3, lean: 0.7 }],
  ["swirl", { swirl: 200 }],
  ["spin", { spin: -180 }],
  ["pinch", { pinch: -0.7 }],
  ["waist", { pinch: 0.8 }],
  ["along a line", { path: [-1, -0.4, -0.3, 0.4, 0.3, -0.4, 1, 0.4] }],
  ["along a loop", { path: [0, -1, -1, 0, 0, 1, 1, 0, 0, -1] }],
  ["all the new ones", { stretchX: 1.4, lean: -0.3, swirl: 60, spin: 90, pinch: 0.3, path: [-1, 0, 0, 0.6, 1, 0] }],
];

describe("modeling settings", () => {
  it("leaves a shape alone when nothing is set", () => {
    expect(resolveShape()).toBeNull();
    expect(resolveShape({ circle: 0, keepParts: true })).toBeNull();
    expect(resolveCopies({ count: 5 })).toBeNull();
  });

  it("keeps every number inside its limits", () => {
    expect(fillShape({ circle: 9999, taper: -5, waves: NaN, wave: Infinity })).toMatchObject({ circle: 360, taper: -0.9, waves: 2, wave: 0 });
    expect(fillCopies({ layout: "spiral" as never, count: 1000, spacing: -3 })).toEqual({ layout: "none", count: 36, spacing: 0 });
  });
});

describe("bending", () => {
  it.each(DEFORMATIONS)("keeps the solid closed and facing outward: %s", async (_name, settings) => {
    for (const keepParts of [false, true]) {
      const result = await bent(SQUARES, { ...settings, keepParts });
      const [{ geometry }] = result.geometries;
      const report = inspect(geometry, 0.001);
      expect(report.openEdges).toBe(0);
      expect(report.volume).toBeGreaterThan(0);
      // A few corners of hard bends may tilt past their face
      expect(report.badNormals).toBeLessThan(report.triangles * 0.01);
      for (const value of geometry.attributes.position.array) expect(Number.isFinite(value)).toBe(true);
      geometry.dispose();
    }
  });

  it("draws as many half waves as asked for", async () => {
    for (const waves of [1, 2, 4]) {
      const [{ geometry }] = (await bent(BAR, { wave: 0.8, waves, keepParts: false })).geometries;
      const { position, rest } = geometry.attributes;
      // Height gained by the points of the top edge, from left to right
      const gains: [number, number][] = [];
      for (let i = 0; i < position.count; i++) {
        if (Math.abs(rest.getY(i)) < 0.5) gains.push([rest.getX(i), position.getY(i) - rest.getY(i)]);
      }
      gains.sort((a, b) => a[0] - b[0]);
      const clear = gains.map(([, gain]) => gain).filter((gain) => Math.abs(gain) > 0.3);
      const changes = clear.filter((gain, i) => i > 0 && Math.sign(gain) !== Math.sign(clear[i - 1])).length;
      // One change of side between two half waves, the ends staying level
      // when their number is even
      expect(changes).toBe(waves % 2 === 0 ? waves - 1 : waves);
    }
  });

  it("turns a bar into a ring", async () => {
    const flat = sizeOf(await bent(BAR, { circle: 0.001, keepParts: false }));
    const ring = sizeOf(await bent(BAR, { circle: 360, keepParts: false }));
    // The rounded edges add the same length to both sides
    expect(flat.x / flat.y).toBeCloseTo(5, 0);
    expect(ring.x / ring.y).toBeCloseTo(1, 1);
    // A ring is narrower than the bar it came from: its width is the diameter
    expect(ring.x).toBeLessThan(flat.x * 0.6);
  });

  it("curves upward or downward as seen on screen, whichever way Y points", async () => {
    // The ends of an arch go down on screen: that is +Y in SVG space, -Y in model space
    for (const up of [1, -1] as const) {
      const { geometries } = await bent(BAR, { circle: 180, keepParts: false }, undefined, up);
      const position = geometries[0].geometry.attributes.position;
      let middle = 0, ends = 0, middles = 0, sides = 0;
      for (let i = 0; i < position.count; i++) {
        if (Math.abs(position.getX(i) - 50) < 5) { middle += position.getY(i); middles++; }
        if (Math.abs(position.getX(i) - 50) > 25) { ends += position.getY(i); sides++; }
      }
      expect(Math.sign(middle / middles - ends / sides)).toBe(up);
    }
  });

  it("keeps the form of the letters when asked to", async () => {
    const result = await bent(SQUARES, { circle: 300, keepParts: true });
    const [{ geometry, partOf }] = result.geometries;
    const rest = geometry.attributes.rest;
    const position = geometry.attributes.position;
    // Distances inside one square are unchanged, up to one common scale
    const corners: number[] = [];
    for (let i = 0; i < position.count && corners.length < 40; i++) if (partOf(i) === 0) corners.push(i);
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), d = new THREE.Vector3();
    const ratios: number[] = [];
    for (let i = 1; i < corners.length; i++) {
      a.fromBufferAttribute(rest, corners[0]);
      b.fromBufferAttribute(rest, corners[i]);
      c.fromBufferAttribute(position, corners[0]);
      d.fromBufferAttribute(position, corners[i]);
      if (a.distanceTo(b) > 1) ratios.push(c.distanceTo(d) / a.distanceTo(b));
    }
    expect(Math.max(...ratios) - Math.min(...ratios)).toBeLessThan(1e-3);
  });

  // Five letters in a line, and one big one under them, as in a two-line title
  const TITLE = `<svg xmlns="http://www.w3.org/2000/svg">
    ${[0, 1, 2, 3, 4].map((i) => `<rect x="${i * 24}" y="0" width="20" height="20"/>`).join("")}
    <rect x="44" y="30" width="28" height="28"/>
  </svg>`;

  /** The points of each part of a bent drawing, seen from the front */
  async function partsOf(svg: string, settings: ShapeSettings) {
    const [{ geometry, partOf }] = (await bent(svg, settings)).geometries;
    const position = geometry.attributes.position;
    const points = new Map<number, THREE.Vector2[]>();
    for (let i = 0; i < position.count; i++) {
      if (!points.has(partOf(i))) points.set(partOf(i), []);
      points.get(partOf(i))!.push(new THREE.Vector2(position.getX(i), position.getY(i)));
    }
    const ordered = [...points.keys()].sort().map((part) => points.get(part)!);
    const boxes = ordered.map((list) => new THREE.Box2().setFromPoints(list));
    return { geometry, points: ordered, centers: boxes.map((box) => box.getCenter(new THREE.Vector2())), boxes };
  }

  it("makes a ring of the widest line and keeps a long line upright in its middle", async () => {
    const { geometry, points, centers, boxes } = await partsOf(TITLE, { circle: 360, keepParts: true });
    const hub = centers[5];
    const distances = centers.slice(0, 5).map((center) => center.distanceTo(hub));
    // Every letter of the line is at the same distance from the big one
    expect(Math.max(...distances) / Math.min(...distances)).toBeLessThan(1.05);
    // The big one kept its sides straight, and no letter comes into it
    const big = boxes[5].getSize(new THREE.Vector2());
    expect(big.x / big.y).toBeCloseTo(1, 1);
    const reach = Math.max(...points[5].map((point) => point.distanceTo(hub)));
    for (const list of points.slice(0, 5)) {
      expect(Math.min(...list.map((point) => point.distanceTo(hub)))).toBeGreaterThan(reach);
    }
    // The line goes most of the way around
    const angles = centers.slice(0, 5).map((center) => Math.atan2(center.x - hub.x, center.y - hub.y));
    expect(Math.max(...angles) - Math.min(...angles)).toBeGreaterThan(Math.PI * 1.3);
    expect(inspect(geometry).openEdges).toBe(0);
  });

  /** Convex outline of a set of points */
  function outline(points: THREE.Vector2[]): THREE.Vector2[] {
    const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
    const turn = (o: THREE.Vector2, a: THREE.Vector2, b: THREE.Vector2) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
    const half = (list: THREE.Vector2[]) => {
      const hull: THREE.Vector2[] = [];
      for (const point of list) {
        while (hull.length > 1 && turn(hull[hull.length - 2], hull[hull.length - 1], point) <= 0) hull.pop();
        hull.push(point);
      }
      return hull.slice(0, -1);
    };
    return [...half(sorted), ...half([...sorted].reverse())];
  }

  /** How far two convex shapes go into each other; 0 when they are apart */
  function overlap(a: THREE.Vector2[], b: THREE.Vector2[]): number {
    const [first, second] = [outline(a), outline(b)];
    let smallest = Infinity;
    for (const shape of [first, second]) {
      for (let i = 0; i < shape.length; i++) {
        const edge = shape[(i + 1) % shape.length].clone().sub(shape[i]);
        const axis = new THREE.Vector2(-edge.y, edge.x).normalize();
        const span = (list: THREE.Vector2[]) => {
          const values = list.map((point) => point.dot(axis));
          return [Math.min(...values), Math.max(...values)];
        };
        const [low, high] = span(first);
        const [min, max] = span(second);
        smallest = Math.min(smallest, Math.min(high, max) - Math.max(low, min));
        if (smallest <= 0) return 0;
      }
    }
    return smallest;
  }

  it("never lays the letters of an arched title over each other", async () => {
    for (const circle of [90, 150, -150, 250, 270, 360, -360]) {
      const { points } = await partsOf(TITLE, { circle, keepParts: true });
      points.forEach((letter, i) => {
        points.slice(i + 1).forEach((other, j) => expect(overlap(letter, other), `${circle}°: ${i} and ${i + 1 + j}`).toBeLessThan(1));
      });
    }
  });

  it("does not draw hidden parts", async () => {
    const shape = await extruded(SQUARES);
    applyShape(shape, 1, { 1: { hidden: true } });
    const all = await bent(SQUARES, { twist: 90 });
    const some = arrange(
      [{ geometry: shape.geometry, partOf: (v) => partOfVertex(shape, v)! }],
      { shape: resolveShape({ twist: 90 }), copies: null, up: -1 }
    );
    expect(some.geometries[0].geometry.index!.count).toBeLessThan(all.geometries[0].geometry.index!.count);
    expect(inspect(some.geometries[0].geometry).openEdges).toBe(0);
  });

  it("takes a model turned by a matrix, mirrored or not, without opening it", () => {
    const box = new THREE.BoxGeometry(4, 1, 1, 1, 1, 1);
    for (const scale of [1, -1]) {
      const result = arrange(
        [{ geometry: box, matrix: new THREE.Matrix4().makeScale(scale, 1, 1), partOf: () => 0 }],
        { shape: resolveShape({ circle: 180 }), copies: null, up: 1 }
      );
      const report = inspect(result.geometries[0].geometry);
      expect(report.openEdges).toBe(0);
      expect(report.volume).toBeGreaterThan(0);
      // The bar was cut finely enough to be round
      expect(report.triangles).toBeGreaterThan(400);
    }
  });
});

describe("copies", () => {
  const layouts = ["ring", "carousel", "grid", "mirror"] as const;

  it.each(layouts)("places copies without overlap: %s", async (layout) => {
    const result = await bent(SQUARES, null, { layout, count: 6 });
    expect(result.copies).toHaveLength(layout === "mirror" ? 2 : 6);
    const [{ geometry }] = result.geometries;
    const boxes = result.copies.map((matrix) => geometry.boundingBox!.clone().applyMatrix4(matrix).expandByScalar(-0.5));
    if (layout === "grid" || layout === "mirror") {
      boxes.forEach((box, i) => boxes.slice(i + 1).forEach((other) => expect(box.intersectsBox(other)).toBe(false)));
    }
    const centers = boxes.map((box) => box.getCenter(new THREE.Vector3()).toArray().map(Math.round).join());
    expect(new Set(centers).size).toBe(result.copies.length);
    expect(result.largest).toBeGreaterThanOrEqual(Math.max(...sizeOf(result).toArray()) - 1e-6);
  });

  it("keeps everything around the middle of the shape", async () => {
    for (const layout of layouts) {
      const result = await bent(SQUARES, null, { layout, count: 8 });
      const one = result.geometries[0].geometry.boundingBox!.getCenter(new THREE.Vector3());
      expect(result.center.distanceTo(one)).toBeLessThan(result.largest * 0.02);
    }
  });
});

describe("paint on a modeled shape", () => {
  it("stays on the same spot of the artwork when the shape is bent or copied", async () => {
    const RED = "#ff0000";
    const surfaceOf = (result: Arranged, copy = 0) => buildSurface(
      result.geometries.map(({ geometry, partOf }) => ({
        geometry,
        matrix: result.copies[copy],
        material: new THREE.MeshStandardMaterial({ color: "#000000" }),
        partOf: (v: number) => partOf(v) + copy * PART_STRIDE,
      })),
      1 / 90,
      result.place
    );

    const flat = surfaceOf(await bent(BAR, { circle: 0.001, keepParts: false }));
    const curved = surfaceOf(await bent(BAR, { circle: 300, keepParts: false }));

    // A point near the right end of the front face of the flat bar
    let pick = -1;
    for (let v = 0; v < flat.parts.length; v++) {
      const x = flat.rest[v * 3], y = flat.rest[v * 3 + 1], z = flat.rest[v * 3 + 2];
      if (flat.restNormals[v * 3 + 2] > 0.9 && z > 0 && Math.abs(x - 85) < 2 && Math.abs(y - 10) < 2) { pick = v; break; }
    }
    expect(pick).toBeGreaterThanOrEqual(0);
    const at = (surface: typeof flat, v: number) => ({
      part: surface.parts[v],
      position: new THREE.Vector3().fromArray(surface.positions, v * 3),
      normal: new THREE.Vector3().fromArray(surface.normals, v * 3),
      rest: {
        position: new THREE.Vector3().fromArray(surface.rest, v * 3),
        normal: new THREE.Vector3().fromArray(surface.restNormals, v * 3),
      },
    });
    const stored = encodePoint(flat, at(flat, pick));
    const [found] = decodePoints(curved, stored);
    expect(found.rest!.position.distanceTo(at(flat, pick).rest.position)).toBeLessThan(0.5);
    // Where it is drawn now is not where it was
    expect(found.position.distanceTo(found.rest!.position)).toBeGreaterThan(10);

    const layer = new PaintLayer(curved);
    layer.apply({ tool: "brush", color: RED, size: 0.03, points: stored });
    let painted = 0;
    for (let v = 0; v < curved.parts.length; v++) {
      if (layer.rgba[v * 4 + 3] < 0.5) continue;
      painted++;
      expect(Math.abs(curved.rest[v * 3] - 85)).toBeLessThan(8);
    }
    expect(painted).toBeGreaterThan(5);
  });

  it("does not turn mirrored copies inside out", async () => {
    const result = await bent(BAR, null, { layout: "mirror" });
    const surface = buildSurface(
      result.geometries.map(({ geometry, partOf }) => ({
        geometry, matrix: result.copies[1], material: new THREE.MeshStandardMaterial(), partOf,
      })),
      1 / 60
    );
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(surface.positions, 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(surface.normals, 3));
    geometry.setIndex(new THREE.BufferAttribute(surface.index, 1));
    expect(inspect(geometry).volume).toBeGreaterThan(0);
    expect(inspect(geometry).openEdges).toBe(0);
  });
});

describe("copySpread", () => {
  const box = (from: number, to: number) => new THREE.Box3(new THREE.Vector3(from, 0, 0), new THREE.Vector3(to, 1, 1));

  it("measures copies against one of them, within limits", () => {
    expect(copySpread([{ box: box(0, 2), first: true }])).toBe(1);
    expect(copySpread([{ box: box(0, 2), first: true }, { box: box(4, 6), first: false }])).toBe(3);
    expect(copySpread([{ box: box(0, 1), first: true }, { box: box(90, 91), first: false }])).toBe(4);
    expect(copySpread([])).toBe(1);
  });
});

describe("stretching", () => {
  it("widens, heightens and thickens by what is asked", async () => {
    const plain = sizeOf(await bent(SQUARES, null));
    const stretched = sizeOf(await bent(SQUARES, { stretchX: 2, stretchY: 1.5, stretchZ: 0.5 }));
    expect(stretched.x).toBeCloseTo(plain.x * 2, 3);
    expect(stretched.y).toBeCloseTo(plain.y * 1.5, 3);
    expect(stretched.z).toBeCloseTo(plain.z * 0.5, 3);
  });

  it("keeps where the points were, so that paint follows", async () => {
    const { geometries: [{ geometry }] } = await bent(SQUARES, { stretchX: 2 });
    const rest = geometry.attributes.rest;
    const now = geometry.attributes.position;
    const center = (attribute: typeof rest) => {
      let min = Infinity, max = -Infinity;
      for (let i = 0; i < attribute.count; i++) { min = Math.min(min, attribute.getX(i)); max = Math.max(max, attribute.getX(i)); }
      return max - min;
    };
    expect(center(now)).toBeCloseTo(center(rest) * 2, 3);
  });

  it("moves a painted point like the surface around it", async () => {
    const result = await bent(SQUARES, { stretchX: 2, lean: 0.5 });
    const { geometry } = result.geometries[0];
    const rest = geometry.attributes.rest;
    for (let i = 0; i < rest.count; i += 97) {
      const position = new THREE.Vector3().fromBufferAttribute(rest, i);
      const facing = new THREE.Vector3(0, 0, 1);
      result.place(result.geometries[0].partOf(i), position, facing);
      expect(position.distanceTo(new THREE.Vector3().fromBufferAttribute(geometry.attributes.position, i))).toBeLessThan(1e-3);
    }
  });
});

describe("following a line", () => {
  const circle = [0, -1, -0.71, -0.71, -1, 0, -0.71, 0.71, 0, 1, 0.71, 0.71, 1, 0, 0.71, -0.71, 0, -1];

  it("ignores a line that is too short or broken", () => {
    expect(resolveShape({ path: [0, 0, 0.01, 0] })).toBeNull();
    expect(resolveShape({ path: [NaN, 0, 1] })).toBeNull();
    expect(fillShape({ path: [-5, 0, 5, 0] }).path).toEqual([-1, 0, 1, 0]);
    expect(fillShape({ path: Array.from({ length: 400 }, (_, i) => Math.sin(i)) }).path).toHaveLength(128);
  });

  it("leaves a shape straight on a straight line", async () => {
    const plain = sizeOf(await bent(BAR, null));
    const followed = sizeOf(await bent(BAR, { path: [-1, 0, 1, 0] }));
    expect(followed.x).toBeCloseTo(plain.x, 1);
    expect(followed.y).toBeCloseTo(plain.y, 1);
  });

  it("bends a bar around a loop, leaving a gap", async () => {
    const plain = sizeOf(await bent(BAR, null));
    const looped = sizeOf(await bent(BAR, { path: circle }));
    // The line is a little longer than the bar: its circle is that long around
    const across = plain.x / 0.92 / Math.PI;
    expect(looped.y).toBeGreaterThan(across * 0.9);
    expect(looped.x).toBeLessThan(plain.x * 0.6);
  });

  it("goes up where the line goes up, as seen on screen", async () => {
    // A drawing has its Y axis downwards: the right end has to end up higher on screen
    const { geometries: [{ geometry }] } = await bent(BAR, { path: [-1, -1, 1, 1] });
    const position = geometry.attributes.position;
    let right = 0;
    for (let i = 1; i < position.count; i++) if (position.getX(i) > position.getX(right)) right = i;
    geometry.computeBoundingBox();
    const middle = geometry.boundingBox!.getCenter(new THREE.Vector3());
    expect(position.getY(right)).toBeLessThan(middle.y);
  });

  it("keeps letters their size", async () => {
    const plain = await bent(SQUARES, null);
    const followed = await bent(SQUARES, { path: circle, keepParts: true, pathSize: 2 });
    const edge = (result: Arranged) => {
      const position = result.geometries[0].geometry.attributes.position;
      const triangle = result.geometries[0].geometry.index!;
      const [a, b] = [0, 1].map((k) => new THREE.Vector3().fromBufferAttribute(position, triangle.getX(k)));
      return a.distanceTo(b);
    };
    expect(edge(followed)).toBeCloseTo(edge(plain), 3);
  });

  /** Two rows of two cubes, as two lines of text, with Y upwards */
  const twoRows = () => [[0, 40], [30, 40], [0, 0], [30, 0]].map(([x, y], part) => ({
    geometry: new THREE.BoxGeometry(20, 20, 5).translate(x, y, 0),
    partOf: () => part,
  }));
  const along = (path: number[]) => arrange(twoRows(), { shape: resolveShape({ path, keepParts: true }), copies: null, up: 1 })
    .geometries.map(({ geometry }) => {
      geometry.computeBoundingBox();
      return geometry;
    });

  it("writes the lines of a text one after the other", async () => {
    const centers = along([-1, 0, 1, 0]).map((geometry) => geometry.boundingBox!.getCenter(new THREE.Vector3()));
    const ys = centers.map((c) => c.y);
    expect(Math.max(...ys) - Math.min(...ys)).toBeLessThan(0.5);
    const xs = centers.map((c) => c.x);
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
    for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeGreaterThan(19.9);
  });

  it("never shrinks a letter in a sharp turn", async () => {
    for (const geometry of along([-1, -1, 0, 1, 0.02, -1, 1, 1])) {
      const position = geometry.attributes.position;
      const center = geometry.boundingBox!.getCenter(new THREE.Vector3());
      let reach = 0;
      for (let i = 0; i < position.count; i++) reach = Math.max(reach, center.distanceTo(new THREE.Vector3().fromBufferAttribute(position, i)));
      expect(reach).toBeCloseTo(Math.hypot(10, 10, 2.5), 2);
    }
  });
});
