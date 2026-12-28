/**
 * =============================================================================
 * Types
 * =============================================================================
 *
 * Public type definitions for the Utraxis 3D engine. Utraxis3DProps is the single
 * prop interface for the <Utraxis3D> component — content, shape, material,
 * camera, lighting, animation, and interaction.
 *
 * @packageDocumentation
 */

export type MaterialPreset =
  | "default"
  | "plastic"
  | "metal"
  | "glass"
  | "rubber"
  | "chrome"
  | "gold"
  | "clay"
  | "emissive"
  | "holographic"
  | "pearl"
  | "velvet"
  | "toon";

export type AnimationType =
  | "none"
  | "spin"
  | "float"
  | "pulse"
  | "wobble"
  | "spinFloat"
  | "swing"
  | "bounce"
  | "flip"
  | "heartbeat"
  | "tumble"
  | "orbit"
  /** Turns slowly while the `solids` land one after the other. Other shapes only turn */
  | "assemble"
  /** Starts as a flat picture seen from the front, then gains its thickness and turns to be seen in 3D */
  | "rise";

/** Duration of one full cycle in seconds at speed 1, or null when not looping. */
export function getAnimationCycle(type: AnimationType): number | null {
  switch (type) {
    case "spin":
      return (2 * Math.PI) / 0.5;
    case "float":
    case "swing":
      return (2 * Math.PI) / 1.5;
    case "pulse":
    case "wobble":
      return Math.PI;
    case "spinFloat":
      return (2 * Math.PI) / 0.4;
    case "bounce":
      return 1.4;
    case "heartbeat":
      return 1.2;
    case "tumble":
    case "rise":
      return 8;
    case "orbit":
      return 4;
    case "assemble":
      return 12;
    case "flip":
      return 3;
    default:
      return null;
  }
}

/** Changes to one part of the artwork: a letter, a shape, a piece of a model. */
export interface PartStyle {
  color?: string;
  /** Size relative to the original. Default 1 */
  size?: number;
  /** Extrusion relative to the `depth` of the whole shape. Default 1 */
  depth?: number;
  hidden?: boolean;
  /** Move to the right (negative: left), relative to the largest side of the shape. Default 0 */
  x?: number;
  /** Move up (negative: down), relative to the largest side of the shape. Default 0 */
  y?: number;
  /** Turn in degrees around the axis that faces the camera, anticlockwise. Default 0 */
  turn?: number;
  /** Stretch from side to side, relative to the original. Default 1 */
  stretchX?: number;
  /** Stretch from bottom to top, relative to the original. Default 1 */
  stretchY?: number;
}

export type SolidKind =
  | "box" | "cylinder" | "sphere" | "cone" | "pyramid" | "prism" | "torus" | "wedge"
  | "gear" | "arch" | "dome" | "screw" | "art";

/**
 * A basic solid, or a hole that digs into the solids. Lengths are in
 * millimetres: X to the right, Y away from the viewer, Z up.
 */
export interface SolidShape {
  /** Stable: colors and paint rely on it */
  id: number;
  kind: SolidKind;
  /** Digs into the solids instead of adding to them */
  hole?: boolean;
  hidden?: boolean;
  /** Center */
  at: [number, number, number];
  /** Width, depth and height */
  size: [number, number, number];
  /** Degrees around X, then Y, then Z */
  turn?: [number, number, number];
  color?: string;
  /** Hollow it, leaving a wall this thick */
  wall?: number;
  /**
   * Where the hollow comes out. Default "closed". Boxes, cylinders and prisms
   * take all three. "through" makes a rim out of a gear, a doorway out of an
   * arch, and opens a dome from below.
   */
  open?: "closed" | "top" | "through";
  /** Rounded edges of a box or a cylinder, 0–1. For an arch, from pointed (0) to round (1) */
  round?: number;
  /** Sides of a prism or a pyramid, teeth of a gear, turns of a screw */
  sides?: number;
  /** The drawing of an "art" solid */
  svg?: string;
  name?: string;
  /** Parts with the same value move and turn together in the editor. */
  assembly?: number;
}

/** What dragging the handles does */
export type GizmoMode = "move" | "turn" | "scale";

