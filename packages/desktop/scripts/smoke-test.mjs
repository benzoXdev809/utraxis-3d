/**
 * =============================================================================
 * Desktop Smoke Test
 * =============================================================================
 *
 * Drives the real, compiled Windows app through its debugging port: imports
 * several formats, changes modes, paints, builds a mosaic, draws, bends text,
 * changes the background, checks the print report, restarts the app and opens
 * files the way "Open with" does. Any request
 * to the network counts as a failure, since the app must work offline. Run it
 * after `npm run build`, with no other copy of the app open. Windows only.
 *
 * Words after the command run only the checks whose name contains one of them,
 * to try again quickly: `node scripts/smoke-test.mjs rods French`.
 *
 * `essentials` runs those that a machine without a graphics card ends in minutes:
 * GitHub builds the installers on such machines. Every check has to pass on a real
 * computer before a version is released.
 *
 * `SOFTWARE=1` draws without the graphics card, as on the machines of GitHub. From
 * cmd, `start /affinity 3 /b /wait node scripts/smoke-test.mjs` keeps two cores.
 */

import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";
import { folder, makeTestFiles } from "./make-test-files.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const app = path.resolve(here, "../src-tauri/target/release/utraxis-3d.exe");
const shots = path.join(folder, "screenshots");
const PORT = 9333;
/** The machines of GitHub have two cores and no graphics card: everything gets more time there */
const SOFTWARE = !!(process.env.CI || process.env.SOFTWARE);
const SLOW = SOFTWARE ? 4 : 1;
/** How much longer an answer may take. Waiting for one costs nothing when it comes */
const PATIENCE = SOFTWARE ? 15 : 1;
// A throwaway profile: the user's own projects are never touched
const profile = mkdtempSync(path.join(tmpdir(), "utraxis-3d-test-"));

mkdirSync(shots, { recursive: true });
makeTestFiles();

/** Without these the app is not ready for the others */
const FIRST_CHECKS = 3;
const ESSENTIALS = [
  "letters ready", "emojis", "opens the file tool", "imports logo", "imports heart", "imports knot", "imports cube", "imports a model",
  "watertightness", "exports glb", "exports stl", "exports 3mf", "exports a png", "exports without", "broken file", "finds its fonts",
  "after a restart", "launched with", "second launch", "first launch", "no network request",
];
const words = process.argv.slice(2).map((word) => word.toLowerCase());
const only = words.includes("essentials") ? ESSENTIALS : words;
let asked = 0;

const results = [];
async function check(name, action) {
  if (only.length && asked++ >= FIRST_CHECKS && !only.some((word) => name.toLowerCase().includes(word))) return;
  const start = performance.now();
  try {
    const detail = await action();
    results.push(true);
    console.log(`ok    ${name} (${Math.round(performance.now() - start)} ms)${detail ? ` ${detail}` : ""}`);
  } catch (error) {
    results.push(false);
    console.log(`FAIL  ${name}: ${error.message.split("\n").slice(0, 3).join(" ")}`);
  }
}

const env = {
  ...process.env,
  WEBVIEW2_USER_DATA_FOLDER: profile,
  WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${PORT}${SOFTWARE ? " --enable-unsafe-swiftshader --use-angle=swiftshader" : ""}`,
};

async function open(...files) {
  const child = spawn(app, files, { env });
  let said = "", reason = "nothing answered";
  child.stderr.on("data", (text) => { said += text; });
  child.once("error", (error) => { said += error.message; });
  for (let attempt = 0; attempt < 60 * PATIENCE && child.exitCode === null; attempt++) {
    try {
      const browser = await chromium.connectOverCDP(`http://127.0.0.1:${PORT}`);
      const page = browser.contexts()[0].pages()[0];
      if (page) return { child, browser, page };
      await browser.close();
    } catch (error) {
      // Not listening yet
      reason = error.message.split("\n")[0];
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  if (process.env.CI) {
    const list = "Get-CimInstance Win32_Process -Filter \"Name='msedgewebview2.exe' or Name='utraxis-3d.exe'\" | ForEach-Object { $_.CommandLine.Substring(0, [Math]::Min(700, $_.CommandLine.Length)) }";
    console.log(spawnSync("powershell", ["-NoProfile", "-Command", list], { encoding: "utf8" }).stdout);
  }
  const ended = child.exitCode === null ? "still running" : `ended with code ${child.exitCode}`;
  child.kill();
  throw new Error(`The app did not open: ${ended}, ${reason}. ${said.slice(0, 600)}`);
}

