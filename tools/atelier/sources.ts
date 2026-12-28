/**
 * =============================================================================
 * Workshop Plates: flat things to raise
 * =============================================================================
 *
 * What people bring to the editor, drawn here so that nothing on the project
 * page belongs to someone else: a picture, a relief, a pencil sketch, pixels, a
 * logo, a few words, shapes. Each one says how the editor raises it.
 */

import { loadFont, textToSvg, type Utraxis3DProps } from "../../packages/engine/src/index";

export interface Source {
  id: string;
  /** What it is, and what it becomes */
  from: string;
  to: string;
  /** The flat thing, cut to what can be seen of it */
  flat: HTMLCanvasElement;
  props: Partial<Utraxis3DProps>;
  angle: [number, number];
  glow: [string, string];
}

/** Repeatable chance: the pictures are the same on every computer */
function chance(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvas(width: number, height: number) {
  const element = document.createElement("canvas");
  element.width = width;
  element.height = height;
  return { element, draw: element.getContext("2d")! };
}

/** An SVG as an image, without the empty space around the drawing */
async function rasterize(svg: string, width = 1000, color?: string): Promise<HTMLCanvasElement> {
  const root = new DOMParser().parseFromString(svg, "image/svg+xml").documentElement;
  const box = root.getAttribute("viewBox")!.trim().split(/[\s,]+/).map(Number);
  const height = Math.round((width * box[3]) / box[2]);
  root.setAttribute("width", String(width));
  root.setAttribute("height", String(height));
  if (color) for (const element of [root, ...root.querySelectorAll("[fill]")]) element.setAttribute("fill", color);
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(root))}`;
  await image.decode();
  const { element, draw } = canvas(width, height);
  draw.drawImage(image, 0, 0, width, height);
  return crop(element);
}

function crop(source: HTMLCanvasElement): HTMLCanvasElement {
  const { width, height } = source;
  const { data } = source.getContext("2d")!.getImageData(0, 0, width, height);
  let [x0, y0, x1, y1] = [width, height, -1, -1];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] < 128) continue;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x);
      y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
  }
  const { element, draw } = canvas(x1 - x0 + 1, y1 - y0 + 1);
  draw.drawImage(source, -x0, -y0);
  return element;
}

// ---------------------------------------------------------------------------
// The things
// ---------------------------------------------------------------------------

/** A poster of mountains at dusk: flat areas of color, as in most pictures of the web */
function poster(): HTMLCanvasElement {
  const { element, draw } = canvas(960, 640);
  const area = (color: string, points: [number, number][]) => {
    draw.fillStyle = color;
    draw.beginPath();
    for (const [x, y] of points) draw.lineTo(x, y);
    draw.closePath();
    draw.fill();
  };
  draw.fillStyle = "#ffb35c";
  draw.fillRect(0, 0, 960, 640);
  draw.fillStyle = "#fff0c2";
  draw.beginPath();
  draw.arc(660, 210, 92, 0, Math.PI * 2);
  draw.fill();
  area("#f0705a", [[0, 330], [120, 230], [230, 310], [380, 150], [520, 320], [640, 240], [800, 340], [960, 250], [960, 640], [0, 640]]);
  area("#8a3f86", [[0, 430], [150, 330], [300, 440], [470, 310], [640, 450], [800, 360], [960, 440], [960, 640], [0, 640]]);
  area("#3d2a78", [[0, 520], [220, 440], [430, 530], [620, 470], [960, 545], [960, 640], [0, 640]]);
  const tree = (x: number, y: number, size: number) => {
    for (let i = 0; i < 3; i++) area("#1a1440", [[x, y - size * (1.5 - i * 0.36)], [x - size * (0.26 + i * 0.12), y - size * (0.86 - i * 0.36)], [x + size * (0.26 + i * 0.12), y - size * (0.86 - i * 0.36)]]);
    area("#1a1440", [[x - size * 0.07, y - size * 0.2], [x + size * 0.07, y - size * 0.2], [x + size * 0.07, y + 40], [x - size * 0.07, y + 40]]);
  };
  area("#1a1440", [[0, 600], [300, 575], [620, 605], [960, 580], [960, 640], [0, 640]]);
  for (const [x, y, size] of [[90, 600, 120], [180, 600, 84], [790, 600, 132], [880, 600, 92], [700, 605, 70]] as const) tree(x, y, size);
  return element;
}

/** A moon, lit from the left: a picture in shades, for a relief */
function moon(): HTMLCanvasElement {
  const size = 720;
  const { element, draw } = canvas(size, size);
  const random = chance(11);
  const heights = new Float32Array(size * size);
  const middle = size / 2;
  const radius = size * 0.43;
  for (let i = 0; i < 90; i++) {
    const r = 7 + 74 * random() ** 4;
    const angle = random() * Math.PI * 2;
    const far = Math.sqrt(random()) * (radius - r * 0.6);
    const [cx, cy] = [middle + Math.cos(angle) * far, middle + Math.sin(angle) * far];
    for (let y = Math.max(0, Math.floor(cy - r * 1.5)); y < Math.min(size, cy + r * 1.5); y++) {
      for (let x = Math.max(0, Math.floor(cx - r * 1.5)); x < Math.min(size, cx + r * 1.5); x++) {
        const d = Math.hypot(x - cx, y - cy) / r;
        // A floor, a rim, and the slope outside of it
        const h = d < 0.7 ? -0.5 : d < 1 ? -0.5 + ((d - 0.7) / 0.3) * 0.95 : 0.45 * Math.max(0, 1 - (d - 1) / 0.45);
        heights[y * size + x] += h * Math.min(1, r / 34) * (d < 1.45 ? 1 : 0);
      }
    }
  }
  const image = draw.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x - middle, y - middle) / radius;
      const at = (y * size + x) * 4;
      const edge = Math.min(1, Math.max(0, (1 - d) * radius));
      const ball = 0.42 + 0.34 * Math.sqrt(Math.max(0, 1 - d * d));
      const value = (ball + heights[y * size + x] * 0.24) * edge;
      image.data.set([16 + value * 236, 14 + value * 230, 38 + value * 206, 255], at);
    }
  }
  draw.putImageData(image, 0, 0);
  return element;
}

const svg = (box: string, content: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}">${content}</svg>`;

