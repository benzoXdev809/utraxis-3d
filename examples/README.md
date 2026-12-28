# The models

Six projects to open, take apart and remake your way. Drop a `.utraxis3d.json` file on the editor, or open **Shapes and Holes → Try a demo**, even offline in the app.

| | Parts | Triangles | Size | Files |
| --- | ---: | ---: | --- | --- |
| [01 · Cathedral](#01--the-cathedral) | 1,106 | 91,278 | 124 × 178 × 159 mm | [Project](cathedral.utraxis3d.json) · [3MF](cathedral.3mf) |
| [02 · Locomotive](#02--the-locomotive) | 1,051 | 136,438 | 206 × 78 × 106 mm | [Project](locomotive.utraxis3d.json) · [3MF](locomotive.3mf) |
| [03 · Clock](#03--the-clock) | 308 | 73,078 | 148 × 66 × 187 mm | [Project](clock.utraxis3d.json) · [3MF](clock.3mf) |
| [04 · City](#04--the-city) | 896 | 121,222 | 194 × 194 × 215 mm | [Project](city.utraxis3d.json) · [3MF](city.3mf) |
| [05 · Launch pad](#05--the-launch-pad) | 24 | 6,744 | 168 × 128 × 119 mm | [Project](launch-pad.utraxis3d.json) · [3MF](launch-pad.3mf) |
| [06 · Moon station](#06--the-moon-station) | 36 | 16,444 | 182 × 125 × 76 mm | [Project](moon-station.utraxis3d.json) · [GLB](moon-station.glb) |

Triangles are counted in the files. The "Open" links below need an editor started with `npm run dev`.

## 01 · The cathedral

![Plate 01](../.github/assets/plates/01-cathedral.webp)

[Open](http://localhost:3000/?demo=cathedral). Choose **Animation and effects → Builds itself**: the stones come in the order of a real building site, from bottom to top. To record it, switch to **Video**.

## 02 · The locomotive

![Plate 02](../.github/assets/plates/02-locomotive.webp)

[Open](http://localhost:3000/?demo=locomotive). Push **Exploded view** to 75% to find [plate 07](../.github/assets/plates/07-exploded.webp) again. Then download it as 3MF: there, the locomotive is assembled.

## 03 · The clock

![Plate 03](../.github/assets/plates/03-clock.webp)

[Open](http://localhost:3000/?demo=clock). Neighboring wheels have the same module, so their teeth fall between each other. The mechanism does not turn: it is a model, not a simulation.

## 04 · The city

![Plate 04](../.github/assets/plates/04-city.webp)

[Open](http://localhost:3000/?demo=city). A flying island with a canal, a train, greenhouses and ships. A good place to try **Repeat**: choose a part, then copies on a line or around a circle.

## 05 · The launch pad

![Plate 05](../.github/assets/plates/05-launch-pad.webp)

[Open](http://localhost:3000/?demo=launch-pad). In **Shapes and Holes**, choose **Core stage** and take its **Position Z** from 59 to 82 mm. The engine, the nose, the boosters and the fins follow, the tower stays. `Ctrl+Z` puts the rocket back on its base.

## 06 · The moon station

![Plate 06](../.github/assets/plates/06-moon-station.webp)

[Open](http://localhost:3000/?demo=moon-station). Choose **Solar wing frame** and move it 10 mm along X: the boom and the cells of the same wing come along. Unlink a cell to move it alone.

## What the files keep

| | Sizes | Colors | Material | Animation | Separate parts |
| --- | --- | --- | --- | --- | --- |
| Project `.utraxis3d.json` | yes | yes | yes | yes | yes |
| 3MF | in mm | yes | no | no | no, one object |
| GLB | in metres, real size | yes, by vertex | metalness and roughness | no | no, one object |
| STL | in mm | no | no | no | no |

The moon station measures 0.182 × 0.076 × 0.125 m as a GLB. It arrives standing up in other programs.

[Home](../README.md) · [Assembly guide](../docs/ASSEMBLY.md)
