import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { unzipSync } from "three/examples/jsm/libs/fflate.module.js";
import { defaultProject, movePaint, moveStyles, parseProject, restyle, useProject, visibleText, type Project } from "@/lib/project";
import { loadAsset, saveAsset } from "@/lib/asset-store";
import { goOnNextTime } from "@/lib/storage";
import { hasOwnColors, importFiles } from "@/lib/import-file";
import { generateProps } from "@/components/embed-dialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** Mount the hook on its own. */
async function mount() {
  const current = {} as { value: ReturnType<typeof useProject> };
  function Probe() {
    current.value = useProject();
    return null;
  }
  const root = createRoot(document.createElement("div"));
  await act(async () => { root.render(createElement(Probe)); });
  await act(async () => { await new Promise((r) => setTimeout(r, 60)); });
  return { current, unmount: () => act(async () => root.unmount()) };
}

const wait = (ms: number) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  await saveAsset("");
});

describe("project files", () => {
  it("survives a round trip", () => {
    const project: Project = { ...defaultProject, text: "Été 🎉", depth: 3, modelTurns: { x: 1, y: 2, z: 3 } };
    expect(parseProject(JSON.parse(JSON.stringify(project)))).toEqual(project);
  });

  it("reads back a long painting and a long drawing whole", () => {
    const stroke = { tool: "brush" as const, color: "#ff0000", size: 0.1, points: [0, 0.5, 0.5, 1, 0, 0, 1] };
    const item = { tool: "pen" as const, color: "#ff0000", width: 40, fill: false, mirror: false, radial: 1, points: [1, 1, 2, 2] };
    const project: Project = {
      ...defaultProject,
      paint: { ...defaultProject.paint, text: Array.from({ length: 5001 }, (_, i) => ({ ...stroke, size: i ? 0.1 : 0.2 })) },
      sketch: Array.from({ length: 1501 }, () => item),
    };
    const read = parseProject(JSON.parse(JSON.stringify(project)));
    expect(read.paint.text).toEqual(project.paint.text);
    expect(read.sketch).toEqual(project.sketch);
  });

  it("opens projects saved before images and models existed", () => {
    const { fileKind, fileData, imageMode, modelTurns, ...old } = defaultProject;
    void [fileKind, fileData, imageMode, modelTurns];
    expect(parseProject({ ...old, fileSvg: "<svg/>" })).toEqual({ ...defaultProject, fileSvg: "<svg/>" });
  });

  it("repairs damaged values and never keeps a remote address", () => {
    const project = parseProject({ depth: "x", fileKind: "exe", imageMode: 4, imageColors: 900, fileData: "https://example.com/a.glb", modelTurns: null });
    expect(project.depth).toBe(defaultProject.depth);
    expect(project.fileKind).toBe("svg");
    expect(project.imageMode).toBe("photo");
    expect(project.imageColors).toBe(16);
    expect(project.fileData).toBe("");
    expect(project.modelTurns).toEqual({ x: 0, y: 0, z: 0 });
  });

  it("keeps the look of projects saved before parts existed", () => {
    const { partStyles, toneMapping, transparentBg, ...old } = defaultProject;
    void [partStyles, toneMapping, transparentBg];
    const project = parseProject({ ...old, inputTab: "file", fileSvg: "<svg/>", svgColors: false, imageMode: "colors", fileKind: "image" });
    expect(project).toMatchObject({ toneMapping: "filmic", transparentBg: false, svgColors: false, imageMode: "colors" });
    expect(project.partStyles).toEqual({ draw: {}, text: {}, code: {}, file: {}, build: {} });
  });

  it("drops damaged part styles", () => {
    const text = { 1: { color: "red", size: 99, hidden: "yes" }, 2: { color: "#ff0000", depth: null }, x: { size: 2 }, 3: "bad" };
    expect(parseProject({ partStyles: { text, file: [] } }).partStyles).toEqual({
      draw: {}, text: { 1: { size: 4 }, 2: { color: "#ff0000" } }, code: {}, file: {}, build: {},
    });
  });
});