/** Leave the page time to work */
const pause = (milliseconds) => page.waitForTimeout(milliseconds * SLOW);

async function close({ child, browser }) {
  const ended = new Promise((resolve) => child.once("exit", resolve));
  await browser.close().catch(() => {});
  child.kill();
  await ended;
}

const problems = [];
function watch(page) {
  page.setDefaultTimeout(8000 * PATIENCE);
  page.on("console", (m) => { if (m.type() === "error") problems.push(m.text()); });
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("request", (r) => {
    if (/^https?:\/\/(?!(tauri|ipc)\.localhost)/.test(r.url())) problems.push(`Network request: ${r.url()}`);
  });
}

let session = await open();
let { page } = session;
watch(page);

/** The panel closes on any click outside of it */
async function openPanel() {
  const tool = page.getByRole("button", { name: "SVG, Image or 3D Model" });
  if (await tool.getAttribute("aria-expanded") === "false") await tool.click();
}
const importFile = (...names) => page.locator('input[type=file][accept*=".glb"]').setInputFiles(names.map((name) => path.join(folder, name)));
const shoot = (name) => page.screenshot({ path: path.join(shots, `${name}.png`) });
/** Time for the shape to be rebuilt and drawn, then make sure nothing failed */
async function settle() {
  await pause(700);
  const message = page.getByRole("status");
  if (await message.count()) throw new Error(await message.innerText());
}

await check("opens with a 3D canvas", async () => {
  await page.waitForSelector("canvas", { timeout: 15_000 * PATIENCE });
  await settle();
  await shoot("start");
  const renderer = await page.evaluate(() => {
    const gl = document.createElement("canvas").getContext("webgl2");
    return gl?.getParameter(gl.getExtension("WEBGL_debug_renderer_info")?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER);
  });
  return `${page.url()} ${renderer}`;
});

await check("greets a first visit, in the language chosen", async () => {
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await dialog.getByRole("button", { name: "English", exact: true }).click();
  await dialog.getByText("Welcome to Utraxis 3D").waitFor();
  await shoot("welcome");
  await dialog.getByRole("button", { name: "Skip" }).click();
  await dialog.waitFor({ state: "detached" });
});

await check("starts on the pixel grid, with the logo", async () => {
  await page.waitForFunction(() => localStorage.getItem("utraxis3d:project"));
  const { inputTab, sketchMode, pixels } = await page.evaluate(() => JSON.parse(localStorage.getItem("utraxis3d:project")));
  if (inputTab !== "draw" || sketchMode !== "pixel" || !pixels.includes("1")) throw new Error(`${inputTab} ${sketchMode}`);
});

await check("keeps red and yellow letters ready in the text tool", async () => {
  await page.waitForFunction(() => localStorage.getItem("utraxis3d:project"));
  const colors = await page.evaluate(() => {
    const { bgColor, text, partStyles } = JSON.parse(localStorage.getItem("utraxis3d:project"));
    return [bgColor, text, ...new Set(Object.values(partStyles.text).map(({ color }) => color))].join(" ");
  });
  if (colors !== "#6961ff UTRAXIS\n3D #ef233c #ffd60a") throw new Error(colors);
});

await check("turns emojis, symbols and any language into 3D", async () => {
  await page.getByRole("button", { name: "Text", exact: true }).first().click();
  await page.getByPlaceholder("Type something...").fill("Ça 🚀❤️ ★∞ 日本");
  await settle();
  // One entry per letter, with the colors the emojis brought from the disk
  const letters = page.getByRole("group", { name: "Letters" }).getByRole("button");
  if (await letters.count() !== 8) throw new Error(`${await letters.count()} letters`);
  await shoot("emoji");
});

