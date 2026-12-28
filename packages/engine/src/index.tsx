/**
 * =============================================================================
 * Utraxis3D — Public API
 * =============================================================================
 *
 * Entry point for the Utraxis 3D engine. Turns text, images, SVGs and model files
 * into one 3D scene, merges material presets with user overrides, and lazy-loads the Three.js
 * scene so the bundle stays lean for server-side rendering.
 *
 * @packageDocumentation
 */

import { Component, useMemo, useRef, useState, useEffect, lazy, Suspense, type ReactNode } from "react";
import { type PaintOp, type PartStyles, type SolidShape, type Utraxis3DProps, defaultProps } from "./types";
import { resolveCopies, resolveShape } from "./arrange";
import { resolveMaterial } from "./materials";
import { useFont, useTextSvg } from "./use-font";
import { useTracedImage } from "./image";
import type { SolidSource } from "./scene";
import { resolveMosaic } from "./mosaic";

function isSvgUrl(value: string): boolean {
  const trimmed = value.trimStart();
  if (trimmed.startsWith("<")) return false;
  return /^(https?:\/\/|\/|\.\/|\.\.\/)/.test(trimmed);
}

function useFetchSvg(url: string | undefined, onError?: (error: Error) => void): string | undefined {
  const [fetched, setFetched] = useState<string | undefined>();
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  useEffect(() => {
    if (!url) { setFetched(undefined); return; }
    const controller = new AbortController();
    fetch(url, { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw new Error(`The SVG could not be loaded (HTTP ${r.status}): ${url}`);
        return r.text();
      })
      .then((text) => {
        // Servers often answer a missing file with an HTML page and a 200
        if (!/<svg[\s>]/i.test(text)) throw new Error(`This URL is not an SVG file: ${url}`);
        setFetched(text);
      })
      .catch((error: Error) => {
        if (controller.signal.aborted) return;
        console.error("[Utraxis 3D]", error);
        setFetched(undefined);
        onErrorRef.current?.(error);
      });
    return () => controller.abort();
  }, [url]);

  return fetched;
}

let webglSupport: boolean | undefined;
function isWebGLAvailable(): boolean {
  if (webglSupport === undefined) {
    try {
      const context = document.createElement("canvas").getContext("webgl2");
      webglSupport = !!context;
      // Browsers cap live contexts per page, so give this one back right away
      context?.getExtension("WEBGL_lose_context")?.loseContext();
    } catch {
      webglSupport = false;
    }
  }
  return webglSupport;
}

interface SceneBoundaryProps {
  fallback: ReactNode;
  onError?: (error: Error) => void;
  children: ReactNode;
}

