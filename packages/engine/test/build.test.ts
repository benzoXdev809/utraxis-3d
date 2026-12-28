import { beforeAll, describe, expect, it } from "vitest";
import type { ManifoldToplevel } from "manifold-3d";
import {
  composeSolids, defaultSolid, fillSolid, gearModule, loadManifold, OPENINGS, SOLID_KINDS, SolidComposer, thickestWall,
} from "../src/build";
import { prepareArt } from "../src/art-mesh";
import type { SolidShape } from "../src/types";
import { inspect } from "./helpers";

let wasm: ManifoldToplevel;
beforeAll(async () => { wasm = await loadManifold(); });

const box = (more: Partial<SolidShape> = {}): SolidShape => ({ ...defaultSolid("box", 0), ...more });

function check(solids: SolidShape[]) {
  const built = composeSolids(wasm, solids);
  expect(built.failed).toEqual([]);
  expect(built.geometry).not.toBeNull();
  const report = inspect(built.geometry!, 0.001);
  expect(report.openEdges).toBe(0);
  expect(report.badNormals).toBeLessThan(report.triangles * 0.02);
  return { built, report };
}

describe("basic solids", () => {
  it.each(SOLID_KINDS)("makes a closed %s of exactly the size asked for", (kind) => {
    const solid = { ...defaultSolid(kind, 3), size: [40, 20, 10] as [number, number, number], at: [5, 6, 7] as [number, number, number] };
    const { built, report } = check([solid]);
    expect(report.volume).toBeGreaterThan(0);
    const box = built.box;
    for (const [axis, size, at] of [["x", 40, 5], ["y", 20, 6], ["z", 10, 7]] as const) {
      expect(box.max[axis] - box.min[axis]).toBeCloseTo(size, 0);
      expect((box.max[axis] + box.min[axis]) / 2).toBeCloseTo(at, 0);
    }
    expect(new Set(built.partOf)).toEqual(new Set([3]));
  });

  it("rounds edges without changing the size", () => {
    for (const kind of ["box", "cylinder"] as const) {
      const solid = { ...defaultSolid(kind, 0), size: [30, 30, 20] as [number, number, number], round: 0.6 };
      const { built, report } = check([solid]);
      expect(built.box.max.x - built.box.min.x).toBeCloseTo(30, 0);
      expect(report.volume).toBeLessThan(kind === "box" ? 18000 : Math.PI * 225 * 20);
    }
  });
});

describe("hollow and holes", () => {
  it("hollows a cylinder into a tube that stays closed", () => {
    const tube: SolidShape = { ...defaultSolid("cylinder", 0), size: [30, 30, 40], wall: 3, open: "through" };
    const { report } = check([tube]);
    expect(report.volume).toBeCloseTo(Math.PI * (15 * 15 - 12 * 12) * 40, -2);
  });

  it("leaves a bottom when open at the top, and a void when closed", () => {
    const full = 30 * 30 * 20;
    const cup = check([box({ wall: 2, open: "top" })]).report.volume;
    const shut = check([box({ wall: 2, open: "closed" })]).report.volume;
    expect(cup).toBeCloseTo(full - 26 * 26 * 18, -1);
    expect(shut).toBeCloseTo(full - 26 * 26 * 16, -1);
  });

  it("digs a hole through, and gives its walls to the solid it is in", () => {
    const hole: SolidShape = { ...defaultSolid("cylinder", 1), hole: true, size: [10, 10, 60], at: [0, 0, 10] };
    const { built, report } = check([box(), hole]);
    expect(report.volume).toBeCloseTo(30 * 30 * 20 - Math.PI * 25 * 20, -2);
    expect(new Set(built.partOf)).toEqual(new Set([0]));
    expect(built.ids).toEqual([0]);
    expect(built.holes.map((entry) => entry.id)).toEqual([1]);
    expect(built.bounds.get(1)!.max.z).toBeCloseTo(40, 3);
  });

  it("joins overlapping solids into one, keeping who is who", () => {
    const ball: SolidShape = { ...defaultSolid("sphere", 7), at: [15, 0, 20] };
    const { built } = check([box(), ball]);
    expect(new Set(built.partOf)).toEqual(new Set([0, 7]));
  });

  it("leaves nothing when everything is dug away, and skips what is hidden", () => {
    const eraser = box({ id: 1, hole: true, size: [50, 50, 50] });
    const built = composeSolids(wasm, [box(), eraser]);
    expect(built.geometry).toBeNull();
    expect(built.holes).toHaveLength(1);
    expect(composeSolids(wasm, [box({ hidden: true })]).geometry).toBeNull();
    expect(composeSolids(wasm, []).geometry).toBeNull();
  });

  it("turns around X, then Y, then Z", () => {
    const { built } = check([box({ size: [40, 10, 10], turn: [0, 0, 90], at: [0, 0, 0] })]);
    expect(built.box.max.y).toBeCloseTo(20, 1);
    expect(built.box.max.x).toBeCloseTo(5, 1);
  });
});

