import { describe, expect, it } from "vitest";
import { fillSolid, MAX_SOLIDS } from "utraxis3d/solids";
import type { PaintOp, SolidShape } from "utraxis3d/types";
import { addSolid, alignSolid, changeSolid, copySolid, digHole, linkSolids, nearestSolids, removeSolid, repeatedParts, repeatSolid, tube, unlinkSolid } from "@/lib/solids";
import { animationOf, defaultProject, parseProject, restyle } from "@/lib/project";

const point = (part: number) => [part, 0.5, 0.5, 1, 0, 0, 1];

describe("shapes tool", () => {
  it("puts a new solid beside the others, not inside them", () => {
    const added = addSolid([tube(0)], "box")!;
    expect(added.id).toBe(1);
    const [first, box] = added.solids;
    expect(box.at[0] - box.size[0] / 2).toBeGreaterThan(first.at[0] + first.size[0] / 2);
    expect(box.at[2]).toBe(box.size[2] / 2);
  });

  it("makes a tube that is hollow and open at both ends", () => {
    expect(tube(3)).toMatchObject({ id: 3, kind: "cylinder", wall: 4, open: "through" });
  });

  it("needs a drawing to add one as a solid", () => {
    expect(addSolid([], "art")).toBeNull();
    expect(addSolid([], "art", { svg: "<svg/>", name: "Hi" })!.solids[0]).toMatchObject({ kind: "art", svg: "<svg/>", name: "Hi" });
  });

  it("digs a hole longer than the solid, in its middle", () => {
    const box = addSolid([], "box")!.solids[0];
    const [, hole] = digHole([box], box.id)!.solids;
    expect(hole).toMatchObject({ hole: true, kind: "cylinder", at: box.at });
    expect(hole.size[2]).toBeGreaterThan(box.size[2]);
    expect(hole.size[0]).toBeLessThan(box.size[0]);
  });

  it("copies beside the original", () => {
    const made = copySolid([tube(0)], 0)!;
    expect(made.solids[1].at[0]).toBeGreaterThan(made.solids[0].size[0]);
    expect(made.solids[1].wall).toBe(4);
  });

  it("removes a solid with its color and paint, so the next one starts clean", () => {
    const paint: PaintOp[] = [
      { tool: "brush", color: "#ff0000", size: 0.1, points: [...point(0), ...point(1)] },
      { tool: "cut", points: point(1) },
    ];
    const left = removeSolid([tube(0), tube(1)], 1, { 0: { color: "#00ff00" }, 1: { color: "#0000ff" } }, paint);
    expect(left.solids.map((solid) => solid.id)).toEqual([0]);
    expect(left.styles).toEqual({ 0: { color: "#00ff00" } });
    expect(left.paint).toEqual([{ tool: "brush", color: "#ff0000", size: 0.1, points: point(0) }]);
  });
});

describe("solids in a project file", () => {
  it("keeps solids and drops what makes no sense", () => {
    const raw = [
      tube(0),
      { id: 0, kind: "box" },
      { id: 1, kind: "teapot" },
      { id: 2, kind: "art" },
      { id: 3, kind: "box", size: [9999, 5, -1], wall: -2, turn: [720, 0, 0], color: "red", hole: true },
    ];
    const { solids } = parseProject({ solids: raw });
    expect(solids.map((solid) => solid.id)).toEqual([0, 3]);
    expect(solids[1]).toMatchObject({ size: [1000, 5, 0.4], turn: [360, 0, 0], hole: true });
    expect(solids[1].color).toBeUndefined();
    expect(solids[1].wall).toBeUndefined();
  });

  it("keeps an empty list empty, and gives old projects the starting tube", () => {
    expect(parseProject({ solids: [] }).solids).toEqual([]);
    expect(parseProject({ text: "Old" }).solids).toEqual(defaultProject.solids);
  });

  it("round-trips what the editor saves", () => {
    const solids: SolidShape[] = [tube(0), { ...fillSolid({ id: 1, kind: "pyramid", sides: 5, round: 0.5 })!, hidden: true }];
    const saved = parseProject(JSON.parse(JSON.stringify({ ...defaultProject, inputTab: "build", solids })));
    expect(saved.inputTab).toBe("build");
    expect(saved.solids).toEqual(solids);
  });

  it("keeps stretched parts, and forgets a stretch of 1", () => {
    const { partStyles } = parseProject({ partStyles: { text: { 0: { stretchX: 2, stretchY: 50 }, 1: { stretchX: 1 } } } });
    expect(partStyles.text).toEqual({ 0: { stretchX: 2, stretchY: 10 } });
    expect(restyle(partStyles.text, [0], { stretchX: 1, stretchY: 1 })).toEqual({});
  });
});