describe("paint, mosaic and placement", () => {
  const point = (part: number) => [part, 0.5, 0.5, 1, 0, 0, 1];
  const fill = { tool: "fill" as const, color: "#ff0000", tolerance: 0.1, face: true, points: point(0) };

  it("opens a project with its paint, mosaic and moved parts", () => {
    const project: Project = {
      ...defaultProject,
      paint: { ...defaultProject.paint, text: [fill, { tool: "cut", points: [...point(1), ...point(1)] }] },
      mosaic: true,
      mosaicSettings: { ...defaultProject.mosaicSettings, piece: "sphere", count: 64 },
      partStyles: { ...defaultProject.partStyles, text: { 2: { x: 0.25, y: -0.5, turn: 30 } } },
    };
    expect(parseProject(JSON.parse(JSON.stringify(project)))).toEqual(project);
  });

  it("drops painting steps that make no sense and limits the values", () => {
    const text = [
      null, "x", { tool: "spray", points: point(0) }, { ...fill, color: "red" }, { ...fill, points: [1, 2] },
      { ...fill, points: [] }, { ...fill, points: point(0).map(String) }, { tool: "brush", color: "#00ff00", points: point(0) },
      { tool: "brush", color: "#00ff00", size: 99, points: point(0) }, { ...fill, tolerance: 7 },
    ];
    expect(parseProject({ paint: { text } }).paint).toEqual({
      draw: [], code: [], file: [], build: [],
      text: [{ tool: "brush", color: "#00ff00", size: 0.5, points: point(0) }, { ...fill, tolerance: 1 }],
    });
    const moved = parseProject({ partStyles: { text: { 0: { x: 9, y: "2", turn: -999 } } }, mosaicSettings: { count: 1e9, piece: "car" } });
    expect(moved.partStyles.text).toEqual({ 0: { x: 1, turn: -180 } });
    expect(moved.mosaicSettings.count).toBeLessThanOrEqual(160);
    expect(moved.mosaicSettings.piece).toBe(defaultProject.mosaicSettings.piece);
  });

  it("keeps paint on its letter while the text changes", () => {
    const ops = [{ ...fill, points: point(0) }, { ...fill, points: point(1) }];
    expect(movePaint("AB", "XAB", ops).map((op) => op.points[0])).toEqual([1, 2]);
    // The paint of a removed letter goes with it
    expect(movePaint("AB", "B", ops).map((op) => op.points[0])).toEqual([0]);
    expect(movePaint("AB", "", ops)).toEqual([]);
  });

  it("starts a rewritten text clean, and keeps what is on the plate", () => {
    const plate = { ...fill, points: point(90_000) };
    const ops = [{ ...fill, points: point(0) }, plate];
    // Nothing of the former text is left
    expect(movePaint("I", "AO 8", ops)).toEqual([plate]);
    // One letter replaced among others keeps its paint
    expect(movePaint("CAT", "BAT", ops)).toEqual(ops);
    expect(movePaint("AB", "XAB", ops).map((op) => op.points[0])).toEqual([1, 90_000]);
    expect(moveStyles("AB", "XAB", { 0: { size: 2 }, 90_000: { color: "#000000" } }))
      .toEqual({ 1: { size: 2 }, 90_000: { color: "#000000" } });
  });

  it("forgets a part moved back to its place", () => {
    expect(restyle({ 0: { x: 0.2, y: 0.1, turn: 15 } }, [0], { x: 0, y: 0, turn: 0 })).toEqual({});
  });

  it("puts them in the embed code", () => {
    const code = generateProps({ ...defaultProject, inputTab: "text", mosaic: true, paint: { ...defaultProject.paint, text: [fill] } });
    expect(code).toMatch(/^  mosaic$/m);
    expect(code).toContain("paint={paint}");
    const balls = { ...defaultProject.mosaicSettings, piece: "sphere" as const };
    expect(generateProps({ ...defaultProject, mosaic: true, mosaicSettings: balls })).toContain('mosaic={{"piece":"sphere"}}');
    const plain = generateProps({ ...defaultProject, inputTab: "text" });
    expect(plain).not.toMatch(/mosaic|paint/);
  });
});