await check("changes the color of one letter", async () => {
  await page.getByRole("group", { name: "Letters" }).getByRole("button").first().click();
  await page.getByLabel(/^Settings of/).locator("input[type=color]").fill("#00ff88");
  await settle();
  await pause(800);
  const color = await page.evaluate(() => JSON.parse(localStorage.getItem("utraxis3d:project")).partStyles.text[0].color);
  if (color !== "#00ff88") throw new Error(String(color));
  await shoot("letter");
});

await check("opens the file tool", openPanel);

for (const file of ["logo.svg", "heart.png", "disc.tif", "disc.tga", "disc.ico", "knot.stl", "knot.obj", "knot.ply", "cube.step", "cube.igs", "assembly.brep"]) {
  await check(`imports ${file}`, async () => {
    await importFile(file);
    await openPanel();
    await page.getByText(file).first().waitFor();
    await settle();
    await shoot(file);
  });
}

await check("imports a model with its material and texture", async () => {
  await importFile("poster.obj", "poster.mtl", "hills.png");
  await openPanel();
  await page.getByText("poster.obj").first().waitFor();
  await settle();
  await shoot("poster");
});

await check("turns an image into colors and a relief", async () => {
  await importFile("hills.png");
  for (const mode of ["Colors", "Relief"]) {
    await openPanel();
    await page.getByRole("button", { name: mode, exact: true }).click();
    await settle();
    await shoot(`image-${mode.toLowerCase()}`);
  }
});

await check("reports print size and watertightness", async () => {
  await importFile("knot.stl");
  await settle();
  await page.getByRole("button", { name: "Download 3D" }).click();
  await page.getByRole("dialog").getByText("STL", { exact: true }).click();
  await page.getByText("No gaps or doubled faces found").waitFor();
  await shoot("print");
  await page.keyboard.press("Escape");
});

// The system's save dialog can't be driven from here: catch what is sent to it
await page.evaluate(() => {
  const send = window.fetch;
  window.__saved = [];
  window.fetch = (url, options) => {
    if (!String(url).endsWith("/save_file")) return send(url, options);
    const data = new Uint8Array(options.body.buffer ?? options.body);
    const name = new Headers(options.headers).get("x-filename");
    window.__saved.push({ name, size: data.byteLength, start: [...data.slice(0, 12)] });
    return Promise.resolve(new Response("true", { headers: { "content-type": "application/json", "tauri-response": "ok" } }));
  };
});
async function saved(count) {
  await page.waitForFunction((n) => window.__saved.length >= n, count, { timeout: 40_000 * PATIENCE });
  const file = await page.evaluate(() => window.__saved.at(-1));
  return { ...file, text: String.fromCharCode(...file.start) };
}

/** A binary STL has no signature, but an exact size: 50 bytes per triangle */
const KNOT_TRIANGLES = 200 * 32 * 2;
const FORMATS = {
  GLB: (file) => file.text.startsWith("glTF"),
  STL: (file) => file.size === 84 + 50 * KNOT_TRIANGLES,
  "3MF": (file) => file.text.startsWith("PK"),
};
for (const [i, [format, isValid]] of Object.entries(FORMATS).entries()) {
  await check(`exports ${format}`, async () => {
    await page.getByRole("button", { name: "Download 3D" }).click();
    await page.getByRole("dialog").getByText(format, { exact: true }).click();
    await page.getByRole("button", { name: `Download .${format.toLowerCase()}` }).click();
    const file = await saved(i + 1);
    if (!isValid(file)) throw new Error(`Invalid file of ${file.size} bytes`);
    return `${file.name}, ${Math.round(file.size / 1024)} KB`;
  });
}

await check("exports a PNG", async () => {
  await page.getByRole("button", { name: "Take a photo" }).click();
  await page.getByRole("button", { name: "Download PNG" }).click();
  const file = await saved(4);
  if (!file.text.includes("PNG")) throw new Error(`Starts with ${file.text}`);
  return `${file.name}, ${Math.round(file.size / 1024)} KB`;
});

