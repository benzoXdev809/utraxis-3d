/**
 * =============================================================================
 * Mosaic, Painting and Sculpting
 * =============================================================================
 *
 * Draws the mosaic pieces, the painted areas and the sculpted shape, moves the
 * pieces under the pointer, turns pointer gestures into painting and sculpting
 * steps, and bakes it all into ordinary meshes for exports. Costs nothing
 * while unused.
 *
 * @packageDocumentation
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { LineSegments2 } from "three/examples/jsm/lines/LineSegments2.js";
import { LineSegmentsGeometry } from "three/examples/jsm/lines/LineSegmentsGeometry.js";
import { copySpread, PART_STRIDE } from "./arrange";
import { refreshAttribute } from "./changes";
import { SurfaceFinder } from "./finder";
import type { MaterialSettings } from "./materials";
import {
  burstPieces, createMotion, idleMotion, noise, scatterPieces, shedAmount, stepPieces, voxelize,
  type Pieces, type PointerRay, type ResolvedMosaic,
} from "./mosaic";
import { MESH_NAME, SELECTION_NAME, SHAPE_NAME } from "./names";
import { PaintLayer, encodePoint, type SurfacePoint } from "./paint";
import { cubeShell, mergePieces, pieceGeometry } from "./pieces";
import { SURFACE_DETAIL, buildSurface, type Surface } from "./surface";
import { outlineOf, type ScreenPoint } from "./stroke-shapes";
import { SurfaceMaterial } from "./surface-material";
import type { PaintOp, PaintTool } from "./types";

export interface EffectsProps {
  /** A new value each time the meshes of the shape change */
  revision: unknown;
  /** The artwork or model itself: another one is read at once */
  shapeKey: unknown;
  mosaic: ResolvedMosaic | null;
  paint: PaintOp[];
  paintTool?: PaintTool | null;
  onPaint?: (...ops: PaintOp[]) => void;
  onPickColor?: (color: string) => void;
  onPartClick?: (id: number | null) => void;
  /** Draw the invisible separations. Default: while a paint tool is set */
  showDividers?: boolean;
  burstKey?: number;
  materialSettings: MaterialSettings;
}

interface Built {
  surface: Surface;
  layer: PaintLayer;
  sources: THREE.Mesh[];
  shape: THREE.Object3D;
  /** How many times wider the shape is than one of its copies */
  spread: number;
}

/** Milliseconds without change before the surface is built again */
const SETTLE = 80;
/** How much higher or lower the other side may be for mirrored paint, relative to the shape */
const MIRROR_REACH = 0.25;
/** Points of one painting step: a longer drag goes on as another one */
const LONGEST_STROKE = 5000;
/** Pixels the pointer may move during a click */
const CLICK_TOLERANCE = 4;
const noRaycast = () => {};

/** Matrix from the shape to the world, inverted: world points become shape points */
const toShape = (shape: THREE.Object3D, target = new THREE.Matrix4()) => target.copy(shape.matrixWorld).invert();

export function Effects(props: EffectsProps) {
  const { revision, shapeKey, mosaic, paint, paintTool } = props;
  const anchor = useRef<THREE.Group>(null);
  const [built, setBuilt] = useState<Built | null>(null);
  const invalidate = useThree((s) => s.invalidate);
  const active = !!mosaic || paint.length > 0 || !!paintTool;
  // Without painting, the colors are only read once per piece
  const detail = mosaic && paint.length === 0 && !paintTool ? 1 / Math.max(64, mosaic.count * 2) : SURFACE_DETAIL;
  const builtFor = useRef<{ key: unknown; meshes: THREE.Mesh[] }>({ key: null, meshes: [] });

  // Runs after the parent has placed and colored its meshes
  useEffect(() => {
    const forget = () => { builtFor.current = { key: null, meshes: [] }; setBuilt(null); };
    if (!active) { forget(); return; }
    let shape: THREE.Object3D | null = anchor.current;
    while (shape && shape.name !== SHAPE_NAME) shape = shape.parent;
    if (!shape) return;
    shape.updateWorldMatrix(true, true);
    const inverse = toShape(shape);
    const sources: THREE.Mesh[] = [];
    shape.traverse((object) => {
      if (object instanceof THREE.Mesh && object.name === MESH_NAME && object.geometry.index) sources.push(object);
    });
    if (sources.length === 0) { forget(); return; }
    const found = shape;
    const build = () => {
      found.updateWorldMatrix(true, true);
      const spread = copySpread(sources.map((mesh) => {
        mesh.geometry.computeBoundingBox();
        return {
          box: mesh.geometry.boundingBox!.clone().applyMatrix4(inverse.clone().multiply(mesh.matrixWorld)),
          first: (mesh.userData.partOf?.(0) ?? 0) < PART_STRIDE,
        };
      }));
      const surface = buildSurface(sources.map((mesh) => ({
        geometry: mesh.geometry,
        matrix: inverse.clone().multiply(mesh.matrixWorld),
        material: mesh.material as THREE.Material,
        partOf: mesh.userData.partOf ?? (() => mesh.userData.part ?? 0),
        turnOf: mesh.userData.turnOf,
      })), detail / spread, sources[0].userData.place);
      builtFor.current = { key: shapeKey, meshes: sources };
      setBuilt({ surface, layer: new PaintLayer(surface), sources, shape: found, spread });
      invalidate();
    };
    // A new shape is built at once. Changes of the same one, as while a slider
    // is dragged, wait for a pause
    const last = builtFor.current;
    const same = last.key === shapeKey && sources.length === last.meshes.length && sources.every((mesh, i) => mesh === last.meshes[i]);
    if (!same) { build(); return; }
    const timer = setTimeout(build, SETTLE);
    return () => clearTimeout(timer);
  }, [active, revision, detail, invalidate]);

  return (
    <group ref={anchor}>
      {built && <Painted {...props} built={built} />}
    </group>
  );
}