export type PieceShape = "cube" | "sphere" | "brick" | "pin" | "crystal";
/** What the pieces of a mosaic do under the pointer */
export type MosaicReaction = "none" | "repel" | "attract" | "swirl" | "lift" | "grow";
/** What the pieces of a mosaic do on their own */
export type MosaicMotion = "none" | "wave" | "breathe" | "jitter";

/** Rebuild the shape out of many small pieces. Every field has a default. */
export interface MosaicSettings {
  piece?: PieceShape; // default "cube"
  count?: number; // pieces along the largest side, 6–160. default 32
  where?: "all" | "pointer"; // "pointer" keeps the shape whole and sheds pieces around the pointer. default "all"
  gap?: number; // space between pieces, 0 (touching) to 0.8. default 0.12
  reaction?: MosaicReaction; // default "repel"
  radius?: number; // reach of the pointer, relative to the largest side. default 0.18
  strength?: number; // how far pieces are pushed, 0–1. default 0.5
  elasticity?: number; // 0 eases back softly, 1 bounces. default 0.5
  motion?: MosaicMotion; // default "none"
  burstOnClick?: boolean; // a click scatters the pieces. default false
  assemble?: boolean; // the pieces fly into place when they appear. default false
}

/** What a sculpting stroke does to the surface */
export type SculptMode = "push" | "pull" | "inflate" | "smooth" | "flatten" | "pinch" | "grab";

export type PatternKind = "stripes" | "dots" | "checker" | "waves" | "gradient" | "speckle";

/** Two colors instead of one in a filled area */
export interface FillPattern {
  kind: PatternKind;
  /** The second color. The first is the color of the fill */
  color: string;
  /** Width of one repeat, relative to the largest side */
  size: number;
  /** Degrees, anticlockwise */
  angle: number;
}

/**
 * One step of painting or sculpting. `points` holds seven numbers per point:
 * the part, the position inside the box of that part (0–1 on each axis) and the
 * normal of the surface. The steps therefore follow parts that move or change
 * size.
 */
export type PaintOp =
  | { tool: "brush"; color: string; size: number; tip?: "square"; points: number[] } // size: radius relative to the largest side
  | { tool: "erase"; size: number; tip?: "square"; points: number[] }
  | { tool: "fill"; color: string; tolerance: number; face: boolean; pattern?: FillPattern; points: number[] } // like the paint bucket
  | { tool: "cut"; points: number[] } // an invisible line that the bucket does not cross
  | { tool: "sculpt"; mode: SculptMode; size: number; strength: number; points: number[]; mirrored?: number[] };

/** What a drag of the brush draws on the shape */
export type StrokeShape = "free" | "line" | "rect" | "ellipse" | "star" | "heart";

/** The tool in the hand of the user. Only an editor needs this. */
export interface PaintTool {
  tool: "brush" | "erase" | "fill" | "cut" | "pick" | "sculpt";
  color: string;
  /** Radius of the brush relative to the largest side */
  size: number;
  /** How different two colors may be and still be filled together, 0–1 */
  tolerance: number;
  /** Keep the bucket on the face that was clicked */
  face: boolean;
  /** Paint the other side of the shape at the same time, like a mirror */
  mirror?: boolean;
  /** Tip of the brush and the eraser. Default "round" */
  tip?: "round" | "square";
  /** Default "free" */
  stroke?: StrokeShape;
  /** Fill with two colors */
  pattern?: FillPattern | null;
  /** Sculpt tool: what it does (default "push") and how much, 0–1 (default 0.5) */
  mode?: SculptMode;
  strength?: number;
}

/**
 * Model the whole shape: every field bends it in one way, and they combine.
 * Works on text, drawings, images and models.
 */
