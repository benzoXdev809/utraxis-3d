import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { generateSnippet } from "@/components/embed-dialog";
import { backdropKind, backdropStyle, defaultBackdrop, fillBackdrop, patternTile, BACKDROP_PATTERNS } from "@/lib/backdrop";
import { defaultProject, movePaint, parseProject, type Project } from "@/lib/project";

const reread = (project: unknown) => parseProject(JSON.parse(JSON.stringify(project)));

/** A project that uses everything the embed code can carry */
const EVERYTHING: Project = {
  ...defaultProject,
  shape: { ...defaultProject.shape, circle: 360, twist: 30 },
  copies: { layout: "ring", count: 5, spacing: 0.2 },
  mosaic: true,
  backdrop: { ...defaultBackdrop, kind: "pattern", pattern: "stars" },
  paint: { ...defaultProject.paint, text: [{ tool: "fill", color: "#ff0000", tolerance: 0.1, face: true, points: [0, 0, 0, 0, 0, 0, 1] }] },
  partStyles: { ...defaultProject.partStyles, text: { 0: { x: 0.1, turn: 10, color: "#00ff00" } } },
};

describe("modeling in a project", () => {
  it("survives a round trip", () => {
    expect(reread(EVERYTHING)).toEqual(EVERYTHING);
  });

  it("gets defaults in older projects and limits in damaged ones", () => {
    const { shape, copies, backdrop, ...old } = defaultProject;
    expect(reread(old)).toEqual(defaultProject);
    const damaged = reread({ ...defaultProject, shape: { circle: 1e9, wave: "a" }, copies: { layout: "explode", count: 1e6 } });
    expect(damaged.shape.circle).toBe(360);
    expect(damaged.shape.wave).toBe(0);
    expect(damaged.copies).toMatchObject({ layout: "none", count: 36 });
  });

  it("keeps the paint of every copy on its letter while the text changes", () => {
    const at = (part: number) => [part, 0.5, 0.5, 1, 0, 0, 1];
    const ops = [{ tool: "cut" as const, points: [...at(1), ...at(200_001)] }];
    const [moved] = movePaint("AB", "XAB", ops);
    expect(moved.points).toEqual([...at(2), ...at(200_002)]);
  });
});

describe("backdrop", () => {
  it("never keeps a picture that is not inside the project", () => {
    for (const image of ["https://example.com/a.png", "javascript:alert(1)", "data:text/html,x"]) {
      expect(fillBackdrop({ ...defaultBackdrop, kind: "image", image }).image).toBe("");
    }
    expect(backdropKind({ ...defaultBackdrop, kind: "image" })).toBe("color");
  });

  it("repairs unknown values", () => {
    const fixed = fillBackdrop({ ...defaultBackdrop, kind: "video" as never, color2: "red", size: 40, blur: -1, pattern: "x" as never });
    expect(fixed).toEqual({ ...defaultBackdrop, size: 0.3, blur: 0 });
  });

  it("draws every pattern as well-formed SVG", () => {
    for (const pattern of BACKDROP_PATTERNS) {
      const svg = new DOMParser().parseFromString(patternTile(pattern, "#000000", "#ffffff"), "image/svg+xml");
      expect(svg.getElementsByTagName("parsererror")).toHaveLength(0);
      expect(svg.documentElement.children.length).toBeGreaterThan(1);
    }
  });

  it("writes the same look as CSS", () => {
    expect(backdropStyle("#111111", { ...defaultBackdrop, kind: "gradient", angle: 90, color2: "#222222" }, "/b.jpg"))
      .toEqual({ background: "linear-gradient(90deg, #111111, #222222)" });
    expect(backdropStyle("#111111", { ...defaultBackdrop, kind: "image", image: "data:image/png;base64,SECRET", dim: 0.5 }, "/b.jpg").background)
      .toBe('linear-gradient(rgba(0, 0, 0, 0.5), rgba(0, 0, 0, 0.5)), url("/b.jpg") center / cover');
  });
});

describe("embed code", () => {
  it("wraps the scene in its backdrop, without leaking the picture", () => {
    const image = generateSnippet({ ...defaultProject, backdrop: { ...defaultBackdrop, kind: "image", image: "data:image/png;base64,SECRET" } }, "");
    expect(image).toContain("<div style=");
    expect(image).toContain("/background.jpg");
    expect(image).not.toContain("SECRET");
    expect(image).not.toMatch(/ background="/);
    expect(generateSnippet(defaultProject, "")).not.toContain("<div");
  });

  it("is code that TypeScript accepts, with everything turned on", () => {
    const folder = path.resolve(import.meta.dirname, "../node_modules/.embed-test");
    mkdirSync(folder, { recursive: true });
    try {
      const drawing = '<svg xmlns="http://www.w3.org/2000/svg"><text>`${not code}` \\ </text></svg>';
      const files = [
        generateSnippet(EVERYTHING, ""),
        generateSnippet({ ...EVERYTHING, inputTab: "code", paint: defaultProject.paint }, drawing),
        generateSnippet({ ...EVERYTHING, inputTab: "file", fileKind: "model", fileName: "a b.glb", paint: defaultProject.paint }, ""),
      ].map((code, i) => {
        const file = path.join(folder, `snippet-${i}.tsx`);
        writeFileSync(file, code);
        return file;
      });
      const program = ts.createProgram(files, {
        jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
        target: ts.ScriptTarget.ES2022, strict: true, noEmit: true, skipLibCheck: true,
      });
      const problems = ts.getPreEmitDiagnostics(program).map((d) => ts.flattenDiagnosticMessageText(d.messageText, "\n"));
      expect(problems).toEqual([]);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});