/** Everything that needs the surface. */
function Painted({ built, mosaic, paint, paintTool, onPaint, onPickColor, onPartClick, showDividers, burstKey, materialSettings }: EffectsProps & { built: Built }) {
  const { surface, layer, sources, shape, spread } = built;
  const invalidate = useThree((s) => s.invalidate);
  /** Bumped by strokes drawn live */
  const [, setLive] = useState(0);
  useMemo(() => layer.sync(paint), [layer, paint]);
  const version = layer.version;
  useEffect(() => invalidate(), [version, invalidate]);

  const count = mosaic?.count;
  const sculpted = layer.sculpted;
  // The pieces of a sculpted shape follow it, one finished stroke at a time
  const sculpting = useMemo(() => JSON.stringify(paint.filter((op) => op.tool === "sculpt")), [paint]);
  const pieces = useMemo(
    () => (count ? voxelize(asShown(surface, layer), Math.round(count * spread)) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [surface, layer, count, spread, sculpting]
  );
  const piecesRef = useRef<THREE.InstancedMesh>(null);
  /** The pieces replace the shape, rather than coming off a shape kept whole */
  const standIn = !!pieces && mosaic?.where !== "pointer";

  // The pieces stand in for the shape
  useLayoutEffect(() => {
    if (!standIn) return;
    for (const mesh of sources) {
      mesh.visible = false;
      mesh.raycast = noRaycast;
    }
    invalidate();
    return () => {
      for (const mesh of sources) {
        mesh.visible = true;
        delete (mesh as { raycast?: unknown }).raycast;
      }
      invalidate();
    };
  }, [standIn, sources, invalidate]);

  // The sculpted shape stands in for the meshes it was made from
  const reshaped = sculpted && !standIn;
  useLayoutEffect(() => {
    if (!reshaped) return;
    for (const mesh of sources) mesh.visible = false;
    invalidate();
    return () => {
      for (const mesh of sources) mesh.visible = true;
      invalidate();
    };
  }, [reshaped, sources, invalidate]);

  // Pieces that only come and go are not part of an exported file
  useBake(built, standIn ? mosaic : null, standIn ? pieces : null, version);

  return (
    <>
      {reshaped && <SculptView built={built} version={version} />}
      {!standIn && <PaintOverlay built={built} version={version} settings={materialSettings} />}
      {pieces && mosaic && (
        <MosaicView
          key={mosaic.piece}
          built={built}
          pieces={pieces}
          mosaic={mosaic}
          version={version}
          meshRef={piecesRef}
          still={!!paintTool}
          burstKey={burstKey}
          onPartClick={onPartClick}
          settings={materialSettings}
        />
      )}
      {/* Separations are never part of the result: they are shown to whoever is editing */}
      {(showDividers ?? !!paintTool) && !standIn && <Dividers built={built} version={version} />}
      {paintTool && (
        <PaintInput
          built={built}
          tool={paintTool}
          pieces={standIn ? pieces : null}
          piecesRef={piecesRef}
          onPaint={onPaint}
          onPickColor={onPickColor}
          onStroke={() => { setLive((n) => n + 1); invalidate(); }}
          shape={shape}
        />
      )}
    </>
  );
}

/** The surface where it is seen now: sculpted, or as it was built. */
function asShown(surface: Surface, layer: PaintLayer): Surface {
  if (!layer.sculpted) return surface;
  const bounds = new THREE.Box3().setFromArray(layer.positions as unknown as number[]);
  const extent = bounds.getSize(new THREE.Vector3());
  return {
    ...surface,
    positions: layer.positions,
    normals: layer.normals,
    bounds,
    size: Math.max(extent.x, extent.y, extent.z) || 1,
  };
}

// ---------------------------------------------------------------------------
// Sculpted shape
// ---------------------------------------------------------------------------

/** The sculpted shape, with the materials of the meshes it stands in for. */
function SculptView({ built: { surface, layer, sources }, version }: { built: Built; version: number }) {
  const { positions, normals } = layer;
  const meshes = useMemo(
    () => surface.meshes.map(({ vertexStart, vertexCount, indexStart, indexCount }, i) => {
      // Not copies: what a stroke moves only has to be sent to the graphics card
      const part = (values: Float32Array, size: number) =>
        new THREE.BufferAttribute(values.subarray(vertexStart * size, (vertexStart + vertexCount) * size), size);
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", part(positions, 3));
      geometry.setAttribute("normal", part(normals, 3));
      geometry.setAttribute("uv", part(surface.uvs, 2));
      geometry.setAttribute("color", part(surface.shades, 3));
      geometry.setIndex(new THREE.BufferAttribute(surface.index.slice(indexStart, indexStart + indexCount).map((v) => v - vertexStart), 1));
      const mesh = new THREE.Mesh(geometry, sources[i].material);
      mesh.castShadow = sources[i].castShadow;
      mesh.receiveShadow = sources[i].receiveShadow;
      mesh.raycast = noRaycast;
      mesh.frustumCulled = false;
      return mesh;
    }),
    [surface, sources, positions, normals]
  );
  useEffect(() => () => meshes.forEach((mesh) => mesh.geometry.dispose()), [meshes]);

  // Materials are replaced when their settings change
  useLayoutEffect(() => { meshes.forEach((mesh, i) => { mesh.material = sources[i].material; }); });

  const shown = useRef<{ meshes: THREE.Mesh[]; version: number }>({ meshes: [], version: 0 });
  useLayoutEffect(() => {
    const { shapeChanges } = layer;
    if (!shapeChanges) return;
    const moved = shown.current.meshes === meshes ? shapeChanges.since(shown.current.version) : null;
    shown.current = { meshes, version: shapeChanges.version };
    if (moved?.spans.length === 0) return;
    meshes.forEach(({ geometry }, i) => {
      const { vertexStart, vertexCount } = surface.meshes[i];
      if (moved && !moved.spans.some(([from, to]) => from < vertexStart + vertexCount && to > vertexStart)) return;
      refreshAttribute(geometry.attributes.position as THREE.BufferAttribute, moved, vertexStart);
      refreshAttribute(geometry.attributes.normal as THREE.BufferAttribute, moved, vertexStart);
      // While a stroke is drawn, bounds that only grow are close enough
      if (moved && geometry.boundingBox) geometry.boundingBox.union(moved.box);
      else geometry.computeBoundingBox();
      geometry.boundingSphere = geometry.boundingBox!.getBoundingSphere(geometry.boundingSphere ?? new THREE.Sphere());
    });
  }, [meshes, surface, layer, version]);

  return <>{meshes.map((mesh) => <primitive key={mesh.uuid} object={mesh} />)}</>;
}

// ---------------------------------------------------------------------------
// Painted areas
// ---------------------------------------------------------------------------

/** The painted triangles, drawn again over the shape. */
function PaintOverlay({ built: { surface, layer }, version, settings }: { built: Built; version: number; settings: MaterialSettings }) {
  // The paint lies on the shape as it is now, sculpted or not
  const { positions, normals, colorVersion } = layer;
  const geometry = useMemo(() => {
    const result = new THREE.BufferGeometry();
    result.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    result.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
    result.setAttribute("color", new THREE.BufferAttribute(layer.rgba, 4).setUsage(THREE.DynamicDrawUsage));
    result.setIndex(new THREE.BufferAttribute(new Uint32Array(surface.index.length), 1).setUsage(THREE.DynamicDrawUsage));
    return result;
  }, [surface, layer, positions, normals]);
  useEffect(() => () => geometry.dispose(), [geometry]);

  const mesh = useRef<THREE.Mesh>(null);
  useLayoutEffect(() => {
    const index = geometry.index!;
    const out = index.array as Uint32Array;
    const { rgba } = layer;
    const source = surface.index;
    let used = 0;
    for (let t = 0; t < source.length; t += 3) {
      const a = source[t], b = source[t + 1], c = source[t + 2];
      if (rgba[a * 4 + 3] < 0.5 && rgba[b * 4 + 3] < 0.5 && rgba[c * 4 + 3] < 0.5) continue;
      out[used++] = a;
      out[used++] = b;
      out[used++] = c;
    }
    geometry.setDrawRange(0, used);
    index.needsUpdate = true;
    geometry.attributes.color.needsUpdate = true;
    if (mesh.current) mesh.current.visible = used > 0;
  }, [geometry, surface, layer, colorVersion]);
  const shown = useRef<{ geometry: THREE.BufferGeometry | null; version: number }>({ geometry: null, version: 0 });
  useLayoutEffect(() => {
    const { shapeChanges } = layer;
    if (!shapeChanges) return;
    const moved = shown.current.geometry === geometry ? shapeChanges.since(shown.current.version) : null;
    shown.current = { geometry, version: shapeChanges.version };
    refreshAttribute(geometry.attributes.position as THREE.BufferAttribute, moved);
    refreshAttribute(geometry.attributes.normal as THREE.BufferAttribute, moved);
  }, [geometry, layer, version]);

  return (
    <mesh ref={mesh} geometry={geometry} raycast={noRaycast} frustumCulled={false}>
      <SurfaceMaterial settings={settings} color="#ffffff" texture={null} vertexColors overlay side={THREE.DoubleSide} />
    </mesh>
  );
}

// ---------------------------------------------------------------------------
// Mosaic
// ---------------------------------------------------------------------------

/** Above this, pieces lose their rounded edges */
const FINE_PIECES = 9000;

function colorsOfPieces(layer: PaintLayer, pieces: Pieces): Float32Array {
  const colors = new Float32Array(pieces.count * 3);
  const color = new THREE.Color();
  for (let n = 0; n < pieces.count; n++) layer.colorAt(pieces.vertex[n], color).toArray(colors, n * 3);
  return colors;
}

interface MosaicViewProps {
  built: Built;
  pieces: Pieces;
  mosaic: ResolvedMosaic;
  version: number;
  meshRef: React.RefObject<THREE.InstancedMesh | null>;
  /** Hold the pieces in place, while painting */
  still: boolean;
  burstKey?: number;
  onPartClick?: (id: number | null) => void;
  settings: MaterialSettings;
}

function MosaicView({ built: { surface, layer, shape }, pieces, mosaic, version, meshRef, still, burstKey, onPartClick, settings }: MosaicViewProps) {
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  const geometry = useMemo(() => pieceGeometry(mosaic.piece, pieces.count <= FINE_PIECES), [mosaic.piece, pieces]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const motion = useMemo(() => createMotion(pieces.count), [pieces]);
  const center = useMemo(() => surface.bounds.getCenter(new THREE.Vector3()).toArray(), [surface]);
  /** Matrices must be written again */
  const dirty = useRef(true);
  const clock = useRef(0);
  const pointer = useRef<{ x: number; y: number } | null>(null);

  useLayoutEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const colors = colorsOfPieces(layer, pieces);
    const color = new THREE.Color();
    for (let n = 0; n < pieces.count; n++) mesh.setColorAt(n, color.fromArray(colors, n * 3));
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    // Displaced pieces must stay clickable
    mesh.boundingSphere = surface.bounds.getBoundingSphere(new THREE.Sphere());
    mesh.boundingSphere.radius *= 4;
    dirty.current = true;
    invalidate();
  }, [meshRef, layer, pieces, version, surface, settings, geometry, invalidate]);

  useEffect(() => { dirty.current = true; invalidate(); }, [mosaic, still, invalidate]);

  // Fly in when the mosaic appears, or when this is switched on
  const assembled = useRef("");
  useLayoutEffect(() => {
    const key = mosaic.assemble ? `${mosaic.piece}-${mosaic.count}` : "";
    if (key && key !== assembled.current) scatterPieces(pieces, motion, surface.size);
    assembled.current = key;
    invalidate();
  }, [pieces, motion, mosaic.assemble, mosaic.piece, mosaic.count, surface, invalidate]);

  const lastBurst = useRef(burstKey);
  useEffect(() => {
    if (burstKey === lastBurst.current) return;
    lastBurst.current = burstKey;
    burstPieces(pieces, motion, surface.size, { x: center[0], y: center[1], z: center[2] });
    invalidate();
  }, [burstKey, pieces, motion, surface, center, invalidate]);

  useEffect(() => {
    const canvas = gl.domElement;
    const move = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      pointer.current = { x: ((e.clientX - rect.left) / rect.width) * 2 - 1, y: 1 - ((e.clientY - rect.top) / rect.height) * 2 };
      invalidate();
    };
    const leave = () => { pointer.current = null; invalidate(); };
    // A finger is only there while it touches
    const lift = (e: PointerEvent) => { if (e.pointerType !== "mouse") leave(); };
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerdown", move);
    canvas.addEventListener("pointerleave", leave);
    canvas.addEventListener("pointercancel", leave);
    canvas.addEventListener("pointerup", lift);
    return () => {
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerdown", move);
      canvas.removeEventListener("pointerleave", leave);
      canvas.removeEventListener("pointercancel", leave);
      canvas.removeEventListener("pointerup", lift);
    };
  }, [gl, invalidate]);

  const work = useMemo(() => ({
    raycaster: new THREE.Raycaster(), inverse: new THREE.Matrix4(), ndc: new THREE.Vector2(),
    matrix: new THREE.Matrix4(), position: new THREE.Vector3(), quaternion: new THREE.Quaternion(),
    scale: new THREE.Vector3(), axis: new THREE.Vector3(), idle: [0, 0, 0] as [number, number, number],
  }), []);
  const moving = useRef(false);

  useFrame(({ camera }, delta) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    let ray: PointerRay | null = null;
    if (pointer.current && !still && mosaic.reaction !== "none") {
      work.raycaster.setFromCamera(work.ndc.set(pointer.current.x, pointer.current.y), camera);
      toShape(shape, work.inverse);
      const { origin, direction } = work.raycaster.ray;
      origin.applyMatrix4(work.inverse);
      direction.transformDirection(work.inverse);
      ray = { origin, direction };
    }
    const idle = still ? "none" : mosaic.motion;
    clock.current += Math.min(delta, 0.05);
    const wasMoving = moving.current;
    moving.current = stepPieces(pieces, motion, mosaic, ray, delta, surface.size);
    // While painting, every piece is at its place
    if (still) { motion.offset.fill(0); motion.velocity.fill(0); moving.current = false; }

    if (moving.current || wasMoving || ray || idle !== "none" || dirty.current) {
      dirty.current = false;
      const side = pieces.cell * (1 - mosaic.gap);
      const { home, cell } = pieces;
      for (let n = 0; n < pieces.count; n++) {
        const i = n * 3;
        const [ix, iy, iz] = idleMotion(idle, clock.current, n, [home[i], home[i + 1], home[i + 2]], center, surface.size, cell, work.idle);
        const ox = motion.offset[i], oy = motion.offset[i + 1], oz = motion.offset[i + 2];
        work.position.set(home[i] + ox + ix, home[i + 1] + oy + iy, home[i + 2] + oz + iz);
        const flown = Math.hypot(ox, oy, oz) / cell;
        // Pieces that fly tumble a little, and are upright again in their place
        if (flown > 0.05) {
          work.axis.set(noise(n, 11) - 0.5, noise(n, 12) - 0.5, noise(n, 13) - 0.5).normalize();
          work.quaternion.setFromAxisAngle(work.axis, Math.min(2.5, flown * 0.35));
        } else {
          work.quaternion.identity();
        }
        const shown = mosaic.where === "pointer" ? shedAmount(Math.hypot(ox + ix, oy + iy, oz + iz), motion.scale[n], cell) : 1;
        work.scale.setScalar(side * motion.scale[n] * shown);
        mesh.setMatrixAt(n, work.matrix.compose(work.position, work.quaternion, work.scale));
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
    if (moving.current || idle !== "none") invalidate();
  });

  const click = (event: ThreeEvent<MouseEvent>) => {
    if (event.delta > CLICK_TOLERANCE || event.instanceId === undefined) return;
    event.stopPropagation();
    if (mosaic.burstOnClick) {
      const point = event.point.clone().applyMatrix4(toShape(shape));
      burstPieces(pieces, motion, surface.size, point, 0.8);
      invalidate();
    } else {
      // The same part whatever copy was clicked
      onPartClick?.(surface.parts[pieces.vertex[event.instanceId]] % PART_STRIDE);
    }
  };

  return (
    <instancedMesh
      key={pieces.count}
      ref={meshRef}
      args={[geometry, undefined, pieces.count]}
      frustumCulled={false}
      onClick={mosaic.burstOnClick || onPartClick ? click : undefined}
    >
      <SurfaceMaterial settings={settings} color="#ffffff" texture={null} />
    </instancedMesh>
  );
}