describe("artwork as a solid", () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M10 10H90V90H10Z M30 30V70H70V30Z" fill-rule="evenodd"/><circle cx="50" cy="50" r="10"/></svg>';

  it("can be drilled like any solid", async () => {
    const art = new Map([[svg, await prepareArt(svg)]]);
    const sign: SolidShape = { id: 0, kind: "art", svg, size: [40, 40, 4], at: [0, 0, 2] };
    const hole: SolidShape = { ...defaultSolid("cylinder", 1), hole: true, size: [4, 4, 20], at: [0, 17.5, 2] };
    const built = composeSolids(wasm, [sign, hole], art);
    expect(built.failed).toEqual([]);
    const report = inspect(built.geometry!, 0.001);
    expect(report.openEdges).toBe(0);
    expect(report.volume).toBeGreaterThan(1000);
    expect(built.box.max.x - built.box.min.x).toBeCloseTo(40, 1);
    expect(built.box.max.z - built.box.min.z).toBeCloseTo(4, 2);
  });
});

describe("solids read from a file", () => {
  it("keeps what makes sense inside its limits", () => {
    expect(fillSolid({ id: 2, kind: "box", size: [1e9, -4, 5], wall: -3, sides: 99, turn: [720, 0, "x"] })).toEqual({
      id: 2, kind: "box", at: [0, 0, 10], size: [1000, 0.4, 5], sides: 24, turn: [0, 0, 0],
    });
    for (const bad of [null, 3, { kind: "box" }, { id: -1, kind: "box" }, { id: 1, kind: "car" }, { id: 1, kind: "art" }]) {
      expect(fillSolid(bad)).toBeNull();
    }
  });
});

describe("gears, arches, domes and twisted columns", () => {
  const volumeOf = (solid: Partial<SolidShape> & Pick<SolidShape, "kind">) =>
    inspect(composeSolids(wasm, [{ ...defaultSolid(solid.kind, 0), ...solid }]).geometry!);

  it("opens each kind where it can, and stays closed as a surface", () => {
    for (const kind of SOLID_KINDS) {
      const full = kind === "art" ? null : volumeOf({ kind });
      for (const open of OPENINGS[kind] ?? []) {
        const hollow = volumeOf({ kind, wall: 2, open });
        expect(hollow.openEdges, `${kind} ${open}`).toBe(0);
        expect(hollow.volume, `${kind} ${open}`).toBeLessThan(full!.volume * 0.95);
        expect(hollow.volume, `${kind} ${open}`).toBeGreaterThan(0);
      }
    }
  });

  it("lets a flat ring have a wall wider than it is thick", () => {
    const ring = { kind: "cylinder", size: [92, 92, 2], wall: 12, open: "through" } as const;
    expect(thickestWall(ring)).toBe(46);
    const area = Math.PI * (46 ** 2 - 34 ** 2);
    expect(volumeOf({ ...ring, size: [...ring.size] }).volume / (area * 2)).toBeCloseTo(1, 2);
    expect(thickestWall({ kind: "cylinder", size: [92, 92, 2] })).toBe(1);
  });

  it("makes gears of one module mesh without touching", () => {
    const module = 2;
    const gear = (id: number, teeth: number, x: number, turn: number): SolidShape =>
      ({ id, kind: "gear", sides: teeth, size: [module * (teeth + 2), module * (teeth + 2), 6], at: [x, 0, 3], turn: [0, 0, turn] });
    const [first, second] = [gear(0, 20, 0, 0), gear(1, 13, (module * 33) / 2, 180 + 180 / 13)];
    expect(gearModule(first)).toBeCloseTo(gearModule(second), 9);
    const volume = (...solids: SolidShape[]) => inspect(composeSolids(wasm, solids).geometry!).volume;
    expect(volume(first) + volume(second) - volume(first, second)).toBeLessThan(0.01);
    // Turned by half a tooth, they would run into each other
    const wrong = { ...second, turn: [0, 0, 180] as [number, number, number] };
    expect(volume(first) + volume(wrong) - volume(first, wrong)).toBeGreaterThan(20);
  });
});

describe("a scene that is changed again and again", () => {
  const scene = (moved = 0): SolidShape[] => [
    ...Array.from({ length: 30 }, (_, id): SolidShape => ({ ...defaultSolid("box", id), size: [8, 8, 8], at: [id * 6 + (id === 4 ? moved : 0), 0, 4] })),
    { ...defaultSolid("cylinder", 30), hole: true, size: [4, 4, 30], at: [0, 0, 4] },
  ];

  it("gives the same object as one made from nothing", () => {
    const composer = new SolidComposer(wasm);
    // Added up in another order, the volume differs by its last digits
    const summary = (built: ReturnType<typeof composeSolids>) => {
      const { triangles, volume, openEdges, size } = inspect(built.geometry!);
      return { triangles, volume: volume.toFixed(2), openEdges, size: size.toArray() };
    };
    try {
      composer.compose(scene());
      for (const moved of [3, -2, 0]) {
        expect(summary(composer.compose(scene(moved)))).toEqual(summary(composeSolids(wasm, scene(moved))));
      }
      composer.compose([]);
      expect(summary(composer.compose(scene()))).toEqual(summary(composeSolids(wasm, scene())));
    } finally {
      composer.dispose();
    }
  });

  it("can leave solids side by side for speed, and says so", () => {
    const composer = new SolidComposer(wasm);
    try {
      const [loose, joined] = [composer.compose(scene(), undefined, true), composer.compose(scene())];
      expect([loose.loose, joined.loose]).toEqual([true, false]);
      expect(loose.ids).toEqual(joined.ids);
      expect(loose.box.equals(joined.box)).toBe(true);
      expect(loose.partOf).toHaveLength(loose.geometry!.attributes.position.count);
      // Boxes that overlap are counted twice until they are joined
      expect(inspect(loose.geometry!).volume).toBeGreaterThan(inspect(joined.geometry!).volume);
    } finally {
      composer.dispose();
    }
  });
});