/** A few pencil lines: a rocket on its way */
const ROCKET = svg("0 0 600 640", [
  ["#ffffff", "M300 40C214 118 190 226 202 376L398 376C410 226 386 118 300 40Z"],
  ["#ff6f61", "M202 292C142 330 122 392 130 456L206 408"],
  ["#ff6f61", "M398 292C458 330 478 392 470 456L394 408"],
  ["#5cc8ff", "M300 168a42 42 0 1 1 -0.1 0Z"],
  ["#ffc23d", "M246 420C238 486 266 520 300 600C334 520 362 486 354 420"],
  ["#ffc23d", "M286 430C284 462 292 484 300 508C308 484 316 462 314 430"],
].map(([color, d]) => `<path d="${d}" fill="none" stroke="${color}" stroke-width="19" stroke-linecap="round" stroke-linejoin="round" data-edge="rod"/>`).join(""));

/** A cactus of 16 by 16 pixels */
const CACTUS = [
  "......pp........", ".....gggg.......", ".....glgg.......", ".....glgg..gg...", ".gg..glgg..gg...", ".gg..glgg..gg...",
  ".gg..glgg.ggg...", ".ggggglgggggg...", "..ggggggggg.....", ".....glgg.......", ".....glgg.......", "...rrrrrrrr.....",
  "...rrrrrrrr.....", "....oooooo......", "....oooooo......", "....oooooo......",
];
const INKS: Record<string, string> = { g: "#35c46f", l: "#9ff0b4", p: "#ff7ac3", r: "#ff8a4c", o: "#d9622f" };
/** The outlines of the pixels of one color: a side between two of them is not drawn */
function outlinesOf(ink: string): string {
  const is = (x: number, y: number) => CACTUS[y]?.[x] === ink;
  const next = new Map<string, [number, number]>();
  for (let y = 0; y < 16; y++) {
    for (let x = 0; x < 16; x++) {
      if (!is(x, y)) continue;
      if (!is(x, y - 1)) next.set(`${x},${y}`, [x + 1, y]);
      if (!is(x + 1, y)) next.set(`${x + 1},${y}`, [x + 1, y + 1]);
      if (!is(x, y + 1)) next.set(`${x + 1},${y + 1}`, [x, y + 1]);
      if (!is(x - 1, y)) next.set(`${x},${y + 1}`, [x, y]);
    }
  }
  let path = "";
  while (next.size > 0) {
    let [key, to] = next.entries().next().value!;
    path += `M${key}`;
    for (;;) {
      next.delete(key);
      key = to.join();
      const after = next.get(key);
      if (!after) break;
      path += `L${key}`;
      to = after;
    }
    path += "Z";
  }
  return path;
}
const PIXELS = svg("0 0 16 16", Object.entries(INKS).map(([ink, color]) => `<path d="${outlinesOf(ink)}" fill="${color}" fill-rule="evenodd" data-edge="sharp"/>`).join(""));

