<p align="center"><a href="examples/README.md"><img src=".github/assets/cathedral-builds-itself.webp" width="100%" alt="A cathedral of 1,106 parts builds itself, stone after stone, while it turns."></a></p>

<h1 align="center">Utraxis 3D</h1>

<p align="center"><strong>The workshop where a word, a sketch or a cube becomes a model of a thousand parts.</strong></p>

<p align="center">In the browser, on Windows and on Linux · No account · Free software, by <strong>benzoXdev</strong></p>

<p align="center"><strong><a href="https://utraxis-3d.vercel.app">Open it in your browser</a> · <a href="https://github.com/benzoXdev809/utraxis-3d/releases/latest">Download for Windows or Linux</a></strong></p>

<p align="center">
<a href="https://utraxis-3d.vercel.app"><img src="https://img.shields.io/badge/Website-utraxis--3d.vercel.app-6f63ff" alt="Website: utraxis-3d.vercel.app"></a>
<a href="https://github.com/benzoXdev809/utraxis-3d/releases/latest"><img src="https://img.shields.io/github/v/release/benzoXdev809/utraxis-3d?label=Release&color=ffc23d" alt="Latest release"></a>
<a href="https://github.com/benzoXdev809/utraxis-3d/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/benzoXdev809/utraxis-3d/ci.yml?branch=main&label=Tests" alt="State of the tests"></a>
<a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-33b38a" alt="MIT license"></a>
</p>

<p align="center">
<a href="#the-film">The film</a> ·
<a href="#open-the-workshop">Open the workshop</a> ·
<a href="#from-flat-to-3d">From flat to 3D</a> ·
<a href="#the-plates">The plates</a> ·
<a href="#beside-the-other-tools">Comparison</a> ·
<a href="#checks">Checks</a> ·
<a href="packages/engine/README.md">React component</a>
</p>

The cathedral above is not an edit. It is the editor's **Builds itself** animation, on a project that you can open, take apart, paint and print.

## The film

<p align="center"><a href="https://utraxis-3d.vercel.app/film"><img src=".github/assets/film.webp" width="100%" alt="The presentation film: the cathedral of 1,106 parts, with a play button."></a></p>

<p align="center"><strong><a href="https://utraxis-3d.vercel.app/film">Watch it with the sound on</a></strong> · 59 seconds, 1080p, 60 images per second</p>

Its 3D images are drawn by the component of this repository, its editor windows are photographs of the real one, and its music is computed by [`tools/trailer`](tools/trailer/trailer.mjs).

## From flat to 3D

<p align="center"><a href="https://utraxis-3d.vercel.app/compare"><img src=".github/assets/logo-to-3d.webp" width="100%" alt="A bar slides over a logo, a sketch and a pixel drawing: flat on its left, in 3D on its right."></a></p>

<p align="center"><strong><a href="https://utraxis-3d.vercel.app/compare">Slide the bar yourself</a></strong> · logo, sketch, pixels, words, photo, relief and shapes</p>

<p align="center"><img src=".github/assets/flat-to-3d.webp" width="100%" alt="A word, a sketch, a pixel logo, a picture and three structures start as flat pictures, then rise into 3D and turn."></p>

Each picture lies exactly where its render will be, then rises. It is the **Flat to 3D** animation: pick it for your own drawing, then record the loop as a video.

[![Plate 00: seven flat pictures, each beside the 3D shape made from it](.github/assets/plates/00-from-flat.webp)](.github/assets/plates/00-from-flat.webp)

## What you can do

| Bring | Shape | Leave with |
| --- | --- | --- |
| Text, an emoji, a sketch, pixels | Extrusion, text on a circle or a path, engraved or cut plates | **STL, 3MF** in the size you choose |
| A logo, a photo, an SVG | Silhouette, relief, one layer per color | **PNG** up to 4K, **MP4, WebM, GIF** |
| A cube, a tube, a gear, an arch | Millimetres, holes, groups, copies on a line or a circle | **GLB, OBJ, PLY** and the editable project |
| A GLB, STL, STEP, FBX… model | Painting, sculpting, twisting, materials, mosaics | A **React** component, ready to embed |

[How to build a model, step by step](docs/ASSEMBLY.md)

## The plates

Every model comes with its workshop sheet: a render, three views with their dimensions in millimetres, and a parts list.

