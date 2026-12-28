/**
 * =============================================================================
 * Solids on Screen
 * =============================================================================
 *
 * Basic solids and holes as one shape that can be painted, modeled and
 * exported like any other, with handles to drag each solid around.
 *
 * @packageDocumentation
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { SelfBuilding, spreadOut } from "./apart";
import { arrange, PART_STRIDE } from "./arrange";
import { prepareArt, type ArtMesh } from "./art-mesh";
import { loadManifold, SolidComposer, solidRotation, SOLID_SIZE, type BuiltSolids } from "./build";
import { Effects } from "./effects";
import { Gizmo, type GizmoDrag } from "./gizmo";
import { Guides } from "./guides";
import { SolidJoiner } from "./joiner";
import { MESH_NAME, SELECTION_NAME, SHAPE_NAME } from "./names";
import type { ExtrudedSVGProps } from "./scene";
import { boundsOfPart, partHit, placed, SelectionFrame, useArranged, usePartClick, usePlacedTexture, usePlacement, useReportParts } from "./shape-common";
import { GOLD, SurfaceMaterial } from "./surface-material";
import { getAnimationCycle, type GizmoMode, type PaintOp, type PartInfo, type SolidShape } from "./types";

const NO_PAINT: PaintOp[] = [];
/** Smallest side of the floor, and the size of one of its squares, in millimetres */
const SMALLEST_FLOOR = 80;
const SQUARE = 10;

export interface SolidsInfo {
  /** Width, depth and height of the result, in millimetres */
  size: [number, number, number];
  /** Solids that could not be made */
  failed: number[];
}

export interface BuiltObjectProps extends Omit<ExtrudedSVGProps, "svgString" | "depth" | "smoothness" | "bevel" | "edge" | "plate" | "svgColors" | "picture"> {
  solids: SolidShape[];
  onSolidChange?: (id: number, change: Partial<Pick<SolidShape, "at" | "size" | "turn">>) => void;
  onSolidsBuilt?: (info: SolidsInfo) => void;
  gizmo?: GizmoMode | null;
  showAxes?: boolean;
  /** Distance between the solids, as a share of their distance to the middle */
  explode?: number;
  /** The time of the animation in which the structure builds itself, or null */
  buildClock?: { current: number } | null;
}

/** Drawings are read once, however often the solids move */
const artCache = new Map<string, Promise<ArtMesh>>();
function artOf(svg: string) {
  let found = artCache.get(svg);
  if (!found) {
    artCache.set(svg, (found = prepareArt(svg)));
    found.catch(() => artCache.delete(svg));
    if (artCache.size > 24) artCache.delete(artCache.keys().next().value!);
  }
  return found;
}

/** Joining the solids may take this long, in milliseconds, before it is done in the background */
const SMOOTH_ENOUGH = 16;
/** More solids than this are not joined on the spot even once, to find out how long it takes */
const MANY_SOLIDS = 40;
const REST = 250;

/**
 * The solids as one shape. In a large scene, a change first shows the solids
 * side by side, which looks the same, and joins them in the background once
 * nothing moves: `busy` tells that the pointer still holds one. With `apart`,
 * they are never joined.
 */
