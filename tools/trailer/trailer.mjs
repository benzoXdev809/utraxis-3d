/**
 * =============================================================================
 * Presentation Film
 * =============================================================================
 *
 * Makes the film of the project from the engine, the editor and a score that is
 * computed, so that every image and every sound belongs to the project:
 *
 *   node tools/trailer/trailer.mjs look [shot…]     a sheet with some images of each shot
 *   node tools/trailer/trailer.mjs shoot [shot…]    every image, in .trailer/
 *   node tools/trailer/trailer.mjs score            the music
 *   node tools/trailer/trailer.mjs cut [version…]   the film, from what the others made:
 *                                                   `full` to keep, `web`, and `light` (under 10 MB)
 *
 * `EDITOR=http://localhost:3000` photographs the editor again for its shot.
 * Needs `npm ci`, and Chrome or Edge (CHROME=path to use another one).
 */

import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { bundle, engineFiles, from, launch, repo, serve } from "../workbench.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const work = path.join(repo, ".trailer");
const sharp = from("packages/web")("sharp");
const [task = "look", ...picked] = process.argv.slice(2);
const RATE = Number(process.env.RATE ?? 60);
/** Shots made at the same time */
const TOGETHER = 3;

const script = async (entry) => Buffer.concat((await bundle(path.join(here, entry))).filter(({ path: name }) => name.endsWith(".js")).map(({ contents }) => contents));
const { SHOTS } = await import(`data:text/javascript;base64,${(await script("shots.ts")).toString("base64")}`);
const shots = SHOTS.filter(({ id }) => picked.length === 0 || picked.includes(id));
const screens = path.join(work, "screens");
await mkdir(screens, { recursive: true });

async function studio() {
  const files = {
    "/": ["text/html", `<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><link rel="stylesheet" href="/page.css"><div id="root"></div><script type="module" src="/page.js"></script>`],
    "/page.js": ["text/javascript", await script("page.tsx")],
    "/page.css": ["text/css", await readFile(path.join(here, "page.css"))],
    "/logo.png": ["image/png", await readFile(path.join(repo, ".github/assets/logo.png"))],
    "/screens.json": ["application/json", JSON.stringify({ screens: (await readdir(screens)).sort().map((name) => `/screens/${name}`) })],
    ...(await engineFiles()),
  };
  const server = await serve(async (address) => files[address] ?? (address.startsWith("/screens/") ? ["image/png", await readFile(path.join(screens, path.basename(address)))] : undefined));
  const browser = await launch();
  return {
    async open() {
      const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
      page.on("pageerror", (error) => console.error("page:", error.message));
      page.on("console", (message) => { if (message.type() === "error") console.error("page:", message.text().slice(0, 300)); });
      await page.goto(`http://127.0.0.1:${server.address().port}/`);
      await page.waitForFunction(() => !!window.trailer);
      return page;
    },
    async close() { await browser.close(); server.close(); },
  };
}

/** The editor as it is, in a few of its rooms */
async function photograph(address) {
  const browser = await launch();
  await rm(screens, { recursive: true, force: true });
  await mkdir(screens, { recursive: true });
  let count = 0;
  const visit = async (query, ...rooms) => {
    const page = await browser.newPage({ viewport: { width: 1440, height: 810 }, deviceScaleFactor: 2 });
    page.setDefaultTimeout(9000);
    const button = (name) => page.getByRole("button", { name, exact: true }).first();
    const shoot = async () => {
      await page.mouse.move(720, 60);
      await page.waitForTimeout(1600);
      await page.screenshot({ path: path.join(screens, `${count++}.png`) });
    };
    await page.goto(address + query);
    await page.getByRole("button", { name: query ? "Open this demo" : "Skip" }).click();
    await page.waitForTimeout(3500);
    for (const room of rooms) { await room({ page, button }); await shoot(); }
    await page.close();
  };
  try {
    await visit("/?demo=cathedral", async () => {}, ({ button }) => button("Paint").click());
    await visit("/?demo=locomotive", async ({ page, button }) => {
      await button("Settings").click();
      const slider = page.getByRole("slider", { name: "Exploded view" });
      await slider.scrollIntoViewIfNeeded();
      const box = await slider.locator("xpath=../..").boundingBox();
      await page.mouse.click(box.x + box.width * 0.3, box.y + box.height / 2);
    });
    await visit("", async ({ page, button }) => {
      await button("Text").click();
      await page.getByRole("textbox").first().fill("CREATE");
    }, ({ button }) => button("Mosaic").click().catch(() => {}));
    await visit("/?demo=city", ({ button }) => button("Download 3D").click());
  } finally { await browser.close(); }
}
if (process.env.EDITOR) await photograph(process.env.EDITOR.replace(/\/$/, ""));

/** `job` for every shot, a few at a time, the longest first */
async function everyShot({ open }, job) {
  const queue = [...shots].sort((a, b) => (b.to - b.from) - (a.to - a.from));
  await Promise.all(Array.from({ length: Math.min(TOGETHER, queue.length) }, async () => {
    const page = await open();
    for (let shot = queue.shift(); shot; shot = queue.shift()) {
      const begun = performance.now();
      await page.evaluate((id) => window.trailer.start(id), shot.id);
      await job(page, shot);
      console.log(`${shot.id}  ${((performance.now() - begun) / 1000).toFixed(1)} s`);
    }
    await page.close();
  }));
}

