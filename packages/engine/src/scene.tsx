/**
 * =============================================================================
 * 3D Scene
 * =============================================================================
 *
 * Core rendering pipeline. Turns extruded SVGs, reliefs and models into a lit,
 * textured mesh inside a React Three Fiber <Canvas> with environment lighting, contact
 * shadows, and smooth controls. Renders on demand, sleeps while off-screen,
 * and lowers its resolution on devices that can't keep up.
 *
 * @packageDocumentation
 */

// Suppress THREE.Clock deprecation warning from R3F internals (fixed when R3F updates to THREE.Timer)
const _origWarn = console.warn;
console.warn = (...args: unknown[]) => {
  if (typeof args[0] === "string" && args[0].includes("THREE.Clock")) return;
  _origWarn.apply(console, args);
};

import { useRef, useMemo, useEffect, useLayoutEffect, useState, useCallback, useDeferredValue } from "react";
import { Canvas, useThree, useFrame, type ThreeEvent } from "@react-three/fiber";
import { ContactShadows, Environment } from "@react-three/drei";
import * as THREE from "three";
import type { MaterialSettings } from "./materials";
import { arrange, PART_STRIDE, type Arranged, type Placement, type ResolvedCopies, type ResolvedShape } from "./arrange";
import { BuiltObject, type SolidsInfo } from "./build-view";
import { PartDrag } from "./drag";
import { PartGizmo } from "./gizmo";
import { Guides } from "./guides";
import { Effects } from "./effects";
import type { ResolvedMosaic } from "./mosaic";
import { Studio } from "./studio";
import { MESH_NAME, SELECTION_NAME, SHADOW_NAME, SHAPE_NAME } from "./names";
import { GOLD, SurfaceMaterial } from "./surface-material";
import { boundsOfPart, partHit, placed, SelectionFrame, useArranged, usePartClick, usePlacedTexture, usePlacement, useReportParts } from "./shape-common";
import { ShapeLook, useLookedMaterials, type LookSettings } from "./look";
import { resolvePlate } from "./plate";
import {
  buildSvgGeometry,
  applyColors,
  applyShape,
  getExtrusionDepth,
  getPartBounds,
  partOfVertex,
  type SvgGeometry,
} from "./geometry";
import type { GizmoMode, PaintOp, PaintTool, PartInfo, PartStyle, PartStyles, PlateSettings, SolidShape } from "./types";
import { getAnimationCycle } from "./types";
import { loadPixels, PICTURE_SIZE, type Picture } from "./image";
import type { Solid, ReliefOptions } from "./solid";
import type { PixelImage } from "./trace";
import {
  SmoothControls,
  IntroAnimation,
  LoopAnimation,
  type AnimationType,
  Pace,
} from "./controls";

// ---------------------------------------------------------------------------
// ExtrudedSVG
// ---------------------------------------------------------------------------

export interface ExtrudedSVGProps {
  svgString: string;
  depth: number;
  smoothness: number;
  color: string;
  materialSettings: MaterialSettings;
  rotationX: number;
  rotationY: number;
  groupRef: React.RefObject<THREE.Group | null>;
  texture?: string;
  textureRepeat?: number | [number, number];
  textureRotation?: number;
  textureOffset?: [number, number];
  onLoadingChange?: (loading: boolean, progress: number) => void;
  bevel?: number;
  edge?: "round" | "flat" | "cove";
  plate?: PlateSettings;
  svgColors?: boolean;
  /** Picture projected on the shape, instead of `texture` */
  picture?: Picture;
  partStyles?: PartStyles;
  selectedPart?: number | null;
  onPartsChange?: (parts: PartInfo[]) => void;
  onPartClick?: (id: number | null) => void;
  onError?: (error: Error) => void;
  /** Rebuild the shape out of small pieces */
  mosaic?: ResolvedMosaic | null;
  paint?: PaintOp[];
  paintTool?: PaintTool | null;
  onPaint?: (...ops: PaintOp[]) => void;
  onPickColor?: (color: string) => void;
  burstKey?: number;
  /** Bend the shape */
  modeling?: ResolvedShape | null;
  /** Repeat the shape */
  copies?: ResolvedCopies | null;
  showDividers?: boolean;
  onPartMove?: (id: number, x: number, y: number) => void;
  /** Handles on the selected part */
  gizmo?: GizmoMode | null;
  onPartChange?: (id: number, change: PartStyle) => void;
  /** Floor grid and X, Y, Z axes */
  showAxes?: boolean;
}

const NO_PAINT: PaintOp[] = [];
/** Degrees to radians */
const radians = (degrees = 0) => (degrees * Math.PI) / 180;

/** A new value each time one of these changes. */
function useRevision(...values: unknown[]) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => ({}), values);
}

// ---------------------------------------------------------------------------
// useExtrudedGeometry — geometry computation hook
// Rebuilds only when the artwork or its quality changes; depth is applied in
// place, so animating or dragging it stays instant.
// ---------------------------------------------------------------------------

export interface ExtrudedGeometryResult {
  geometries: THREE.BufferGeometry[];
  center: THREE.Vector3;
  baseScale: number;
  source: SvgGeometry | null;
}

export interface ExtrudedGeometryOptions {
  /** Bevel size 0–1. Undefined uses the automatic bevel. */
  bevel?: number;
  edge?: "round" | "flat" | "cove";
  plate?: PlateSettings;
  /** Bake the SVG's own colors as vertex colors */
  svgColors?: boolean;
  /** Color of `currentColor` paths when `svgColors` is on */
  color?: string;
  styles?: PartStyles;
  /** Space covered by a picture, in SVG units */
  picture?: { width: number; height: number };
  /** The surface has its own colors: parts only tint it */
  textured?: boolean;
  onError?: (error: Error) => void;
}