function useBuiltSolids(
  solids: SolidShape[],
  busy: React.RefObject<boolean>,
  apart: boolean,
  onError?: (error: Error) => void,
  onLoadingChange?: (loading: boolean, progress: number) => void,
) {
  const [built, setBuilt] = useState<BuiltSolids | null>(null);
  const composer = useRef<SolidComposer | null>(null);
  const joiner = useRef<SolidJoiner | null>(null);
  const joining = useRef(0);
  const callbacks = useRef({ onError, onLoadingChange });
  callbacks.current = { onError, onLoadingChange };

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    callbacks.current.onLoadingChange?.(true, 0);
    (async () => {
      const wasm = await loadManifold();
      const art = new Map<string, ArtMesh>();
      for (const solid of solids) {
        if (solid.kind === "art" && solid.svg) art.set(solid.svg, await artOf(solid.svg));
      }
      if (cancelled) return;
      const first = !composer.current;
      const here = (composer.current ??= new SolidComposer(wasm));
      const join = () => {
        const start = performance.now();
        setBuilt(here.compose(solids, art));
        joining.current = performance.now() - start;
      };
      const joinAway = async () => {
        try {
          const joined = await (joiner.current ??= new SolidJoiner()).join(solids, art);
          if (joined && !cancelled) setBuilt(joined);
          else joined?.geometry?.dispose();
        } catch (cause) {
          // No worker here: the view stops for a moment instead
          console.warn("[Utraxis 3D] The solids are joined without a worker:", cause);
          if (!cancelled) join();
        }
      };
      if (apart) {
        setBuilt(here.compose(solids, art, true));
      } else if (joining.current > SMOOTH_ENOUGH || solids.length > MANY_SOLIDS) {
        setBuilt(here.compose(solids, art, true));
        const rest = (delay: number) => {
          timer = setTimeout(() => {
            if (cancelled) return;
            if (busy.current) rest(REST);
            else void joinAway();
          }, delay);
        };
        rest(first ? 0 : REST);
      } else {
        join();
      }
      callbacks.current.onLoadingChange?.(false, 100);
    })().catch((cause: unknown) => {
      if (cancelled) return;
      const error = cause instanceof Error ? cause : new Error(String(cause));
      console.error("[Utraxis 3D] The solids could not be built:", error);
      callbacks.current.onLoadingChange?.(false, 0);
      callbacks.current.onError?.(error);
    });
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [solids, busy, apart]);

  useEffect(() => () => {
    composer.current?.dispose();
    composer.current = null;
    joiner.current?.dispose();
    joiner.current = null;
  }, []);

  useEffect(() => () => {
    built?.geometry?.dispose();
    built?.holes.forEach(({ geometry }) => geometry.dispose());
  }, [built]);

  return built;
}

/** A floor wide enough for everything. It only changes when solids come or go. */
function useFloor(built: BuiltSolids | null) {
  const [span, setSpan] = useState(SMALLEST_FLOOR);
  const ids = built ? [...built.bounds.keys()].join() : "";
  useLayoutEffect(() => {
    if (!built || built.bounds.size === 0) return;
    let reach = 0;
    for (const { min, max } of built.bounds.values()) {
      reach = Math.max(reach, -min.x, max.x, -min.y, max.y, max.z / 2);
    }
    setSpan(Math.max(SMALLEST_FLOOR, Math.ceil((reach * 2.2) / 20) * 20));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ids]);
  return span;
}