export interface ShapeSettings {
  /** The width becomes an arc of this many degrees, -360 to 360. Negative bends the other way */
  circle?: number;
  /** The width wraps around an upright cylinder, -360 to 360 degrees */
  wrap?: number;
  /** Height of the waves, relative to half the height of the shape */
  wave?: number;
  /** Half waves across the width. Default 2 */
  waves?: number;
  /** Degrees one end turns against the other, around the horizontal axis */
  twist?: number;
  /** The right side grows (positive) or shrinks (negative), -0.9 to 0.9 */
  taper?: number;
  /** The middle comes forward (positive) or sinks */
  bulge?: number;
  /** Letters, shapes or pieces keep their form and only take their place. Default: true for text */
  keepParts?: boolean;
  /** Width, height and depth multiplied, 0.25–4. Default 1 */
  stretchX?: number;
  stretchY?: number;
  stretchZ?: number;
  /** The top slides to the right (negative: left), -1 to 1 */
  lean?: number;
  /** Degrees the middle turns against the rim, facing the camera */
  swirl?: number;
  /** Degrees the top turns against the bottom, around the upright axis */
  spin?: number;
  /** The waist grows (positive) or is squeezed (negative), -0.9 to 0.9 */
  pinch?: number;
  /** A line that the width follows: x and y in turn, from -1 to 1, y upwards */
  path?: number[];
  /** Length of that line, relative to the width of the shape. Default 1 */
  pathSize?: number;
}

/** A plate behind drawings, text and pictures, ready to be printed. */
export interface PlateSettings {
  style?: "none" | "raised" | "engraved" | "cut"; // what the artwork does: stands on the plate, is carved into it, or goes through it
  shape?: "rounded" | "circle" | "hexagon" | "heart" | "shield"; // default "rounded"
  margin?: number; // room around the artwork, 0–1 of its height. default 0.2
  thickness?: number; // relative to the largest side, 0.01–0.3. default 0.05
  color?: string; // default "#1f2030"
  keyring?: boolean; // add a ring to hang it. default false
}

export type FinishKind =
  | "none" | "polished" | "grain" | "rough" | "hammered" | "brushed"
  | "leather" | "fabric" | "wood" | "marble" | "concrete" | "carbon";

/** Motion of the surface itself, on top of `animate` */
export type EffectKind = "none" | "wave" | "ripple" | "jelly" | "glitch" | "sparkles";

export type CopyLayout = "none" | "ring" | "carousel" | "grid" | "mirror";

/** Repeat the whole shape. */
export interface CopySettings {
  layout?: CopyLayout; // default "none"
  count?: number; // 2–36, default 8 ("mirror" always makes 2)
  spacing?: number; // extra room between copies, default 0.15
}

export type PartStyles = Record<number, PartStyle>;

/** One part that can be styled on its own. */
export interface PartInfo {
  id: number;
  /** Original color, or null when it follows the main color */
  color: string | null;
  /** The letter, or the name found in the file */
  label?: string;
}

export interface Utraxis3DProps {
  // Content (one of these)
  text?: string;
  font?: string; // built-in Google Font name, or a URL to a .ttf/.otf/.woff file. default "DM Sans"
  textAlign?: "left" | "center" | "right"; // alignment of multi-line text ("\n"), default "center"
  letterSpacing?: number; // extra space between letters in em, default 0
  lineHeight?: number; // line height in em, default 1.1
  svg?: string; // raw SVG markup or a URL (http://, https://, /, ./)
  /** @deprecated Use `svg` instead */
  svgString?: string;

  image?: string; // URL of a PNG, JPEG, WebP, GIF, AVIF or BMP picture to turn into 3D
  imageMode?: "shape" | "photo" | "colors" | "relief"; // silhouette, silhouette that keeps the picture, one layer per color, or height map. default "shape"
  imageThreshold?: number; // shape and photo modes: how different from the background a pixel must be, 0–1. default: automatic
  imageInvert?: boolean; // shape and photo modes: extrude the background. relief mode: raise dark areas. default false
  imageColors?: number; // colors mode: maximum number of colors, 2–16. default 6
  imageBackground?: boolean; // colors mode: keep the background color instead of cutting it out. default false
  model?: string; // URL of a GLB, GLTF, STL, OBJ, PLY, 3MF, FBX, DAE, 3DS, USDZ, AMF, WRL, VOX, STEP, IGES or BREP file, or a ZIP with a model and its textures
  modelRotation?: [number, number, number]; // turn a model that lies on its side (radians). default [0, 0, 0]

  // Shape
  depth?: number; // extrusion or relief height. no effect on models. default 1
  smoothness?: number; // default 0.2
  bevel?: number; // bevel size 0–1 (0 = sharp edges). default: automatic
  edge?: "round" | "flat" | "cove"; // profile of the bevel. default "round"
  plate?: PlateSettings; // a plate behind text, drawings and pictures (not models or reliefs)
  color?: string; // default "#ffffff"
  svgColors?: boolean; // use the colors of the SVG, image or model instead of `color`. default false, or true for emoji in `text` ("photo" and "colors" images always do)
  partStyles?: PartStyles; // color, size, depth and visibility of single letters, shapes or model parts, by id