export function useExtrudedGeometry(
  svgString: string,
  depth: number,
  smoothness: number,
  { bevel, edge, plate, svgColors = false, color = "#ffffff", styles, picture, textured = false, onError }: ExtrudedGeometryOptions = {}
): ExtrudedGeometryResult & { loading: boolean; progress: number; cancel: () => void } {
  const [source, setSource] = useState<SvgGeometry | null>(null);
  const [status, setStatus] = useState({ loading: false, progress: 0 });
  const cancelRef = useRef<() => void>(() => {});
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  // A plate has a color of its own
  const plateKey = JSON.stringify(resolvePlate(plate));
  const hasColors = !textured && (svgColors || plateKey !== "null") || Object.values(styles ?? {}).some((style) => style.color);
  const pictureWidth = picture?.width;
  const pictureHeight = picture?.height;

  useEffect(() => {
    if (!svgString) {
      setSource(null);
      setStatus({ loading: false, progress: 0 });
      return;
    }

    let cancelled = false;
    cancelRef.current = () => {
      cancelled = true;
      setStatus((s) => ({ ...s, loading: false }));
    };
    setStatus({ loading: true, progress: 0 });

    buildSvgGeometry(
      svgString,
      {
        smoothness,
        bevel,
        edge,
        plate: JSON.parse(plateKey) ?? undefined,
        layered: hasColors,
        picture: pictureWidth && pictureHeight ? { width: pictureWidth, height: pictureHeight } : undefined,
      },
      {
        isCancelled: () => cancelled,
        onProgress: (progress) => { if (!cancelled) setStatus({ loading: true, progress }); },
      }
    )
      .then((next) => {
        if (cancelled) {
          next?.geometry.dispose();
          return;
        }
        setSource(next);
        setStatus({ loading: false, progress: 100 });
      })
      .catch((cause: unknown) => {
        if (cancelled) return;
        const error = cause instanceof Error ? cause : new Error(String(cause));
        console.error("[Utraxis 3D] Could not build the 3D shape:", error);
        setSource(null);
        setStatus({ loading: false, progress: 0 });
        onErrorRef.current?.(error);
      });

    return () => { cancelled = true; };
  }, [svgString, smoothness, bevel, edge, plateKey, hasColors, pictureWidth, pictureHeight]);

  useEffect(() => () => source?.geometry.dispose(), [source]);

  // Written before the mesh is drawn, so depth and position always match
  useLayoutEffect(() => {
    if (source) applyShape(source, depth, styles);
  }, [source, depth, styles]);

  useLayoutEffect(() => {
    if (!source) return;
    applyColors(source, hasColors
      ? { original: svgColors && !textured, main: textured ? "#ffffff" : color, styles }
      : null);
  }, [source, hasColors, svgColors, textured, color, styles]);

  const result = useMemo<ExtrudedGeometryResult>(() => {
    if (!source) return { geometries: [], center: new THREE.Vector3(), baseScale: 1, source };
    const length = getExtrusionDepth(source, depth);
    const front = source.level ? 0 : length;
    const largest = Math.max(source.sizeX, source.sizeY, front + source.back + source.extraDepth);
    return {
      geometries: [source.geometry],
      center: new THREE.Vector3(source.centerX, source.centerY, (front - source.back) / 2),
      baseScale: largest > 0 ? 4 / largest : 1,
      source,
    };
  }, [source, depth]);

  const cancel = useCallback(() => cancelRef.current(), []);

  return { ...result, ...status, cancel };
}

/** Show raw pixels as a texture. */
function usePictureTexture(image: PixelImage | undefined): THREE.Texture | null {
  const maxAnisotropy = useThree((s) => s.gl.capabilities.getMaxAnisotropy());
  const texture = useMemo(() => {
    if (!image) return null;
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    canvas.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(image.data), image.width, image.height), 0, 0);
    const result = new THREE.CanvasTexture(canvas);
    result.colorSpace = THREE.SRGBColorSpace;
    result.anisotropy = maxAnisotropy;
    return result;
  }, [image, maxAnisotropy]);
  useEffect(() => () => texture?.dispose(), [texture]);
  return texture;
}

// ---------------------------------------------------------------------------
// Extruded artwork
// ---------------------------------------------------------------------------