export function BuiltObject({
  solids,
  onSolidChange,
  onSolidsBuilt,
  gizmo,
  showAxes,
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
  explode = 0,
  buildClock = null,
}: BuiltObjectProps) {
  const invalidate = useThree((s) => s.invalidate);
  // A solid hidden like any other part is left out of the result
  const hidden = solids.filter((solid) => partStyles?.[solid.id]?.hidden).map((solid) => solid.id).join();
  const shown = useMemo(() => {
    const out = new Set(hidden.split(",").filter(Boolean).map(Number));
    return out.size === 0 ? solids : solids.map((solid) => (out.has(solid.id) ? { ...solid, hidden: true } : solid));
  }, [solids, hidden]);
  const holding = useRef(false);
  // Exports ask for the solids joined and in place, whatever the view shows
  const [exporting, setExporting] = useState(0);
  const whole = useCallback(() => {
    setExporting((count) => count + 1);
    return () => setExporting((count) => count - 1);
  }, []);
  // One object for good: what is written on it later must not be lost
  const userData = useMemo(() => ({ upright: true, millimetres: true, whole }), [whole]);
  const distance = exporting ? 0 : explode;
  // Paint, copies and small pieces are laid on a shape that stands still
  const clock = exporting || paint.length > 0 || paintTool || mosaic || modeling || copies ? null : buildClock;
  const apart = distance > 0 || !!clock;
  const together = useBuiltSolids(shown, holding, apart, onError, onLoadingChange);
  const built = useMemo(() => (together && together.loose && distance > 0 ? spreadOut(together, distance) : together), [together, distance]);
  useEffect(() => () => { if (built !== together) built?.geometry?.dispose(); }, [built, together]);
  const span = useFloor(together);
  const texture = usePlacedTexture(textureUrl, textureRepeat, textureRotation, textureOffset, onError);
  const main = materialSettings.preset === "gold" ? GOLD : color;

  const report = useRef(onSolidsBuilt);
  report.current = onSolidsBuilt;
  useEffect(() => {
    if (!together) return;
    const [x, y, z] = together.box.isEmpty() ? [0, 0, 0] : together.box.getSize(new THREE.Vector3()).toArray();
    report.current?.({ size: [x, y, z], failed: together.failed });
  }, [together]);

  const parts = useMemo<PartInfo[] | undefined>(() => {
    const byId = new Map(solids.map((solid) => [solid.id, solid]));
    return built?.ids.map((id) => {
      const solid = byId.get(id);
      return { id, color: solid?.color ?? null, label: solid?.name ?? solid?.kind };
    });
  }, [built]); // eslint-disable-line react-hooks/exhaustive-deps
  useReportParts(parts, onPartsChange);
  const handleClick = usePartClick(onPartClick, partHit);
  const [initialRotation] = useState<[number, number, number]>([rotationX, rotationY, 0]);

  // Colors are written here, so changing one does not build the solids again
  const colorKey = JSON.stringify([main, solids.map((solid) => [solid.id, partStyles?.[solid.id]?.color ?? solid.color])]);
  useLayoutEffect(() => {
    if (!built?.geometry) return;
    const [fallback, own] = JSON.parse(colorKey) as [string, [number, string | null | undefined][]];
    const byId = new Map(own);
    const values = new Float32Array(built.partOf.length * 3);
    const shade = new THREE.Color();
    for (let v = 0; v < built.partOf.length; v++) {
      // The vertices of a solid mostly follow each other
      if (v === 0 || built.partOf[v] !== built.partOf[v - 1]) {
        shade.set(fallback);
        const chosen = byId.get(built.partOf[v]);
        if (chosen) shade.setStyle(chosen);
      }
      shade.toArray(values, v * 3);
    }
    built.geometry.setAttribute("color", new THREE.BufferAttribute(values, 3));
    invalidate();
  }, [built, colorKey, invalidate]);

  const partOf = useMemo(() => built && ((vertex: number) => built.partOf[vertex] ?? 0), [built]);
  const upright = useMemo(() => new THREE.Matrix4().makeRotationX(-Math.PI / 2), []);
  const arranged = useArranged(
    built?.geometry && partOf && (modeling || copies)
      ? () => arrange([{ geometry: built.geometry!, matrix: upright, partOf }], { shape: modeling, copies, up: 1 })
      : null,
    useMemo(() => ({}), [built, colorKey, modeling, copies]) // eslint-disable-line react-hooks/exhaustive-deps
  );
  const place = usePlacement(arranged);
  const revision = useMemo(() => ({}), [built, colorKey, texture, arranged, materialSettings.preset]); // eslint-disable-line react-hooks/exhaustive-deps

  const selected = shown.find((solid) => solid.id === selectedPart);
  const frame = useMemo(() => {
    if (selectedPart == null || !built) return null;
    if (arranged) return boundsOfPart(arranged.geometries[0].geometry, arranged.geometries[0].partOf, selectedPart);
    return built.bounds.get(selectedPart) ?? null;
  }, [built, arranged, selectedPart]);

  const building = useMemo(() => (clock && built?.loose && built.geometry ? new SelfBuilding(built) : null), [built, clock]);
  useLayoutEffect(() => {
    if (!building || !built?.geometry) return;
    building.geometry.setAttribute("color", built.geometry.attributes.color.clone());
  }, [building, built, colorKey]);
  useEffect(() => () => building?.dispose(), [building]);
  useFrame(() => {
    if (building && clock) building.pose((clock.current / getAnimationCycle("assemble")!) % 1);
  });

  const editing = !!onSolidChange && !paintTool && !mosaic && !arranged && !apart;
  const from = useRef<SolidShape | null>(null);
  const drag = ({ move, quaternion, scale }: GizmoDrag) => {
    const base = from.current;
    if (!base) return;
    // A tenth of a millimetre is finer than what a printer can do
    const tidy = (value: number) => Math.round(value * 10) / 10;
    if (gizmo === "move") {
      onSolidChange?.(base.id, { at: [tidy(base.at[0] + move.x), tidy(base.at[1] + move.y), tidy(base.at[2] + move.z)] });
    } else if (gizmo === "turn") {
      const angles = new THREE.Euler().setFromQuaternion(quaternion, "ZYX");
      const degrees = (value: number) => Math.round((value * 1800) / Math.PI) / 10;
      onSolidChange?.(base.id, { turn: [degrees(angles.x), degrees(angles.y), degrees(angles.z)] });
    } else {
      const sized = (i: number) => tidy(Math.min(SOLID_SIZE.max, Math.max(SOLID_SIZE.min, base.size[i] * Math.abs(scale.getComponent(i)))));
      const size: [number, number, number] = [sized(0), sized(1), sized(2)];
      // Pulled taller, an upright solid keeps standing where it stood
      const upright = !base.turn?.[0] && !base.turn?.[1];
      const at: [number, number, number] = [base.at[0], base.at[1], upright ? base.at[2] + (size[2] - base.size[2]) / 2 : base.at[2]];
      onSolidChange?.(base.id, { size, at });
    }
  };

  const material = <SurfaceMaterial settings={materialSettings} color={main} texture={texture} vertexColors />;
  const floor = -span * 0.15;

  return (
    <group
      ref={groupRef}
      name={SHAPE_NAME}
      // Stored with Z up, so exports stand the right way
      userData={userData}
      rotation={initialRotation}
      scale={4 / span / (1 + distance * 0.5)}
    >
      {arranged && (
        <group position={[-arranged.center.x, -arranged.center.y, -arranged.center.z]}>
          {arranged.copies.flatMap((matrix, k) => arranged.geometries.map(({ geometry, partOf: of }, i) => (
            <mesh
              key={`copy-${k}-${i}`}
              name={MESH_NAME}
              geometry={geometry}
              {...placed(matrix)}
              onClick={handleClick}
              userData={{ partOf: (vertex: number) => of(vertex) + k * PART_STRIDE, place }}
            >
              {material}
            </mesh>
          )))}
          {frame && <group {...placed(arranged.copies[0])}><SelectionFrame bounds={frame} /></group>}
        </group>
      )}
      <group rotation={[-Math.PI / 2, 0, 0]}>
        <group position={[0, 0, floor]}>
          {!arranged && built?.geometry && partOf && (
            <mesh name={MESH_NAME} geometry={building?.geometry ?? built.geometry} onClick={building ? undefined : handleClick} userData={{ partOf, loose: built.loose }}>
              {material}
            </mesh>
          )}
          {editing && built?.holes.map(({ id, geometry }) => (
            <mesh
              key={id}
              name={SELECTION_NAME}
              geometry={geometry}
              onClick={onPartClick && ((event) => { event.stopPropagation(); onPartClick(id); })}
            >
              <meshBasicMaterial color="#ff4d5e" transparent opacity={selectedPart === id ? 0.4 : 0.16} depthWrite={false} toneMapped={false} />
            </mesh>
          ))}
          {!arranged && !building && frame && <SelectionFrame bounds={frame} />}
          {showAxes && <Guides span={span} step={SQUARE} />}
          {editing && gizmo && selected && !selected.hidden && (
            <Gizmo
              mode={gizmo}
              position={selected.at}
              rotation={solidRotation(selected.turn)}
              step={1}
              onStart={() => { from.current = selected; holding.current = true; }}
              onEnd={() => { holding.current = false; }}
              onDrag={drag}
            />
          )}
        </group>
      </group>
      <Effects
        shapeKey={built ? "solids" : null}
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