await check("exports without a background", async () => {
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Background" }).click();
  await page.getByLabel("Transparent").click();
  await page.getByRole("button", { name: "Take a photo" }).click();
  const image = page.getByAltText("Captured preview");
  await image.waitFor();
  const [corner, solid] = await image.evaluate(async (img) => {
    await img.decode();
    const canvas = new OffscreenCanvas(img.naturalWidth, img.naturalHeight);
    const context = canvas.getContext("2d");
    context.drawImage(img, 0, 0);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    let opaque = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i] === 255) opaque++;
    return [data[3], opaque];
  });
  if (corner !== 0 || solid < 1000) throw new Error(`Corner ${corner}, ${solid} solid pixels`);
  await page.keyboard.press("Escape");
  await page.getByLabel("Transparent").click();
  await page.getByRole("button", { name: "Close settings" }).click();
});

await check("records and converts an MP4 offline", async () => {
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Video", exact: true }).click();
  await page.getByRole("button", { name: "Record a video" }).click();
  await pause(3000);
  await page.getByRole("button", { name: "Stop recording" }).click();
  await page.getByRole("button", { name: "Download MP4" }).click();
  const file = await saved(5);
  if (!file.text.includes("ftyp")) throw new Error(`Starts with ${file.text}`);
  await page.keyboard.press("Escape");
  return `${file.name}, ${Math.round(file.size / 1024)} KB`;
});

await check("explains a broken file", async () => {
  await importFile("broken.glb");
  await page.getByRole("status").waitFor();
  return page.getByRole("status").innerText();
});

await check("finds its fonts, converter and decoder on disk", async () => {
  const sizes = await page.evaluate(() => Promise.all(
    ["fonts/Rubik-Mono-One.ttf", "ffmpeg/ffmpeg-core.wasm", "draco/draco_decoder.wasm", "occt/occt-import-js.wasm"].map(async (file) =>
      (await (await fetch(`/offline/${file}`)).arrayBuffer()).byteLength)
  ));
  if (sizes.some((size) => size < 10_000)) throw new Error(`Unexpected sizes: ${sizes}`);
});

/** What the editor keeps about the project, once saved */
const project = () => page.evaluate(() => JSON.parse(localStorage.getItem("utraxis3d:project")));

await check("paints a shape with the fill tool", async () => {
  await importFile("heart.png");
  await settle();
  await page.getByRole("button", { name: "Paint", exact: true }).click();
  await page.getByRole("button", { name: "Fill", exact: true }).click();
  await page.getByRole("button", { name: "Paint with #3b82f6" }).click();
  await pause(700);
  const box = await page.locator("canvas").first().boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForFunction(() => JSON.parse(localStorage.getItem("utraxis3d:project")).paint.file.length === 1);
  await shoot("paint");
  await page.getByRole("button", { name: "Done" }).click();
});

await check("rebuilds it from cubes, ready to print", async () => {
  await page.getByLabel("Mosaic", { exact: true }).click();
  await page.getByRole("button", { name: "Voxel", exact: true }).click();
  await settle();
  await shoot("mosaic");
  await page.getByRole("button", { name: "Close settings" }).click();
  await page.getByRole("button", { name: "Download 3D" }).click();
  await page.getByRole("dialog").getByText("STL", { exact: true }).click();
  await page.getByText("No gaps or doubled faces found").waitFor();
  await page.keyboard.press("Escape");
  if (!(await project()).mosaic) throw new Error("The mosaic is off");
});

/** Open the dialog of a 3D format and wait for the print report */
async function expectPrintable() {
  await page.getByRole("button", { name: "Download 3D" }).click();
  await page.getByRole("dialog").getByText("STL", { exact: true }).click();
  await page.getByText("No gaps or doubled faces found").waitFor();
  await page.keyboard.press("Escape");
}

/** Open a tool of the left bar, and leave it open */
async function openTool(name) {
  const tool = page.getByRole("button", { name, exact: true }).first();
  if (await tool.getAttribute("aria-expanded") === "false") await tool.click();
}