export function ExtrudedSVG({
  svgString,
  depth,
  smoothness,
  color,
  materialSettings,
  rotationX,
  rotationY,
  groupRef,
  texture: textureUrl,
  textureRepeat = 1,
  textureRotation = 0,
  textureOffset = [0, 0],
  onLoadingChange,
  bevel,
  edge,
  plate,
  svgColors = false,
  picture,
  partStyles,
  selectedPart,
  onPartsChange,
  onPartClick,
  onError,
  mosaic = null,
  paint = NO_PAINT,
  paintTool,
  onPaint,
  onPickColor,
  burstKey,
  modeling = null,
  copies = null,
  showDividers,
  onPartMove,
  gizmo,
  onPartChange,
  showAxes,
}: ExtrudedSVGProps) {
  const pictureTexture = usePictureTexture(picture?.image);
  const placedTexture = usePlacedTexture(picture ? undefined : textureUrl, textureRepeat, textureRotation, textureOffset, onError);
  const texture = pictureTexture ?? placedTexture;

  const { geometries, center, baseScale, source, loading, progress } = useExtrudedGeometry(svgString, depth, smoothness, {
    bevel,
    edge,
    plate,
    svgColors,
    color: materialSettings.preset === "gold" ? GOLD : color,
    styles: partStyles,
    picture,
    textured: !!texture,
    onError,
  });
  useReportParts(source?.parts, onPartsChange);
  const handleClick = usePartClick(onPartClick, partHit);

  // SmoothControls eases towards the rotation props, so only seed them here
  const [initialRotation] = useState<[number, number, number]>([rotationX, rotationY, 0]);
  const useVertexColors = ((svgColors || !!resolvePlate(plate) && !picture) && !texture)
    || Object.values(partStyles ?? {}).some((style) => style.color);

  const onLoadingChangeRef = useRef(onLoadingChange);
  onLoadingChangeRef.current = onLoadingChange;
  useEffect(() => {
    onLoadingChangeRef.current?.(loading, progress);
  }, [loading, progress]);

  const meshData = useMemo(() => source && {
    partOf: (vertex: number) => partOfVertex(source, vertex) ?? 0,
    // The shape mirrors Y, so turning anticlockwise on screen is clockwise here
    turnOf: (part: number) => -radians(partStyles?.[part]?.turn),
  }, [source, partStyles]);

  // SVG coordinates point down
  const arranged = useArranged(
    source && meshData && (modeling || copies)
      ? () => arrange([{ geometry: source.geometry, partOf: meshData.partOf }], { shape: modeling, copies, up: -1 })
      : null,
    useRevision(source, depth, partStyles, useVertexColors, svgColors, color, materialSettings.preset, !!texture, modeling, copies)
  );
  const place = usePlacement(arranged);
  const middle = arranged?.center ?? center;
  const scale = arranged ? 4 / arranged.largest : baseScale;

  const selection = useMemo(() => {
    if (!source || selectedPart == null || !source.parts.some(({ id }) => id === selectedPart)) return null;
    if (!arranged) return getPartBounds(source, selectedPart, depth, partStyles?.[selectedPart]);
    const [{ geometry, partOf }] = arranged.geometries;
    return boundsOfPart(geometry, partOf, selectedPart);
  }, [source, arranged, selectedPart, depth, partStyles]);

  const revision = useRevision(source, depth, partStyles, useVertexColors, svgColors, color, materialSettings.preset, texture, arranged,
    JSON.stringify([textureRepeat, textureRotation, textureOffset]));
  const material = <SurfaceMaterial settings={materialSettings} color={color} texture={texture} vertexColors={useVertexColors} />;

  return (
    <group
      ref={groupRef}
      name={SHAPE_NAME}
      rotation={initialRotation}
      scale={[scale, -scale, scale]}
    >
      <group position={[-middle.x, -middle.y, -middle.z]}>
        {arranged && meshData
          ? arranged.copies.flatMap((matrix, k) => arranged.geometries.map(({ geometry, partOf }, i) => (
              <mesh
                key={`copy-${k}-${i}`}
                name={MESH_NAME}
                geometry={geometry}
                {...placed(matrix)}
                onClick={handleClick}
                userData={{
                  partOf: (vertex: number) => partOf(vertex) + k * PART_STRIDE,
                  turnOf: meshData.turnOf,
                  place,
                }}
              >
                {material}
              </mesh>
            )))
          : geometries.map((geometry, i) => (
              <mesh key={i} name={MESH_NAME} geometry={geometry} onClick={handleClick} userData={meshData ?? undefined}>
                {material}
              </mesh>
            ))}
        {selection && (arranged
          ? <group {...placed(arranged.copies[0])}><SelectionFrame bounds={selection} /></group>
          : <SelectionFrame bounds={selection} />)}
      </group>
      {onPartMove && source && !arranged && !paintTool && (
        <PartDrag groupRef={groupRef} selected={selectedPart ?? null} styles={partStyles} unit={source.flatSize} up={-1} onMove={onPartMove} />
      )}
      <group position={[-middle.x, -middle.y, -middle.z]}>
        {gizmo && onPartChange && source && selection && !arranged && !paintTool && selectedPart != null && (
          <PartGizmo
            mode={gizmo}
            center={selection.getCenter(new THREE.Vector3())}
            mirrored
            unit={source.flatSize}
            style={partStyles?.[selectedPart] ?? {}}
            onChange={(change) => onPartChange(selectedPart, change)}
          />
        )}
      </group>
      {showAxes && source && !arranged && (
        // The floor is under the artwork, Z up, in the mirrored coordinates of the shape
        <group position={[0, source.sizeY / 2, 0]} scale={[1, -1, 1]}>
          <group rotation={[-Math.PI / 2, 0, 0]}>
            <Guides span={source.flatSize * 1.4} step={source.flatSize / 10} />
          </group>
        </group>
      )}
      <Effects
        shapeKey={source}
        showDividers={showDividers}
        revision={revision}
        mosaic={mosaic}
        paint={paint}
        paintTool={paintTool}
        onPaint={onPaint}
        onPickColor={onPickColor}
        onPartClick={onPartClick}
        burstKey={burstKey}
        materialSettings={materialSettings}
      />
    </group>
  );
}

// ---------------------------------------------------------------------------
// SolidObject — imported models and image reliefs
// ---------------------------------------------------------------------------

export type SolidSource =
  | { kind: "model"; url: string }
  | { kind: "relief"; url: string; invert: boolean };

async function fetchModel(url: string, signal: AbortSignal): Promise<Solid> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`The model could not be loaded (HTTP ${response.status}).`);
  const [buffer, { loadSolid }] = await Promise.all([response.arrayBuffer(), import("./solid")]);
  const isFile = /^(data|blob):/.test(url);
  return loadSolid(buffer, isFile ? "" : new URL(".", new URL(url, window.location.href)).href);
}

