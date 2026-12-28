# Beside the other tools

[Home](../README.md) · [Assembly guide](ASSEMBLY.md)

Which tool for which work, with the sources, and what we measured on our own side. Read on December 26, 2026, on the official pages listed below: prices and functions change, so follow the links before you decide.

## Which one to choose

| You want to | Take |
| --- | --- |
| Turn a word, a sketch, a logo or a picture into a 3D object, then print it, film it or put it on a website | **Utraxis 3D** |
| Model anything, animate characters, render a realistic picture | **Blender** |
| Design an interactive web scene with a team | **Spline** |
| Model soft shapes with a team, order the print from the same place | **Womp** |
| Teach a class 3D, electronics and coding | **Tinkercad** |
| Show products from CAD files with a team | **Vectary** |

## What each one offers

| | Utraxis 3D | Tinkercad | Spline | Womp | Vectary | Blender |
| --- | --- | --- | --- | --- | --- | --- |
| Price | Free, MIT license | Free [1] | Free plan with limited files. $12 to $60 a month, paid yearly [2] | Free plan. Pro at $9.99 a month, paid yearly [3] | Free plan with 5 projects. Paid plans from $25 a month [4] | Free, GNU GPL [5] |
| Where the work is computed | On your device | · | · | On their servers [6] | · | On your device |
| Without a network | Yes, Windows and Linux apps | · | · | No offline version [6] | · | Yes |
| STL export | Yes | Yes [7] | Pro and up [2] | Yes [6] | Starter and up [4] | Yes [8] |
| 3MF export | Yes, with colors and size | Not listed [7] | Not listed [9] | Not listed [6] | · | With an extension [10] |
| GLB or glTF export | Yes | Yes [7] | Pro and up [2] | Yes [6] | Starter and up [4] | Yes [8] |
| Video export | Yes, MP4, WebM and GIF | · | Pro [2] | Yes, MP4 and WebM [6] | · | Yes |
| SVG import | Yes | Yes [11] | Partial [9] | Pro [6] | · | Yes, as curves [8] |
| STEP and IGES import | Yes | Not listed [12] | Not listed [9] | · | CAD from the Team plan [4] | · |
| Largest file imported | The memory of your device | 25 MB [12] | · | · | · | The memory of your device |
| Working as a team | **No** | · | Team plans [2] | In real time [6] | Team plans [4] | · |
| Code to put the result on a website | React component | · | Code exports, by plan [2] | · | · | · |

A dot means that the pages we read do not say: it is neither a yes nor a no.

## Where the others are better

- **Blender** models point by point, simulates, and renders with real light. Utraxis 3D does none of this.
- **Spline** has events, states [13] and exports for Apple and Android apps [2]. Utraxis 3D has a pointer that turns the shape and plays with a mosaic.
- **Womp**, **Spline** and **Vectary** are made for teams. Utraxis 3D has no accounts and no server.
- **Womp** prints the object for you [6]. Utraxis 3D gives you the file.
- **Tinkercad** also covers electronics and coding [1], and people have used it for years. No real user has tried Utraxis 3D yet.

## What is special here