describe("assembly", () => {
  const base: SolidShape = { kind: "box", id: 0, at: [40, 20, 5], size: [30, 30, 10] };
  const roof: SolidShape = { kind: "box", id: 1, at: [0, 0, 3], size: [20, 10, 6], turn: [90, 0, 0] };
  const leg: SolidShape = { kind: "box", id: 2, at: [50, 20, 2], size: [4, 4, 4] };

  it("centers on XY and stacks using the rotated bounds", () => {
    expect(alignSolid([base, roof], 1, 0, false)[1].at).toEqual([40, 20, 3]);
    const placed = alignSolid([base, roof], 1, 0, true);
    expect(placed[1].at).toEqual([40, 20, 15]);
    expect(placed[0]).toBe(base);
  });

  it("moves linked parts together after reloading, including at the workspace boundary", () => {
    const linked = linkSolids(linkSolids([base, roof, leg], 0, 1), 1, 2);
    const { solids } = parseProject(JSON.parse(JSON.stringify({ ...defaultProject, solids: linked })));
    expect(solids.map(({ assembly }) => assembly)).toEqual([0, 0, 0]);
    const shifted = changeSolid(solids, 0, { at: [1000, 30, 15] });
    expect(shifted.map(({ at }) => at)).toEqual([[990, 30, 15], [950, 10, 13], [1000, 30, 12]]);
    expect(alignSolid(shifted, 0, 1, true)).toBe(shifted);
    expect(copySolid(shifted, 1)?.solids.at(-1)?.assembly).toBeUndefined();
  });

  it("cleans up singleton groups after unlinking or removing a part", () => {
    const linked = linkSolids([base, roof], 0, 1);
    expect(unlinkSolid(linked, 0).every((item) => item.assembly === undefined)).toBe(true);
    expect(removeSolid(linked, 1, {}, []).solids[0].assembly).toBeUndefined();
  });
});

describe("linked parts", () => {
  const box = (id: number, at: SolidShape["at"], more: Partial<SolidShape> = {}): SolidShape => ({ kind: "box", id, at, size: [10, 10, 10], ...more });

  it("take their holes along", () => {
    const linked = linkSolids([box(0, [0, 0, 5]), box(1, [20, 0, 5])], 0, 1);
    const { solids, id } = digHole(linked, 0)!;
    const moved = changeSolid(solids, 1, { at: [20, 30, 5] });
    expect(moved.find((solid) => solid.id === id)!.at).toEqual([0, 30, 5]);
    // The hole of a part on its own stays free
    expect(digHole([box(0, [0, 0, 5])], 0)!.solids[1].assembly).toBeUndefined();
  });

  it("turn as one around the part that is turned, and come back", () => {
    const linked = linkSolids([box(0, [10, 0, 5]), box(1, [30, 0, 5], { turn: [0, 0, 15] })], 0, 1);
    const turned = changeSolid(linked, 0, { turn: [0, 0, 90] });
    expect(turned.map(({ at }) => at)).toEqual([[10, 0, 5], [10, 20, 5]]);
    expect(turned[1].turn).toEqual([0, 0, 105]);
    const back = changeSolid(turned, 0, { turn: [0, 0, 0] });
    expect(back[1]).toMatchObject({ at: [30, 0, 5], turn: [0, 0, 15] });
    // Laid on its side, with the other part standing on it
    const tipped = changeSolid(linkSolids([box(0, [0, 0, 5]), box(1, [0, 0, 15])], 0, 1), 0, { turn: [90, 0, 0] });
    expect(tipped[1]).toMatchObject({ at: [0, -10, 5], turn: [90, 0, 0] });
  });

  it("stay where they are rather than leave the workspace", () => {
    const linked = linkSolids([box(0, [900, 0, 5]), box(1, [700, 0, 5])], 0, 1);
    expect(changeSolid(linked, 0, { turn: [0, 0, 180] })).toBe(linked);
  });

  it("keep clean numbers however often they move", () => {
    let solids = linkSolids([box(0, [0.1, 0, 5]), box(1, [0.7, 0, 5])], 0, 1);
    for (let i = 0; i < 30; i++) solids = changeSolid(solids, 0, { at: [solids[0].at[0] + 0.1, 0, 5] });
    expect(solids.map(({ at }) => at[0])).toEqual([3.1, 3.7]);
  });

  it("are offered the nearest parts first, without holes, hidden parts or their own group", () => {
    const row = Array.from({ length: 300 }, (_, i) => box(i, [i * 12, 0, 5]));
    row[11] = { ...row[11], hole: true };
    row[12] = { ...row[12], hidden: true };
    const linked = linkSolids(row, 10, 9);
    const names = nearestSolids(linked, 10, 4).map(({ id }) => id);
    expect(names).toEqual([8, 7, 13, 6]);
    expect(nearestSolids(linked, 10)).toHaveLength(100);
  });
});