function useSolid(
  source: SolidSource,
  depth: number,
  smoothness: number,
  onError?: (error: Error) => void
): { solid: Solid | null; picture?: PixelImage; loading: boolean } {
  type Loaded = { solid: Solid } | { picture: PixelImage; build: (options: ReliefOptions) => Solid };
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loading, setLoading] = useState(true);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  const { kind, url } = source;

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true);
    const load: Promise<Loaded> = kind === "model"
      ? fetchModel(url, signal).then((solid) => ({ solid }))
      : Promise.all([loadPixels(url, PICTURE_SIZE), import("./solid")]).then(([image, { buildRelief }]) => ({
          picture: image,
          build: (options: ReliefOptions) => buildRelief(image, options),
        }));
    load
      .then((next) => {
        if (signal.aborted) {
          if ("solid" in next) next.solid.dispose();
          return;
        }
        setLoaded(next);
        setLoading(false);
        if ("solid" in next && next.solid.missing.length > 0) {
          onErrorRef.current?.(new Error(`Some textures are missing: ${next.solid.missing.slice(0, 3).join(", ")}. Add them together with the model.`));
        }
      })
      .catch((cause: unknown) => {
        if (signal.aborted) return;
        const error = cause instanceof Error ? cause : new Error(String(cause));
        console.error("[Utraxis 3D]", error);
        setLoaded(null);
        setLoading(false);
        onErrorRef.current?.(error);
      });
    return () => controller.abort();
  }, [kind, url]);

  // Reliefs are rebuilt when their settings change; models never are
  const invert = source.kind === "relief" && source.invert;
  const build = loaded && "build" in loaded ? loaded.build : null;
  const slowDepth = useDeferredValue(depth);
  const slowSmoothness = useDeferredValue(smoothness);
  const relief = useMemo(
    () => build?.({ depth: slowDepth, smoothness: slowSmoothness, invert }) ?? null,
    [build, slowDepth, slowSmoothness, invert]
  );
  const solid = loaded && "solid" in loaded ? loaded.solid : relief;
  useEffect(() => () => solid?.dispose(), [solid]);

  return { solid, picture: loaded && "picture" in loaded ? loaded.picture : undefined, loading };
}

/** Where a model piece goes: sized around its center, turned towards the viewer, then moved. */
function placePart(geometry: THREE.BufferGeometry, { size = 1, x = 0, y = 0, turn = 0, stretchX = 1, stretchY = 1 }: PartStyle, view: THREE.Quaternion, largest: number) {
  const center = geometry.boundingBox!.getCenter(new THREE.Vector3());
  // `view` takes the model upright: moves and turns are given as seen on screen
  const back = view.clone().invert();
  const quaternion = back.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), radians(turn))).multiply(view);
  const move = new THREE.Vector3(x * largest, y * largest, 0).applyQuaternion(back);
  // Stretching is given across and up the screen: find which sides of the piece that is
  const [sx, sy, sz] = new THREE.Vector3(stretchX, stretchY, 1).applyQuaternion(back).toArray().map(Math.abs);
  const scale = new THREE.Vector3(sx, sy, sz).multiplyScalar(size);
  const position = center.clone().add(move).sub(center.multiply(scale).applyQuaternion(quaternion));
  return { position, quaternion, scale };
}

interface SolidObjectProps extends Omit<ExtrudedSVGProps, "svgString" | "bevel" | "edge" | "plate" | "svgColors" | "picture"> {
  source: SolidSource;
  modelRotation: [number, number, number];
  /** Show the materials of the file instead of the chosen one */
  originalColors: boolean;
}

/** A piece of a model with its own finish, in another color. */
function TintedMesh({ original, color, ...mesh }: { original: THREE.Material; color: string } & React.ComponentProps<"mesh">) {
  const material = useMemo(() => {
    const copy = original.clone() as THREE.MeshStandardMaterial;
    // A clone leaves the additions to the shader behind
    copy.onBeforeCompile = original.onBeforeCompile;
    copy.customProgramCacheKey = original.customProgramCacheKey;
    copy.map = null;
    copy.vertexColors = false;
    return copy;
  }, [original]);
  const invalidate = useThree((state) => state.invalidate);
  useLayoutEffect(() => {
    material.color.set(color);
    invalidate();
  }, [material, color, invalidate]);
  useEffect(() => () => material.dispose(), [material]);
  return <mesh {...mesh} material={material} dispose={null} />;
}

