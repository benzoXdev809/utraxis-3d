/**
 * =============================================================================
 * Desktop Web Build
 * =============================================================================
 *
 * Builds the editor as static files, then adds everything the website gets
 * from CDNs (fonts, emojis, video converter, Draco decoder, CAD reader) so the
 * app works offline.
 */

import { execSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const out = path.join(root, "packages/web/out");
const offline = path.join(out, "offline");
const cache = path.join(root, "packages/desktop/.cache/fonts");
const require = createRequire(path.join(root, "packages/web/package.json"));

const run = (command, env = {}) =>
  execSync(command, { cwd: root, stdio: "inherit", env: { ...process.env, ...env } });

run("npm run build:engine");
run("npm --workspace=packages/web run build", { NEXT_PUBLIC_DESKTOP: "1" });

// The film is for visitors of the website
rmSync(path.join(out, "film"), { recursive: true, force: true });

// Geometry kernel used by the Shapes and Holes tool
const manifold = require.resolve("manifold-3d/manifold.wasm");
const manifoldFolder = path.join(offline, "manifold");
mkdirSync(manifoldFolder, { recursive: true });
cpSync(manifold, path.join(manifoldFolder, "manifold.wasm"));
cpSync(path.join(path.dirname(manifold), "LICENSE"), path.join(manifoldFolder, "LICENSE"));

// Video converter
const ffmpeg = path.join(path.dirname(require.resolve("@ffmpeg/core")), "../umd");
cpSync(ffmpeg, path.join(offline, "ffmpeg"), { recursive: true });

// Decoder for compressed GLB files
const draco = path.join(path.dirname(require.resolve("three")), "../examples/jsm/libs/draco/gltf");
for (const file of ["draco_decoder.wasm", "draco_wasm_wrapper.js", "draco_decoder.js"]) {
  cpSync(path.join(draco, file), path.join(offline, "draco", file));
}

// Reader for STEP, IGES and BREP files
const occt = path.dirname(require.resolve("occt-import-js"));
for (const file of ["occt-import-js-worker.js", "occt-import-js.js", "occt-import-js.wasm", "license.occt.txt", "license.occt-import-js.txt"]) cpSync(path.join(occt, file), path.join(offline, "occt", file));

// Emojis
const twemoji = path.dirname(require.resolve("@discordapp/twemoji/package.json"));
cpSync(path.join(twemoji, "dist/svg"), path.join(offline, "emoji"), { recursive: true });
cpSync(path.join(twemoji, "LICENSE"), path.join(offline, "emoji/LICENSE.txt"));

// Built-in fonts, downloaded once
const { fonts } = await import("utraxis3d/use-font");
mkdirSync(cache, { recursive: true });
mkdirSync(path.join(offline, "fonts"), { recursive: true });
await Promise.all(fonts.map(async ({ name, url }) => {
  const file = `${name.replaceAll(" ", "-")}.ttf`;
  const cached = path.join(cache, file);
  if (!existsSync(cached)) {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Font "${name}" could not be downloaded (HTTP ${response.status}).`);
    writeFileSync(cached, Buffer.from(await response.arrayBuffer()));
  }
  writeFileSync(path.join(offline, "fonts", file), readFileSync(cached));
}));

console.log(`\nDesktop files ready in ${path.relative(root, out)}`);