describe("letter styles", () => {
  const red = { color: "#ff0000" };
  const big = { size: 2 };

  it("follow their letters while the text changes", () => {
    expect(moveStyles("ABC", "XABC", { 0: red, 2: big })).toEqual({ 1: red, 3: big });
    expect(moveStyles("ABC", "AC", { 1: red, 2: big })).toEqual({ 1: big });
    expect(moveStyles("AB\nC", "AB C", { 3: red })).toEqual({ 3: red });
    // Replacing a letter keeps its look, and typing goes on in the same style
    expect(moveStyles("ABC", "AZC", { 1: red })).toEqual({ 1: red });
    expect(moveStyles("AB", "ABC", { 1: red })).toEqual({ 1: red, 2: red });
    expect(moveStyles("AB", "AB🚀", { 1: { ...red, ...big } })).toEqual({ 1: { ...red, ...big }, 2: big });
    expect(moveStyles("AB", "🚀C", { 0: red, 1: red })).toEqual({ 1: red });
    expect(moveStyles("🚀", "🚀!", { 0: red })).toEqual({ 0: red, 1: red });
    expect(moveStyles("AB", "", { 1: red })).toEqual({});
  });

  it("count an emoji as one letter", () => {
    expect(moveStyles("A", "👨‍👩‍👧🇫🇷A", { 0: red })).toEqual({ 2: red });
  });

  it("disappear when back to normal", () => {
    expect(restyle({ 0: { ...red, size: 2 } }, [0, 1], { size: 1 })).toEqual({ 0: red });
    expect(restyle({ 0: red }, [0], { color: undefined })).toEqual({});
  });

  it("keep the indentation of ASCII art", () => {
    expect(visibleText("\n  \n  /\\\n /  \\\n\n")).toBe("  /\\\n /  \\");
  });
});

describe("a page that is loaded again", () => {
  const save = (patch: Partial<Project>) => localStorage.setItem("utraxis3d:project", JSON.stringify({ ...defaultProject, ...patch }));
  const saved = () => JSON.parse(localStorage.getItem("utraxis3d:project")!) as Project;

  it("starts over, and offers the last project", async () => {
    save({ text: "Mine", depth: 3 });
    const { current, unmount } = await mount();
    expect(current.value.project).toEqual(defaultProject);
    expect(current.value.earlier?.text).toBe("Mine");
    await act(async () => current.value.bringBack());
    expect(current.value.project).toMatchObject({ text: "Mine", depth: 3 });
    expect(current.value.earlier).toBeNull();
    await act(async () => current.value.undo());
    expect(current.value.project.text).toBe(defaultProject.text);
    await unmount();
  });

  it("leaves what was saved alone until something is made", async () => {
    const data = "data:model/stl;base64,AAAA";
    await saveAsset(data);
    save({ inputTab: "file", fileKind: "model", fileName: "mine.stl" });
    // Loaded twice by mistake: the work is still there
    for (let i = 0; i < 2; i++) {
      const { current, unmount } = await mount();
      await wait(600);
      window.dispatchEvent(new Event("pagehide"));
      expect(saved().fileName).toBe("mine.stl");
      expect(await loadAsset()).toBe(data);
      expect(current.value.earlier?.fileData).toBe(data);
      await unmount();
    }
    const { current, unmount } = await mount();
    await act(async () => current.value.update({ text: "New" }));
    await wait(600);
    expect(saved().text).toBe("New");
    expect(await loadAsset()).toBe("");
    // Still offered during this visit, with its file
    await act(async () => current.value.bringBack());
    await wait(600);
    expect(saved().fileName).toBe("mine.stl");
    expect(await loadAsset()).toBe(data);
    await unmount();
  });

  it("offers nothing to somebody who made nothing", async () => {
    save({});
    const { current, unmount } = await mount();
    expect(current.value.earlier).toBeNull();
    await unmount();
  });

  it("goes on with the project when a new version takes its place, once", async () => {
    const first = await mount();
    await act(async () => first.current.value.update({ text: "Kept" }));
    expect(first.current.value.keepForNextVersion()).toBe(true);
    await first.unmount();
    const second = await mount();
    expect(second.current.value.project.text).toBe("Kept");
    await second.unmount();
    const third = await mount();
    expect(third.current.value.project.text).toBe(defaultProject.text);
    await third.unmount();
  });
});