- One tool for text in every language, emojis, freehand drawing, pixels, pictures, SVG and [sixteen model formats](PROMPT-GPT.md#what-goes-in).
- Structures of a thousand parts in the browser, that come apart and build themselves.
- The same editor on the web and offline, without an account, without a watermark, with an open license.
- Files checked before they are saved: open edges, size in millimetres, estimated weight.

## Benchmarks

We cannot measure the closed tools honestly without accounts on their servers, so no speed figure of theirs is given here. What follows compares Utraxis 3D with the usual three.js recipe, `SVGLoader` and `ExtrudeGeometry` with their default settings, the start of most "SVG to 3D" tools.

The computer: Ryzen 7 7700, RTX 4060 Ti, Windows 11, Chromium 159, 1920 × 1080. Times are the middle of nine tries. A second run differs by a tenth or so.

### Drawings

| Drawing raised | Time, three.js | Time, Utraxis 3D | Triangles, three.js | Triangles, Utraxis 3D | Memory, three.js | Memory, Utraxis 3D | Open edges, three.js | Open edges, Utraxis 3D |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| A word, 9 letters | 7.5 ms | 2.3 ms | 28,240 | 12,540 | 2,648 KB | 434 KB | 0 | 0 |
| A sentence, 55 letters | 44 ms | 9.6 ms | 197,842 | 57,584 | 18,548 KB | 2,039 KB | 18 | 0 |
| 300 shapes | 39 ms | 27 ms | 158,800 | 183,600 | 14,888 KB | 6,014 KB | 0 | 0 |
| A flat pixel picture, 64 × 64 | 102 ms | 28 ms | 135,480 | 65,416 | 12,701 KB | 3,253 KB | 0 | 0 |

Lower is better everywhere. "Open edges" are the places where a slicer sees a hole. The 300 shapes are small circles and rounded squares: there, our rounder bevels cost a few more triangles.

### Structures

| Structure | Parts | Triangles | First display | Joining for a file | Moving its largest group | Open edges |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| cathedral | 1,106 | 92,472 | 131 ms | 1,025 ms | 4.4 ms (173 parts) | 0 |
| locomotive | 1,051 | 136,576 | 81 ms | 1,589 ms | 5.4 ms (257 parts) | 0 |
| clock | 308 | 73,076 | 108 ms | 399 ms | 2.3 ms (12 parts) | 0 |
| city | 896 | 121,556 | 111 ms | 768 ms | 3.8 ms (105 parts) | 0 |
| launch-pad | 24 | 6,752 | 5.2 ms | 25 ms | 0.2 ms (10 parts) | 0 |
| moon-station | 36 | 16,444 | 6.5 ms | 46 ms | 0.4 ms (11 parts) | 0 |

A structure is shown as separate solids at once, and joined in the background when a file or a picture needs it.

### The editor

| Structure | Opening, longest pause | Moving a part | Undo | Turning the view |
| --- | ---: | ---: | ---: | ---: |
| cathedral | 500 ms | 197 · 15 ms | 183 · 70 ms | 200 · 5.1 ms |
| locomotive | 140 ms | 197 · 10 ms | 194 · 20 ms | 200 · 5.1 ms |
| clock | 170 ms | 198 · 20 ms | 194 · 20 ms | 200 · 5.1 ms |
| city | 160 ms | 198 · 10 ms | 192 · 20 ms | 200 · 5.2 ms |

Images per second, then the longest pause. The browser of the test draws 200 images per second at most.

Repeat it on your computer, then compare the tables:

```sh
npm --workspace=packages/desktop run build:web
CHROME=/path/to/chrome node tools/bench/bench.mjs
```

### What version 1.0.0 changed

Measured with the same scenes, on the same computer, before and after.

| | 0.7.0 | 1.0.0 |
| --- | ---: | ---: |
| Locomotive, longest freeze while it opens | 1,673 to 1,701 ms | 110 to 118 ms |
| Cathedral, longest freeze while it opens | 1,339 ms | 467 to 495 ms |
| Cathedral, moving a linked group | 25 images/s | 90 images/s |
| Cathedral, undo, longest freeze | 1,065 ms | 63 ms |
| Cathedral, sculpting | 29 images/s | 120 images/s |

What still takes time: the first display of the cathedral, and 0.4 s once when painting or a mosaic starts on it.

## Sources

1. [Tinkercad](https://www.tinkercad.com/): "a free, easy-to-use app for 3D design, electronics, and coding"
2. [Spline, pricing](https://spline.design/pricing)
3. [Womp, pricing](https://womp.com/pricing)
4. [Vectary, pricing](https://www.vectary.com/pricing)
5. [Blender, license](https://docs.blender.org/manual/en/latest/getting_started/about/license.html)
6. [Womp, documentation](https://womp.com/llms-full.txt)
7. [Tinkercad, export formats](https://www.tinkercad.com/help/3d-editor/export-filetypes)
8. [Blender, importing and exporting](https://docs.blender.org/manual/en/latest/files/import_export/index.html)
9. [Spline, frequent questions](https://docs.spline.design/basics/faq.md)
10. [Blender, 3MF extensions](https://extensions.blender.org/search/?q=3mf)
11. [Tinkercad, SVG files](https://www.tinkercad.com/blog/import-and-export-svg-files-tinkercad)
12. [Tinkercad, importing models](https://www.tinkercad.com/help-center/importing-3d-models)
13. [Spline, documentation](https://docs.spline.design/llms.txt)

What is said of Blender without a number is common knowledge about a program that you install.

The names belong to their owners. Found a mistake? Open an issue with the page that shows it.