// ---------------------------------------------------------------------------
// Painting with the pointer
// ---------------------------------------------------------------------------

interface PaintInputProps {
  built: Built;
  tool: PaintTool;
  pieces: Pieces | null;
  piecesRef: React.RefObject<THREE.InstancedMesh | null>;
  onPaint?: (...ops: PaintOp[]) => void;
  onPickColor?: (color: string) => void;
  onStroke: () => void;
  shape: THREE.Object3D;
}

/** A separation being drawn, or already there, as a line just above the surface. */
function lineOf(points: Pick<SurfacePoint, "position" | "normal">[], lift: number) {
  const corners: number[] = [];
  for (let i = 1; i < points.length; i++) {
    for (const p of [points[i - 1], points[i]]) {
      corners.push(p.position.x + p.normal.x * lift, p.position.y + p.normal.y * lift, p.position.z + p.normal.z * lift);
    }
  }
  return corners;
}

/** Lines that stay visible on any color: a light core on a dark edge. */
function Lines({ corners }: { corners: number[] }) {
  const lines = useMemo(() => {
    if (corners.length === 0) return null;
    const geometry = new LineSegmentsGeometry().setPositions(corners);
    return [{ color: "#000000", width: 6 }, { color: "#22e3ff", width: 2.5 }].map(({ color, width }, i) => {
      const material = new LineMaterial({ color, linewidth: width, toneMapped: false });
      // Artwork is shown mirrored top to bottom, which turns these lines over
      material.side = THREE.DoubleSide;
      // The core is drawn over its edge, at the same depth
      material.polygonOffset = true;
      material.polygonOffsetFactor = -2 - i * 2;
      material.polygonOffsetUnits = -2 - i * 2;
      const line = new LineSegments2(geometry, material);
      line.name = SELECTION_NAME;
      line.renderOrder = 11 + i;
      line.frustumCulled = false;
      line.raycast = noRaycast;
      return line;
    });
  }, [corners]);
  useEffect(() => () => lines?.forEach((line) => { line.geometry.dispose(); line.material.dispose(); }), [lines]);
  return <>{lines?.map((line) => <primitive key={line.renderOrder} object={line} />)}</>;
}

