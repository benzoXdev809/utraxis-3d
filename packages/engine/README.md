# utraxis3d

Turns text, SVGs, images and model files into interactive 3D React components. This is the engine of [Utraxis 3D](https://github.com/benzoXdev809/utraxis-3d), by benzoXdev.

## Install

```bash
npm install https://github.com/benzoXdev809/utraxis-3d/releases/download/v1.0.0/utraxis3d-1.0.0.tgz three @react-three/fiber @react-three/drei
```

The package is attached to each [release](https://github.com/benzoXdev809/utraxis-3d/releases); it is not on npm. Your project needs React 19, as these libraries do.

## Quick Start

```tsx
import { Utraxis3D } from "utraxis3d";

// 3D text
<Utraxis3D text="Hello 🚀" animate="spin" />

// One red letter, one bigger
<Utraxis3D text="Hi" partStyles={{ 0: { color: "#ef233c" }, 1: { size: 1.5 } }} />

// SVG from your public folder
<Utraxis3D svg="/logo.svg" material="gold" animate="float" />

// Inline SVG markup
<Utraxis3D svg='<svg viewBox="0 0 24 24"><path d="M12 2L2 7l10 5 10-5z"/></svg>' />

// A picture: silhouette, cut-out photo, color layers or relief
<Utraxis3D image="/logo.png" imageMode="photo" />

// A 3D model
<Utraxis3D model="/robot.glb" svgColors animate="spin" />

// Built from balls that move out of the way of the pointer
<Utraxis3D text="3D" mosaic={{ piece: "sphere", count: 48 }} />

// Remote URL
<Utraxis3D svg="https://cdn.example.com/icon.svg" material="metal" />
```

**Next.js** — wrap with `next/dynamic` for SSR safety:

```tsx
const Utraxis3D = dynamic(
  () => import("utraxis3d").then((m) => ({ default: m.Utraxis3D })),
  { ssr: false }
);
```

## Props

### Content

Provide one of `text`, `svg`, `image`, `model` or [`solids`](#solids). If several are given, the order is `model`, `image`, `solids`, `svg`, `text`.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| `text` | `string` | — | Text to render in 3D. Emojis, symbols and every language work |
| `font` | `string` | `"DM Sans"` | Google Font name (see [available fonts](#available-fonts)) or a `.ttf` / `.otf` / `.woff` URL |
| `textAlign` | `string` | `"center"` | `left` · `center` · `right`, for multi-line text (`"\n"`) |
| `letterSpacing` | `number` | `0` | Extra space between letters (em) |
| `lineHeight` | `number` | `1.1` | Line height (em) |
| `svg` | `string` | — | SVG markup or URL (`/logo.svg`, `https://...`, `./path.svg`) |
| `image` | `string` | — | URL of a PNG, JPEG, WebP, GIF, AVIF or BMP picture |
| `imageMode` | `string` | `"shape"` | `shape` (one silhouette) · `photo` (silhouette that keeps the picture) · `colors` (one layer per color) · `relief` (bright areas rise) |
| `imageThreshold` | `number` | auto | Shape and photo modes: how different from the background a pixel must be, 0–1 |
| `imageInvert` | `boolean` | `false` | Extrude the background, or raise dark areas |
| `imageColors` | `number` | `6` | Colors mode: maximum number of colors, 2–16 |
| `imageBackground` | `boolean` | `false` | Colors mode: keep the background |
| `model` | `string` | — | URL of a GLB, GLTF, STL, OBJ, PLY, 3MF, FBX, DAE, 3DS, USDZ, AMF, WRL, VOX, STEP, IGES or BREP file, or a ZIP with a model and its textures |
| `modelRotation` | `[number, number, number]` | `[0, 0, 0]` | Turn a model that lies on its side (radians) |

### Shape

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| `depth` | `number` | `1` | Extrusion depth (0.5 = flat, 10 = very deep) |
| `smoothness` | `number` | `0.2` | Curve and bevel quality, 0–1 |
| `bevel` | `number` | auto | Bevel size, 0–1 (0 = sharp edges) |
| `color` | `string` | `"#ffffff"` | Base color (hex) |
| `svgColors` | `boolean` | `false` | Use the colors of the SVG, image or model instead of `color`. `true` for `text`, so that emojis keep their colors |
| `partStyles` | `Record<number, PartStyle>` | — | `color`, `size`, `depth`, `hidden`, `x`, `y` (moved, relative to the largest side), `turn` (degrees), `stretchX` and `stretchY` of single letters, shapes or model parts, by id |

### Solids

`solids` joins boxes, cylinders, spheres, cones, pyramids, prisms, rings, wedges, gears, arches, domes, screws and drawings into one watertight object, up to 1,500 of them. A solid marked `hole` digs into the others, and `wall` hollows one. Lengths are in millimetres, with Z up.

```tsx
// An open cup
<Utraxis3D solids={[{ id: 0, kind: "cylinder", at: [0, 0, 47.5], size: [80, 80, 95], wall: 3, open: "top" }]} />

// A box with a hole through it
<Utraxis3D
  solids={[
    { id: 0, kind: "box", at: [0, 0, 10], size: [40, 40, 20] },
    { id: 1, kind: "cylinder", at: [0, 0, 10], size: [12, 12, 30], hole: true },
  ]}
/>
```

`sides` counts the sides of a prism or a pyramid, the teeth of a gear and the turns of a screw. Gears mesh when `size[0] / (sides + 2)`, their module, is the same.

| Prop | Default | Description |
|---|---|---|
| `explode` | `0` | Exploded view, 0–2: how far the solids move away from each other |
| `animate="assemble"` | — | The solids land one after the other, from the ground up, in a loop of 12 seconds |

Both are for the eyes only: the geometry of an export is whole and in place.

For an editor, `gizmo` (`"move"` · `"turn"` · `"scale"`) puts handles on the `selectedPart`, and `onSolidChange` or `onPartChange` receive what they do. `showAxes` draws the floor with its X, Y and Z axes, and `onSolidsBuilt` tells the size of the result.

### Modeling

`shape` bends any artwork, text or model, and `copies` repeats it.

```tsx
<Utraxis3D text="UTRAXIS 3D" shape={{ circle: 360 }} />
<Utraxis3D svg="/logo.svg" copies={{ layout: "ring", count: 8 }} />
```

| Field of `shape` | Range | Effect |
|---|---|---|
| `circle` | -360–360 | Bend into an arc or a full circle |
| `wrap` | -360–360 | Wrap around a cylinder |
| `wave`, `waves` | -1.5–1.5, 0.5–8 | Height and number of half waves |
| `twist` | -720–720 | Twist in degrees |
| `stretchX`, `stretchY`, `stretchZ` | 0.25–4 | Stretch in one direction |
| `lean`, `swirl`, `spin`, `pinch` | see [llms.txt](llms.txt) | Lean, swirl, turn the top, squeeze the middle |
| `taper` | -0.9–0.9 | Narrow one end |
| `bulge` | -2–2 | Dome or bowl |
| `keepParts` | boolean | Move letters without bending them (default for text) |

`copies` takes `layout` (`ring` · `carousel` · `grid` · `mirror`), `count` (2–36) and `spacing` (0–2).

### Mosaic

`mosaic` rebuilds the shape from small pieces. Use `true` for the defaults, or set any of these:

| Field | Default | Description |
|-------|---------|-------------|
| `piece` | `"cube"` | `cube` · `sphere` · `brick` · `pin` · `crystal` |
| `count` | `32` | Pieces along the largest side of one copy, 6–160 (30 000 pieces at most) |
| `gap` | `0.12` | Space between pieces, 0 (touching) to 0.8 |
| `reaction` | `"repel"` | What the pointer does: `none` · `repel` · `attract` · `swirl` · `lift` · `grow` |
| `radius` | `0.18` | Reach of the pointer, relative to the largest side |
| `strength` | `0.5` | How far pieces go, 0–1 |
| `elasticity` | `0.5` | 0 eases back softly, 1 bounces |
| `motion` | `"none"` | Idle movement: `none` · `wave` · `breathe` · `jitter` |
| `burstOnClick` | `false` | A click scatters the pieces |
| `assemble` | `false` | The pieces fly into place when they appear |
| `where` | `"all"` | `pointer` keeps the shape whole, with its details, and sheds pieces around the pointer only |

Changing `burstKey` (a number) scatters them from your code.

### Paint

`paint` is a list of steps replayed on the shape: brush strokes, bucket fills, eraser strokes and invisible separations that the bucket does not cross. An editor produces them with `paintTool` and `onPaint`; the [Utraxis 3D editor](https://github.com/benzoXdev809/utraxis-3d/tree/main/packages/web) does it for you and puts them in its embed code.

```tsx
const [paint, setPaint] = useState<PaintOp[]>([]);

<Utraxis3D
  svg="/logo.svg"
  paint={paint}
  paintTool={{ tool: "fill", color: "#3b82f6", size: 0.03, tolerance: 0.12, face: true }}
  onPaint={(op) => setPaint((steps) => [...steps, op])}
/>
```

`paintTool.mirror` paints both sides at once. `showDividers` draws the separations or hides them, and `onPartMove(id, x, y)` lets the selected part be dragged.

### Material

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| `material` | `MaterialPreset` | `"default"` | Material preset (see below) |
| `metalness` | `number` | — | Override preset metalness (0–1) |
| `roughness` | `number` | — | Override preset roughness (0–1) |
| `opacity` | `number` | — | Override preset opacity (0–1) |
| `wireframe` | `boolean` | `false` | Wireframe rendering mode |

**Material presets:**

| Preset | Metalness | Roughness | Notes |
|--------|-----------|-----------|-------|
| `default` | 0.15 | 0.35 | Balanced starting point |
| `plastic` | 0.0 | 0.3 | Smooth, non-reflective |
| `metal` | 0.9 | 0.2 | Brushed metal |
| `glass` | 0.1 | 0.05 | Transparent with refraction |
| `rubber` | 0.0 | 0.9 | Matte, soft |
| `chrome` | 1.0 | 0.05 | Mirror-like reflections |
| `gold` | 1.0 | 0.25 | Gold tint applied automatically |
| `clay` | 0.0 | 1.0 | Fully matte |
| `emissive` | 0.0 | 0.5 | Self-illuminated glow |
| `holographic` | 0.8 | 0.1 | Transparent with clearcoat |
| `pearl` | 0.1 | 0.2 | Iridescent with clearcoat |
| `velvet` | 0.0 | 0.95 | Soft fabric sheen |

### Texture

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| `texture` | `string` | — | Image URL to map onto the 3D surface |
| `textureRepeat` | `number \| [number, number]` | `1` | How many times the texture tiles, or `[x, y]` |
| `textureRotation` | `number` | `0` | Texture rotation in radians |
| `textureOffset` | `[number, number]` | `[0, 0]` | UV offset `[x, y]` |

When a texture is set, the base color is overridden to white so the texture renders at full fidelity.

### Lighting

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| `lightPosition` | `[number, number, number]` | `[5, 8, 5]` | Key light position `[x, y, z]` |
| `lightIntensity` | `number` | `1.2` | Key light brightness |
| `ambientIntensity` | `number` | `0.3` | Ambient fill light |
| `shadow` | `boolean` | `true` | Show contact shadows |
| `studio` | `boolean` | `false` | Shadows of the shape on itself and on the floor. The image is refined once nothing moves |
| `toneMapping` | `string` | `"filmic"` | `filmic` (soft, cinematic) · `neutral` (close to the exact colors you picked) |

### Camera

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| `rotationX` | `number` | `0` | Initial X rotation (radians) |
| `rotationY` | `number` | `0` | Initial Y rotation (radians) |
| `zoom` | `number` | `8` | Camera distance |
| `fov` | `number` | `50` | Field of view (degrees) |

The camera automatically adjusts on narrow/portrait viewports — it zooms out proportionally so the 3D object always fits within the visible area.

### Interaction

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| `interactive` | `boolean` | `true` | Master toggle — `false` disables drag, zoom, and orbit |
| `cursorOrbit` | `boolean` | `true` | Object subtly follows the cursor |
| `orbitStrength` | `number` | `0.15` | How strongly the object follows the cursor (radians) |
| `draggable` | `boolean` | `true` | Allow drag to rotate |
| `scrollZoom` | `boolean` | `false` | Allow scroll to zoom (off by default so embeds don't hijack page scroll) |
| `resetOnIdle` | `boolean` | `false` | Return to default position after inactivity |
| `resetDelay` | `number` | `2` | Seconds before reset triggers |

### Animation

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| `animate` | `AnimationType` | `"none"` | Loop animation type (see below) |
| `animateSpeed` | `number` | `1` | Speed multiplier |
| `animateReverse` | `boolean` | `false` | Reverse direction |
| `paused` | `boolean` | `false` | Freeze the animation in its current pose |

**Animation types:** `none` · `spin` · `float` · `pulse` · `wobble` · `spinFloat` · `swing` · `bounce` · `flip` · `heartbeat` · `tumble` · `orbit` · `assemble` ([solids](#solids) build themselves, other shapes only turn) · `rise` (starts as a flat picture, then gains its thickness)

### Intro

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| `intro` | `string` | `"zoom"` | Intro animation: `zoom` · `fade` · `none` |
| `introDuration` | `number` | `2.5` | Duration in seconds |
| `introFrom` | `object` | `{ zoom: 18, opacity: 0 }` | Starting state |
| `introTo` | `object` | `{ zoom: 8, opacity: 1 }` | Ending state |

### Layout

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| `width` | `string \| number` | `"100%"` | Container width |
| `height` | `string \| number` | `"100%"` | Container height |
| `background` | `string` | `"transparent"` | Canvas background color |
| `className` | `string` | — | CSS class on the wrapper div |

### Events

| Prop | Type | Description |
|------|------|-------------|
| `onReady` | `() => void` | Fires when WebGL context is ready and first frame is rendered |
| `onSlowDevice` | `(slow: boolean) => void` | The device can hardly animate, for instance without a graphics card. The scene draws less by itself: drop costly effects around it, such as `backdrop-filter`. Called with `false` if it turns out to be quick |
| `onAnimationComplete` | `() => void` | Fires when the intro animation finishes |
| `onLoadingChange` | `(loading: boolean, progress: number) => void` | Fires during geometry processing with loading state and progress (0-100). Use this to show custom loading UI. |
| `onPartsChange` | `(parts: PartInfo[]) => void` | The parts of the shape (`id`, `color`, `label`), each time it is rebuilt |
| `onPartClick` | `(id: number \| null) => void` | A part was clicked, or `null` for the background. Pass `selectedPart` to draw a frame around one |
| `onError` | `(error: Error) => void` | Fires when an SVG, font or texture fails, or WebGL is unavailable |

### Performance

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| `frameloop` | `string` | `"demand"` | `demand` renders only while something moves · `always` · `never`. Defaults to `always` when `children` are given |
| `dpr` | `number \| [number, number]` | `[1, 2]` | Pixel ratio, or `[min, max]`. Lowered automatically on slow devices |
| `fallback` | `ReactNode` | — | Shown when WebGL is unavailable or the scene crashes |

The scene stops rendering while scrolled out of view, so `onReady` and the intro wait until it is visible.

Geometry processing is asynchronous — complex SVGs are processed in batches to keep the browser responsive. The `onLoadingChange` callback lets you track progress and show a loading indicator:

```tsx
<Utraxis3D
  svg={complexSvg}
  onLoadingChange={(loading, progress) => {
    if (loading) console.log(`Processing: ${progress}%`);
    else console.log("Done");
  }}
/>
```

## Available Fonts

DM Sans · Bebas Neue · Playfair Display · Righteous · Black Ops One · Permanent Marker · Rubik Mono One · Pacifico · Oswald · Archivo Black · Anton · Audiowide · Bungee · Cinzel · Fredoka · Lobster · Orbitron · Poppins · Press Start 2P · JetBrains Mono

## Hosting the extra files

The decoder for compressed GLB files, the emojis and the CAD reader are downloaded from public CDNs when a scene needs them. To serve them yourself:

```ts
import { assetPaths } from "utraxis3d";

assetPaths.draco = "/draco/"; // three/examples/jsm/libs/draco/gltf
assetPaths.emoji = "/emoji/"; // @discordapp/twemoji/dist/svg
assetPaths.occt = "/occt/"; // occt-import-js/dist
assetPaths.manifold = "/manifold/"; // folder of manifold.wasm, only if your bundler does not serve it
```

Emojis are from [Twemoji](https://github.com/discord/twemoji) (CC BY 4.0, credit required). STEP, IGES and BREP files are read by [Open CASCADE](https://github.com/kovacsv/occt-import-js) (LGPL 2.1). Solids are joined by [Manifold](https://github.com/elalish/manifold) (Apache 2.0).

## License

MIT — benzoXdev. It contains work under other licenses: see [LICENSE](LICENSE) and the notices of the app.