/** Drag across an element, between two places given as parts of its size */
async function drag(locator, [x1, y1], [x2, y2]) {
  const box = await locator.boundingBox();
  await page.mouse.move(box.x + box.width * x1, box.y + box.height * y1);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * x2, box.y + box.height * y2, { steps: 12 });
  await page.mouse.up();
}

await check("imports a Draco-compressed model offline", async () => {
  // Turning the mosaic off does not open its settings
  await page.getByLabel("Mosaic", { exact: true }).click();
  await page.waitForFunction(() => !JSON.parse(localStorage.getItem("utraxis3d:project")).mosaic);
  await importFile("cube-draco.glb");
  await openPanel();
  await page.getByText("cube-draco.glb").first().waitFor();
  await settle();
  await shoot("draco");
});

await check("turns a drawing into a printable shape", async () => {
  await openTool("Draw");
  await page.getByRole("button", { name: "Free", exact: true }).click();
  const pad = page.getByRole("img", { name: "Drawing pad" });
  await drag(pad, [0.1, 0.15], [0.9, 0.2]);
  await page.getByRole("button", { name: "Rectangle", exact: true }).click();
  await drag(pad, [0.25, 0.45], [0.75, 0.85]);
  await settle();
  await pause(500);
  const strokes = (await project()).sketch.length;
  if (strokes !== 2) throw new Error(`${strokes} strokes`);
  await shoot("drawing");
  await expectPrintable();
});

await check("bends text into a circle that stays printable", async () => {
  await openTool("Text");
  await page.getByPlaceholder("Type something...").fill("UTRAXIS 3D");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Shape", exact: true }).click();
  await page.getByRole("button", { name: "Circle", exact: true }).click();
  await settle();
  await pause(500);
  if ((await project()).shape.circle !== 360) throw new Error("Not a circle");
  await shoot("circle");
  await page.getByRole("button", { name: "Close settings" }).click();
  await expectPrintable();
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Flat", exact: true }).click();
  await page.getByRole("button", { name: "Close settings" }).click();
});

await check("paints both sides at once and toggles the divider lines", async () => {
  await importFile("heart.png");
  await settle();
  await page.getByRole("button", { name: "Paint", exact: true }).click();
  await page.getByRole("button", { name: "Brush", exact: true }).click();
  await page.getByRole("button", { name: "Mirror painting" }).click();
  await pause(700);
  const before = (await project()).paint.file.length;
  await drag(page.locator("canvas").first(), [0.46, 0.46], [0.47, 0.52]);
  await pause(800);
  const added = (await project()).paint.file.length - before;
  if (added !== 2) throw new Error(`${added} paint steps`);
  // Both sides must be painted as wide, even where one is higher than the other
  await page.mouse.move(5, 300);
  await pause(300);
  const [left, right] = await page.evaluate(async (base64) => {
    const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
    const image = await createImageBitmap(new Blob([bytes], { type: "image/png" }));
    const canvas = new OffscreenCanvas(image.width, image.height);
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0);
    // The middle of the picture, on each side of its axis
    return [0.38, 0.5].map((from) => {
      const { data } = context.getImageData(image.width * from, image.height * 0.35, image.width * 0.12, image.height * 0.3);
      let blue = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i + 2] > 150 && data[i] < 90 && data[i + 1] < 160) blue++;
      return blue;
    });
  }, (await page.screenshot()).toString("base64"));
  if (left < 200 || Math.abs(right - left) > left * 0.15) throw new Error(`${left} blue pixels on the left, ${right} on the right`);
  for (const [from, to] of [["shown while painting", "always shown"], ["always shown", "hidden"], ["hidden", "shown while painting"]]) {
    await page.getByRole("button", { name: `Divider lines ${from}` }).click();
    await page.getByRole("button", { name: `Divider lines ${to}` }).waitFor();
  }
  await shoot("mirror-paint");
  await page.getByRole("button", { name: "Done" }).click();
});