function SolidObject({
  source,
  modelRotation,
  originalColors,
  depth,
  smoothness,
  color,
  materialSettings,
  rotationX,
  rotationY,
  groupRef,
  texture: textureUrl,
  textureRepeat = 1,
  textureRotation = 0,
  textureOffset = [0, 0],
  onLoadingChange,
  partStyles,
  selectedPart,
  onPartsChange,
  onPartClick,
  onError,
  mosaic = null,
  paint = NO_PAINT,
  paintTool,
  onPaint,
  onPickColor,
  burstKey,
  modeling = null,
  copies = null,
  showDividers,
  onPartMove,
  gizmo,
  onPartChange,
  showAxes,
}: SolidObjectProps) {
  // One object for good: the baked paint is written on it
  const upright = source.kind === "model";
  const userData = useMemo(() => ({ upright }), [upright]);
  const { solid, picture, loading } = useSolid(source, depth, smoothness, onError);
  const placedTexture = usePlacedTexture(textureUrl, textureRepeat, textureRotation, textureOffset, onError);
  const pictureTexture = usePictureTexture(originalColors && !textureUrl ? picture : undefined);
  const texture = placedTexture ?? pictureTexture;
  useReportParts(solid?.info, onPartsChange);
  const handleClick = usePartClick(onPartClick, partHit);
  const invalidate = useThree((state) => state.invalidate);

  // glTF counts texture rows from the top, every other format from the bottom
  const flipY = !solid?.uvFromTop;
  useLayoutEffect(() => {
    if (!texture || texture.flipY === flipY) return;
    texture.flipY = flipY;
    texture.needsUpdate = true;
    invalidate();
  }, [texture, flipY, invalidate]);

  const [initialRotation] = useState<[number, number, number]>([rotationX, rotationY, 0]);
  const onLoadingChangeRef = useRef(onLoadingChange);
  onLoadingChangeRef.current = onLoadingChange;
  useEffect(() => {
    onLoadingChangeRef.current?.(loading, loading ? 0 : 100);
  }, [loading]);

  const largest = solid ? Math.max(solid.size.x, solid.size.y, solid.size.z) : 1;
  const scale = 4 / largest;
  const view = useMemo(() => new THREE.Quaternion().setFromEuler(new THREE.Euler(...modelRotation)), [modelRotation[0], modelRotation[1], modelRotation[2]]);
  const shown = solid?.parts
    .map((part, id) => ({ ...part, id, style: partStyles?.[id] ?? {} }))
    .filter(({ style }) => !style.hidden) ?? [];
  const arranged = useArranged(
    solid && shown.length > 0 && (modeling || copies)
      ? () => arrange(shown.map(({ geometry, id, style }) => {
          const { position, quaternion, scale: size } = placePart(geometry, style, view, largest);
          const turned = new THREE.Matrix4().makeRotationFromQuaternion(view);
          return { geometry, matrix: turned.multiply(new THREE.Matrix4().compose(position, quaternion, size)), partOf: () => id };
        }), { shape: modeling, copies, up: 1 })
      : null,
    useRevision(solid, partStyles, view, modeling, copies)
  );
  const place = usePlacement(arranged);
  const bentScale = arranged ? 4 / arranged.largest : scale;

  const originals = useMemo(() => (solid ? solid.parts.map((part) => part.material ?? undefined) : []), [solid]);
  const looked = useLookedMaterials(originals);
  const revision = useRevision(solid, looked, partStyles, color, originalColors, texture, view, materialSettings.preset, arranged,
    JSON.stringify([textureRepeat, textureRotation, textureOffset, flipY]));
  const selected = solid && selectedPart != null ? solid.parts[selectedPart] : undefined;

  /** One piece of the model, with the finish it should have */
  const piece = (
    key: string,
    { id, style }: (typeof shown)[number],
    placement: React.ComponentProps<"mesh">
  ) => {
    const { color: ownColor } = style;
    const material = looked[id];
    if (originalColors && material && !texture) {
      return ownColor
        ? <TintedMesh key={`tinted-${key}`} {...placement} original={material as THREE.Material} color={ownColor} />
        : <mesh key={`original-${key}`} {...placement} material={material} dispose={null} />;
    }
    return (
      <mesh key={`${key}-${id}`} {...placement}>
        <SurfaceMaterial settings={materialSettings} color={ownColor ?? color} texture={ownColor ? null : texture} side={THREE.DoubleSide} />
      </mesh>
    );
  };

  return (
    <group
      ref={groupRef}
      name={SHAPE_NAME}
      userData={userData}
      rotation={initialRotation}
      scale={bentScale}
    >
      {arranged ? (
        <group position={[-arranged.center.x, -arranged.center.y, -arranged.center.z]}>
          {arranged.copies.flatMap((matrix, k) => arranged.geometries.map(({ geometry }, i) => {
            const part = shown[i];
            if (!part) return null;
            return piece(`copy-${k}-${i}`, part, {
              name: MESH_NAME,
              geometry,
              ...placed(matrix),
              userData: {
                part: part.id + k * PART_STRIDE,
                partOf: () => part.id + k * PART_STRIDE,
                turnOf: () => radians(part.style.turn),
                place,
              },
              onClick: handleClick,
            });
          }))}
          {selectedPart != null && shown.some(({ id }) => id === selectedPart) && arranged.geometries[shown.findIndex(({ id }) => id === selectedPart)] && (
            <group {...placed(arranged.copies[0])}>
              <SelectionFrame bounds={arranged.geometries[shown.findIndex(({ id }) => id === selectedPart)].geometry.boundingBox!} />
            </group>
          )}
        </group>
      ) : (
        <group rotation={modelRotation}>
          {shown.map((part) => piece(String(part.id), part, {
            name: MESH_NAME,
            geometry: part.geometry,
            ...placePart(part.geometry, part.style, view, largest),
            userData: { part: part.id, turnOf: () => radians(part.style.turn) },
            onClick: handleClick,
          }))}
          {selected && (
            <group {...placePart(selected.geometry, partStyles?.[selectedPart!] ?? {}, view, largest)}>
              <SelectionFrame bounds={selected.geometry.boundingBox!} />
            </group>
          )}
        </group>
      )}
      {onPartMove && solid && !arranged && !paintTool && (
        <PartDrag groupRef={groupRef} selected={selectedPart ?? null} styles={partStyles} unit={largest} up={1} onMove={onPartMove} />
      )}
      {gizmo && onPartChange && selected && !arranged && !paintTool && selectedPart != null && (
        <PartGizmo
          mode={gizmo}
          center={(() => {
            const { position, quaternion, scale: size } = placePart(selected.geometry, partStyles?.[selectedPart] ?? {}, view, largest);
            return selected.geometry.boundingBox!.getCenter(new THREE.Vector3())
              .multiply(size).applyQuaternion(quaternion).add(position).applyQuaternion(view);
          })()}
          unit={largest}
          style={partStyles?.[selectedPart] ?? {}}
          onChange={(change) => onPartChange(selectedPart, change)}
        />
      )}
      {showAxes && solid && !arranged && (
        <group position={[0, -solid.size.clone().applyQuaternion(view).toArray().map(Math.abs)[1] / 2, 0]}>
          <group rotation={[-Math.PI / 2, 0, 0]}>
            <Guides span={largest * 1.4} step={largest / 10} />
          </group>
        </group>
      )}
      <Effects
        shapeKey={solid}
        showDividers={showDividers}
        revision={revision}
        mosaic={mosaic}
        paint={paint}
        paintTool={paintTool}
        onPaint={onPaint}
        onPickColor={onPickColor}
        onPartClick={onPartClick}
        burstKey={burstKey}
        materialSettings={materialSettings}
      />
    </group>
  );
}

