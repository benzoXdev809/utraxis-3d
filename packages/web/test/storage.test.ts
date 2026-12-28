/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it } from "vitest";
import { STORAGE_KEYS, readStored } from "@/lib/storage";

afterEach(() => localStorage.clear());

describe("what was saved under an earlier name", () => {
  it("moves to the new one the first time it is read", () => {
    localStorage.setItem("3dsvg:project", "old work");
    expect(readStored(STORAGE_KEYS.project)).toBe("old work");
    expect(localStorage.getItem(STORAGE_KEYS.project)).toBe("old work");
    expect(localStorage.getItem("3dsvg:project")).toBeNull();
  });

  it("never replaces something saved since", () => {
    localStorage.setItem("3dsvg:view", "old");
    localStorage.setItem(STORAGE_KEYS.view, "new");
    expect(readStored(STORAGE_KEYS.view)).toBe("new");
  });

  it("answers null when there is nothing", () => {
    expect(readStored(STORAGE_KEYS.project)).toBeNull();
  });
});
