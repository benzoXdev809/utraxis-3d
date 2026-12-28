/**
 * =============================================================================
 * Workbench
 * =============================================================================
 *
 * What the tools of this folder share: the sources of the engine and the editor
 * in one script, a small server, and a real browser with its graphics card.
 */

import { createServer } from "node:http";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
/** The packages that one of ours uses */
export const from = (folder) => createRequire(path.join(repo, folder, "package.json"));
const esbuild = from("packages/engine")("esbuild");
const { chromium } = from("packages/desktop")("playwright-core");

/** Never used in a browser, but named by packages that also run in Node */
const NODE_ONLY = ["module", "fs", "path", "url", "node:*"];

/** A page written with our sources, as they are now: nothing has to be built before. */
export async function bundle(entry) {
  const { outputFiles } = await esbuild.build({
    entryPoints: [entry],
    bundle: true, write: false, format: "esm", outdir: "/", jsx: "automatic", target: "es2022", minify: true,
    define: { "process.env.NODE_ENV": '"production"' },
    external: NODE_ONLY,
    plugins: [{
      name: "workspace",
      setup(build) {
        build.onResolve({ filter: /^utraxis3d(\/|$)/ }, ({ path: name }) => ({
          path: path.join(repo, "packages/engine/src", name === "utraxis3d" ? "index.tsx" : `${name.slice(10)}.ts`),
        }));
        build.onResolve({ filter: /^@\// }, ({ path: name }) => {
          const base = path.join(repo, "packages/web/src", name.slice(2));
          return { path: [`${base}.ts`, `${base}.tsx`].find(existsSync) ?? base };
        });
      },
    }],
  });
  return outputFiles;
}

/** The files that the engine asks for: its geometry kernel and its worker. */
export async function engineFiles() {
  const worker = await esbuild.build({
    entryPoints: [path.join(repo, "packages/engine/src/build-worker.ts")],
    bundle: true, write: false, format: "esm", target: "es2022", minify: true, external: NODE_ONLY,
  });
  return {
    "/manifold/manifold.wasm": ["application/wasm", await readFile(path.join(repo, "node_modules/manifold-3d/manifold.wasm"))],
    "/build-worker.js": ["text/javascript", Buffer.from(worker.outputFiles[0].contents)],
  };
}

/** `files` by address: `[type, content]`, or a function that finds one. */
export async function serve(files) {
  const find = typeof files === "function" ? files : (address) => files[address];
  const server = createServer(async (request, response) => {
    const file = await find(decodeURIComponent(new URL(request.url, "http://localhost").pathname));
    if (!file) return response.writeHead(404).end();
    response.writeHead(200, { "content-type": file[0] }).end(file[1]);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return server;
}

/** Edge on Windows and Chrome elsewhere, or the program that CHROME names. */
export const launch = () => chromium.launch({
  ...(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: process.platform === "win32" ? "msedge" : "chrome" }),
  args: ["--enable-gpu", "--ignore-gpu-blocklist", ...(process.platform === "win32" ? ["--use-angle=d3d11"] : [])],
});