describe("repeating", () => {
  const leg: SolidShape = { kind: "box", id: 3, at: [20, 0, 5], size: [4, 4, 10], turn: [0, 0, 10] };
  const foot: SolidShape = { kind: "cylinder", id: 5, at: [20, 0, 1], size: [8, 8, 2] };

  it("makes a line, linked so that it moves as one", () => {
    const { solids, id } = repeatSolid([leg], 3, { layout: "line", count: 4, step: [0, 7.5, 0] })!;
    expect(id).toBe(3);
    expect(solids.map((solid) => solid.at[1])).toEqual([0, 7.5, 15, 22.5]);
    expect(new Set(solids.map((solid) => solid.id)).size).toBe(4);
    expect(new Set(solids.map((solid) => solid.assembly))).toEqual(new Set([0]));
  });

  it("turns each copy of a group with the circle it is on", () => {
    const linked = linkSolids([leg, foot], 3, 5);
    const { solids } = repeatSolid(linked, 5, { layout: "circle", count: 4, center: [0, 0] })!;
    expect(solids).toHaveLength(8);
    expect(repeatedParts(linked, 5, 4)).toBe(6);
    const legs = solids.filter((solid) => solid.kind === "box");
    expect(legs.map((solid) => solid.at)).toEqual([[20, 0, 5], [0, 20, 5], [-20, 0, 5], [0, -20, 5]]);
    expect(legs.map((solid) => solid.turn![2])).toEqual([10, 100, 190, 280]);
    // A file gives back exactly the same parts
    expect(parseProject(JSON.parse(JSON.stringify({ ...defaultProject, solids }))).solids).toEqual(solids);
  });

  it("refuses what does not fit, and leaves the original alone", () => {
    const many = Array.from({ length: MAX_SOLIDS - 2 }, (_, id): SolidShape => ({ ...leg, id }));
    expect(repeatSolid(many, 0, { layout: "line", count: 4, step: [1, 0, 0] })).toBeNull();
    expect(repeatSolid(many, 0, { layout: "line", count: 3, step: [1, 0, 0] })?.solids).toHaveLength(MAX_SOLIDS);
    expect(repeatSolid([leg], 9, { layout: "line", count: 3, step: [1, 0, 0] })).toBeNull();
  });
});

describe("animation of solids", () => {
  it("holds still by default, apart from the animation of texts, and comes back from a file", () => {
    const build = { ...defaultProject, inputTab: "build" as const };
    expect(animationOf(build)).toBe("none");
    expect(animationOf(defaultProject)).toBe("float");
    const saved = parseProject(JSON.parse(JSON.stringify({ ...build, buildAnimate: "assemble", explode: 9 })));
    expect(animationOf(saved)).toBe("assemble");
    expect(saved.explode).toBe(2);
    // A file from before the setting, or one with nonsense in it
    expect(animationOf(parseProject({ inputTab: "build", animate: "spin" }))).toBe("none");
    expect(animationOf(parseProject({ ...build, buildAnimate: "explode the disk" }))).toBe("none");
  });
});

describe("studio rendering", () => {
  it("is on for new projects, and off for files from before it", () => {
    expect(defaultProject.studio).toBe(true);
    const before: Record<string, unknown> = { ...defaultProject };
    delete before.studio;
    expect(parseProject(before).studio).toBe(false);
    expect(parseProject({ ...before, studio: true }).studio).toBe(true);
  });
});
