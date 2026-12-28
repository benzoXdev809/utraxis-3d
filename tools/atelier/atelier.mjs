/**
 * =============================================================================
 * Workshop Plates
 * =============================================================================
 *
 * Makes every picture of the project page from the structures themselves:
 *
 *   node tools/atelier/atelier.mjs [plates] [thumbs] [social] [film] [flat] [raise] [compare] [name…]
 *
 * `flat` is the plate that shows a picture, a sketch or a logo beside its 3D
 * shape, and `raise` the film of the same. `compare` is the bar that slides
 * between a flat thing and its 3D, for the project page and the website. Without a word, it makes them all.
 * With the name of a structure, only that one. Needs `npm ci`, and Chrome or Edge (CHROME=path to use another one).
 */

import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { bundle, engineFiles, from, launch, repo, serve } from "../workbench.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const sharp = from("packages/web")("sharp");

const words = process.argv.slice(2);
const KINDS = ["plates", "thumbs", "social", "film", "flat", "raise", "compare"];
const kinds = words.filter((word) => KINDS.includes(word));
const names = words.filter((word) => !KINDS.includes(word));
const wants = (kind) => kinds.length === 0 || kinds.includes(kind);
const picked = (name) => names.length === 0 || names.includes(name);

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------

const outputFiles = await bundle(path.join(here, "page.tsx"));
const script = Buffer.concat(outputFiles.filter(({ path: name }) => name.endsWith(".js")).map(({ contents }) => contents));
const files = {
  "/": ["text/html", `<!doctype html><meta charset="utf-8"><link rel="icon" href="data:,"><link rel="stylesheet" href="/page.css"><div id="root"></div><script type="module" src="/page.js"></script>`],
  "/page.js": ["text/javascript", script],
  "/page.css": ["text/css", await readFile(path.join(here, "page.css"))],
  "/logo.png": ["image/png", await readFile(path.join(repo, ".github/assets/logo.png"))],
  ...(await engineFiles()),
};
const server = await serve(files);
const browser = await launch();

async function open(viewport, deviceScaleFactor) {
  const page = await browser.newPage({ viewport, deviceScaleFactor });
  page.on("pageerror", (error) => console.error("page:", error.message));
  page.on("console", (message) => { if (message.type() === "error") console.error("page:", message.text().slice(0, 300)); });
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.waitForFunction(() => !!window.atelier);
  return page;
}
const take = (page) => page.locator("#sheet").screenshot({ type: "png" });

async function save(image, file) {
  const target = path.join(repo, file);
  await mkdir(path.dirname(target), { recursive: true });
  const { size, width, height } = await image.toFile(target);
  console.log(`${file}  ${width}×${height}  ${Math.round(size / 1024)} KB`);
}

// ---------------------------------------------------------------------------
// The pictures
// ---------------------------------------------------------------------------

const FILMS = {
  cathedral: { zoom: 9.6, up: 0.5 },
  locomotive: { zoom: 8.2, up: 0.2 },
};
/** Seconds of the cycle, and images per second */
const CYCLE = 12;
const RATE = 12;
/** Seconds that each flat thing gets to become 3D and be looked at */
const RAISED = 4;
/** The bar: seconds of one way and back, images per second, and what the film shows */
const SLIDE = 5;
const SLIDE_RATE = 20;
const SLIDE_FILM = ["logo", "sketch", "pixels"];

