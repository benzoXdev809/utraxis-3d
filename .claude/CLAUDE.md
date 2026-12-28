# CLAUDE.md

Project context for Claude Code.

## Overview

Utraxis 3D is a monorepo with three packages, by benzoXdev:

- **`packages/engine`** — `<Utraxis3D>` React component, imported as `utraxis3d`
- **`packages/web`** — the Utraxis 3D editor (Next.js)
- **`packages/desktop`** — the same editor as an offline desktop app (Tauri 2)

The web editor renders the engine's `<Utraxis3D>` component directly — what you see in the editor is exactly what you get with the embed.

## Commands

```bash
npm install              # install all dependencies
npm run build:engine     # build the engine (must run before dev:web)
npm run dev:web          # start the web editor at localhost:3000
npm test                 # engine and editor unit tests
npm run build:desktop    # Windows installer (needs Rust and the MSVC build tools)
npm run test:desktop     # drives the compiled app; run after build:desktop
npm run build:linux      # .deb and .AppImage, on Linux
npm run release          # version of releases.json written everywhere, and the changelog
node tools/bench/bench.mjs   # speed of the engine and the editor, with CHROME set
```

## Architecture

- Engine is a tsup-bundled React component library using React Three Fiber + Three.js
- Web editor is a Next.js 16 app with Tailwind CSS v4 and shadcn/ui
- Web imports engine as a workspace dependency (`"utraxis3d": "file:../engine"`)
- Changes to the engine require a rebuild to be picked up by the web editor

## Conventions

- All source files have `/** === TITLE === */` block headers with `@packageDocumentation`
- Engine files use `@packageDocumentation` tag; web components do not
- TypeScript strict mode throughout
- Tailwind CSS for styling (no CSS modules)
- shadcn/ui for UI components (in `packages/web/src/components/ui/`)
- Conventional commit messages: `feat:`, `fix:`, `chore:`, `docs:`

## LLM context

- `llms.txt` — root-level project overview for AI assistants
- `packages/engine/llms.txt` — full `<Utraxis3D>` API reference (props, defaults, examples). Included in the npm package.

## Key files

- `packages/engine/src/types.ts` — all props and defaults for `<Utraxis3D>`
- `packages/engine/src/index.tsx` — public API entry point
- `packages/engine/src/geometry.ts` — SVG parsing and extrusion (no React)
- `packages/engine/src/trace.ts` — image to SVG tracing (no React)
- `packages/engine/src/use-font.ts` and `glyphs.ts` — text to SVG, one part per letter; emojis and missing characters
- `packages/engine/src/solid.ts` — model files and image reliefs (no React)
- `packages/engine/src/surface.ts`, `paint.ts`, `mosaic.ts`, `pieces.ts` — painting and mosaic (no React); `effects.tsx` puts them in the scene
- `packages/engine/src/arrange.ts`, `cut.ts` — bending and copies (no React); `drag.tsx` moves a part with the pointer
- `packages/engine/src/sculpt.ts`, `plate.ts`, `patterns.ts`, `stroke-shapes.ts` — sculpting, printable plates, fill patterns, shapes drawn on the surface (no React)
- `packages/engine/src/solids.ts`, `build.ts`, `build-view.tsx` — solids and holes in millimetres, joined by manifold-3d (WebAssembly); only `build-view.tsx` has React
- `packages/engine/src/changes.ts`, `finder.ts` — which points a sculpting stroke moved, and the surface under the pointer, so that large shapes stay fast (no React)
- `packages/engine/src/joiner.ts`, `build-worker.ts`, `join-messages.ts` — solids joined in a Web Worker; `art-mesh.ts` reads their drawings, which a worker cannot
- `packages/engine/src/apart.ts` — exploded view and structures that build themselves (no React)
- `packages/engine/src/studio.tsx` — shadows of the shape on itself, image refined at rest; pictures go through `studioOf(scene).still()`
- `packages/engine/src/studio.tsx` waits between images: a picture is drawn from a frozen scene (`freeze`), never faster than the device (`Backlog`)
- `packages/engine/src/gizmo.tsx`, `guides.tsx` — handles on the selection, floor and X, Y, Z axes
- `packages/engine/src/rod.ts` — lines drawn as round rods (no React)
- `packages/engine/src/finish.ts`, `look.tsx` — surface finishes and effects, computed in shaders: they are not part of exported 3D files
- `packages/web/src/lib/shape-recognition.ts` — turns a hand drawn stroke of the sketch pad into a clean shape
- `packages/web/src/lib/i18n.ts`, `french.ts` — the editor in English and French
- `packages/web/src/lib/scenes/` — the large structures, written with the helpers of `kit.ts`; `demos.ts` lists every demo, `french-parts.ts` names their parts
- `tools/atelier/` — makes the pictures of the documentation: `node tools/atelier/atelier.mjs [plates] [thumbs] [social] [film] [flat] [raise] [compare] [name…]`, with `CHROME` set; `tools/workbench.mjs` is shared with `tools/bench/` and `tools/trailer/`
- `tools/trailer/` — makes the presentation film: `node tools/trailer/trailer.mjs look|shoot|score|cut`, with `CHROME` set; `shots.ts` is its timeline, its work files go to `.trailer/`, and the version of the website is `packages/web/public/film/utraxis-3d.mp4`
- `packages/web/src/lib/templates.ts`, `components/welcome-dialog.tsx` — ready models and the tutorial
- `packages/web/src/lib/sketch.ts`, `backdrop.ts`, `view-settings.ts` — free drawing, backgrounds, display preferences
- `packages/engine/src/scene.tsx` — Three.js rendering pipeline
- `packages/web/src/lib/project.ts` — editor state, undo/redo, autosave, project files
- `packages/web/src/lib/import-file.ts` — every supported file type
- `packages/web/src/lib/mesh-tools.ts` — print checks, baked exports, 3MF writer
- `packages/web/src/lib/save-file.ts` — the only way to save a file, on the web and on desktop
- `packages/web/src/lib/opened-files.ts` — files the desktop app is asked to open
- `packages/web/src/lib/releases.json`, `updates.ts`, `components/update-notice.tsx` — what is new, and looking for a newer version
- `packages/desktop/src-tauri/src/lib.rs` — desktop window and save dialog
- `packages/desktop/src-tauri/src/updates.rs` — finds and installs signed updates; `scripts/release-config.mjs` and `update-manifest.mjs` prepare them, `.github/workflows/release.yml` runs them, `scripts/update-test.mjs` tries one
- `packages/web/src/app/page.tsx` — main editor page
- `packages/web/src/app/compare/page.web.tsx` — flat and 3D with a sliding bar; `.web.tsx` pages are only on the website, not in the desktop app
- `packages/web/src/components/svg-to-3d-canvas.tsx` — editor wrapper around `<Utraxis3D>`

