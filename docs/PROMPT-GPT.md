# Product brief for an AI assistant · Utraxis 3D 1.0.0

> Copy this whole file into GPT or another assistant. Join screenshots, a project file or the repository when you can. Complete section 1 if you want something else than a review.

---

## 1. Your role and your mission

You are an experienced product manager, an interface designer and a 3D web engineer (three.js, WebGL, WebGPU, geometry). I show you my software, **Utraxis 3D**, made by **benzoXdev** with a coding assistant (Claude Code, and Codex for one round of changes). I want a **critical and honest** opinion, new ideas, a vision, and better answers to our problems. Do not flatter me. When you are not sure, say so. Keep apart what you tried, what you read and what you suppose.

- **Mode** · critical review (default), design, or code.
- **Target** · website, Windows, Linux, or the React engine.
- **Done when** · the visible result, the file to open again, and the tests to run.

If you have the repository, start with the [home page](../README.md), the [comparison](COMPARISON.md), the [assembly guide](ASSEMBLY.md), the [deployment guide](DEPLOY.md) and the [contribution guide](../CONTRIBUTING.md).

## 2. What I want

- A 3D tool that everybody loves: beginners, content creators, makers with a 3D printer, small workshops, and professionals.
- Fast, smooth, precise, reliable, robust, very complete and impressive.
- It starts from text, drawings, pictures, SVG or 3D models, not only from SVG.
- It works on the web, on Windows and on Linux. macOS later.
- Something new, with a style of its own: a workshop with numbered plates.

## 3. The product today

**In one sentence:** type a text, draw or drop a file, and get a 3D object to build, color, paint, sculpt, bend and animate, then export as a picture, a video or a printable 3D file. Free, without an account. Everything is computed on the device.

### What goes in

- Text: 20 Google fonts or your own, color emojis, symbols, every language, ASCII art.
- Free drawing: pencil, line, rectangle, ellipse, hexagon, star, lasso, eraser, fill, mirror, symmetry around the center, round or square tip. A shape drawn by hand becomes clean (line, circle, ellipse, square, rectangle, triangle, polygon, star).
- Edges of the drawing: sharp, soft, round, or a round rod.
- A pixel grid up to 64 × 64, and SVG code.
- Solids in millimetres: cube, cylinder, tube, sphere, cone, pyramid, prism, ring, wedge, arch, dome, gear, twist, or a text and a drawing. Each can become a hole or be hollowed.
- Six demos of 24 to 1,106 parts (cathedral, locomotive, clock, city, launch pad, moon station) and five ready models (key ring, door plate, medal, pen pot, stencil).
- Pictures: PNG, JPG, WebP, GIF, AVIF, BMP, TIFF, TGA, ICO, as a cut-out photo, color layers, a silhouette or a relief.
- Models: GLB, GLTF, STL, OBJ, PLY, 3MF, FBX, DAE, 3DS, USDZ, AMF, WRL, VOX, STEP, IGES, BREP, a ZIP or a whole folder, with colors and textures.

### What you do with it

- Each letter or part: color, size, depth, position, rotation, stretch, visibility.
- Handles, floor, X (red), Y (green) and Z (blue) axes, front, top and right views.
- Assembly: center, stack, link parts into groups that move and turn together, copies on a line or a circle, up to 1,500 parts.
- Painting: round or square brush, bucket, eraser, color picker, shapes, 6 two-color patterns, mirror painting, invisible separations that the bucket does not cross.
- Sculpting: grab, push, pull, inflate, smooth, flatten, pinch, with a mirror.
- Bending the whole shape: circle, cylinder, wave, twist, taper, dome, stretch, shear, swirl. Text and parts that follow a drawn line.
- Copies of the shape: ring, carousel, grid, mirror. Printable plates: raised, engraved or cut out.
- Mosaic: the shape becomes cubes, balls, bricks, studs or gems that react to the pointer, everywhere or only around it.
- Exploded view, structures that build themselves, studio rendering.

### Look and movement

- 13 materials, 11 surface finishes, 10 textures, adjustable light.
- 13 animations, among them **Builds itself** and **Flat to 3D**, and 5 effects.
- Background: color, gradient, pattern, your picture, or transparent.

### What comes out

- PNG up to 4K, MP4, WebM and GIF at 60 images per second, with trimming.
- GLB, STL, 3MF (colors, size in mm, estimated weight, hole detection), OBJ, PLY.
- The code of a React component, `<Utraxis3D>`.

### Comfort

- Instant undo, automatic saving, project files, keyboard shortcuts (`?`), frame counter (`F`).
- English, and French as a choice. A tutorial of 4 steps.
- Signed updates: the app tells what is new and installs it with one button. The website offers to reload.

## 4. Technique

| Part | Choice |
| --- | --- |
| Engine (`utraxis3d`) | TypeScript, React Three Fiber, three.js 0.183, Manifold (WebAssembly), three-mesh-bvh, clipper-lib, opentype.js, built with tsup |
| Editor | Next.js 16, React 19 with React Compiler, Tailwind v4, shadcn/Radix, framer-motion |
| Desktop | Tauri 2 (Rust), NSIS, `.deb`, AppImage. Everything is bundled: the network is only used to look for updates |
| Video | Recording of the canvas, then FFmpeg in WebAssembly |
| CAD and compression | occt-import-js, Draco, Twemoji |
| Tests | Vitest, Playwright that drives the compiled Windows app, WebDriver on Linux, cargo test |

Principles: the shape is computed again from the settings, nothing is baked into the project. Paint and sculpture are lists of steps attached to their part. Finishes and effects live in the shaders. The scene is only drawn when something moves. Solids are shown apart at once, and joined in a Web Worker when nothing moves any more.