/** Shapes, as any drawing program has them */
const SHAPES = svg("0 0 760 260", [
  `<path d="M20 230L130 30L240 230Z" fill="none" stroke="#ff5a6e" stroke-width="32" stroke-linejoin="round" data-edge="round"/>`,
  `<circle cx="380" cy="136" r="94" fill="none" stroke="#ffc23d" stroke-width="32" data-edge="round"/>`,
  `<rect x="540" y="46" width="184" height="184" rx="26" fill="none" stroke="#4fb6ff" stroke-width="32" data-edge="round"/>`,
].join(""));

const urlOf = (image: HTMLCanvasElement) => image.toDataURL("image/png");

export async function sources(): Promise<Source[]> {
  const picture = poster();
  const relief = moon();
  const words = textToSvg("Hello 3D", await loadFont("Bungee"));
  const logo = new Image();
  logo.src = "/logo.png";
  await logo.decode();
  const mark = canvas(logo.naturalWidth, logo.naturalHeight);
  mark.draw.drawImage(logo, 0, 0);
  return [
    {
      id: "picture", from: "Picture", to: "One layer per color", flat: picture, angle: [0.42, -0.62], glow: ["#ff9a5c", "#5b2a78"],
      props: { image: urlOf(picture), imageMode: "colors", imageColors: 7, imageBackground: true, depth: 0.7, material: "clay" },
    },
    {
      id: "sketch", from: "Pencil sketch", to: "Round rods", flat: await rasterize(ROCKET), angle: [0.12, -0.7], glow: ["#4b7bff", "#1c2a6b"],
      props: { svg: ROCKET, svgColors: true, depth: 1, smoothness: 0.8, material: "plastic" },
    },
    {
      id: "pixels", from: "Pixels", to: "Blocks", flat: await rasterize(PIXELS), angle: [0.34, -0.66], glow: ["#33b38a", "#14445e"],
      props: { svg: PIXELS, svgColors: true, depth: 1.6, bevel: 0, material: "plastic" },
    },
    {
      id: "logo", from: "Logo, PNG", to: "Cut out, picture kept", flat: crop(mark.element), angle: [0.22, -0.6], glow: ["#8b7bff", "#2a1f78"],
      props: { image: urlOf(mark.element), imageMode: "photo", depth: 1.3, smoothness: 0.5, material: "plastic", color: "#ffffff" },
    },
    {
      id: "words", from: "Words", to: "Solid letters", flat: await rasterize(words, 1400, "#ff5a6e"), angle: [0.3, -0.5], glow: ["#ff6f8a", "#4a2370"],
      props: { text: "Hello 3D", font: "Bungee", depth: 2.2, smoothness: 0.5, material: "plastic", color: "#ff5a6e" },
    },
    {
      id: "relief", from: "Shades", to: "Relief", flat: relief, angle: [0.62, -0.5], glow: ["#a99bff", "#2c2466"],
      props: { image: urlOf(relief), imageMode: "relief", svgColors: true, depth: 1.6, material: "clay" },
    },
    {
      id: "shapes", from: "Shapes", to: "Rounded solids", flat: await rasterize(SHAPES), angle: [0.36, -0.5], glow: ["#4fb6ff", "#2a2a78"],
      props: { svg: SHAPES, svgColors: true, depth: 1.4, smoothness: 0.9, material: "plastic" },
    },
  ];
}