/** The invisible separations of a painting. */
function Dividers({ built: { surface, layer }, version }: { built: Built; version: number }) {
  const invalidate = useThree((s) => s.invalidate);
  const corners = useMemo(
    () => layer.separations.flatMap((line) => lineOf(line.map((point) => layer.shownAt(point)), surface.spacing)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [layer, surface, version]
  );
  useEffect(() => {
    invalidate();
    return () => invalidate();
  }, [corners, invalidate]);
  return <Lines corners={corners} />;
}

/** Pixels between the points of a shape that is dragged, while drawn and at the end */
const PREVIEW_SPACING = 9;
const SHAPE_SPACING = 3;
/** Jumps longer than this, relative to the shape, end a stroke */
const JUMP = 0.05;

type Adds = { add: (points: SurfacePoint[], line?: 0 | 1) => void };

/** Cut a row of points where the surface is missed or jumps to another place */
function runsOf(points: (SurfacePoint | null)[], jump: number): SurfacePoint[][] {
  const runs: SurfacePoint[][] = [];
  let run: SurfacePoint[] = [];
  for (const point of points) {
    if (run.length > 0 && (!point || point.position.distanceTo(run[run.length - 1].position) > jump)) {
      runs.push(run);
      run = [];
    }
    if (point) run.push(point);
  }
  runs.push(run);
  return runs.filter((found) => found.length > 1);
}

function PaintInput({ built: { surface, layer, sources }, tool, pieces, piecesRef, onPaint, onPickColor, onStroke, shape }: PaintInputProps) {
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const invalidate = useThree((s) => s.invalidate);
  const cursor = useRef<THREE.Group>(null);
  const reflection = useRef<THREE.Group>(null);
  const drawing = useRef<SurfacePoint[] | null>(null);
  /** The outlines of a shape being dragged */
  const outlines = useRef<SurfacePoint[][]>([]);
  const [preview, setPreview] = useState(0);
  // The listeners read the latest values without being attached again
  const latest = useRef({ tool, onPaint, onPickColor, onStroke, pieces });
  latest.current = { tool, onPaint, onPickColor, onStroke, pieces };

  useEffect(() => {
    const canvas = gl.domElement;
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    let stroke: Adds | null = null;
    let twin: Adds | null = null;
    let reflected: SurfacePoint[] = [];
    let pointer: number | null = null;
    let painted = false;
    /** Where the drag of a shape started */
    let from: ScreenPoint | null = null;
    let frame = 0;
    /** Finds the surface under a ray quickly, as it is seen */
    let finder: { surface: SurfaceFinder; version: number } | null = null;

    /** A vertex of the surface as a point to paint on */
    const atVertex = (v: number): SurfacePoint => {
      const point: SurfacePoint = {
        position: new THREE.Vector3().fromArray(surface.positions, v * 3),
        normal: new THREE.Vector3().fromArray(surface.normals, v * 3),
        part: surface.parts[v],
      };
      if (surface.place) {
        point.rest = {
          position: new THREE.Vector3().fromArray(surface.rest, v * 3),
          normal: new THREE.Vector3().fromArray(surface.restNormals, v * 3),
        };
      }
      if (layer.sculpted) {
        point.shown = {
          position: new THREE.Vector3().fromArray(layer.positions, v * 3),
          normal: new THREE.Vector3().fromArray(layer.normals, v * 3),
        };
      }
      return point;
    };

    /** What the ray of the raycaster meets, nearest first */
    const cast = () => {
      const hits: THREE.Intersection[] = [];
      for (const mesh of sources) THREE.Mesh.prototype.raycast.call(mesh, raycaster, hits);
      return hits.sort((a, b) => a.distance - b.distance);
    };

    /** A hit of that ray as a point to paint on, in the coordinates of the shape */
    const pointAt = (hit: THREE.Intersection): SurfacePoint | null => {
      if (!hit.face) return null;
      const mesh = hit.object as THREE.Mesh;
      const inverse = toShape(shape);
      // Into the coordinates of the shape, facing the ray
      const normal = hit.face.normal.clone().applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(inverse.clone().multiply(mesh.matrixWorld)));
      const towards = raycaster.ray.direction.clone().transformDirection(inverse);
      if (normal.dot(towards) > 0) normal.negate();
      const point: SurfacePoint = {
        position: hit.point.clone().applyMatrix4(inverse),
        normal,
        part: mesh.userData.partOf ? mesh.userData.partOf(hit.face.a) : mesh.userData.part ?? 0,
      };
      // A modeled mesh knows where each of its points was
      const { rest, restNormal } = mesh.geometry.attributes;
      if (rest && restNormal && hit.barycoord) {
        const { a, b, c } = hit.face;
        const blend = (attribute: THREE.BufferAttribute) =>
          THREE.Triangle.getInterpolatedAttribute(attribute, a, b, c, hit.barycoord!, new THREE.Vector3());
        point.rest = { position: blend(rest as THREE.BufferAttribute), normal: blend(restNormal as THREE.BufferAttribute).normalize() };
      }
      return point;
    };

    /** The same, through the tree over the whole surface: for sculpted shapes and many points */
    const castSurface = (): SurfacePoint | null => {
      const { positions, shapeChanges } = layer;
      const version = shapeChanges?.version ?? 0;
      if (finder?.surface.positions !== positions) {
        finder = { surface: new SurfaceFinder(positions, surface.index), version };
      } else if (finder.version !== version) {
        finder.surface.update(shapeChanges!.since(finder.version)?.box ?? null);
        finder.version = version;
      }
      const inverse = toShape(shape);
      const ray = raycaster.ray.clone().applyMatrix4(inverse);
      const hit = finder.surface.cast(ray);
      if (!hit) return null;
      const { a, b, c } = hit.face;
      const at = (values: Float32Array, v: number) => new THREE.Vector3().fromArray(values, v * 3);
      const weights = THREE.Triangle.getBarycoord(hit.point, at(positions, a), at(positions, b), at(positions, c), new THREE.Vector3());
      if (!weights) return null;
      const blend = (values: Float32Array) => at(values, a).multiplyScalar(weights.x)
        .addScaledVector(at(values, b), weights.y)
        .addScaledVector(at(values, c), weights.z);
      const seen = blend(layer.normals).normalize();
      const facing = seen.dot(ray.direction) > 0 ? -1 : 1;
      const point: SurfacePoint = {
        position: blend(surface.positions),
        normal: blend(surface.normals).normalize().multiplyScalar(facing),
        part: surface.parts[a],
      };
      if (surface.place) point.rest = { position: blend(surface.rest), normal: blend(surface.restNormals).normalize() };
      if (layer.sculpted) point.shown = { position: hit.point.clone(), normal: seen.multiplyScalar(facing) };
      return point;
    };

    /** The same point on the other side of the shape, if there is surface there */
    const mirrorOf = ({ position, normal, part }: SurfacePoint): SurfacePoint | null => {
      const { tool: { size } } = latest.current;
      const other = {
        position: position.clone().setX(surface.bounds.min.x + surface.bounds.max.x - position.x),
        normal: normal.clone().setX(-normal.x),
        part,
      };
      // Looked for along the normal: the other side can be higher or lower, as
      // stacked colors and reliefs are
      const reach = surface.size * MIRROR_REACH;
      raycaster.ray.origin.copy(other.position).addScaledVector(other.normal, reach).applyMatrix4(shape.matrixWorld);
      raycaster.ray.direction.copy(other.normal).negate().transformDirection(shape.matrixWorld);
      let onSurface: SurfacePoint | null = null;
      let closest = reach;
      for (const hit of cast()) {
        const point = pointAt(hit);
        const away = point ? point.position.distanceTo(other.position) : Infinity;
        if (point && away <= closest && point.normal.dot(other.normal) > 0.5) {
          onSurface = point;
          closest = away;
        }
      }
      if (onSurface) return onSurface;
      // Just beside an edge: the nearest point of the surface still takes the paint
      const v = layer.nearest(other);
      if (v < 0) return null;
      const found = atVertex(v);
      if (found.position.distanceTo(other.position) > surface.size * Math.max(0.03, size)) return null;
      // Without modeling the exact mirrored point can be kept
      return surface.place ? found : { ...other, part: found.part };
    };

    /** The point of the surface at a place of the screen */
    const pickAt = ({ x, y }: ScreenPoint, many = false): SurfacePoint | null => {
      const rect = canvas.getBoundingClientRect();
      ndc.set(((x - rect.left) / rect.width) * 2 - 1, 1 - ((y - rect.top) / rect.height) * 2);
      raycaster.setFromCamera(ndc, camera);
      const { pieces } = latest.current;
      if (pieces) {
        const hit = piecesRef.current && raycaster.intersectObject(piecesRef.current, false)[0];
        if (!hit || hit.instanceId === undefined) return null;
        return atVertex(pieces.vertex[hit.instanceId]);
      }
      if (many || layer.sculpted) return castSurface();
      const hit = cast()[0];
      return hit ? pointAt(hit) : null;
    };
    const pick = (e: PointerEvent) => {
      shape.updateWorldMatrix(true, true);
      return pickAt({ x: e.clientX, y: e.clientY });
    };

    /** Brush, eraser and separations can draw the outline of a shape */
    const outlined = () => {
      const { tool, stroke = "free" } = latest.current.tool;
      return stroke !== "free" && (tool === "brush" || tool === "erase" || tool === "cut") ? stroke : null;
    };

    const placeRing = (ring: THREE.Group | null, point: SurfacePoint | null) => {
      if (!ring) return;
      ring.visible = !!point;
      if (!point) return;
      const { tool, size } = latest.current.tool;
      const seen = point.shown ?? layer.shownAt(point);
      ring.position.copy(seen.position).addScaledVector(seen.normal, surface.spacing);
      ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), seen.normal);
      ring.scale.setScalar(surface.size * (tool === "brush" || tool === "erase" || tool === "sculpt" ? size : 0.012));
    };
    const showCursor = (point: SurfacePoint | null) => {
      placeRing(cursor.current, point);
      const { mirror, tool } = latest.current.tool;
      placeRing(reflection.current, point && mirror && tool !== "pick" ? mirrorOf(point) : null);
      canvas.style.cursor = point || outlined() ? "crosshair" : "";
      invalidate();
    };

    /** The outline from where the drag started, laid on the shape */
    const lay = (to: ScreenPoint, spacing: number, even: boolean): SurfacePoint[][] => {
      const kind = outlined();
      if (!kind || !from) return [];
      shape.updateWorldMatrix(true, true);
      const points = outlineOf(kind, from, to, spacing, even).map((place) => pickAt(place, true));
      const runs = runsOf(points, surface.size * JUMP);
      if (!latest.current.tool.mirror) return runs;
      const mirrored = points.map((point) => (point ? mirrorOf(point) : null));
      return [...runs, ...runsOf(mirrored, surface.size * JUMP)];
    };

    const encode = (points: SurfacePoint[]) => points.flatMap((point) => encodePoint(surface, point));
    /** The step that a line of points makes with the tool in hand */
    const stepOf = (points: SurfacePoint[]): PaintOp | null => {
      const { tool, color, size, tip } = latest.current.tool;
      const shaped = tip === "square" ? { tip } : {};
      if (tool === "cut") return { tool, points: encode(points) };
      if (tool === "brush") return { tool, color, size, ...shaped, points: encode(points) };
      if (tool === "erase") return { tool, size, ...shaped, points: encode(points) };
      return null;
    };

    /** A grab moves what it holds in the plane that faces the camera */
    let held: { from: THREE.Vector3; plane: THREE.Plane } | null = null;
    const grabbing = () => {
      const { tool, mode } = latest.current.tool;
      return tool === "sculpt" && mode === "grab";
    };
    const hold = (point: SurfacePoint) => {
      const from = (point.shown ?? layer.shownAt(point)).position.clone();
      const facing = camera.getWorldDirection(new THREE.Vector3()).transformDirection(toShape(shape));
      held = { from, plane: new THREE.Plane().setFromNormalAndCoplanarPoint(facing, from) };
    };
    /** How far the pointer has taken what it holds */
    const heldMove = (e: PointerEvent): THREE.Vector3 | null => {
      if (!held) return null;
      const rect = canvas.getBoundingClientRect();
      ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, 1 - ((e.clientY - rect.top) / rect.height) * 2);
      raycaster.setFromCamera(ndc, camera);
      const to = raycaster.ray.clone().applyMatrix4(toShape(shape)).intersectPlane(held.plane, new THREE.Vector3());
      return to ? to.sub(held.from).clampLength(0, surface.size) : null;
    };
    /** A point taken elsewhere, keeping track of where it was before modeling */
    const moved = (point: SurfacePoint, by: THREE.Vector3): SurfacePoint => {
      const result: SurfacePoint = { part: point.part, normal: point.normal, position: point.position.clone().add(by) };
      if (!point.rest) return result;
      let before = by.clone();
      if (surface.place) {
        // Modeling turns directions: find the move that leads there once modeled
        const step = surface.size * 1e-3;
        const at = (offset: THREE.Vector3) => {
          const position = point.rest!.position.clone().add(offset);
          surface.place!(point.part, position, point.rest!.normal.clone());
          return position;
        };
        const origin = at(new THREE.Vector3());
        const [x, y, z] = [new THREE.Vector3(step, 0, 0), new THREE.Vector3(0, step, 0), new THREE.Vector3(0, 0, step)]
          .map((offset) => at(offset).sub(origin).divideScalar(step));
        const bend = new THREE.Matrix3().set(x.x, y.x, z.x, x.y, y.y, z.y, x.z, y.z, z.z);
        if (Math.abs(bend.determinant()) > 1e-3) before = by.clone().applyMatrix3(bend.invert());
      }
      result.rest = { position: point.rest.position.clone().add(before), normal: point.rest.normal };
      return result;
    };

    /** Starts the line of a stroke, drawn live for every tool but the separations */
    const begin = (point: SurfacePoint, other: SurfacePoint | null) => {
      const { tool: { tool, color, size, mirror, tip, mode = "push", strength = 0.5 }, onStroke } = latest.current;
      drawing.current = [point];
      reflected = other ? [other] : [];
      if (tool === "cut") return;
      if (tool === "sculpt") {
        // One stroke for both sides, so that they don't add up where they meet
        const both = layer.sculptStroke(mode, size, strength);
        stroke = both;
        twin = { add: (points) => both.add(points, 1) };
      } else {
        stroke = layer.stroke(size, tool === "brush" ? color : null, tip);
        twin = mirror ? layer.stroke(size, tool === "brush" ? color : null, tip) : null;
      }
      stroke.add([point]);
      if (other) twin?.add([other]);
      onStroke();
    };

    /** Makes a step of the line drawn so far */
    const commit = () => {
      const line = drawing.current;
      stroke = null;
      twin = null;
      drawing.current = null;
      setPreview((n) => n + 1);
      const grabbed = held !== null;
      held = null;
      if (!line) return;
      const { tool: { tool, size, mode = "push", strength = 0.5 }, onPaint } = latest.current;
      // Taking hold without moving changes nothing
      if (grabbed && line.length < 2) return;
      if (tool === "cut") {
        if (line.length < 2) return;
        const ops = [line, reflected].filter((points) => points.length > 1).map(stepOf).filter((op) => op !== null);
        for (const op of ops) layer.apply(op);
        latest.current.onStroke();
        onPaint?.(...ops);
      } else if (tool === "sculpt") {
        const op: PaintOp = {
          tool, mode, size, strength, points: encode(line),
          ...(reflected.length > 0 ? { mirrored: encode(reflected) } : {}),
        };
        layer.adopt(op);
        onPaint?.(op);
      } else if (tool === "brush" || tool === "erase") {
        const ops = [line, reflected].filter((points) => points.length > 0).map(stepOf).filter((op) => op !== null);
        layer.adopt(...ops);
        onPaint?.(...ops);
      }
    };

    const down = (e: PointerEvent) => {
      painted = false;
      if (e.button !== 0 || pointer !== null) return;
      const point = pick(e);
      // A shape may start beside the artwork. Otherwise the drag turns it
      if (!point && !outlined()) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      painted = true;
      const { tool: { tool, color, tolerance, face, mirror, pattern }, onPaint, onPickColor, onStroke } = latest.current;
      if (outlined()) {
        pointer = e.pointerId;
        canvas.setPointerCapture(e.pointerId);
        from = { x: e.clientX, y: e.clientY };
        outlines.current = [];
        return;
      }
      if (!point) return;
      if (tool === "pick") {
        const vertex = layer.nearest(point);
        if (vertex >= 0) onPickColor?.(`#${layer.colorAt(vertex, new THREE.Color()).getHexString()}`);
        return;
      }
      const other = mirror ? mirrorOf(point) : null;
      if (tool === "fill") {
        const fill = (at: SurfacePoint): PaintOp =>
          ({ tool: "fill", color, tolerance, face, ...(pattern ? { pattern } : {}), points: encodePoint(surface, at) });
        const ops = [fill(point), ...(other ? [fill(other)] : [])];
        for (const op of ops) layer.apply(op);
        onStroke();
        onPaint?.(...ops);
        return;
      }
      pointer = e.pointerId;
      canvas.setPointerCapture(e.pointerId);
      if (grabbing()) hold(point);
      begin(point, other);
    };

    const move = (e: PointerEvent) => {
      if (from && e.pointerId === pointer) {
        e.stopImmediatePropagation();
        const to = { x: e.clientX, y: e.clientY };
        const even = e.shiftKey;
        // Once a frame: laying a whole outline takes longer than one pointer event
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
          outlines.current = lay(to, PREVIEW_SPACING, even);
          setPreview((n) => n + 1);
          invalidate();
        });
        return;
      }
      if (held && e.pointerId === pointer) {
        e.stopImmediatePropagation();
        const by = heldMove(e);
        const line = drawing.current;
        if (!by || !line || !stroke) return;
        const target = moved(line[0], by);
        line[1] = target;
        stroke.add([target]);
        if (reflected.length > 0) {
          const other = moved(reflected[0], by.clone().setX(-by.x));
          reflected[1] = other;
          twin?.add([other]);
        }
        latest.current.onStroke();
        return;
      }
      const point = pick(e);
      showCursor(point);
      if (e.pointerId !== pointer) return;
      e.stopImmediatePropagation();
      const line = drawing.current;
      if (!point || !line) return;
      const { tool: { tool, size, mirror } } = latest.current;
      const step = surface.size * (tool === "cut" ? 0.008 : Math.max(0.004, size / (tool === "sculpt" ? 6 : 4)));
      if (point.position.distanceTo(line[line.length - 1].position) < step) return;
      line.push(point);
      const other = mirror ? mirrorOf(point) : null;
      if (other) reflected.push(other);
      if (stroke) {
        stroke.add([point]);
        if (other) twin?.add([other]);
        latest.current.onStroke();
      } else {
        setPreview((n) => n + 1);
        invalidate();
      }
      if (line.length >= LONGEST_STROKE) {
        commit();
        begin(point, other);
      }
    };

    const up = (e: PointerEvent) => {
      if (e.pointerId !== pointer) return;
      e.stopImmediatePropagation();
      pointer = null;
      if (from) {
        cancelAnimationFrame(frame);
        const ops = e.type === "pointercancel"
          ? []
          : lay({ x: e.clientX, y: e.clientY }, SHAPE_SPACING, e.shiftKey).map(stepOf).filter((op) => op !== null);
        from = null;
        outlines.current = [];
        setPreview((n) => n + 1);
        for (const op of ops) layer.apply(op);
        latest.current.onStroke();
        if (ops.length > 0) latest.current.onPaint?.(...ops);
        return;
      }
      commit();
    };

    // The click that ends a painting gesture must not select anything
    const click = (e: Event) => { if (painted) e.stopImmediatePropagation(); };
    const leave = () => { showCursor(null); };
    const menu = (e: Event) => e.preventDefault();

    // Capture, to come before the controls and the clicks of the scene
    canvas.addEventListener("pointerdown", down, true);
    canvas.addEventListener("pointermove", move, true);
    canvas.addEventListener("pointerup", up, true);
    canvas.addEventListener("pointercancel", up, true);
    canvas.addEventListener("click", click, true);
    canvas.addEventListener("pointerleave", leave);
    canvas.addEventListener("contextmenu", menu);
    const touchAction = canvas.style.touchAction;
    canvas.style.touchAction = "none";
    return () => {
      canvas.removeEventListener("pointerdown", down, true);
      canvas.removeEventListener("pointermove", move, true);
      canvas.removeEventListener("pointerup", up, true);
      canvas.removeEventListener("pointercancel", up, true);
      canvas.removeEventListener("click", click, true);
      canvas.removeEventListener("pointerleave", leave);
      canvas.removeEventListener("contextmenu", menu);
      canvas.style.touchAction = touchAction;
      canvas.style.cursor = "";
      cancelAnimationFrame(frame);
      drawing.current = null;
      outlines.current = [];
      invalidate();
    };
  }, [gl, camera, shape, surface, layer, sources, piecesRef, invalidate]);

  // The first stroke must not wait
  const sculpting = tool.tool === "sculpt";
  useEffect(() => {
    if (!sculpting) return;
    const steps = layer.prepareSculpting();
    let timer = 0;
    const next = () => {
      if (!steps.next().done) timer = window.setTimeout(next, 30);
    };
    timer = window.setTimeout(next, 60);
    return () => clearTimeout(timer);
  }, [sculpting, layer]);

  // The separation or the shape being drawn
  const growing = useMemo(
    () => {
      const lines = outlines.current.length > 0
        ? outlines.current
        : drawing.current && latest.current.tool.tool === "cut" ? [drawing.current] : [];
      return lines.flatMap((line) => lineOf(line.map((point) => point.shown ?? layer.shownAt(point)), surface.spacing));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [surface, layer, preview]
  );

  const ring = (ref: React.RefObject<THREE.Group | null>) => (
    <group ref={ref} name={SELECTION_NAME} visible={false}>
      <mesh raycast={noRaycast} renderOrder={12}>
        <ringGeometry args={[0.93, 1.08, tool.tip === "square" && (tool.tool === "brush" || tool.tool === "erase") ? 4 : 48, 1, tool.tip === "square" ? Math.PI / 4 : 0]} />
        <meshBasicMaterial color="#000000" depthTest={false} transparent opacity={0.6} toneMapped={false} />
      </mesh>
      <mesh raycast={noRaycast} renderOrder={13}>
        <ringGeometry args={[0.82, 0.93, tool.tip === "square" && (tool.tool === "brush" || tool.tool === "erase") ? 4 : 48, 1, tool.tip === "square" ? Math.PI / 4 : 0]} />
        <meshBasicMaterial color={tool.tool === "brush" || tool.tool === "fill" ? tool.color : "#ffffff"} depthTest={false} transparent toneMapped={false} />
      </mesh>
    </group>
  );

  return (
    <>
      <Lines corners={growing} />
      {ring(cursor)}
      {ring(reflection)}
    </>
  );
}