[![Plate 01: the cathedral in perspective, from the front, the left and the top, with its parts list](.github/assets/plates/01-cathedral.webp)](examples/README.md#01--the-cathedral)

[![Plate 02: the steam locomotive, its three views and its parts list](.github/assets/plates/02-locomotive.webp)](examples/README.md#02--the-locomotive)

| Plate | Parts | Size | Files |
| --- | ---: | --- | --- |
| [01 · Cathedral](.github/assets/plates/01-cathedral.webp) | 1,106 | 124 × 178 × 159 mm | [Project](examples/cathedral.utraxis3d.json) · [3MF](examples/cathedral.3mf) |
| [02 · Steam locomotive](.github/assets/plates/02-locomotive.webp) | 1,051 | 206 × 78 × 106 mm | [Project](examples/locomotive.utraxis3d.json) · [3MF](examples/locomotive.3mf) |
| [03 · Clock](.github/assets/plates/03-clock.webp) | 308 | 148 × 66 × 187 mm | [Project](examples/clock.utraxis3d.json) · [3MF](examples/clock.3mf) |
| [04 · City](.github/assets/plates/04-city.webp) | 896 | 194 × 194 × 215 mm | [Project](examples/city.utraxis3d.json) · [3MF](examples/city.3mf) |
| [05 · Launch pad](.github/assets/plates/05-launch-pad.webp) | 24 | 168 × 128 × 119 mm | [Project](examples/launch-pad.utraxis3d.json) · [3MF](examples/launch-pad.3mf) |
| [06 · Moon station](.github/assets/plates/06-moon-station.webp) | 36 | 182 × 125 × 76 mm | [Project](examples/moon-station.utraxis3d.json) · [GLB](examples/moon-station.glb) |

![Plate 07: exploded view of the locomotive, with fourteen numbered parts](.github/assets/plates/07-exploded.webp)

One slider, **Exploded view**, takes a construction apart. The exported file stays whole, and in its real size.

## Open the workshop

**[utraxis-3d.vercel.app](https://utraxis-3d.vercel.app)** · Nothing to install, any browser with WebGL 2.

Walk straight into a model: [cathedral](https://utraxis-3d.vercel.app/?demo=cathedral) · [locomotive](https://utraxis-3d.vercel.app/?demo=locomotive) · [clock](https://utraxis-3d.vercel.app/?demo=clock) · [city](https://utraxis-3d.vercel.app/?demo=city) · [launch pad](https://utraxis-3d.vercel.app/?demo=launch-pad) · [moon station](https://utraxis-3d.vercel.app/?demo=moon-station).

The [apps for Windows and Linux](https://github.com/benzoXdev809/utraxis-3d/releases/latest) are the same editor, without the network.

### From the sources

You need **Node.js 22 or later**.

```sh
git clone https://github.com/benzoXdev809/utraxis-3d.git
cd utraxis-3d
npm ci
npm run dev
```

The editor opens at [localhost:3000](http://localhost:3000).

| For | Command | Result |
| --- | --- | --- |
| The website | `npm run build`, then `npm run start:web` | [Hosting settings](docs/DEPLOY.md#website) |
| Windows | `npm run build:desktop` | Installer, works offline |
| Linux x86-64 | `npm run build:linux` | `.deb` and `.AppImage` · [requirements](docs/DEPLOY.md#linux) |

The app and the website tell when there is a new version, and show what it brings. In the app, one button installs it and brings your project back. [How releases reach everybody](docs/DEPLOY.md#updates-for-everybody) · [Changelog](CHANGELOG.md)

## Beside the other tools

| | Utraxis 3D | Best of the others |
| --- | --- | --- |
| STL without paying | Yes | Tinkercad, Womp and Blender too. Spline and Vectary ask for a paid plan |
| Works offline, without an account | Yes, on Windows and Linux | Blender too |
| A word, a sketch or a picture into a printable shape | The heart of the tool | Possible in most, with more steps |
| Free modelling, realistic rendering | Limited | **Blender**, by far |
| Working together, interactive web scenes | No | **Spline** and **Womp** |

[The whole comparison, its sources and our benchmarks](docs/COMPARISON.md)

### Measured, not promised

| Raised into 3D | Usual three.js recipe | Utraxis 3D |
| --- | ---: | ---: |
| A word, 9 letters | 7.5 ms · 28,240 triangles | **2.3 ms · 12,540 triangles** |
| A sentence, 55 letters | 44 ms · 18.5 MB | **9.6 ms · 2.0 MB** |
| A pixel picture, 64 × 64 | 102 ms · 12.7 MB | **28 ms · 3.3 MB** |
| Cathedral, moving a group of 173 parts | | **4.4 ms** |

On a Ryzen 7 7700. `node tools/bench/bench.mjs` prints the same tables for your computer.

## Checks

What was checked for version 1.0.0, and what was not.

| Check | Result |
| --- | --- |
| Unit tests | 486: 291 for the engine, 191 for the editor, 4 for the desktop shell |
| Compiled Windows app | 52 checks out of 52, without a single network request |
| Windows installer | Installs, opens a file, closes, uninstalls without a trace |
| Update from an old version, on Windows and Linux | Refuses a forged file, installs the signed one, brings the project back |
| Compiled Linux app, on Linux Mint without a graphics card | 8 checks out of 8, for the `.deb` and the AppImage. One opening of the locomotive took 105 s instead of 10: [open question](docs/DEPLOY.md#linux) |
| The four large models in 3MF, read back by an independent reader | Same dimensions as the plates, no open edge |
| Stability | 50 openings of the large structures, no crash. JavaScript memory settles at about 50 MB |
| Secrets and packages | No key or password in the files. No known flaw in the 506 npm and 470 Rust packages |
| **Not checked yet** | A real print, a real phone, a stylus, a slow computer, Safari on a Mac, macOS, real users |

## Packages

- [`packages/engine`](packages/engine/README.md) · the `<Utraxis3D>` React component
- [`packages/web`](packages/web/README.md) · the Next.js editor, in English and French
- [`packages/desktop`](packages/desktop/README.md) · the Tauri app
- [`tools/atelier`](tools/atelier/atelier.mjs) · makes the plates and the films of this page from the projects
- [`tools/trailer`](tools/trailer/trailer.mjs) · makes the presentation film, images and music
- [`tools/bench`](tools/bench/bench.mjs) · measures the engine and the editor

[Contribute](CONTRIBUTING.md) · [Product brief for an AI assistant](docs/PROMPT-GPT.md) · [Bundled licenses](packages/web/public/licenses.txt) · **benzoXdev** · [MIT](LICENSE) license