await check("puts a gradient behind, in the picture too", async () => {
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("button", { name: "Background" }).click();
  await page.getByRole("combobox", { name: "Style" }).click();
  await page.getByRole("option", { name: "Gradient" }).click();
  await page.getByRole("button", { name: "Sunset" }).click();
  await pause(700);
  await shoot("gradient");
  // The video check left the bar on "Video"
  await page.getByRole("button", { name: "Image", exact: true }).click();
  await page.getByRole("button", { name: "Take a photo" }).click();
  const image = page.getByAltText("Captured preview");
  await image.waitFor();
  const [top, bottom] = await image.evaluate(async (img) => {
    await img.decode();
    const canvas = new OffscreenCanvas(img.naturalWidth, img.naturalHeight);
    const context = canvas.getContext("2d");
    context.drawImage(img, 0, 0);
    return [4, img.naturalHeight - 5].map((y) => [...context.getImageData(4, y, 1, 1).data]);
  });
  // Sunset goes from orange to purple
  if (!(top[0] > top[2] && bottom[2] > bottom[1])) throw new Error(`Top ${top}, bottom ${bottom}`);
  await page.keyboard.press("Escape");
  await page.getByRole("combobox", { name: "Style" }).click();
  await page.getByRole("option", { name: "Color" }).click();
  await page.getByRole("button", { name: "Close settings" }).click();
});

await check("shows its frame rate and its shortcuts", async () => {
  const counter = page.getByTitle(/^Frames per second/);
  // Hidden until asked for
  if (await counter.count()) throw new Error("The counter is shown at first");
  await page.keyboard.press("f");
  await counter.waitFor();
  await page.keyboard.press("f");
  await counter.waitFor({ state: "detached" });
  await page.keyboard.press("f");
  await counter.waitFor();
  await page.keyboard.press("?");
  await page.getByRole("dialog").getByText("Keyboard shortcuts").waitFor();
  await page.keyboard.press("Escape");
  return counter.innerText();
});

/** Open one section of the settings panel */
async function openSection(title) {
  // A closed panel stays in the page, set aside
  if (await page.locator('[inert] button[aria-label="Close settings"]').count()) {
    await page.getByRole("button", { name: "Settings", exact: true }).click();
  }
  const header = page.getByRole("button", { name: title, exact: true });
  if (await header.getAttribute("aria-expanded") === "false") await header.click();
}
async function choose(label, option) {
  // The plate and the background both have a "Style": the plate comes first
  await page.getByRole("combobox", { name: label, exact: true }).first().click();
  await page.getByRole("option", { name: option, exact: true }).click();
}
const closeSettings = () => page.getByRole("button", { name: "Close settings" }).click();

await check("tidies a shape drawn by hand", async () => {
  await openTool("Draw");
  await page.getByRole("button", { name: "Pen", exact: true }).click();
  const box = await page.getByRole("img", { name: "Drawing pad" }).boundingBox();
  // A shaky circle
  const at = (a) => [
    box.x + box.width * (0.5 + 0.3 * Math.cos(a) + 0.006 * Math.sin(a * 7)),
    box.y + box.height * (0.5 + 0.3 * Math.sin(a) + 0.006 * Math.cos(a * 5)),
  ];
  await page.mouse.move(...at(0));
  await page.mouse.down();
  for (let i = 1; i <= 40; i++) await page.mouse.move(...at((i / 40) * Math.PI * 2));
  await page.mouse.up();
  await pause(800);
  const last = (await project()).sketch.at(-1);
  if (last.tool !== "ellipse") throw new Error(`Kept as ${last.tool}`);
  await shoot("tidy");
});

await check("sculpts a letter and keeps it printable", async () => {
  await openTool("Text");
  await page.getByPlaceholder("Type something...").fill("I");
  await settle();
  await page.getByRole("button", { name: "Paint", exact: true }).click();
  await page.getByRole("button", { name: "Sculpt", exact: true }).click();
  await page.getByRole("button", { name: "Pull out", exact: true }).click();
  await pause(700);
  const canvas = page.locator("canvas").first();
  await drag(canvas, [0.5, 0.45], [0.5, 0.55]);
  await pause(800);
  const step = (await project()).paint.text.at(-1);
  if (step?.tool !== "sculpt") throw new Error(`Last step is ${step?.tool}`);
  await shoot("sculpt");
  await page.getByRole("button", { name: "Done" }).click();
  await expectPrintable();
});