describe("autosave", () => {
  it("brings back an imported model, kept out of localStorage", async () => {
    const data = `data:application/octet-stream;base64,${"A".repeat(6_000_000)}`;
    const first = await mount();
    await act(async () => first.current.value.update({ inputTab: "file", fileKind: "model", fileData: data, fileName: "big.stl" }));
    await wait(1200);
    await first.unmount();
    expect(localStorage.getItem("utraxis3d:project")!.length).toBeLessThan(20_000);
    expect(await loadAsset()).toBe(data);

    goOnNextTime(true);
    const second = await mount();
    expect(second.current.value.project.fileKind).toBe("model");
    expect(second.current.value.project.fileData).toBe(data);
    await second.unmount();
  });

  it("falls back to an empty file tab when the asset is gone", async () => {
    localStorage.setItem("utraxis3d:project", JSON.stringify({ ...defaultProject, inputTab: "file", fileKind: "image", fileName: "a.png" }));
    goOnNextTime(true);
    const { current, unmount } = await mount();
    expect(current.value.ready).toBe(true);
    expect(current.value.project.fileKind).toBe("svg");
    await unmount();
  });

  it("undoes and redoes an import", async () => {
    const { current, unmount } = await mount();
    await act(async () => current.value.update({ fileKind: "model", fileData: "data:,x" }));
    await act(async () => current.value.undo());
    expect(current.value.project.fileKind).toBe("svg");
    await act(async () => current.value.redo());
    expect(current.value.project.fileData).toBe("data:,x");
    await unmount();
  });
});

describe("import", () => {
  const open = (content: string, name: string) => importFiles([new File([content], name)]);

  it("recognizes each kind of file, whatever the case of its name", async () => {
    expect(await open("<svg></svg>", "A.SVG")).toMatchObject({ fileKind: "svg", fileSvg: "<svg></svg>" });
    for (const name of ["Part.STL", "car.glb", "hero.fbx", "bracket.STEP", "room.dae", "old.3ds", "all.zip"]) {
      expect(await open("content", name), name).toMatchObject({ fileKind: "model", fileName: name, svgColors: true });
    }
  });

  it("only keeps the colors of artwork that has some", () => {
    expect(hasOwnColors('<svg><path fill="#000"/><path fill="black" stroke="none"/></svg>')).toBe(false);
    expect(hasOwnColors('<svg fill="currentColor"><path d=""/></svg>')).toBe(false);
    expect(hasOwnColors("<svg><style>.a{fill:#e11}</style></svg>")).toBe(true);
    expect(hasOwnColors('<svg><path style="stroke: tomato"/></svg>')).toBe(true);
    expect(hasOwnColors('<svg><path fill="#0000ff"/></svg>')).toBe(true);
  });

  it("packs a model with its materials and textures", async () => {
    const patch = await importFiles([new File(["png"], "wood.png"), new File(["newmtl a"], "chair.mtl"), new File(["v 0 0 0"], "chair.obj")]);
    expect(patch).toMatchObject({ fileKind: "model", fileName: "chair.obj" });
    const bytes = Uint8Array.from(atob(patch.fileData!.split(",")[1]), (c) => c.charCodeAt(0));
    expect(Object.keys(unzipSync(bytes)).sort()).toEqual(["chair.mtl", "chair.obj", "wood.png"]);
  });

  it("explains refusals", async () => {
    await expect(open("", "a.svg")).rejects.toThrow(/empty/);
    await expect(open("hi", "a.svg")).rejects.toThrow(/does not contain/);
    await expect(open("hi", "a.docx")).rejects.toThrow(/Use an SVG/);
    await expect(open("hi", "a.mtl")).rejects.toThrow(/Select both/);
    await expect(open("hi", "a.heic")).rejects.toThrow(/HEIC/);
  });
});

