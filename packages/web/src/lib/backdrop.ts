/**
 * =============================================================================
 * Backdrop
 * =============================================================================
 *
 * What stands behind the shape besides a plain color: a gradient, a pattern or
 * a picture. The same settings are drawn on a canvas for the scene and the
 * exports, and written as CSS for the embed code.
 */

export type BackdropKind = "color" | "gradient" | "pattern" | "image";
export type BackdropPattern = "grid" | "dots" | "stripes" | "checker" | "stars" | "waves";

export interface BackdropSettings {
  kind: BackdropKind;
  /** Second color of gradients and patterns. The first is the background color */
  color2: string;
  /** Direction of a linear gradient, as in CSS */
  angle: number;
  radial: boolean;
  pattern: BackdropPattern;
  /** Side of a pattern tile, relative to the height of the view */
  size: number;
  /** The picture, as a data URL */
  image: string;
  /** Relative to the height of the view */
  blur: number;
  /** How much black covers the picture */
  dim: number;
}

export const BACKDROP_KINDS: BackdropKind[] = ["color", "gradient", "pattern", "image"];
export const BACKDROP_PATTERNS: BackdropPattern[] = ["grid", "dots", "stripes", "checker", "stars", "waves"];

export const defaultBackdrop: BackdropSettings = {
  kind: "color",
  color2: "#1b1464",
  angle: 160,
  radial: false,
  pattern: "grid",
  size: 0.08,
  image: "",
  blur: 0,
  dim: 0,
};

/** Gradients to start from: first color, second color */
export const GRADIENTS: { name: string; settings: { bgColor: string; color2: string; angle: number; radial: boolean } }[] = [
  { name: "Violet night", settings: { bgColor: "#6961ff", color2: "#14103d", angle: 0, radial: true } },
  { name: "Sunset", settings: { bgColor: "#ff9a56", color2: "#7b2ff7", angle: 180, radial: false } },
  { name: "Ocean", settings: { bgColor: "#36d1dc", color2: "#0b2a6f", angle: 180, radial: false } },
  { name: "Aurora", settings: { bgColor: "#2bd9a8", color2: "#101a3a", angle: 30, radial: false } },
  { name: "Studio", settings: { bgColor: "#f4f4f6", color2: "#b9bbc4", angle: 0, radial: true } },
  { name: "Black", settings: { bgColor: "#33333a", color2: "#000000", angle: 0, radial: true } },
];

const HEX = /^#[0-9a-f]{6}$/i;
const within = (value: unknown, min: number, max: number, fallback: number) =>
  typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;

/** Settings read from a file, inside their limits. */
export function fillBackdrop(value?: Partial<BackdropSettings> | null): BackdropSettings {
  const raw = { ...defaultBackdrop, ...value };
  return {
    kind: BACKDROP_KINDS.includes(raw.kind) ? raw.kind : "color",
    color2: HEX.test(raw.color2) ? raw.color2 : defaultBackdrop.color2,
    angle: within(raw.angle, 0, 360, defaultBackdrop.angle),
    radial: raw.radial === true,
    pattern: BACKDROP_PATTERNS.includes(raw.pattern) ? raw.pattern : defaultBackdrop.pattern,
    size: within(raw.size, 0.02, 0.3, defaultBackdrop.size),
    // Only pictures stored inside the project: never fetch an address found in one
    image: typeof raw.image === "string" && raw.image.startsWith("data:image/") ? raw.image : "",
    blur: within(raw.blur, 0, 0.05, 0),
    dim: within(raw.dim, 0, 0.9, 0),
  };
}

/** A picture without one is shown as the plain color. */
export const backdropKind = ({ kind, image }: BackdropSettings): BackdropKind => (kind === "image" && !image ? "color" : kind);

// ---------------------------------------------------------------------------
// Patterns
// ---------------------------------------------------------------------------

const star = (cx: number, cy: number, radius: number) =>
  Array.from({ length: 10 }, (_, i) => {
    const angle = (Math.PI * i) / 5;
    const r = i % 2 ? radius * 0.45 : radius;
    return `${(cx + r * Math.sin(angle)).toFixed(1)},${(cy - r * Math.cos(angle)).toFixed(1)}`;
  }).join(" ");

