/**
 * =============================================================================
 * Benchmarks: geometry
 * =============================================================================
 *
 * The same drawings, raised by the usual three.js recipe (SVGLoader and
 * ExtrudeGeometry as they come) and by the engine; then the structures, joined
 * the first time and after one of their groups moved.
 */

import * as THREE from "three";
import { SVGLoader } from "three/addons/loaders/SVGLoader.js";
import { SolidComposer, loadManifold } from "../../packages/engine/src/build";
import { applyShape, buildSvgGeometry } from "../../packages/engine/src/geometry";
import { assetPaths, loadFont, textToSvg } from "../../packages/engine/src/index";
import { DEMOS, demoSolids, type DemoId } from "../../packages/web/src/lib/demos";

assetPaths.manifold = "/manifold/";

const svg = (box: string, content: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}">${content}</svg>`;
const many = (count: number, one: (x: number, y: number, i: number) => string) =>
  Array.from({ length: count }, (_, i) => one((i % 20) * 12, Math.floor(i / 20) * 12, i)).join("");

/** Middle of several tries, after a first one that only warms the code up */
async function median(run: () => unknown, tries = 9): Promise<number> {
  await run();
  const times: number[] = [];
  for (let i = 0; i < tries; i++) {
    const start = performance.now();
    await run();
    times.push(performance.now() - start);
  }
  return times.sort((a, b) => a - b)[tries >> 1];
}

/** Edges that belong to one face only: a slicer sees a hole there. */
function openEdges(geometries: THREE.BufferGeometry[]): number {
  let open = 0;
  for (const geometry of geometries) {
    geometry.computeBoundingBox();
    const grid = Math.max(...geometry.boundingBox!.getSize(new THREE.Vector3()).toArray()) * 1e-5;
    const { position } = geometry.attributes;
    const names = new Map<string, number>();
    const corner = Array.from({ length: position.count }, (_, i) => {
      const key = [position.getX(i), position.getY(i), position.getZ(i)].map((value) => Math.round(value / grid)).join();
      if (!names.has(key)) names.set(key, names.size);
      return names.get(key)!;
    });
    const edges = new Map<string, number>();
    const at = (i: number) => corner[geometry.index ? geometry.index.getX(i) : i];
    const count = geometry.index ? geometry.index.count : position.count;
    for (let i = 0; i < count; i += 3) {
      const face = [at(i), at(i + 1), at(i + 2)];
      if (new Set(face).size < 3) continue;
      face.forEach((from, side) => {
        const to = face[(side + 1) % 3];
        edges.set(`${from}>${to}`, (edges.get(`${from}>${to}`) ?? 0) + 1);
      });
    }
    for (const [name, times] of edges) {
      const [from, to] = name.split(">");
      open += Math.max(0, times - (edges.get(`${to}>${from}`) ?? 0));
    }
  }
  return open;
}

const facts = (geometries: THREE.BufferGeometry[]) => ({
  triangles: geometries.reduce((sum, { index, attributes }) => sum + (index ?? attributes.position).count / 3, 0),
  kilobytes: Math.round(geometries.reduce((sum, { index, attributes }) =>
    sum + Object.values(attributes).reduce((size, { array }) => size + array.byteLength, index?.array.byteLength ?? 0), 0) / 1024),
  open: openEdges(geometries),
});

function usual(markup: string): THREE.BufferGeometry[] {
  const depth = new THREE.Box2();
  const shapes = new SVGLoader().parse(markup).paths.flatMap((path) => SVGLoader.createShapes(path));
  shapes.forEach((shape) => shape.getPoints().forEach((point) => depth.expandByPoint(point)));
  const size = Math.max(...depth.getSize(new THREE.Vector2()).toArray());
  return shapes.map((shape) => new THREE.ExtrudeGeometry(shape, { depth: size * 0.12, bevelThickness: size * 0.01, bevelSize: size * 0.005 }));
}

async function ours(markup: string): Promise<THREE.BufferGeometry[]> {
  const shape = await buildSvgGeometry(markup, { smoothness: 0.5 });
  applyShape(shape!, 1);
  return [shape!.geometry];
}

async function drawings() {
  const font = await loadFont("DM Sans");
  const list: [string, string][] = [
    ["A word, 9 letters", textToSvg("Utraxis3D", font)],
    ["A sentence, 55 letters", textToSvg("The workshop where a word, a sketch or a cube becomes a model of parts.", font)],
    ["300 shapes", svg("0 0 240 180", many(300, (x, y, i) => i % 3 ? `<circle cx="${x + 6}" cy="${y + 6}" r="5"/>` : `<rect x="${x + 1}" y="${y + 1}" width="10" height="10" rx="3"/>`))],
    ["A flat pixel picture, 64 × 64", svg("0 0 64 64", `<path d="${Array.from({ length: 4096 }, (_, i) => [i % 64, i >> 6]).filter(([x, y]) => Math.hypot(x - 31.5, y - 31.5) < 30 && (x * 7 + y * 3) % 5).map(([x, y]) => `M${x} ${y}h1v1h-1z`).join("")}"/>`)],
  ];
  const rows = [];
  for (const [name, markup] of list) {
    const [naive, engine] = [usual(markup), await ours(markup)];
    rows.push({
      name,
      usual: { ms: await median(() => usual(markup)), ...facts(naive) },
      ours: { ms: await median(() => ours(markup)), ...facts(engine) },
    });
  }
  return rows;
}

async function structures() {
  const wasm = await loadManifold();
  const rows = [];
  for (const id of Object.keys(DEMOS) as DemoId[]) {
    const solids = demoSolids(id, (text) => text);
    const composer = new SolidComposer(wasm);
    let start = performance.now();
    composer.compose(solids, undefined, true);
    const first = performance.now() - start;
    start = performance.now();
    const whole = composer.compose(solids, undefined, false);
    const join = performance.now() - start;
    const groups = Map.groupBy(solids.filter(({ assembly }) => assembly), ({ assembly }) => assembly);
    const group = new Set([...groups.values()].sort((a, b) => b.length - a.length)[0]);
    let step = 0;
    const move = await median(() => {
      step++;
      composer.compose(solids.map((solid) => (group.has(solid) ? { ...solid, at: [solid.at[0] + step, solid.at[1], solid.at[2]] } : solid)), undefined, true);
    });
    rows.push({ id, parts: solids.length, group: group.size, first, join, move, ...facts([whole.geometry]) });
  }
  return rows;
}

declare global {
  interface Window { bench: unknown }
}
window.bench = { drawings, structures };