describe("modeling, plate, finish, effect and sculpting", () => {
  const point = [0, 0.5, 0.5, 1, 0, 0, 1];
  const project: Project = {
    ...defaultProject,
    edge: "cove",
    plate: { ...defaultProject.plate, style: "cut", shape: "heart", keyring: true },
    finish: "wood",
    finishScale: 2,
    finishStrength: 0.4,
    effect: "wave",
    effectStrength: 0.9,
    shape: { ...defaultProject.shape, stretchX: 2, swirl: 90, path: [-1, 0, 0, 0.5, 1, 0], pathSize: 1.8 },
    paint: {
      ...defaultProject.paint,
      text: [
        { tool: "brush", color: "#00ff00", size: 0.05, tip: "square", points: point },
        { tool: "fill", color: "#ff0000", tolerance: 0.1, face: true, points: point, pattern: { kind: "dots", color: "#000000", size: 0.1, angle: 30 } },
        { tool: "sculpt", mode: "pull", size: 0.1, strength: 0.5, points: point, mirrored: point },
      ],
    },
  };

  it("comes back whole from a saved file", () => {
    expect(parseProject(JSON.parse(JSON.stringify(project)))).toEqual(project);
  });

  it("drops what makes no sense", () => {
    const [brush, fill, sculpt] = project.paint.text as unknown as Record<string, unknown>[];
    const read = parseProject({
      edge: "saw", finish: "slime", effect: "boom", finishScale: 99, effectStrength: -2,
      plate: { style: "melted", shape: "egg", margin: 9 },
      paint: { text: [{ ...brush, tip: "star" }, { ...fill, pattern: { kind: "plaid" } }, { ...sculpt, mode: "melt" }, { ...sculpt, strength: 5, mirrored: [1] }] },
    });
    expect(read).toMatchObject({ edge: "round", finish: "none", effect: "none", finishScale: 4, effectStrength: 0 });
    expect(read.plate).toEqual({ ...defaultProject.plate, margin: 1 });
    const { tip: _tip, ...round } = brush;
    const { pattern: _pattern, ...plain } = fill;
    const { mirrored: _mirrored, ...single } = sculpt;
    expect(read.paint.text).toEqual([round, plain, { ...single, strength: 1 }]);
  });

  it("keeps sculpting on its letter while the text changes", () => {
    const op = { tool: "sculpt" as const, mode: "push" as const, size: 0.1, strength: 1, points: point, mirrored: [1, ...point.slice(1)] };
    expect(movePaint("AB", "XAB", [op])).toEqual([{ ...op, points: [1, ...point.slice(1)], mirrored: [2, ...point.slice(1)] }]);
    // One side stays when the letter of the other is removed
    expect(movePaint("AB", "A", [op])).toEqual([{ tool: "sculpt", mode: "push", size: 0.1, strength: 1, points: point }]);
    expect(movePaint("AB", "", [op])).toEqual([]);
  });

  it("puts them in the embed code", () => {
    const code = generateProps({ ...project, inputTab: "text" });
    expect(code).toContain('edge="cove"');
    expect(code).toContain('plate={{"style":"cut","shape":"heart","keyring":true}}');
    expect(code).toContain('finish="wood"');
    expect(code).toContain('effect="wave"');
    expect(generateProps(defaultProject)).not.toMatch(/edge=|plate=|finish|effect/);
  });
});

describe("embed code", () => {
  const file = { ...defaultProject, inputTab: "file" as const };

  it("points to the user's own file for models and images", () => {
    const model = generateProps({ ...file, fileKind: "model", fileName: "my car.glb", modelTurns: { x: 3, y: 0, z: 0 }, svgColors: true });
    expect(model).toContain('model="/my%20car.glb"');
    expect(model).toContain("modelRotation={[4.7124,0,0]}");
    expect(model).not.toContain("depth");
    const image = generateProps({ ...file, fileKind: "image", fileName: "logo.png", imageMode: "colors", imageColors: 4 });
    expect(image).toContain('image="/logo.png"');
    expect(image).toContain('imageMode="colors"');
    expect(image).toContain("imageColors={4}");
    expect(image).not.toContain("svgColors");
  });

  it("never prints uploaded data", () => {
    expect(generateProps({ ...file, fileKind: "image", fileName: "a.png", fileData: "data:image/png;base64,SECRET" })).not.toContain("SECRET");
  });

  it("includes part styles, true colors and the background", () => {
    const code = generateProps({ ...defaultProject, inputTab: "text" });
    expect(code).toContain('text={"UTRAXIS\\n3D"}');
    expect(code).toContain('partStyles={{"0":{"color":"#ef233c"}');
    expect(code).toContain('toneMapping="neutral"');
    expect(code).toContain('background="#6961ff"');
    expect(code).not.toContain("svgColors");
    expect(generateProps({ ...defaultProject, transparentBg: true })).not.toContain("background");
  });
});

describe("a file the browser cannot keep", () => {
  it("is reported instead of being lost in silence", async () => {
    const { current, unmount } = await mount();
    const open = vi.spyOn(indexedDB, "open").mockImplementation(() => { throw new DOMException("full", "QuotaExceededError"); });
    await act(async () => { current.value.update({ fileKind: "model", fileData: "data:model/stl;base64,AAAA" }); });
    await wait(50);
    expect(current.value.saveFailed).toBe(true);
    open.mockRestore();
    await act(async () => { current.value.update({ fileData: "data:model/stl;base64,BBBB" }); });
    await wait(50);
    expect(current.value.saveFailed).toBe(false);
    await unmount();
  });
});
