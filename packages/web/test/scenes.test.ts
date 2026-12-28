import { beforeAll, describe, expect, it } from "vitest";
import type { ManifoldToplevel } from "manifold-3d";
import { MAX_SOLIDS, SOLID_SIZE } from "utraxis3d/solids";
import { DEMOS, demoSolids, type DemoId } from "@/lib/demos";
import { FRENCH } from "@/lib/french";
import { defaultProject, parseProject } from "@/lib/project";
import { MODULE, pitchRadius, wheelBody, wheels } from "@/lib/scenes/clock";
import { composeSolids, loadManifold } from "../../engine/src/build";

const same = (text: string) => text;
const IDS = Object.keys(DEMOS) as DemoId[];

let wasm: ManifoldToplevel;
beforeAll(async () => { wasm = await loadManifold(); });

describe("ready structures", () => {
  it.each(IDS)("%s: every part is legal and named, and the project comes back from a file unchanged", (id) => {
    const solids = demoSolids(id, same);
    expect(solids.length).toBeLessThanOrEqual(MAX_SOLIDS);
    expect(new Set(solids.map((solid) => solid.id)).size).toBe(solids.length);
    for (const solid of solids) {
      const numbers = [...solid.size, ...solid.at, ...(solid.turn ?? [])];
      expect(numbers.every(Number.isFinite), solid.name).toBe(true);
      expect(Math.min(...solid.size), solid.name).toBeGreaterThanOrEqual(SOLID_SIZE.min);
    }
    const project = { ...defaultProject, solids };
    expect(parseProject(JSON.parse(JSON.stringify(project)))?.solids).toEqual(solids);
  });

  it("has a French name for every part", () => {
    const names = new Set(IDS.flatMap((id) => demoSolids(id, same).map((solid) => solid.name!)));
    expect([...names].filter((name) => !(name in FRENCH))).toEqual([]);
  });

  it("gives the same structure each time", () => {
    for (const id of IDS) expect(demoSolids(id, same)).toEqual(demoSolids(id, same));
  });

  it.each(IDS)("%s joins into one closed object", (id) => {
    const solids = demoSolids(id, same);
    const built = composeSolids(wasm, solids);
    const { positions } = meshOf(built.geometry!);
    expect(built.failed).toEqual([]);
    expect(positions.length).toBeGreaterThan(0);
    expect(openEdges(positions)).toBe(0);
    // Nothing sinks below the ground
    expect(Math.min(...solids.map((solid) => built.bounds.get(solid.id)!.min.z))).toBeGreaterThan(-0.01);
  }, 30_000);
});

/** Corners of the triangles, three numbers each */
function meshOf(geometry: { getIndex(): { array: ArrayLike<number> } | null; getAttribute(name: string): { array: ArrayLike<number> } }) {
  const source = geometry.getAttribute("position").array;
  const index = geometry.getIndex()?.array;
  if (!index) return { positions: Float64Array.from(source) };
  const positions = new Float64Array(index.length * 3);
  for (let i = 0; i < index.length; i++) for (let k = 0; k < 3; k++) positions[i * 3 + k] = source[index[i] * 3 + k];
  return { positions };
}

/** Edges that do not have as many triangles on one side as on the other */
function openEdges(positions: Float64Array) {
  const ids = new Map<string, number>();
  const idOf = (i: number) => {
    const key = `${Math.fround(positions[i])},${Math.fround(positions[i + 1])},${Math.fround(positions[i + 2])}`;
    let id = ids.get(key);
    if (id === undefined) ids.set(key, id = ids.size);
    return id;
  };
  const edges = new Map<number, number>();
  for (let i = 0; i < positions.length; i += 9) {
    const [a, b, c] = [idOf(i), idOf(i + 3), idOf(i + 6)];
    for (const [from, to] of [[a, b], [b, c], [c, a]]) {
      // Two corners that are one point once written in a file
      if (from === to) continue;
      const [key, side] = from < to ? [from * 4e6 + to, 1] : [to * 4e6 + from, -1];
      edges.set(key, (edges.get(key) ?? 0) + side);
    }
  }
  return [...edges.values()].filter((sum) => sum !== 0).length;
}

describe("the works of the clock", () => {
  const train = wheels();
  const pairs = train.flatMap((a, i) => train.slice(i + 1).filter((b) => b.layer === a.layer).map((b) => [a, b] as const));
  const distance = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
  const meshes = pairs.filter(([a, b]) => Math.abs(distance(a, b) - pitchRadius(a.teeth) - pitchRadius(b.teeth)) < 0.01);

  it("turns every wheel by another, up to the escape wheel that the anchor holds", () => {
    expect(train).toHaveLength(14);
    const turning = new Set(meshes.flat());
    expect(train.filter((wheel) => !turning.has(wheel)).map((wheel) => wheel.name)).toEqual(["Escape wheel"]);
  });

  it("has no tooth inside another wheel, and wheels in one plane that do not mesh stay apart", () => {
    const solids = train.map((wheel, id) => ({ ...wheelBody(wheel), id }));
    const volume = (list: typeof solids) => volumeOf(meshOf(composeSolids(wasm, list).geometry!).positions);
    for (const [a, b] of pairs) {
      const [first, second] = [solids[train.indexOf(a)], solids[train.indexOf(b)]];
      const shared = volume([first]) + volume([second]) - volume([first, second]);
      expect(shared, `${a.name} and ${b.name} share ${shared.toFixed(3)} mm³`).toBeLessThan(0.05);
      if (!meshes.some(([c, d]) => c === a && d === b)) {
        expect(distance(a, b), `${a.name} and ${b.name}`).toBeGreaterThan(((a.teeth + b.teeth + 4) * MODULE) / 2);
      }
    }
  }, 30_000);
});

function volumeOf(p: Float64Array) {
  let sum = 0;
  for (let i = 0; i < p.length; i += 9) {
    sum += p[i] * (p[i + 4] * p[i + 8] - p[i + 5] * p[i + 7]) - p[i + 1] * (p[i + 3] * p[i + 8] - p[i + 5] * p[i + 6]) + p[i + 2] * (p[i + 3] * p[i + 7] - p[i + 4] * p[i + 6]);
  }
  return Math.abs(sum) / 6;
}
