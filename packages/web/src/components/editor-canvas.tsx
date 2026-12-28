/**
 * =============================================================================
 * Editor Canvas
 * =============================================================================
 *
 * Web editor wrapper around the Utraxis 3D engine's <Utraxis3D> component. Injects
 * web-only children: draggable light orb, background plane, and high-res
 * export capture.
 */

"use client";

import { useRef, useEffect, useState, useCallback, useDeferredValue } from "react";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import { STLExporter } from "three/examples/jsm/exporters/STLExporter.js";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { OBJExporter } from "three/examples/jsm/exporters/OBJExporter.js";
import { PLYExporter } from "three/examples/jsm/exporters/PLYExporter.js";

import { Utraxis3D, MESH_NAME, SELECTION_NAME, SHADOW_NAME, SHAPE_NAME, studioOf, type GizmoMode, type PaintOp, type PaintTool, type PartInfo, type PartStyle, type SolidShape } from "utraxis3d";

import "@/lib/offline";
import { Backdrop, type BackdropPainter } from "@/components/backdrop";
import { backdropKind } from "@/lib/backdrop";
import { FrameProbe } from "@/components/frame-counter";
import { animationOf, type InputTab, type Project } from "@/lib/project";
import { saveFile } from "@/lib/save-file";
import { buildExportGroup, inspectGroup, write3MF, type MeshReport } from "@/lib/mesh-tools";
import { useT } from "@/lib/i18n";

export type Export3DFormat = "stl" | "3mf" | "glb" | "obj" | "ply";

/** The shape to show. Its settings come from the project. */
export interface ShapeSource {
  kind: "svg" | "image" | "model" | "solids";
  /** Markup for SVGs, a data URL for everything else */
  data: string;
  /** The tool it comes from */
  tab: InputTab;
  /** Drawn on the free pad */
  free?: boolean;
}

/** Keeps the scene, with its background, when there is nothing to show yet */
const EMPTY_SVG = '<svg xmlns="http://www.w3.org/2000/svg"></svg>';

// ---------------------------------------------------------------------------
// Light controls — draggable orb with glow sprite (web-only)
// ---------------------------------------------------------------------------

function createGlowTexture(): THREE.Texture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const gradient = ctx.createRadialGradient(
    size / 2, size / 2, 0,
    size / 2, size / 2, size / 2
  );
  gradient.addColorStop(0, "rgba(255, 248, 200, 1)");
  gradient.addColorStop(0.1, "rgba(255, 220, 100, 0.8)");
  gradient.addColorStop(0.3, "rgba(255, 190, 50, 0.3)");
  gradient.addColorStop(0.6, "rgba(255, 170, 30, 0.08)");
  gradient.addColorStop(1, "rgba(255, 150, 0, 0)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;
  return texture;
}

let _glowTexture: THREE.Texture | null = null;
function getGlowTexture() {
  if (!_glowTexture) _glowTexture = createGlowTexture();
  return _glowTexture;
}

function GlowSprite({ intensity }: { intensity: number }) {
  const scale = 1.5 + intensity * 0.8;
  return (
    <sprite scale={[scale, scale, 1]} renderOrder={-1}>
      <spriteMaterial
        map={getGlowTexture()}
        transparent
        opacity={Math.min(1, intensity * 0.4)}
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </sprite>
  );
}

// ---------------------------------------------------------------------------
// DownloadCapture — high-res PNG export with content cropping (web-only)
// ---------------------------------------------------------------------------

export type CaptureFn = (
  resolution: number,
  withBackground: boolean,
  onCapture: (dataUrl: string) => void,
  aspectRatio?: number | null
) => Promise<void>;