try {
  const { ids } = await open({ width: 400, height: 300 }, 1).then(async (page) => {
    const found = await page.evaluate(() => ({ ids: window.atelier.ids }));
    await page.close();
    return found;
  });

  if (wants("plates")) {
    const page = await open({ width: 1600, height: 1060 }, 2);
    for (const id of [...ids, "exploded"].filter(picked)) {
      const facts = await page.evaluate((name) => name === "exploded" ? window.atelier.exploded() : window.atelier.plate(name), id);
      console.log(JSON.stringify(facts));
      const file = `${String(id === "exploded" ? ids.length + 1 : ids.indexOf(id) + 1).padStart(2, "0")}-${id}`;
      await save(sharp(await take(page)).resize(2000).webp({ quality: 84, effort: 6 }), `.github/assets/plates/${file}.webp`);
    }
    await page.close();
  }

  if (wants("flat") && names.length === 0) {
    const page = await open({ width: 1600, height: 1060 }, 2);
    console.log(JSON.stringify(await page.evaluate(() => window.atelier.fromFlat())));
    await save(sharp(await take(page)).resize(2000).webp({ quality: 84, effort: 6 }), ".github/assets/plates/00-from-flat.webp");
    await page.close();
  }

  if (wants("thumbs")) {
    const page = await open({ width: 480, height: 300 }, 2);
    for (const id of ids.filter(picked)) {
      await page.evaluate((name) => window.atelier.thumb(name), id);
      await save(sharp(await take(page)).resize(640).webp({ quality: 80, effort: 6 }), `packages/web/src/assets/demos/${id}.webp`);
    }
    await page.close();
  }

  if (wants("social") && names.length === 0) {
    const page = await open({ width: 1280, height: 640 }, 2);
    await page.evaluate(() => window.atelier.social());
    await save(sharp(await take(page)).resize(1280).png({ palette: true, quality: 92 }), ".github/assets/social.png");
    await page.close();
  }

  if (wants("raise") && names.length === 0) {
    const page = await open({ width: 960, height: 540 }, 1);
    const count = await page.evaluate(() => window.atelier.raise.count());
    const frames = [];
    for (let index = 0; index < count; index++) {
      await page.evaluate((i) => window.atelier.raise.start(i, 960, 540), index);
      for (let i = 0; i < RAISED * RATE; i++) {
        if (i > 0) await page.evaluate((seconds) => window.atelier.raise.step(seconds), 1 / RATE);
        frames.push(await take(page));
      }
    }
    await save(
      sharp(frames, { join: { animated: true } }).webp({ quality: 62, effort: 5, loop: 0, delay: frames.map(() => Math.round(1000 / RATE)), minSize: true }),
      ".github/assets/flat-to-3d.webp"
    );
    await page.close();
  }

  if (wants("compare") && names.length === 0) {
    const page = await open({ width: 960, height: 600 }, 1.5);
    for (const id of await page.evaluate(() => window.atelier.compare.ids())) {
      await page.evaluate((name) => window.atelier.compare.start(name, 960, 600), id);
      for (const [side, share] of [["flat", 1], ["solid", 0]]) {
        await page.evaluate((at) => window.atelier.compare.at(at, true), share);
        await save(sharp(await take(page)).webp({ quality: 84, effort: 6 }), `packages/web/src/assets/compare/${id}-${side}.webp`);
      }
    }
    await page.close();

    const small = await open({ width: 960, height: 540 }, 1);
    const frames = [];
    for (const id of SLIDE_FILM) {
      await small.evaluate((name) => window.atelier.compare.start(name, 960, 540), id);
      for (let i = 0; i < SLIDE * SLIDE_RATE; i++) {
        // From the flat side to the 3D one and back, slower at both ends
        await small.evaluate((at) => window.atelier.compare.at(at), 0.5 + 0.44 * Math.cos((2 * Math.PI * i) / (SLIDE * SLIDE_RATE)));
        frames.push(await take(small));
      }
    }
    await save(
      sharp(frames, { join: { animated: true } }).webp({ quality: 66, effort: 5, loop: 0, delay: frames.map(() => Math.round(1000 / SLIDE_RATE)), minSize: true }),
      ".github/assets/logo-to-3d.webp"
    );
    await small.close();
  }

  if (wants("film")) {
    for (const [id, { zoom, up }] of Object.entries(FILMS).filter(([name]) => picked(name))) {
      const page = await open({ width: 960, height: 540 }, 1);
      await page.evaluate(([name, z, y]) => window.atelier.film.start(name, 960, 540, z, y), [id, zoom, up]);
      const frames = [];
      for (let i = 0; i < CYCLE * RATE; i++) {
        if (i > 0) await page.evaluate((seconds) => window.atelier.film.step(seconds), 1 / RATE);
        frames.push(await take(page));
      }
      await save(
        sharp(frames, { join: { animated: true } }).webp({ quality: 58, effort: 5, loop: 0, delay: frames.map(() => Math.round(1000 / RATE)), minSize: true }),
        `.github/assets/${id}-builds-itself.webp`
      );
      await page.close();
    }
  }
} finally {
  await browser.close();
  server.close();
}