## 5. History and measurements

The starting point is a small open source project under the MIT license that turned an SVG into 3D, without a test.

| Version | Main additions |
| --- | --- |
| 0.1 | Lighter geometry, pictures and models, Windows app, video export repaired |
| 0.2 | Colors per part, 18 formats, emojis and fonts |
| 0.3 | Mosaic, painting with separations, moving parts |
| 0.4 | Free drawing, bending, copies, backgrounds |
| 0.5 | Sculpting, text on a line, plates, finishes, effects, shape recognition |
| 0.6 | Solids and holes in millimetres, handles, instant undo, French, tutorial |
| 0.7 | Structures of 1,100 parts, assembly, exploded view, studio light, Linux |
| 1.0 | No more freezing on large structures, updates for everybody, Flat to 3D, benchmarks |

| Measure (Ryzen 7 7700, RTX 4060 Ti) | Before | After |
| --- | --- | --- |
| Word of 5 letters: triangles, memory | 817,456, 78.5 MB | 11,184, 0.3 MB |
| Undo one of 50 sculpting strokes | 427 ms | 0.5 ms |
| Locomotive, longest freeze while opening | about 1,700 ms | about 110 ms |
| Cathedral, longest freeze while opening | about 1,340 ms | about 480 ms |
| Cathedral, moving a linked group | 25 images/s | 90 images/s, the limit of the test |
| Cathedral, sculpting | 29 images/s | 120 images/s |

Today's figures against plain three.js are in the [comparison](COMPARISON.md). `node tools/bench/bench.mjs` prints them for any computer.

## 6. What is missing or not verified

- No real user has tried it. No real print, no slicer, no real phone, no stylus.
- Safari on a Mac was never opened (only WebKit), nor the macOS app. No slow computer.
- Updates were tried from end to end on Windows and on Linux, from a local address: never yet from a published release. Never on macOS.
- The Windows installer carries no publisher signature. The website is not online. The right to use the name is not verified.
- No locked dimensions, no snapping between solids, no constraints, no collisions.
- Finishes and effects are not in the exported 3D files. No animated GLB.
- No point by point modelling as in Blender, no layers. Holes work between solids, not in an imported model. No intersection.
- A letter cannot be dragged when the whole shape is bent.
- The pieces of a mosaic print loose, except in the "Voxel" style.
- No working together, no accounts, no gallery.

## 7. Problems met on the way

They show the traps of the project, and of code written with an AI: passing tests are not enough, somebody has to look at the result.

| Problem | Answer |
| --- | --- |
| Hundreds of thousands of triangles for one word | Curves simplified by quality, shared points |
| MP4 that no browser could read | H.264 at 60 images per second |
| Holes in files to print | Outlines cleaned, every shape tested for open edges |
| One second frozen at each change of a large structure | Solids shown apart at once, joined in a worker |
| Moving a group computed every part again | Only what changed is computed, the rest is moved |
| Long strokes slowed down with the size of the model | A tree of the surface finds the touched points, only their part is sent to the graphics card |
| Undo replayed all the paint | Restore points in memory |
| A list of 1,000 choices built again at each movement | Built once, and only while it is open |
| A round window became a dot | An arc just short of a full turn lost its angle |
| The updated app opened its former file again, over the project | The app started by an update ignores those words |
| Paint of a long coloring lost after a reload | Long strokes cut in steps, limits removed, failures shown |
| A hole stayed behind when its group moved | A hole joins the group of the part it digs |

Still open:

1. The first display of the cathedral freezes for about half a second, and sculpting or mosaic prepare the shape for 0.4 s once.
2. FFmpeg in WebAssembly is slow and heavy (about 30 MB on the web).
3. Exporting finishes needs unwrapped surfaces and baked textures.
4. Curves, bent text and sculpture depend on the fineness of the mesh.
5. Ambient occlusion in several passes may harm transparency, colors and captures.

## 8. What we plan

1. Tries with real people, on a phone and a tablet.
2. A guided key ring: locked sizes in mm, and a preview of the file.
3. Mechanisms that move: wheels, rods and gears that turn together.
4. Holes and unions with imported models.
5. Video with WebCodecs instead of FFmpeg.
6. Animated GLB, finishes in the export.
7. Website online, signing certificate, macOS.

## 9. My questions

1. **Vision** · What would make Utraxis 3D truly different from Spline, Tinkercad, Womp, Vectary or Blender? Which people first, and why?
2. **Ideas** · Give 15 new functions, sorted by impact and effort. Name the 3 to do first, and how to check each.
3. **To remove** · What makes the tool complicated without giving enough?
4. **Interface** · How can so many functions stay easy to find, above all on a phone?
5. **Technique** · For each open problem of section 7, propose a better answer with its risks. Are WebGPU, WebCodecs, more workers, Rust in WebAssembly or another library worth it? Which measure would prove it?
6. **Quality** · Which tests would you add? Which situations do we forget?
7. **Launch** · How do we make it known? Is there a way to pay for the maintenance that keeps the essential free?
8. **Critique** · What would you have done differently from the start?

Answer in English, or in the language of my next message. Use tables where they help, and end with a plan for 30, 60 and 90 days, with the condition that lets each step begin.

## 10. If I ask you for code

1. Say which part of the repository changes and which use it serves.
2. Reproduce a defect before you repair it, with invented data. Old projects must still open.
3. Every text on screen goes through `t("…")`, with its French words in `french.ts`.
4. Build, test and open the result. Read exported files back with another program.
5. For speed, compare on the same computer, with the same files and settings.
6. End with the files, the evidence, the limits and the exact commands to repeat it.