/** Crop fully transparent borders, keeping a small margin. */
function cropToContent(source: HTMLCanvasElement): HTMLCanvasElement {
  const { width: w, height: h } = source;
  const copy = document.createElement("canvas");
  copy.width = w;
  copy.height = h;
  const ctx = copy.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(source, 0, 0);
  const pixels = new Uint32Array(ctx.getImageData(0, 0, w, h).data.buffer);

  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (pixels[y * w + x] >>> 24 === 0) continue;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (maxX < 0) return copy; // nothing drawn

  const pad = Math.max(10, Math.round(Math.max(maxX - minX, maxY - minY) * 0.05));
  const x0 = Math.max(0, minX - pad);
  const y0 = Math.max(0, minY - pad);
  const x1 = Math.min(w, maxX + 1 + pad);
  const y1 = Math.min(h, maxY + 1 + pad);

  const cropped = document.createElement("canvas");
  cropped.width = x1 - x0;
  cropped.height = y1 - y0;
  cropped.getContext("2d")!.drawImage(copy, -x0, -y0);
  return cropped;
}

/** At least twice the pixels of the page in each direction */
const SHARP_DPR: [number, number] = [2, 3];

/** Past this many pixels, graphics memory gets short on ordinary devices */
const MAX_DRAWN_PIXELS = 24_000_000;

/** How much larger than asked a picture can be drawn, from 1 to 2. */
function supersampling(width: number, height: number, limit: number): number {
  return Math.max(1, Math.min(2, Math.sqrt(MAX_DRAWN_PIXELS / (width * height)), limit / Math.max(width, height)));
}

function downscale(source: HTMLCanvasElement, width: number, height: number): HTMLCanvasElement {
  const target = document.createElement("canvas");
  target.width = width;
  target.height = height;
  const context = target.getContext("2d");
  if (!context) return source;
  context.imageSmoothingQuality = "high";
  context.drawImage(source, 0, 0, width, height);
  return target;
}

function DownloadCapture({
  registerCapture,
  lightOrbRef,
  bgPlaneRef,
  backdropRef,
}: {
  registerCapture?: (fn: CaptureFn) => void;
  lightOrbRef: React.RefObject<THREE.Group | null>;
  bgPlaneRef: React.RefObject<THREE.Mesh | null>;
  backdropRef: React.RefObject<BackdropPainter | null>;
}) {
  const { gl, scene, camera, invalidate, get } = useThree();

  useEffect(() => {
    if (!registerCapture) return;
    const capture: CaptureFn = async (resolution, withBackground, onCapture, aspectRatio) => {
      if (!(camera instanceof THREE.PerspectiveCamera)) return;
      const canvas = gl.domElement;
      const previous = {
        pixelRatio: gl.getPixelRatio(),
        aspect: camera.aspect,
        background: scene.background,
        clearColor: gl.getClearColor(new THREE.Color()),
        clearAlpha: gl.getClearAlpha(),
      };
      const hidden: THREE.Object3D[] = [];
      const hide = (object: THREE.Object3D | null | undefined) => {
        if (!object?.visible) return;
        object.visible = false;
        hidden.push(object);
      };

      try {
        hide(lightOrbRef.current);
        // Selection frame, brush cursor and separation lines
        scene.traverse((object) => { if (object.name === SELECTION_NAME) hide(object); });
        if (!withBackground) {
          scene.traverse((object) => { if (object.name === SHADOW_NAME) hide(object); });
          hide(bgPlaneRef.current);
          scene.background = null;
          gl.setClearColor(0x000000, 0);
        }

        const aspect = aspectRatio ?? previous.aspect;
        const limit = Math.min(gl.capabilities.maxTextureSize, 16384);
        const width = Math.round(Math.min(resolution, limit, limit * aspect));
        const height = Math.round(width / aspect);
        // Drawn larger, then brought down to size: much finer edges and reflections
        // The studio does that by itself, by moving the camera
        const studio = studioOf(scene);
        const over = studio ? 1 : supersampling(width, height, limit);
        const drawn = { width: Math.round(width * over), height: Math.round(height * over) };

        // Output pixels must not depend on the pixel ratio of this screen
        gl.setPixelRatio(1);
        gl.setSize(drawn.width, drawn.height, false);
        camera.aspect = aspect;
        camera.updateProjectionMatrix();
        // A gradient or a picture is drawn for the exact size of the image
        if (withBackground) backdropRef.current?.(drawn.width, drawn.height);
        if (studio) await studio.still({ floor: withBackground });
        else gl.render(scene, camera);

        const full = over > 1 ? downscale(canvas, width, height) : canvas;
        const output = aspectRatio || withBackground ? full : cropToContent(full);
        onCapture(output.toDataURL("image/png"));
      } finally {
        for (const object of hidden) object.visible = true;
        scene.background = previous.background;
        gl.setClearColor(previous.clearColor, previous.clearAlpha);
        // The window may have changed size in the meantime
        const { width, height } = get().size;
        gl.setPixelRatio(previous.pixelRatio);
        gl.setSize(width, height, false);
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
        backdropRef.current?.(width * previous.pixelRatio, height * previous.pixelRatio);
        gl.render(scene, camera);
        invalidate();
      }
    };
    // One at a time: each one borrows the canvas
    let last: Promise<unknown> = Promise.resolve();
    registerCapture((...request) => {
      const next = last.then(() => capture(...request));
      last = next.catch(() => {});
      return next;
    });
  }, [gl, scene, camera, invalidate, get, registerCapture, lightOrbRef, bgPlaneRef, backdropRef]);

  return null;
}

