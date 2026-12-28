import { describe, expect, it } from "vitest";
import { cleanPath, resolveShape } from "utraxis3d/arrange";
import { LINE_POINTS, LINE_PRESETS, evenLine } from "@/lib/path-presets";

describe("ready-made lines", () => {
  it.each(LINE_PRESETS.map((line) => [line.name, line] as const))("%s is a line the engine takes as it is", (_name, line) => {
    expect(cleanPath(line.points)).toEqual(line.points);
    expect(line.points).toHaveLength(LINE_POINTS * 2);
    expect(line.size).toBeGreaterThanOrEqual(0.25);
    expect(line.size).toBeLessThanOrEqual(4);
  });
});

describe("a line drawn by hand", () => {
  it("is cut into even steps, from its first point to its last", () => {
    const line = evenLine([-1, 0, 0, 0, 1, 0], 5);
    expect(line).toEqual([-1, 0, -0.5, 0, 0, 0, 0.5, 0, 1, 0]);
    expect(resolveShape({ path: line })).not.toBeNull();
  });

  it("is ignored when it is too short", () => {
    expect(evenLine([0, 0, 0.02, 0])).toEqual([]);
    expect(evenLine([0.5, 0.5])).toEqual([]);
  });

  it("copes with points drawn twice", () => {
    expect(evenLine([0, 0, 0, 0, 1, 0, 1, 0], 3)).toEqual([0, 0, 0.5, 0, 1, 0]);
  });
});