if (task === "look") {
  const LOOKS = 6;
  const room = await studio();
  const rows = new Map();
  try {
    await everyShot(room, async (page, { id, from: start, to }) => {
      const images = [];
      for (let i = 0; i < LOOKS; i++) {
        await page.evaluate((t) => window.trailer.at(t), ((to - start) * (i + 0.5)) / LOOKS);
        images.push(await sharp(await page.screenshot({ type: "jpeg", quality: 90 })).resize(480).toBuffer());
      }
      rows.set(id, images);
    });
  } finally { await room.close(); }
  const tiles = shots.flatMap(({ id }, row) => rows.get(id).map((input, i) => ({ input, left: i * 480, top: row * 270 })));
  await sharp({ create: { width: LOOKS * 480, height: shots.length * 270, channels: 3, background: "#000" } }).composite(tiles).jpeg({ quality: 88 }).toFile(path.join(work, "look.jpg"));
}

if (task === "score") {
  const room = await studio();
  try {
    const page = await room.open();
    await writeFile(path.join(work, "score.wav"), Buffer.from(await page.evaluate(() => window.trailer.score()), "base64"));
  } finally { await room.close(); }
}

if (task === "shoot") {
  const room = await studio();
  try {
    await everyShot(room, async (page, { id, from: start, to }) => {
      const folder = path.join(work, "images", id);
      await rm(folder, { recursive: true, force: true });
      await mkdir(folder, { recursive: true });
      for (let i = 0; i < (to - start) * RATE; i++) {
        await page.evaluate((t) => window.trailer.at(t), i / RATE);
        await writeFile(path.join(folder, `${String(i).padStart(4, "0")}.jpg`), await page.screenshot({ type: "jpeg", quality: 96 }));
      }
    });
  } finally { await room.close(); }
}

/** The converter of the editor, in pages of its own: it uses one core each */
async function converter() {
  const core = path.join(repo, "node_modules/@ffmpeg/core/dist/umd");
  const server = await serve(async (address) => {
    if (address === "/") return ["text/html", `<!doctype html><link rel="icon" href="data:,"><script src="/ffmpeg-core.js"></script>`];
    if (address === "/ffmpeg-core.js") return ["text/javascript", await readFile(path.join(core, "ffmpeg-core.js"))];
    if (address === "/ffmpeg-core.wasm") return ["application/wasm", await readFile(path.join(core, "ffmpeg-core.wasm"))];
    const file = path.join(work, path.normalize(address));
    return file.startsWith(work) && existsSync(file) ? ["application/octet-stream", await readFile(file)] : undefined;
  });
  const browser = await launch();
  return {
    /** Runs the converter on files of `.trailer/`, and writes what it made there */
    async run(inputs, args, output) {
      const page = await browser.newPage();
      await page.goto(`http://127.0.0.1:${server.address().port}/`);
      const [download] = await Promise.all([page.waitForEvent("download", { timeout: 0 }), page.evaluate(async ({ inputs, args, output }) => {
        const wasm = `${location.origin}/ffmpeg-core.wasm`;
        const ffmpeg = await window.createFFmpegCore({ mainScriptUrlOrBlob: `${location.origin}/ffmpeg-core.js#${btoa(JSON.stringify({ wasmURL: wasm }))}` });
        const lines = [];
        ffmpeg.setLogger(({ message }) => lines.push(message));
        for (const [name, content] of inputs) {
          ffmpeg.FS.writeFile(name, content.startsWith("/") ? new Uint8Array(await (await fetch(content)).arrayBuffer()) : new TextEncoder().encode(content));
        }
        ffmpeg.exec(...args, output);
        if (ffmpeg.ret !== 0) throw new Error(lines.slice(-6).join("\n"));
        const link = document.createElement("a");
        link.href = URL.createObjectURL(new Blob([ffmpeg.FS.readFile(output)]));
        link.download = output;
        link.click();
      }, { inputs, args, output })]);
      await download.saveAs(path.join(work, output));
      await page.close();
    },
    async close() { await browser.close(); server.close(); },
  };
}

const VERSIONS = {
  full: { quality: 18, height: 1080, rate: RATE, sound: "256k" },
  web: { quality: 25, height: 1080, rate: RATE, sound: "160k" },
  light: { quality: 27, height: 720, rate: RATE / 2, sound: "128k" },
};

if (task === "cut") for (const [version, { quality, height, rate, sound }] of Object.entries(VERSIONS).filter(([name]) => picked.length === 0 || picked.includes(name))) {
  const machine = await converter();
  try {
    const queue = [...SHOTS].sort((a, b) => (b.to - b.from) - (a.to - a.from));
    await Promise.all(Array.from({ length: 6 }, async () => {
      for (let shot = queue.shift(); shot; shot = queue.shift()) {
        const { id } = shot;
        const images = (await readdir(path.join(work, "images", id))).sort();
        await machine.run(images.map((name) => [name, `/images/${id}/${name}`]),
          ["-framerate", String(RATE), "-i", "%04d.jpg", "-vf", `scale=-2:${height}:out_color_matrix=bt709:out_range=tv,format=yuv420p`, "-c:v", "libx264", "-preset", "medium", "-crf", String(quality), "-r", String(rate),
            "-g", String(rate), "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv"], `${version}-${id}.mp4`);
      }
    }));
    await machine.run(
      [...SHOTS.map(({ id }) => [`${id}.mp4`, `/${version}-${id}.mp4`]), ["score.wav", "/score.wav"], ["list.txt", SHOTS.map(({ id }) => `file ${id}.mp4`).join("\n")]],
      ["-f", "concat", "-i", "list.txt", "-i", "score.wav", "-c:v", "copy", "-c:a", "aac", "-b:a", sound, "-shortest", "-movflags", "+faststart", "-metadata", "title=Utraxis 3D"], `utraxis-3d-${version}.mp4`);
    for (const { id } of SHOTS) await rm(path.join(work, `${version}-${id}.mp4`));
    console.log(version);
  } finally { await machine.close(); }
}