// ---------------------------------------------------------------------------
// Download3DCapture — STL / 3MF / GLB / OBJ / PLY export (web-only)
// ---------------------------------------------------------------------------

export interface Export3DOptions {
  filename?: string;
  /** Largest dimension of printable formats, in millimeters */
  sizeMm?: number;
}
export interface Export3DTools {
  /** Resolves to false when there is nothing to export or the user cancels */
  save: (format: Export3DFormat, options?: Export3DOptions) => Promise<boolean>;
  inspect: () => Promise<MeshReport | null>;
}

async function encodeModel(format: Export3DFormat, group: THREE.Group): Promise<Blob> {
  switch (format) {
    case "stl":
      return new Blob([new STLExporter().parse(group, { binary: true })], { type: "model/stl" });
    case "3mf":
      return new Blob([write3MF(group)], { type: "model/3mf" });
    case "obj":
      return new Blob([new OBJExporter().parse(group)], { type: "text/plain" });
    case "ply": {
      const result = new PLYExporter().parse(group, () => {}, { binary: true });
      if (!result) throw new Error("The model could not be exported.");
      return new Blob([result], { type: "application/octet-stream" });
    }
    case "glb": {
      const result = await new GLTFExporter().parseAsync(group, { binary: true });
      return new Blob([result as ArrayBuffer], { type: "model/gltf-binary" });
    }
  }
}

/** Read by the style sheet, which then leaves out the blur behind the panels */
const markSlow = (slow: boolean) => { document.documentElement.toggleAttribute("data-slow", slow); };

/** Use the shape once its solids are one object, whatever the view shows. */
async function withWholeShape<T>(scene: THREE.Scene, use: () => T | Promise<T>): Promise<T> {
  const data = scene.getObjectByName(SHAPE_NAME)?.userData ?? {};
  const release = (data.whole as (() => () => void) | undefined)?.();
  const loose = () => {
    let found = false;
    scene.traverse((object) => { if (object.name === MESH_NAME && object.userData.loose) found = true; });
    return found;
  };
  // Paint is laid again on the joined shape a moment later
  const paint = loose() ? data.bake : null;
  const waiting = () => loose() || (!!paint && (!data.bake || data.bake === paint));
  try {
    for (let waited = 0; waiting() && waited < 15_000; waited += 50) await new Promise((resolve) => setTimeout(resolve, 50));
    if (waiting()) throw new Error("The solids are still being joined. Try again.");
    return await use();
  } finally {
    release?.();
  }
}

