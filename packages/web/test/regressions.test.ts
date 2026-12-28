import { describe, expect, it } from "vitest";
import { defaultProject, parseProject, reducer } from "@/lib/project";
import { compact, parseSketch } from "@/lib/sketch";

describe("undo steps", () => {
  const stroke = { tool: "cut" as const, points: [0, 0, 0, 1, 0, 0, 1] };
  const paint = (count: number) => ({ ...defaultProject.paint, text: Array.from({ length: count }, () => stroke) });
  const run = (patches: object[]) => patches.reduce<Parameters<typeof reducer>[0]>(
    (state, patch, i) => reducer(state, { type: "update", patch, time: 1000 + i * 100 }),
    { project: { ...defaultProject, paint: paint(1) }, past: [], future: [], lastKeys: "", lastTime: 0 }
  );

  it("join the letters typed on a painted text", () => {
    const typed = ["a", "ab", "abc"].map((text) => ({ text, paint: paint(1) }));
    expect(run(typed).past).toHaveLength(1);
  });

  it("keep every stroke of paint apart", () => {
    expect(run([{ paint: paint(2) }, { paint: paint(3) }]).past).toHaveLength(2);
  });
});

describe("project files with partial settings", () => {
  it("open with the defaults in place of what is missing", () => {
    for (const bad of [null, {}, "x"]) {
      const project = parseProject({ ...defaultProject, text: "kept", backdrop: bad, shape: bad, copies: bad });
      expect(project.text).toBe("kept");
      expect(project.backdrop).toEqual(defaultProject.backdrop);
      expect(project.copies).toEqual(defaultProject.copies);
    }
  });
});

describe("very long strokes", () => {
  it("are thinned until they can be read back", () => {
    // A zigzag that plain smoothing cannot shorten
    const points = Array.from({ length: 9000 }, (_, i) => [i % 1000, i % 2 ? 100 : 900]).flat();
    const stroke = { tool: "pen" as const, color: "#ffffff", width: 20, fill: false, mirror: false, radial: 1, points: compact(points) };
    expect(parseSketch([stroke])).toHaveLength(1);
  });
});