  // Modeling
  shape?: ShapeSettings; // bend into a circle or a cylinder, wave, twist, taper, dome
  copies?: CopySettings; // repeat the shape in a ring, a carousel, a grid or a mirror

  // Mosaic and painting
  mosaic?: MosaicSettings | boolean; // rebuild the shape from small cubes, balls or bricks. default off
  paint?: PaintOp[]; // brush strokes, fills and invisible separations painted on the shape
  burstKey?: number; // increment to scatter the pieces of the mosaic
  paintTool?: PaintTool | null; // lets the user paint with the pointer (for editors)
  onPaint?: (...ops: PaintOp[]) => void; // a stroke, fill, separation or sculpt was finished: one undo step
  showDividers?: boolean; // draw the invisible separations. default: while a paint tool is set
  onPickColor?: (color: string) => void; // the "pick" tool read a color

  // Material
  material?: MaterialPreset;
  metalness?: number;
  roughness?: number;
  opacity?: number;
  wireframe?: boolean;
  finish?: FinishKind; // how the surface feels: brushed, leather, wood… default "none". Not part of exported 3D files
  finishScale?: number; // size of its grain, 0.25–4. default 1
  finishStrength?: number; // 0–1. default 0.6
  effect?: EffectKind; // default "none"
  effectStrength?: number; // 0–1. default 0.5

  // Camera & Position
  rotationX?: number; // default 0
  rotationY?: number; // default 0
  zoom?: number; // camera Z distance, default 8
  fov?: number; // default 50

  // Interaction
  interactive?: boolean; // shorthand: false disables drag, zoom, and cursor orbit. default true
  cursorOrbit?: boolean; // default true
  orbitStrength?: number; // default 0.15
  draggable?: boolean; // default true
  scrollZoom?: boolean; // default false — when true, scroll over the canvas zooms instead of scrolling the page
  resetOnIdle?: boolean; // smoothly return to default position when user stops interacting. default false
  resetDelay?: number; // seconds of inactivity before resetting. default 2


  // Texture
  texture?: string; // image URL to map onto the 3D surface
  textureRepeat?: number | [number, number]; // how many times the texture tiles, or [x, y]. default 1
  textureRotation?: number; // rotation in radians, default 0
  textureOffset?: [number, number]; // UV offset [x, y], default [0, 0]

  // Lighting
  lightPosition?: [number, number, number]; // key light [x, y, z], default [5, 8, 5]
  lightIntensity?: number; // key light brightness, default 1.2
  ambientIntensity?: number; // ambient fill, default 0.3
  shadow?: boolean; // contact shadows, default true
  /**
   * Shadows of the shape on itself and on the floor. Once nothing moves, the
   * image is refined: soft shadows, darker hollows, cleaner edges. Default false
   */
  studio?: boolean;
  toneMapping?: "filmic" | "neutral"; // "filmic" has soft, cinematic colors; "neutral" stays close to the colors you picked. default "filmic"

  // Loop Animation
  animate?: AnimationType; // default "none"
  animateSpeed?: number; // multiplier, default 1
  animateReverse?: boolean; // reverse direction (spin left, float down-first), default false
  paused?: boolean; // freeze the loop animation in its current pose, default false

  // Intro Animation
  intro?: "zoom" | "fade" | "none"; // default "zoom"
  introDuration?: number; // default 2.5
  introFrom?: { zoom?: number; opacity?: number };
  introTo?: { zoom?: number; opacity?: number };

  // Layout
  width?: string | number; // default "100%"
  height?: string | number; // default "100%"
  background?: string; // default "transparent"
  className?: string;

  // Events
  onReady?: () => void;
  /**
   * The device can hardly animate, for instance without a graphics card: the
   * scene cut its intro and draws less. Time to drop costly effects around it.
   * Called again with false if it turns out to be quick.
   */
  onSlowDevice?: (slow: boolean) => void;
  onAnimationComplete?: () => void;
  onLoadingChange?: (loading: boolean, progress: number) => void;
  onError?: (error: Error) => void; // SVG, font, texture or WebGL failure
  onPartsChange?: (parts: PartInfo[]) => void; // the parts of the shape, each time it is rebuilt
  onPartClick?: (id: number | null) => void; // a part was clicked, or null for the background
  selectedPart?: number | null; // draws a frame around this part
  onPartMove?: (id: number, x: number, y: number) => void; // the selected part is dragged: its new `x` and `y`