function Download3DCapture({ register3DExport }: { register3DExport?: (tools: Export3DTools) => void }) {
  const { scene } = useThree();

  useEffect(() => {
    register3DExport?.({
      save: async (format, { filename = "utraxis-3d", sizeMm } = {}) => {
        const forPrint = format === "stl" || format === "3mf";
        const group = await withWholeShape(scene, () => buildExportGroup(scene, forPrint ? { flat: true, size: sizeMm } : { unit: format === "glb" ? "m" : "mm" }));
        if (group.children.length === 0) return false;
        return saveFile(await encodeModel(format, group), `${filename}.${format}`);
      },
      inspect: () => withWholeShape(scene, () => inspectGroup(buildExportGroup(scene, { flat: true }))),
    });
  }, [scene, register3DExport]);

  return null;
}

// ---------------------------------------------------------------------------
// EditorCanvas — main exported component
// ---------------------------------------------------------------------------

interface EditorCanvasProps {
  /** Null while the last session is being restored */
  source: ShapeSource | null;
  project: Project;
  /** Pause the loop animation */
  paused: boolean;
  /** Freeze everything, so a full-size export matches its preview exactly */
  frozen: boolean;
  /** Render continuously so a video recording gets every frame */
  recording: boolean;
  resetKey: number;
  showLightHelper: boolean;
  selectedPart: number | null;
  onSelectPart: (id: number | null) => void;
  onPartsChange: (parts: PartInfo[]) => void;
  onError?: (error: Error) => void;
  registerCapture?: (fn: CaptureFn) => void;
  registerCanvas?: (canvas: HTMLCanvasElement) => void;
  register3DExport?: (tools: Export3DTools) => void;
  /** Set while the user paints */
  paintTool: PaintTool | null;
  onPaint: (...ops: PaintOp[]) => void;
  /** Whether to draw the invisible separations. Default: while painting */
  showDividers?: boolean;
  /** The selected part was dragged to a new place */
  onPartMove?: (id: number, x: number, y: number) => void;
  /** Where the frame rate is written, when it is shown */
  counterRef?: React.RefObject<HTMLSpanElement | null>;
  onPickColor: (color: string) => void;
  /** Increment to scatter the pieces of a mosaic */
  burstKey: number;
  /** Handles on the selected part or solid */
  gizmo: GizmoMode | null;
  onPartChange?: (id: number, change: PartStyle) => void;
  onSolidChange?: (id: number, change: Partial<Pick<SolidShape, "at" | "size" | "turn">>) => void;
  onSolidsBuilt?: (info: { size: [number, number, number]; failed: number[] }) => void;
  /** Floor grid and X, Y, Z axes */
  showAxes: boolean;
  /** Draw with more pixels than the screen has */
  sharp: boolean;
  /** Angle of the view, in radians */
  angle: { x: number; y: number };
}