// ---------------------------------------------------------------------------
// ReadyNotifier
// ---------------------------------------------------------------------------

function ReadyNotifier({ onReady }: { onReady?: () => void }) {
  const readyFired = useRef(false);
  const { gl } = useThree();

  // Reveal canvas after first frame is drawn
  useFrame(() => {
    if (!readyFired.current) {
      readyFired.current = true;
      const wrapper = gl.domElement.parentElement;
      if (wrapper) wrapper.style.visibility = "visible";
      onReady?.();
    }
  });

  return null;
}

// ---------------------------------------------------------------------------
// ToneMapping — how light is turned into the colors of the screen
// ---------------------------------------------------------------------------

export type ToneMappingName = "filmic" | "neutral";

/** With the default lights, brings a surface that faces the camera to its own color */
const NEUTRAL_EXPOSURE = 1.45;

function ToneMapping({ type }: { type: ToneMappingName }) {
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  useLayoutEffect(() => {
    gl.toneMapping = type === "neutral" ? THREE.NeutralToneMapping : THREE.ACESFilmicToneMapping;
    gl.toneMappingExposure = type === "neutral" ? NEUTRAL_EXPOSURE : 1.2;
    invalidate();
  }, [gl, type, invalidate]);
  return null;
}

// ---------------------------------------------------------------------------
// CameraFov — keeps the camera in sync with the `fov` prop
// ---------------------------------------------------------------------------

function CameraFov({ fov }: { fov: number }) {
  const camera = useThree((s) => s.camera);
  const invalidate = useThree((s) => s.invalidate);

  useLayoutEffect(() => {
    if (!(camera instanceof THREE.PerspectiveCamera) || camera.fov === fov) return;
    camera.fov = fov;
    camera.updateProjectionMatrix();
    invalidate();
  }, [camera, fov, invalidate]);

  return null;
}

// ---------------------------------------------------------------------------
// AdaptiveQuality — trades resolution for smoothness on slow devices
// ---------------------------------------------------------------------------

const SAMPLE_FRAMES = 45;
const SLOW_FRAME = 1 / 38;
const MIN_QUALITY = 0.6;
/** Without a graphics card, most of the time goes to other things than pixels */
const CRAWLING_QUALITY = 0.8;

function AdaptiveQuality({ quality, onChange }: { quality: number; onChange: (quality: number) => void }) {
  const sample = useRef({ skip: 60, frames: 0, time: 0 });
  const previousAverage = useRef<number | null>(null);
  const done = useRef(false);

  useFrame((_, delta) => {
    if (done.current) return;
    const s = sample.current;
    // Shader compilation and wake-ups say nothing about sustained speed
    if (s.skip > 0) { s.skip--; return; }
    if (delta > 0.25) return;
    s.frames++;
    s.time += delta;
    if (s.frames < SAMPLE_FRAMES) return;

    const average = s.time / s.frames;
    sample.current = { skip: 10, frames: 0, time: 0 };

    if (previousAverage.current !== null && average > previousAverage.current * 0.92) {
      // Fewer pixels didn't help (e.g. a 30 Hz power-saving mode): undo
      done.current = true;
      onChange(1);
      return;
    }
    if (average <= SLOW_FRAME) return;
    if (quality <= MIN_QUALITY) { done.current = true; return; }
    previousAverage.current = average;
    onChange(Math.max(MIN_QUALITY, quality * 0.8));
  });

  return null;
}

/** For a device that was too slow at first: a hard start is not a slow device. */
function Recovery({ onQuick }: { onQuick: () => void }) {
  const pace = useRef(new Pace());
  useFrame((_, delta) => {
    if (pace.current.read(delta) === "quick") onQuick();
  });
  return null;
}

// ---------------------------------------------------------------------------
// Utraxis3DScene
// ---------------------------------------------------------------------------

export { MESH_NAME, SELECTION_NAME, SHADOW_NAME, SHAPE_NAME };

const MOVING_EFFECTS: LookSettings["effect"][] = ["wave", "ripple", "jelly", "glitch"];