/** One tile of a pattern, drawn over the first color, as SVG markup. */
export function patternTile(pattern: BackdropPattern, color: string, color2: string): string {
  const shape: Record<BackdropPattern, string> = {
    grid: `<path d="M0 0H100M0 0V100" stroke="${color2}" stroke-width="5"/>`,
    dots: `<circle cx="50" cy="50" r="14" fill="${color2}"/>`,
    stripes: `<path d="M-25 25 25-25M0 100 100 0M75 125 125 75" stroke="${color2}" stroke-width="35"/>`,
    checker: `<path d="M0 0H50V50H0ZM50 50H100V100H50Z" fill="${color2}"/>`,
    stars: `<polygon points="${star(25, 25, 14)}" fill="${color2}"/><polygon points="${star(75, 75, 9)}" fill="${color2}"/>`,
    waves: `<path d="M0 50Q25 20 50 50T100 50" fill="none" stroke="${color2}" stroke-width="8"/>`,
  };
  return `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 100 100">`
    + `<rect width="100" height="100" fill="${color}"/>${shape[pattern]}</svg>`;
}

export const svgDataUrl = (svg: string) => `data:image/svg+xml,${encodeURIComponent(svg)}`;

/** The address of the picture a backdrop needs before it can be drawn, or null. */
export function backdropSource(color: string, backdrop: BackdropSettings): string | null {
  const kind = backdropKind(backdrop);
  if (kind === "pattern") return svgDataUrl(patternTile(backdrop.pattern, color, backdrop.color2));
  return kind === "image" ? backdrop.image : null;
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

export function drawBackdrop(
  context: CanvasRenderingContext2D, width: number, height: number,
  color: string, backdrop: BackdropSettings, picture: HTMLImageElement | null
) {
  const kind = backdropKind(backdrop);
  context.filter = "none";
  context.fillStyle = color;
  context.fillRect(0, 0, width, height);

  if (kind === "gradient") {
    let gradient: CanvasGradient;
    if (backdrop.radial) {
      gradient = context.createRadialGradient(width / 2, height / 2, 0, width / 2, height / 2, Math.hypot(width, height) / 2);
    } else {
      // The same line as CSS uses for this angle
      const angle = (backdrop.angle * Math.PI) / 180;
      const x = Math.sin(angle);
      const y = -Math.cos(angle);
      const half = (Math.abs(width * x) + Math.abs(height * y)) / 2;
      gradient = context.createLinearGradient(
        width / 2 - x * half, height / 2 - y * half, width / 2 + x * half, height / 2 + y * half);
    }
    gradient.addColorStop(0, color);
    gradient.addColorStop(1, backdrop.color2);
    context.fillStyle = gradient;
    context.fillRect(0, 0, width, height);
  } else if (kind === "pattern" && picture) {
    const fill = context.createPattern(picture, "repeat")!;
    const scale = (backdrop.size * height) / picture.naturalWidth;
    fill.setTransform(new DOMMatrix([scale, 0, 0, scale, width / 2, height / 2]));
    context.fillStyle = fill;
    context.fillRect(0, 0, width, height);
  } else if (kind === "image" && picture) {
    const blur = backdrop.blur * height;
    // Larger than the view by the blur, so its edges don't fade
    const scale = Math.max((width + blur * 4) / picture.naturalWidth, (height + blur * 4) / picture.naturalHeight);
    const [w, h] = [picture.naturalWidth * scale, picture.naturalHeight * scale];
    if (blur > 0) context.filter = `blur(${blur}px)`;
    context.imageSmoothingQuality = "high";
    context.drawImage(picture, (width - w) / 2, (height - h) / 2, w, h);
    context.filter = "none";
    if (backdrop.dim > 0) {
      context.fillStyle = `rgba(0, 0, 0, ${backdrop.dim})`;
      context.fillRect(0, 0, width, height);
    }
  }
}

// ---------------------------------------------------------------------------
// CSS
// ---------------------------------------------------------------------------

/** The `style` of an element that shows the same backdrop behind a transparent scene. */
export function backdropStyle(color: string, backdrop: BackdropSettings, imagePath: string): Record<string, string> {
  const kind = backdropKind(backdrop);
  if (kind === "gradient") {
    const shape = backdrop.radial ? "radial-gradient(circle" : `linear-gradient(${backdrop.angle}deg`;
    return { background: `${shape}, ${color}, ${backdrop.color2})` };
  }
  if (kind === "pattern") {
    return {
      backgroundImage: `url("${svgDataUrl(patternTile(backdrop.pattern, color, backdrop.color2))}")`,
      backgroundSize: `auto ${Math.round(backdrop.size * 1000) / 10}%`,
      backgroundPosition: "center",
    };
  }
  if (kind === "image") {
    const shade = `rgba(0, 0, 0, ${backdrop.dim})`;
    const dim = backdrop.dim > 0 ? `linear-gradient(${shade}, ${shade}), ` : "";
    return { background: `${dim}url("${imagePath}") center / cover` };
  }
  return { background: color };
}