export function EditorCanvas({
  source,
  project,
  paused,
  frozen,
  recording,
  resetKey,
  showLightHelper,
  selectedPart,
  onSelectPart,
  onPartsChange,
  onError,
  registerCapture,
  registerCanvas,
  register3DExport,
  paintTool,
  onPaint,
  onPickColor,
  burstKey,
  showDividers,
  onPartMove,
  counterRef,
  gizmo,
  onPartChange,
  onSolidChange,
  onSolidsBuilt,
  showAxes,
  angle,
  sharp,
}: EditorCanvasProps) {
  const t = useT();
  const { materialSettings, textureSettings, lightSettings, bgColor, transparentBg, backdrop } = project;
  // A plain color is a surface behind the shape; anything else is the background itself
  const plain = backdropKind(backdrop) === "color";
  const { x, y, z } = project.modelTurns;
  const modelRotation: [number, number, number] = [(x * Math.PI) / 2, (y * Math.PI) / 2, (z * Math.PI) / 2];
  // Letter sizes are already in the artwork: they move the other letters too
  const styles = project.partStyles[source?.tab ?? project.inputTab];
  const partStyles = source?.tab === "text"
    ? Object.fromEntries(Object.entries(styles).map(([id, { size: _size, ...style }]) => [id, style]))
    : styles;
  const tab = source?.tab ?? project.inputTab;
  // Bending a big model takes a moment: the sliders must not wait for it
  const shape = useDeferredValue(project.shape);
  const copies = useDeferredValue(project.copies);
  const explode = useDeferredValue(project.explode);
  const painting = !!paintTool && !frozen && !recording;
  // Handles, holes and axes belong to the editor, never to a picture or a video
  const editing = !frozen && !recording && !painting;
  const lightOrbRef = useRef<THREE.Group>(null);
  const bgPlaneRef = useRef<THREE.Mesh>(null);
  const backdropRef = useRef<BackdropPainter>(null);
  const [loadingProgress, setLoadingProgress] = useState(0);
  const [showLoader, setShowLoader] = useState(false);
  const loaderTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const handleLoadingChange = useCallback((loading: boolean, progress: number) => {
    setLoadingProgress(progress);
    if (loading) {
      if (!loaderTimerRef.current) {
        loaderTimerRef.current = setTimeout(() => setShowLoader(true), 800);
      }
    } else {
      if (loaderTimerRef.current) { clearTimeout(loaderTimerRef.current); loaderTimerRef.current = null; }
      setShowLoader(false);
    }
  }, []);

  return (
    <>
      {/* The usual sign for "nothing here": it is never part of an export */}
      {transparentBg && (
        <div className="absolute inset-0 bg-[#2a2a30] bg-[repeating-conic-gradient(#34343c_0%_25%,transparent_0%_50%)] bg-[length:24px_24px]" />
      )}
      <div
        className={`absolute inset-0 z-20 flex items-center justify-center pointer-events-none transition-opacity duration-300 ${showLoader ? "opacity-100" : "opacity-0"}`}
      >
        <div className="flex items-center gap-2 rounded-full bg-black/50 backdrop-blur-xl px-4 py-2">
          <div className="h-4 w-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
          <span className="text-xs text-white/70">{loadingProgress > 0 && loadingProgress < 100 ? `${loadingProgress}%` : t("Loading...")}</span>
        </div>
      </div>
    <Utraxis3D
      onSlowDevice={markSlow}
      svg={source?.kind === "svg" ? source.data || EMPTY_SVG : source ? undefined : ""}
      image={source?.kind === "image" ? source.data : undefined}
      imageMode={project.imageMode}
      imageThreshold={project.imageThreshold < 0 ? undefined : project.imageThreshold}
      imageInvert={project.imageInvert}
      imageColors={project.imageColors}
      imageBackground={project.imageBackground}
      model={source?.kind === "model" ? source.data : undefined}
      modelRotation={modelRotation}
      solids={source?.kind === "solids" ? project.solids : undefined}
      onSolidChange={editing ? onSolidChange : undefined}
      onSolidsBuilt={onSolidsBuilt}
      gizmo={editing ? gizmo : null}
      onPartChange={editing ? onPartChange : undefined}
      showAxes={!frozen && !recording && showAxes}
      rotationX={angle.x}
      rotationY={angle.y}
      depth={project.depth}
      smoothness={project.smoothness}
      bevel={project.bevel < 0 ? undefined : project.bevel}
      edge={project.edge}
      plate={project.plate}
      finish={project.finish}
      finishScale={project.finishScale}
      finishStrength={project.finishStrength}
      effect={project.effect}
      effectStrength={project.effectStrength}
      color={project.color}
      svgColors={project.svgColors}
      toneMapping={project.toneMapping}
      partStyles={partStyles}
      selectedPart={frozen || recording || painting ? null : selectedPart}
      mosaic={project.mosaic && project.mosaicSettings}
      shape={shape}
      copies={copies}
      paint={project.paint[tab]}
      paintTool={painting ? paintTool : null}
      onPaint={onPaint}
      // Separations belong to the editor, never to a picture or a video
      showDividers={frozen || recording ? false : showDividers}
      onPartMove={frozen || recording || painting ? undefined : onPartMove}
      onPickColor={onPickColor}
      burstKey={burstKey}
      onPartsChange={onPartsChange}
      onPartClick={onSelectPart}
      material={materialSettings.preset}
      metalness={materialSettings.metalness}
      roughness={materialSettings.roughness}
      opacity={materialSettings.opacity}
      wireframe={materialSettings.wireframe}
      texture={project.textureUrl || undefined}
      textureRepeat={[textureSettings.repeatX, textureSettings.repeatY]}
      textureRotation={textureSettings.rotation}
      textureOffset={[textureSettings.offsetX, textureSettings.offsetY]}
      lightPosition={[lightSettings.keyX, lightSettings.keyY, lightSettings.keyZ]}
      lightIntensity={lightSettings.keyIntensity}
      ambientIntensity={lightSettings.ambientIntensity}
      shadow={lightSettings.shadowEnabled}
      studio={project.studio}
      explode={explode}
      zoom={project.zoom}
      resetKey={resetKey}
      cursorOrbit={project.cursorOrbit && !painting}
      orbitStrength={project.orbitStrength}
      resetOnIdle={project.resetOnIdle}
      resetDelay={project.resetDelay}
      animate={animationOf(tab === project.inputTab ? project : { ...project, inputTab: tab })}
      animateSpeed={project.animateSpeed}
      animateReverse={project.animateReverse}
      paused={paused || painting}
      frameloop={frozen ? "never" : recording ? "always" : "demand"}
      dpr={sharp ? SHARP_DPR : undefined}
      scrollZoom
      background={transparentBg || !plain ? "transparent" : "#0a0a0a"}
      width="100%"
      height="100%"
      intro="zoom"
      onError={onError}
      fallback={
        <div className="absolute inset-0 flex items-center justify-center p-8 text-center text-sm text-muted-foreground">
          {t("3D rendering is not available. Enable hardware acceleration in your browser, then reload the page.")}</div>
      }
      onLoadingChange={handleLoadingChange}
      registerCanvas={registerCanvas}
    >
      {/* Export capture — needs GL access */}
      <DownloadCapture
        registerCapture={registerCapture}
        lightOrbRef={lightOrbRef}
        bgPlaneRef={bgPlaneRef}
        backdropRef={backdropRef}
      />

      {counterRef && <FrameProbe output={counterRef} />}

      {/* 3D model export — STL / 3MF / GLB / OBJ / PLY */}
      <Download3DCapture register3DExport={register3DExport} />

      {/* Light position indicator */}
      <group ref={lightOrbRef}>
        {showLightHelper && (
          <mesh position={[lightSettings.keyX, lightSettings.keyY, lightSettings.keyZ]}>
            <sphereGeometry args={[0.08, 16, 16]} />
            <meshBasicMaterial color="#ffffff" />
            <GlowSprite intensity={lightSettings.keyIntensity} />
          </mesh>
        )}
      </group>

      {/* Background plane — gives glass/transmission materials something to refract through */}
      {!transparentBg && !plain && <Backdrop color={bgColor} settings={backdrop} painterRef={backdropRef} />}
      {!transparentBg && plain && (
        <mesh ref={bgPlaneRef} position={[0, 0, -3]}>
          <planeGeometry args={[100, 100]} />
          {project.toneMapping === "neutral"
            ? <meshBasicMaterial color={bgColor} toneMapped={false} />
            : <meshStandardMaterial color={bgColor} roughness={0.8} metalness={0} />}
        </mesh>
      )}
    </Utraxis3D>
    </>
  );
}