export interface Utraxis3DSceneProps {
  svgString: string;
  /** Shown instead of `svgString` when given */
  solid?: SolidSource;
  /** Basic solids and holes, shown instead of `svgString` when given */
  solids?: SolidShape[];
  onSolidChange?: React.ComponentProps<typeof BuiltObject>["onSolidChange"];
  onSolidsBuilt?: (info: SolidsInfo) => void;
  modelRotation?: [number, number, number];
  depth: number;
  smoothness: number;
  color: string;
  materialSettings: MaterialSettings;
  rotationX: number;
  rotationY: number;
  zoom: number;
  fov: number;
  texture?: string;
  textureRepeat?: number | [number, number];
  textureRotation?: number;
  textureOffset?: [number, number];
  lightPosition: [number, number, number];
  lightIntensity: number;
  ambientIntensity: number;
  shadow: boolean;
  studio?: boolean;
  /** Distance between the solids. Default 0 */
  explode?: number;
  cursorOrbit: boolean;
  orbitStrength: number;
  draggable: boolean;
  scrollZoom: boolean;
  animate: AnimationType;
  animateSpeed: number;
  animateReverse: boolean;
  intro: "zoom" | "fade" | "none";
  introDuration: number;
  introFrom: { zoom?: number; opacity?: number };
  introTo: { zoom?: number; opacity?: number };
  resetOnIdle: boolean;
  resetDelay: number;
  background: string;
  onReady?: () => void;
  onSlowDevice?: (slow: boolean) => void;
  onAnimationComplete?: () => void;
  onLoadingChange?: (loading: boolean, progress: number) => void;
  resetKey?: number;
  registerCanvas?: (canvas: HTMLCanvasElement) => void;
  bevel?: number;
  edge?: "round" | "flat" | "cove";
  plate?: PlateSettings;
  finish?: LookSettings["finish"];
  finishScale?: number;
  finishStrength?: number;
  effect?: LookSettings["effect"];
  effectStrength?: number;
  svgColors?: boolean;
  picture?: Picture;
  partStyles?: PartStyles;
  selectedPart?: number | null;
  onPartsChange?: (parts: PartInfo[]) => void;
  onPartClick?: (id: number | null) => void;
  toneMapping?: ToneMappingName;
  paused?: boolean;
  frameloop?: "always" | "demand" | "never";
  dpr?: number | [number, number];
  onError?: (error: Error) => void;
  children?: React.ReactNode;
  mosaic?: ResolvedMosaic | null;
  paint?: PaintOp[];
  paintTool?: PaintTool | null;
  onPaint?: (...ops: PaintOp[]) => void;
  onPickColor?: (color: string) => void;
  burstKey?: number;
  modeling?: ResolvedShape | null;
  copies?: ResolvedCopies | null;
  showDividers?: boolean;
  onPartMove?: (id: number, x: number, y: number) => void;
  /** Handles on the selected part */
  gizmo?: GizmoMode | null;
  onPartChange?: (id: number, change: PartStyle) => void;
  /** Floor grid and X, Y, Z axes */
  showAxes?: boolean;
}