await check("engraves and cuts a plate, ready to print", async () => {
  await openTool("Text");
  await page.getByPlaceholder("Type something...").fill("AO 8");
  await openSection("Plate and engraving");
  for (const style of ["Raised", "Engraved", "Cut through"]) {
    await openSection("Plate and engraving");
    await choose("Style", style);
    await settle();
    await shoot(`plate-${style.split(" ")[0].toLowerCase()}`);
    await closeSettings();
    await expectPrintable();
  }
  await openSection("Plate and engraving");
  await choose("Style", "No plate");
  await closeSettings();
});

await check("dresses the surface and sets it moving without a shader error", async () => {
  const before = problems.length;
  await openSection("Material");
  for (const surface of ["Wood", "Hammered", "Carbon fiber"]) {
    await choose("Surface", surface);
    await pause(600);
  }
  await openSection("Animation and effects");
  for (const effect of ["Wave", "Glitch", "Sparkles"]) {
    await choose("Effect", effect);
    await pause(600);
  }
  await shoot("surface-effect");
  if (problems.length > before) throw new Error(problems.slice(before).join(" | ").slice(0, 300));
  await choose("Effect", "No effect");
  await openSection("Material");
  await choose("Surface", "Smooth");
  await closeSettings();
});

await check("hollows a ready model into a cup, ready to print", async () => {
  await openSection("Project");
  await page.getByRole("button", { name: "Tutorial and models" }).click();
  const dialog = page.getByRole("dialog");
  while (await dialog.getByRole("button", { name: "Next" }).count()) await dialog.getByRole("button", { name: "Next" }).click();
  await dialog.getByRole("button", { name: "Pencil cup" }).click();
  await closeSettings();
  await settle();
  await pause(800);
  const { inputTab, solids } = await project();
  if (inputTab !== "build" || solids[0].open !== "top") throw new Error(`${inputTab} ${solids[0]?.open}`);
  await shoot("cup");
  await expectPrintable();
});

await check("takes a structure of a thousand parts apart, and still exports it whole", async () => {
  await openSection("Project");
  await page.getByRole("button", { name: "Tutorial and models" }).click();
  const dialog = page.getByRole("dialog");
  while (await dialog.getByRole("button", { name: "Next" }).count()) await dialog.getByRole("button", { name: "Next" }).click();
  await dialog.getByRole("button", { name: "Steam locomotive" }).click();
  await closeSettings();
  await settle();
  await pause(1500);
  const { solids } = await project();
  if (solids.length < 1000) throw new Error(`${solids.length} parts`);
  await openTool("Shapes and Holes");
  const slider = page.getByRole("slider", { name: "Exploded view" });
  await slider.focus();
  for (let i = 0; i < 10; i++) await slider.press("ArrowRight");
  await pause(1200);
  await shoot("exploded");
  // It once counted the finished image, which is drawn on two triangles
  const drawn = await page.locator("[data-geometries]").innerText();
  if (!/\d k triangles/.test(drawn)) throw new Error(drawn);
  await expectPrintable();
  await page.getByRole("button", { name: "Download 3D" }).click();
  await dialog.getByText("3MF", { exact: true }).click();
  await dialog.getByText("206.0 × 78.0 × 106.3 mm").waitFor({ timeout: 15_000 * PATIENCE });
  const before = await page.evaluate(() => window.__saved.length);
  await dialog.getByRole("button", { name: "Download .3mf" }).click();
  const file = await saved(before + 1);
  if (!FORMATS["3MF"](file)) throw new Error(`Invalid file of ${file.size} bytes`);
  await slider.focus();
  await slider.press("Home");
  return `${solids.length} parts, ${Math.round(file.size / 1024)} KB`;
});

await check("builds a structure up before your eyes", async () => {
  await openSection("Animation and effects");
  const animation = page.locator("select").filter({ has: page.locator('option[value="assemble"]') });
  await animation.selectOption("assemble");
  await pause(2500);
  const [early] = [await page.locator("canvas").first().screenshot(), await shoot("assembling")];
  await pause(2500);
  const later = await page.locator("canvas").first().screenshot();
  if (early.equals(later)) throw new Error("Nothing moves");
  await animation.selectOption("none");
  await closeSettings();
});

