/**
 * =============================================================================
 * Benchmarks
 * =============================================================================
 *
 *   node tools/bench/bench.mjs             everything
 *   node tools/bench/bench.mjs geometry    drawings and structures, from the sources
 *   node tools/bench/bench.mjs editor      the editor itself, as people use it
 *
 * Prints Markdown tables: the ones of docs/COMPARISON.md come from here. The
 * editor has to be built first, with `npm --workspace=packages/desktop run
 * build:web`. Close other programs, and compare numbers of one computer only.
 */

import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { cpus } from "node:os";
import path from "node:path";
import { bundle, engineFiles, launch, repo, serve } from "../workbench.mjs";

const wants = (kind) => process.argv.length < 3 || process.argv.includes(kind);
const number = (value, digits = 0) => value.toLocaleString("en-US", { maximumFractionDigits: digits, minimumFractionDigits: digits });
const ms = (value) => `${number(value, value < 10 ? 1 : 0)} ms`;
function table(head, rows) {
  const line = (cells) => `| ${cells.join(" | ")} |`;
  console.log(["", line(head), line(head.map((_, i) => (i ? "---:" : "---"))), ...rows.map(line), ""].join("\n"));
}

const browser = await launch();
const probe = await browser.newPage();
const card = await probe.evaluate(() => {
  const gl = document.createElement("canvas").getContext("webgl2");
  return gl?.getParameter(gl.getExtension("WEBGL_debug_renderer_info")?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER) ?? "no WebGL";
});
await probe.close();
console.log(`${cpus()[0].model.trim()} · ${card} · Chromium ${browser.version()}`);

async function geometry() {
  const [script] = await bundle(path.join(repo, "tools/bench/page.ts"));
  const server = await serve({
    "/": ["text/html", '<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><script type="module" src="/page.js"></script>'],
    "/page.js": ["text/javascript", Buffer.from(script.contents)],
    ...(await engineFiles()),
  });
  const page = await browser.newPage();
  page.on("pageerror", (error) => console.error("page:", error.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.waitForFunction(() => !!window.bench);

  const drawings = await page.evaluate(() => window.bench.drawings());
  table(
    ["Drawing raised", "Time, three.js", "Time, Utraxis 3D", "Triangles, three.js", "Triangles, Utraxis 3D", "Memory, three.js", "Memory, Utraxis 3D", "Open edges, three.js", "Open edges, Utraxis 3D"],
    drawings.map(({ name, usual, ours }) => [
      name, ...["ms", "triangles", "kilobytes", "open"].flatMap((key) => [usual, ours].map((side) => key === "ms" ? ms(side.ms) : `${number(side[key])}${key === "kilobytes" ? " KB" : ""}`)),
    ])
  );
  const structures = await page.evaluate(() => window.bench.structures());
  table(
    ["Structure", "Parts", "Triangles", "First display", "Joining for a file", "Moving its largest group", "Open edges"],
    structures.map(({ id, parts, triangles, first, join, group, move, open }) => [id, number(parts), number(triangles), ms(first), ms(join), `${ms(move)} (${group} parts)`, number(open)])
  );
  await page.close();
  server.close();
}

const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".wasm": "application/wasm", ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".woff2": "font/woff2", ".json": "application/json" };

async function editor() {
  const site = path.join(repo, "packages/web/out");
  if (!existsSync(path.join(site, "index.html"))) throw new Error("Build the editor first: npm --workspace=packages/desktop run build:web");
  const server = await serve(async (address) => {
    const file = path.join(site, address === "/" ? "index.html" : address);
    const content = file.startsWith(site) ? await readFile(file).catch(() => null) : null;
    return content && [TYPES[path.extname(file)] ?? "application/octet-stream", content];
  });
  const rows = [];
  for (const scene of ["cathedral", "locomotive", "clock", "city"]) {
    const context = await browser.newContext({ viewport: { width: 1920, height: 1080 }, locale: "en-US" });
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);
    await page.addInitScript(() => {
      localStorage.setItem("utraxis3d:welcomed", "1");
      const seen = (window.seen = { frames: [], last: 0 });
      const tick = (time) => {
        if (seen.last) seen.frames.push(time - seen.last);
        seen.last = time;
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    const measure = async (run) => {
      await page.evaluate(() => { if (window.seen) window.seen.frames = []; });
      await run();
      await page.waitForTimeout(400);
      return page.evaluate(() => {
        const { frames } = window.seen;
        return { rate: 1000 / (frames.reduce((a, b) => a + b, 0) / frames.length), worst: Math.max(...frames) };
      });
    };
    const opening = await measure(async () => {
      await page.goto(`http://127.0.0.1:${server.address().port}/?demo=${scene}`, { waitUntil: "load" });
      await page.getByRole("button", { name: "Open this demo" }).click();
      await page.waitForFunction(() => document.querySelector("canvas")?.style.opacity === "1");
      await page.waitForTimeout(1500);
    });
    const shapes = page.getByRole("button", { name: "Shapes and Holes", exact: true }).first();
    if ((await shapes.getAttribute("aria-expanded")) === "false") await shapes.click();
    await page.locator('[role="group"] button, button').filter({ hasText: / 9$/ }).first().click();
    await page.waitForTimeout(400);
    const moving = await measure(async () => {
      for (let i = 0; i < 12; i++) {
        await page.keyboard.press("ArrowRight");
        await page.waitForTimeout(60);
      }
    });
    const undoing = await measure(async () => {
      for (let i = 0; i < 6; i++) {
        await page.keyboard.press("Control+z");
        await page.waitForTimeout(80);
      }
    });
    const turning = await measure(async () => {
      await page.mouse.move(1050, 130);
      await page.mouse.down();
      for (let i = 0; i < 90; i++) await page.mouse.move(1050 + Math.sin(i / 12) * 260, 130 + i);
      await page.mouse.up();
    });
    const cells = ({ rate, worst }) => `${number(rate)} · ${ms(worst)}`;
    rows.push([scene, ms(opening.worst), cells(moving), cells(undoing), cells(turning)]);
    await context.close();
  }
  table(["Structure", "Opening, longest pause", "Moving a part", "Undo", "Turning the view"], rows);
  console.log("Images per second · longest pause. The screen sets the highest rate.");
  server.close();
}

try {
  if (wants("geometry")) await geometry();
  if (wants("editor")) await editor();
} finally {
  await browser.close();
}