export function Utraxis3DScene({
  svgString,
  solid,
  solids,
  onSolidChange,
  onSolidsBuilt,
  gizmo = null,
  onPartChange,
  showAxes,
  modelRotation = [0, 0, 0],
  depth,
  smoothness,
  color,
  materialSettings,
  rotationX,
  rotationY,
  zoom,
  fov,
  texture,
  textureRepeat,
  textureRotation,
  textureOffset,
  lightPosition,
  lightIntensity,
  ambientIntensity,
  shadow,
  studio = false,
  explode = 0,
  cursorOrbit,
  orbitStrength,
  draggable,
  scrollZoom,
  animate,
  animateSpeed,
  animateReverse,
  resetOnIdle,
  resetDelay,
  intro,
  introDuration,
  introFrom,
  introTo,
  background,
  onReady,
  onSlowDevice,
  onAnimationComplete,
  onLoadingChange,
  resetKey,
  registerCanvas,
  bevel,
  edge,
  plate,
  finish = "none",
  finishScale = 1,
  finishStrength = 0.6,
  effect = "none",
  effectStrength = 0.5,
  svgColors,
  picture,
  partStyles,
  selectedPart,
  onPartsChange,
  onPartClick,
  toneMapping = "filmic",
  paused,
  frameloop: frameloopProp,
  dpr = [1, 2],
  onError,
  children,
  mosaic,
  paint,
  paintTool,
  onPaint,
  onPickColor,
  burstKey,
  modeling,
  copies,
  showDividers,
  onPartMove,
}: Utraxis3DSceneProps) {
  const meshGroupRef = useRef<THREE.Group>(null);
  const animGroupRef = useRef<THREE.Group>(null);
  const animationClock = useRef(0);

  const introRef = useRef(false);

  // Custom children may animate on their own, so they keep a continuous loop
  const frameloop = frameloopProp ?? (children ? "always" : "demand");

  // Sleep while scrolled out of view
  const containerRef = useRef<HTMLDivElement>(null);
  const [inView, setInView] = useState(true);
  useEffect(() => {
    if (!containerRef.current || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), {
      rootMargin: "100px",
    });
    observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, []);

  const [quality, setQuality] = useState(1);
  // No graphics card, or a very old one: what it can draw comes first
  const [crawling, setCrawling] = useState(false);
  const slowDevice = useRef(onSlowDevice);
  slowDevice.current = onSlowDevice;
  const setSlow = useCallback((slow: boolean) => {
    setCrawling(slow);
    slowDevice.current?.(slow);
  }, []);
  const [minDpr, maxDpr] = Array.isArray(dpr) ? dpr : [dpr, dpr];
  const deviceDpr = typeof window === "undefined" ? 1 : window.devicePixelRatio;
  const effectiveDpr = Math.min(maxDpr, Math.max(minDpr, deviceDpr)) * (crawling ? CRAWLING_QUALITY : quality);

  const shape = {
    depth, smoothness, color, materialSettings, rotationX, rotationY, groupRef: meshGroupRef,
    texture, textureRepeat, textureRotation, textureOffset, onLoadingChange, onError,
    partStyles, selectedPart, onPartsChange, onPartClick,
    mosaic, paint, paintTool, onPaint, onPickColor, burstKey,
    modeling, copies, showDividers, onPartMove, gizmo, onPartChange, showAxes,
  };
  // Handles being out means the shape is being worked on: it must hold still
  const handling = !!gizmo && selectedPart != null;

  // Effects move the surface in the shader, where a shadow cannot follow
  const inStudio = studio && (effectStrength === 0 || !MOVING_EFFECTS.includes(effect));
  const standing = !!solids || solid?.kind === "model";
  // A continuous loop never stands still: a video gets plain shadows all along
  const recordable = frameloop === "always";

  const [initialCamera] = useState({ position: [0, 0, zoom] as [number, number, number], fov });

  return (
    <div ref={containerRef} style={{ width: "100%", height: "100%" }}>
    <Canvas
      camera={initialCamera}
      frameloop={inView ? frameloop : "never"}
      // Costs nothing until a light casts one
      shadows="percentage"
      dpr={effectiveDpr}
      style={{ background, visibility: "hidden" }}
      onPointerMissed={onPartClick && (() => onPartClick(null))}
      gl={{
        antialias: true,
        alpha: true,
        preserveDrawingBuffer: true,
        powerPreference: "default",
        failIfMajorPerformanceCaveat: false,
      }}
      onCreated={({ gl, invalidate }) => {
        const canvas = gl.domElement;
        registerCanvas?.(canvas);
        canvas.addEventListener("webglcontextlost", (e) => {
          e.preventDefault();
          const wrapper = canvas.parentElement;
          if (wrapper) wrapper.style.visibility = "hidden";
        });
        canvas.addEventListener("webglcontextrestored", () => {
          const wrapper = canvas.parentElement;
          if (wrapper) wrapper.style.visibility = "visible";
          invalidate();
        });
      }}
    >
      {background && background !== "transparent" && <color attach="background" args={[background]} />}
      <CameraFov fov={fov} />
      <ToneMapping type={toneMapping} />
      {frameloop === "demand" && <AdaptiveQuality quality={quality} onChange={setQuality} />}
      <ReadyNotifier onReady={onReady} />

      <IntroAnimation
        type={intro}
        duration={introDuration}
        from={introFrom}
        to={introTo}
        onComplete={onAnimationComplete}
        introRef={introRef}
        onCrawl={() => setSlow(true)}
      />
      {crawling && <Recovery onQuick={() => setSlow(false)} />}

      <SmoothControls
        rotationX={rotationX}
        rotationY={rotationY}
        meshRef={meshGroupRef}
        cursorOrbit={cursorOrbit && !handling && !onSolidChange}
        orbitStrength={orbitStrength}
        draggable={draggable}
        scrollZoom={scrollZoom}
        zoom={zoom}
        resetOnIdle={resetOnIdle}
        resetDelay={resetDelay}
        resetKey={resetKey}
        introRef={introRef}
        anyButton={!!paintTool}
      />
      <LoopAnimation
        type={animate}
        speed={animateSpeed}
        reverse={animateReverse}
        meshRef={animGroupRef}
        paused={paused || handling}
        clock={animationClock}
        turntable={solids ? meshGroupRef : undefined}
        viewRef={meshGroupRef}
      />

      <ambientLight intensity={ambientIntensity} />
      {inStudio ? (
        <Studio lightPosition={lightPosition} lightIntensity={lightIntensity} floor={shadow} refine={!recordable && !crawling} coarse={crawling} />
      ) : (
        <directionalLight position={lightPosition} intensity={lightIntensity} />
      )}
      <directionalLight position={[-5, 3, -3]} intensity={0.4} />
      <directionalLight position={[0, -4, 6]} intensity={0.2} />
      <pointLight position={[0, 5, 0]} intensity={0.3} />

      <ShapeLook
        finish={finish}
        finishScale={finishScale}
        finishStrength={finishStrength}
        effect={effect}
        effectStrength={effectStrength}
        paused={paused || handling}
        still={!!paintTool || handling}
        loop={animate !== "none" ? (getAnimationCycle(animate) ?? 0) / (animateSpeed || 1) : null}
      >
        <group ref={animGroupRef}>
          {solid ? (
            <SolidObject {...shape} source={solid} modelRotation={modelRotation} originalColors={!!svgColors} />
          ) : solids ? (
            <BuiltObject
              {...shape}
              solids={solids}
              explode={explode}
              buildClock={animate === "assemble" ? animationClock : null}
              onSolidChange={onSolidChange}
              onSolidsBuilt={onSolidsBuilt}
            />
          ) : (
            <ExtrudedSVG {...shape} svgString={svgString} bevel={bevel} edge={edge} plate={plate} svgColors={svgColors} picture={picture} />
          )}
        </group>
      </ShapeLook>

      {/* It draws the whole shape once more for each image: not when the studio has its own floor */}
      {shadow && !(inStudio && standing) && (
        <ContactShadows
          name={SHADOW_NAME}
          position={[0, -3, 0]}
          opacity={0.4}
          scale={10}
          blur={2}
          far={4}
        />
      )}

      <hemisphereLight args={["#b1e1ff", "#b97a20", 0.5]} />

      {/* Twice the default detail: chrome and metal reflect crisp shapes, rendered once */}
      <Environment background={false} environmentIntensity={1.5} frames={1} resolution={512}>
        <mesh scale={50}>
          <sphereGeometry args={[1, 32, 32]} />
          <meshBasicMaterial color="#0a0a12" side={THREE.BackSide} />
        </mesh>
        <mesh position={[0, 25, 0]}>
          <sphereGeometry args={[20, 32, 32]} />
          <meshBasicMaterial color="#ffffff" />
        </mesh>
        <mesh position={[0, 0, 30]}>
          <sphereGeometry args={[15, 32, 32]} />
          <meshBasicMaterial color="#444444" />
        </mesh>
        <mesh position={[-20, 5, 10]}>
          <sphereGeometry args={[10, 32, 32]} />
          <meshBasicMaterial color="#333333" />
        </mesh>
      </Environment>

      {children}
    </Canvas>
    </div>
  );
}

export default Utraxis3DScene;