## Important notes

- The `svg` prop accepts raw SVG markup or URLs (fetched automatically)
- Default color is `#ffffff` (white) — neutral base for materials
- `scrollZoom` defaults to `false` so embeds don't hijack page scroll
- `frameloop` defaults to `"demand"`: anything that moves must call `invalidate()` to get its next frame
- Every letter, shape or model piece is a part with a stable id: `partStyles` and `paint` rely on it
- Copy `k` of part `n` is painted as part `n + k * 100000` (`PART_STRIDE`)
- Artwork is shown mirrored top to bottom (models are not): lines added to the scene need both sides
- A bent geometry keeps where its points were (`rest`, `restNormal`): paint is stored there, and exports drop them
- Every text on screen goes through `t("…")` from `useT()` (or `translate` outside of components), with its French words in `french.ts`: `test/i18n.test.ts` fails when one is missing
- Exports ask the shape for its solids joined and in place (`userData.whole`), whatever the view shows; GLB is in metres, the other formats in millimetres
- Solids are in millimetres with Z up; the handles, holes and axes never appear in a picture, a video or a 3D file
- An `svg` element can carry `data-edge` (`sharp`, `round`, `rod`) and `data-max-bevel`: the drawing tools rely on them
- Paint is a list of steps with points stored relative to their part: it follows moved and resized parts, and is replayed, never baked into the project
- The formats the desktop app opens are listed twice: `OPENABLE` in `lib.rs` and `windows/hooks.nsh`
- Extra files (emojis, decoders, CAD reader) go through `assetPaths`, so that the desktop app can serve them
- Geometry must stay watertight with outward normals: `packages/engine/test` checks it
- The desktop build sets `NEXT_PUBLIC_DESKTOP=1` (static export, no API routes) and must never need the network: looking for updates is the only use of it, it stays silent when it fails and can be turned off
- A version is only written in `releases.json`: `npm run release` copies it, `npm run release -- --check` fails when a file is behind
- English is the language of the editor, the documentation and the plates; French is a choice of the person
- The website starts over at each loading (`startsOver`) and offers the last project (`earlier-notice.tsx`); the desktop app goes on with it. What was saved is only replaced once something is made
- Storage names are in `web/src/lib/storage.ts`: a renamed one must move what was saved under the former name
- Width and height default to `"100%"` — the component fills its parent
- MIT asks every copy to keep the copyright notices: `LICENSE` and `packages/web/public/licenses.txt`