  // Handles and axes
  gizmo?: GizmoMode | null; // handles that move, turn or stretch the selected part or solid
  onPartChange?: (id: number, change: PartStyle) => void; // a part was moved, turned or stretched with the handles
  showAxes?: boolean; // floor grid and X (red), Y (green), Z (blue) axes. Never exported

  // Basic solids and holes, in millimetres. Used unless `model` or `image` is set
  solids?: SolidShape[];
  /**
   * Exploded view of `solids`: how far they move away from each other, from 0
   * to 2. At 1, their middles are twice as far from the center. It is for the
   * eyes only: exported 3D files hold the solids in place.
   */
  explode?: number; // default 0
  onSolidChange?: (id: number, change: Partial<Pick<SolidShape, "at" | "size" | "turn">>) => void; // makes solids editable
  onSolidsBuilt?: (info: { size: [number, number, number]; failed: number[] }) => void;

  // Performance
  frameloop?: "always" | "demand" | "never"; // "demand" renders only while something moves, "never" freezes the scene. default "demand", or "always" with children
  dpr?: number | [number, number]; // pixel ratio, or [min, max]. default [1, 2]

  // Fallback
  fallback?: React.ReactNode; // shown when WebGL is unavailable or the scene crashes

  // Advanced
  resetKey?: number; // increment to force position reset
  registerCanvas?: (canvas: HTMLCanvasElement) => void; // callback with the WebGL canvas element
  children?: React.ReactNode; // extra 3D elements rendered inside the scene
}

export const defaultProps: Required<
  Pick<
    Utraxis3DProps,
    | "font"
    | "depth"
    | "smoothness"
    | "color"
    | "material"
    | "metalness"
    | "roughness"
    | "opacity"
    | "wireframe"
    | "rotationX"
    | "rotationY"
    | "zoom"
    | "fov"
    | "textureRepeat"
    | "textureRotation"
    | "textureOffset"
    | "lightPosition"
    | "lightIntensity"
    | "ambientIntensity"
    | "shadow"
    | "studio"
    | "explode"
    | "cursorOrbit"
    | "orbitStrength"
    | "draggable"
    | "scrollZoom"
    | "resetOnIdle"
    | "resetDelay"
    | "intro"
    | "introDuration"
    | "introFrom"
    | "introTo"
    | "width"
    | "height"
    | "background"
    | "textAlign"
    | "letterSpacing"
    | "lineHeight"
    | "svgColors"
    | "paused"
    | "imageMode"
    | "imageInvert"
    | "imageColors"
    | "imageBackground"
    | "modelRotation"
    | "toneMapping"
  >
> = {
  font: "DM Sans",
  depth: 1,
  smoothness: 0.2,
  color: "#ffffff",
  material: "default",
  metalness: 0.15,
  roughness: 0.35,
  opacity: 1,
  wireframe: false,
  rotationX: 0,
  rotationY: 0,
  zoom: 8,
  fov: 50,
  textureRepeat: 1,
  textureRotation: 0,
  textureOffset: [0, 0] as [number, number],
  lightPosition: [5, 8, 5] as [number, number, number],
  lightIntensity: 1.2,
  ambientIntensity: 0.3,
  shadow: true,
  studio: false,
  explode: 0,
  cursorOrbit: true,
  orbitStrength: 0.15,
  draggable: true,
  scrollZoom: false,
  resetOnIdle: false,
  resetDelay: 2,
  intro: "zoom",
  introDuration: 2.5,
  introFrom: { zoom: 18, opacity: 0 },
  introTo: { zoom: 8, opacity: 1 },
  width: "100%",
  height: "100%",
  background: "transparent",
  textAlign: "center",
  letterSpacing: 0,
  lineHeight: 1.1,
  svgColors: false,
  paused: false,
  imageMode: "shape",
  imageInvert: false,
  imageColors: 6,
  imageBackground: false,
  modelRotation: [0, 0, 0] as [number, number, number],
  toneMapping: "filmic",
};