/** Keeps a WebGL or rendering failure from taking down the host page. */
class SceneBoundary extends Component<SceneBoundaryProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    this.props.onError?.(error);
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/** Renders its children only when WebGL works, and reports it otherwise. */
function WebGLGate({ fallback, onError, children }: SceneBoundaryProps) {
  const [supported, setSupported] = useState<boolean | null>(null);
  useEffect(() => {
    const available = isWebGLAvailable();
    setSupported(available);
    if (!available) onError?.(new Error("WebGL is not available in this browser."));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (supported === null) return null;
  return supported ? children : fallback;
}

const Utraxis3DScene = lazy(() =>
  import("./scene").then((m) => ({ default: m.Utraxis3DScene }))
);

const FALLBACK_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"></svg>`;

export function Utraxis3D(props: Utraxis3DProps) {
  const {
    text,
    font = defaultProps.font,
    textAlign = defaultProps.textAlign,
    letterSpacing = defaultProps.letterSpacing,
    lineHeight = defaultProps.lineHeight,
    svg: svgProp,
    svgString: svgStringProp,
    image,
    imageMode = defaultProps.imageMode,
    imageThreshold,
    imageInvert = defaultProps.imageInvert,
    imageColors = defaultProps.imageColors,
    imageBackground = defaultProps.imageBackground,
    model,
    modelRotation = defaultProps.modelRotation,
    depth = defaultProps.depth,
    smoothness = defaultProps.smoothness,
    bevel,
    edge,
    plate: plateProp,
    finish,
    finishScale,
    finishStrength,
    effect,
    effectStrength,
    color = defaultProps.color,
    svgColors,
    partStyles: partStylesProp,
    toneMapping = defaultProps.toneMapping,
    onPartsChange,
    onPartClick,
    selectedPart,
    mosaic: mosaicProp,
    paint: paintProp,
    paintTool,
    onPaint,
    onPickColor,
    burstKey,
    shape: shapeProp,
    copies: copiesProp,
    showDividers,
    onPartMove,
    solids: solidsProp,
    onSolidChange,
    onSolidsBuilt,
    gizmo,
    onPartChange,
    showAxes,
    material = defaultProps.material,
    metalness,
    roughness,
    opacity,
    wireframe,
    rotationX = defaultProps.rotationX,
    rotationY = defaultProps.rotationY,
    zoom = defaultProps.zoom,
    fov = defaultProps.fov,
    texture,
    textureRepeat = defaultProps.textureRepeat,
    textureRotation = defaultProps.textureRotation,
    textureOffset = defaultProps.textureOffset,
    lightPosition = defaultProps.lightPosition,
    lightIntensity = defaultProps.lightIntensity,
    ambientIntensity = defaultProps.ambientIntensity,
    shadow = defaultProps.shadow,
    studio = defaultProps.studio,
    explode = defaultProps.explode,
    interactive = true,
    cursorOrbit: cursorOrbitProp = defaultProps.cursorOrbit,
    orbitStrength = defaultProps.orbitStrength,
    draggable: draggableProp = defaultProps.draggable,
    scrollZoom: scrollZoomProp = defaultProps.scrollZoom,
    resetOnIdle = defaultProps.resetOnIdle,
    resetDelay = defaultProps.resetDelay,
    resetKey,
    animate = "none",
    animateSpeed = 1,
    animateReverse = false,
    paused = defaultProps.paused,
    intro = defaultProps.intro,
    introDuration = defaultProps.introDuration,
    introFrom = defaultProps.introFrom,
    introTo: introToProp,
    width = defaultProps.width,
    height = defaultProps.height,
    background = defaultProps.background,
    className,
    onReady,
    onSlowDevice,
    onAnimationComplete,
    onLoadingChange,
    onError,
    registerCanvas,
    frameloop,
    dpr,
    fallback = null,
    children,
  } = props;

  const cursorOrbit = interactive ? cursorOrbitProp : false;
  const draggable = interactive ? draggableProp : false;
  const scrollZoom = interactive ? scrollZoomProp : false;

  const containerStyle: React.CSSProperties = {
    width,
    height,
    position: "relative",
    background: "transparent",
  };

  // Often written inline: only rebuild the shape when the content changes
  const stylesKey = JSON.stringify(partStylesProp ?? {});
  const partStyles = useMemo<PartStyles>(() => JSON.parse(stylesKey), [stylesKey]);
  const mosaicKey = JSON.stringify(mosaicProp ?? false);
  const mosaic = useMemo(() => resolveMosaic(JSON.parse(mosaicKey)), [mosaicKey]);
  const paintKey = JSON.stringify(paintProp ?? []);
  const paint = useMemo<PaintOp[]>(() => JSON.parse(paintKey), [paintKey]);

  // One source at a time: model, then image, then svg, then text
  const isRelief = !model && !!image && imageMode === "relief";
  const isTraced = !model && !!image && !isRelief;
  const isBuild = !model && !image && !!solidsProp;
  const solidsKey = JSON.stringify(solidsProp ?? []);
  const solids = useMemo<SolidShape[]>(() => JSON.parse(solidsKey), [solidsKey]);
  const solid = useMemo<SolidSource | undefined>(() => {
    if (model) return { kind: "model", url: model };
    if (isRelief) return { kind: "relief", url: image!, invert: imageInvert };
    return undefined;
  }, [model, isRelief, image, imageInvert]);
  const { svg: tracedSvg, picture } = useTracedImage(
    isTraced ? image : undefined,
    {
      mode: imageMode === "relief" ? "shape" : imageMode,
      threshold: imageThreshold,
      invert: imageInvert,
      colors: imageColors,
      background: imageBackground,
    },
    onError,
    onLoadingChange
  );

  const usesSvg = !solid && !isTraced && !isBuild;
  const loadedFont = useFont(usesSvg && text ? font : "", onError);

  // Resolve svg prop: new `svg` takes priority over deprecated `svgString`
  const rawSvg = svgProp ?? svgStringProp;
  const textSvg = useTextSvg(usesSvg && rawSvg === undefined ? text ?? "" : "", loadedFont, {
    align: textAlign,
    letterSpacing,
    lineHeight,
    styles: partStyles,
  });
  const svgUrl = usesSvg && rawSvg && isSvgUrl(rawSvg) ? rawSvg : undefined;
  const fetchedSvg = useFetchSvg(svgUrl, onError);

  const svgString = useMemo(() => {
    if (solid || isBuild) return "";
    if (isTraced) return tracedSvg;
    // URL is being fetched
    if (svgUrl) return fetchedSvg ?? "";
    // Raw SVG markup
    if (rawSvg !== undefined) return rawSvg;
    return text ? textSvg : FALLBACK_SVG;
  }, [solid, isBuild, isTraced, tracedSvg, text, textSvg, rawSvg, svgUrl, fetchedSvg]);
  const isText = usesSvg && rawSvg === undefined && !!text;
  // Text keeps the shape of its letters when it is bent, unless asked otherwise
  const modelingKey = JSON.stringify(shapeProp ?? {});
  const modeling = useMemo(() => resolveShape({ keepParts: isText, ...JSON.parse(modelingKey) }), [modelingKey, isText]);
  const plateKey = JSON.stringify(plateProp ?? null);
  const plate = useMemo(() => JSON.parse(plateKey) ?? undefined, [plateKey]);
  const copiesKey = JSON.stringify(copiesProp ?? {});
  const copies = useMemo(() => resolveCopies(JSON.parse(copiesKey)), [copiesKey]);
  // Letter sizes are already part of the text layout
  const shapeStyles = useMemo(
    () => isText
      ? Object.fromEntries(Object.entries(partStyles).map(([id, { size: _size, ...style }]) => [id, style]))
      : partStyles,
    [isText, partStyles]
  );

  const materialSettings = useMemo(
    () => resolveMaterial(material, { metalness, roughness, opacity, wireframe }),
    [material, metalness, roughness, opacity, wireframe]
  );

  // Once the scene exists, keep it: going through an empty state must not
  // recreate the WebGL context or replay the intro
  const hasStarted = useRef(false);
  if (svgString || solid || isBuild) hasStarted.current = true;

  if (!hasStarted.current) {
    return <div style={containerStyle} className={className} />;
  }

  return (
    <div style={containerStyle} className={className}>
      <SceneBoundary fallback={fallback} onError={onError}>
      <WebGLGate fallback={fallback} onError={onError}>
      <Suspense fallback={null}>
        <Utraxis3DScene
          svgString={svgString}
          solid={solid}
          solids={isBuild ? solids : undefined}
          onSolidChange={onSolidChange}
          onSolidsBuilt={onSolidsBuilt}
          gizmo={gizmo}
          onPartChange={onPartChange}
          showAxes={showAxes}
          modelRotation={modelRotation}
          depth={depth}
          smoothness={smoothness}
          color={color}
          materialSettings={materialSettings}
          rotationX={rotationX}
          rotationY={rotationY}
          zoom={zoom}
          fov={fov}
          texture={texture}
          textureRepeat={textureRepeat}
          textureRotation={textureRotation}
          textureOffset={textureOffset}
          lightPosition={lightPosition}
          lightIntensity={lightIntensity}
          ambientIntensity={ambientIntensity}
          shadow={shadow}
          studio={studio}
          explode={explode}
          cursorOrbit={cursorOrbit}
          orbitStrength={orbitStrength}
          draggable={draggable}
          scrollZoom={scrollZoom}
          resetOnIdle={resetOnIdle}
          resetDelay={resetDelay}
          resetKey={resetKey}
          animate={animate}
          animateSpeed={animateSpeed}
          animateReverse={animateReverse}
          intro={intro}
          introDuration={introDuration}
          introFrom={introFrom}
          introTo={{ ...defaultProps.introTo, ...introToProp, zoom: introToProp?.zoom ?? zoom }}
          background={background}
          onReady={onReady}
          onSlowDevice={onSlowDevice}
          onAnimationComplete={onAnimationComplete}
          onLoadingChange={onLoadingChange}
          registerCanvas={registerCanvas}
          bevel={bevel}
          edge={edge}
          plate={plate}
          finish={finish}
          finishScale={finishScale}
          finishStrength={finishStrength}
          effect={effect}
          effectStrength={effectStrength}
          svgColors={isTraced ? imageMode === "colors" : svgColors ?? (isText || defaultProps.svgColors)}
          picture={picture}
          partStyles={shapeStyles}
          selectedPart={selectedPart}
          onPartsChange={onPartsChange}
          onPartClick={onPartClick}
          mosaic={mosaic}
          paint={paint}
          modeling={modeling}
          copies={copies}
          showDividers={showDividers}
          onPartMove={onPartMove}
          paintTool={paintTool}
          onPaint={onPaint}
          onPickColor={onPickColor}
          burstKey={burstKey}
          toneMapping={toneMapping}
          paused={paused}
          frameloop={frameloop}
          dpr={dpr}
          onError={onError}
        >
          {children}
        </Utraxis3DScene>
      </Suspense>
      </WebGLGate>
      </SceneBoundary>
    </div>
  );
}

// Types
export { FINISHES, EFFECTS } from "./finish";
export { PATTERNS } from "./patterns";
export { SOLID_KINDS, SOLID_SIZE, MAX_SOLIDS, OPENINGS, SIDES, defaultSolid, fillSolid, gearModule, nextSolidId, thickestWall } from "./solids";
export { SCULPT_MODES } from "./sculpt";
export { PLATE_PART, defaultPlate, resolvePlate } from "./plate";
export type {
  Utraxis3DProps, MaterialPreset, PartInfo, PartStyle, PartStyles,
  MosaicSettings, MosaicReaction, MosaicMotion, PieceShape, PaintOp, PaintTool,
  SculptMode, StrokeShape, FillPattern, PatternKind, PlateSettings, FinishKind, EffectKind,
  ShapeSettings, CopySettings, CopyLayout, SolidKind, SolidShape, GizmoMode,
} from "./types";
export { defaultShape, defaultCopies, fillShape, fillCopies, resolveShape, resolveCopies } from "./arrange";
export type { ResolvedShape, ResolvedCopies } from "./arrange";
export { defaultMosaic, resolveMosaic } from "./mosaic";
export { textureSampler } from "./surface";
export { defaultProps } from "./types";

// Scene internals
export {
  Utraxis3DScene,
  ExtrudedSVG,
  useExtrudedGeometry,
  MESH_NAME,
  SHAPE_NAME,
  SHADOW_NAME,
  SELECTION_NAME,
} from "./scene";
export type {
  Utraxis3DSceneProps,
  ExtrudedSVGProps,
  ExtrudedGeometryResult,
  ExtrudedGeometryOptions,
  SolidSource,
} from "./scene";

export { assetPaths } from "./asset-paths";
export { studioOf } from "./studio";
export type { StudioHandle } from "./studio";

// Images
export { traceImage } from "./trace";
export type { PixelImage, TraceOptions } from "./trace";
export { loadPixels } from "./image";

// Controls
export {
  IntroAnimation,
  LoopAnimation,
  SmoothControls,
  introComplete,
  getAnimationCycle,
} from "./controls";
export type {
  AnimationType,
  IntroAnimationProps,
  LoopAnimationProps,
  SmoothControlsProps,
} from "./controls";

// Materials
export { materialPresets, resolveMaterial } from "./materials";
export type { MaterialSettings } from "./materials";

// Font utilities
export { fonts, isEmoji, loadFont, useFont, loadMissingGlyphs, splitLetters, textToSvg, useTextSvg } from "./use-font";
export type { TextLayoutOptions } from "./use-font";