// ---------------------------------------------------------------------------
// Exports
// ---------------------------------------------------------------------------

/**
 * Offer what is on screen as ordinary meshes with a color per vertex, in the
 * coordinates of the shape: `shape.userData.bake()`.
 */
function useBake({ surface, layer, sources, shape }: Built, mosaic: ResolvedMosaic | null, pieces: Pieces | null, version: number) {
  useEffect(() => {
    if (!(pieces && mosaic) && !layer.painted && !layer.sculpted) return;
    shape.userData.bake = (): THREE.Mesh[] => {
      const material = (source: THREE.Material) => {
        const { roughness = 0.5, metalness = 0 } = source as THREE.MeshStandardMaterial;
        return new THREE.MeshStandardMaterial({ vertexColors: true, roughness, metalness });
      };
      if (pieces && mosaic) {
        const colors = colorsOfPieces(layer, pieces);
        const geometry = mosaic.piece === "cube" && mosaic.gap === 0
          ? cubeShell(pieces, colors)
          : mergePieces(pieces, mosaic.piece, pieces.cell * (1 - mosaic.gap), colors);
        return [new THREE.Mesh(geometry, material(sources[0].material as THREE.Material))];
      }
      const color = new THREE.Color();
      return surface.meshes.map(({ vertexStart, vertexCount, indexStart, indexCount }, i) => {
        const colors = new Float32Array(vertexCount * 3);
        for (let v = 0; v < vertexCount; v++) layer.colorAt(vertexStart + v, color).toArray(colors, v * 3);
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute("position", new THREE.BufferAttribute(layer.positions.slice(vertexStart * 3, (vertexStart + vertexCount) * 3), 3));
        geometry.setAttribute("normal", new THREE.BufferAttribute(layer.normals.slice(vertexStart * 3, (vertexStart + vertexCount) * 3), 3));
        geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
        geometry.setIndex(new THREE.BufferAttribute(surface.index.slice(indexStart, indexStart + indexCount).map((v) => v - vertexStart), 1));
        return new THREE.Mesh(geometry, material(sources[i].material as THREE.Material));
      });
    };
    return () => { delete shape.userData.bake; };
  }, [surface, layer, sources, shape, mosaic, pieces, version]);
}