await check("turns a line drawing into round rods that print", async () => {
  await openTool("Draw");
  await page.getByRole("button", { name: "Free", exact: true }).click();
  await page.getByRole("button", { name: "Rod", exact: true }).click();
  await page.getByRole("button", { name: "Ellipse", exact: true }).click();
  await drag(page.getByRole("img", { name: "Drawing pad" }), [0.2, 0.2], [0.8, 0.8]);
  await settle();
  await pause(500);
  if ((await project()).sketch.at(-1).edge !== "rod") throw new Error("Not a rod");
  await shoot("rod");
  await expectPrintable();
});

await check("speaks French, and English again", async () => {
  await openSection("Project");
  await choose("Language", "Français");
  await page.getByRole("button", { name: "Annuler", exact: true }).waitFor();
  if (await page.evaluate(() => document.documentElement.lang) !== "fr") throw new Error("The page is not marked French");
  await shoot("french");
  await choose("Langue", "English");
  await page.getByRole("button", { name: "Undo", exact: true }).waitFor();
  await closeSettings();
});

await check("shows its news, and says when it cannot look for updates", async () => {
  await openSection("Project");
  await page.getByRole("button", { name: "What's new", exact: true }).click();
  const news = page.getByRole("dialog", { name: "What's new" });
  await news.getByText(`You have version ${await page.evaluate(() => window.__TAURI_INTERNALS__.invoke("plugin:app|version"))}`).waitFor();
  await page.keyboard.press("Escape");
  await news.waitFor({ state: "hidden" });
  // The copy under test was built without the address of the releases
  await page.getByRole("button", { name: "Look now", exact: true }).click();
  await page.getByText("This copy of the app does not look for updates.").waitFor();
  await closeSettings();
});

await check("remembers an imported model after a restart", async () => {
  await importFile("knot.obj");
  await pause(1500);
  await close(session);
  session = await open();
  page = session.page;
  watch(page);
  await page.waitForSelector("canvas", { timeout: 15_000 * PATIENCE });
  await settle();
  await shoot("after-restart");
  await openPanel();
  await page.getByText("knot.obj").first().waitFor();
});

await check("opens the file it is launched with", async () => {
  await close(session);
  session = await open(path.join(folder, "cube.step"));
  page = session.page;
  watch(page);
  await page.waitForSelector("canvas", { timeout: 15_000 * PATIENCE });
  await openPanel();
  await page.getByText("cube.step").first().waitFor();
  await settle();
  await shoot("opened-at-launch");
});

await check("gives the file of a second launch to the open window", async () => {
  const second = spawn(app, [path.join(folder, "poster.obj")], { env });
  const code = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { second.kill(); reject(new Error("A second window stayed open")); }, 10_000 * PATIENCE);
    second.once("exit", (result) => { clearTimeout(timer); resolve(result); });
  });
  await openPanel();
  await page.getByText("poster.obj").first().waitFor();
  await settle();
  await shoot("opened-while-running");
  return `second launch ended with ${code}`;
});

await check("shows a file before the tutorial on a first launch", async () => {
  await close(session);
  env.WEBVIEW2_USER_DATA_FOLDER = path.join(profile, "first-launch");
  session = await open(path.join(folder, "cube.step"));
  page = session.page;
  watch(page);
  await page.getByText("cube.step").first().waitFor();
  await settle();
  if (await page.getByRole("dialog").count()) throw new Error("The tutorial hides the file");
  await shoot("first-launch-with-file");
});

await check("made no network request and logged no unexpected error", async () => {
  const unexpected = problems.filter((problem) => !/not a supported/.test(problem));
  if (unexpected.length) throw new Error(unexpected.slice(0, 4).join(" | "));
});

await close(session);
try {
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
} catch {
  // WebView2 can hold its files a little longer; the system cleans this folder
}
console.log(`\n${results.filter(Boolean).length} of ${results.length} checks passed`);
process.exit(results.every(Boolean) ? 0 : 1);
