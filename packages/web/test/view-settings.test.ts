import { describe, expect, it } from "vitest";
import { defaultView, parseView } from "@/lib/view-settings";

describe("display preferences", () => {
  it("keeps what was chosen", () => {
    const chosen = { counter: true, lines: "always", axes: true, sharp: true };
    expect(parseView(JSON.stringify(chosen))).toEqual(chosen);
  });

  it("starts from the defaults when nothing, or something broken, was saved", () => {
    expect(parseView(null)).toEqual(defaultView);
    expect(parseView("{")).toEqual(defaultView);
    // Saved by an earlier version, without the newer preferences
    expect(parseView('{"counter":true,"lines":"hidden"}')).toEqual({ ...defaultView, counter: true, lines: "hidden" });
    expect(parseView('{"sharp":"yes","lines":"never"}')).toEqual(defaultView);
  });
});
