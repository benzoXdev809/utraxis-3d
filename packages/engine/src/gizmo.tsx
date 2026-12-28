/**
 * =============================================================================
 * Handles
 * =============================================================================
 *
 * The arrows, rings and boxes that move, turn and stretch something with the
 * pointer: red for X, green for Y, blue for Z, as in most 3D software. Holding
 * Ctrl snaps to whole steps.
 *
 * @packageDocumentation
 */

import { useEffect, useLayoutEffect, useRef } from "react";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import { TransformControls } from "three/examples/jsm/controls/TransformControls.js";
import { SELECTION_NAME } from "./names";
import type { GizmoMode, PartStyle } from "./types";

/** What has changed since the drag started, in the frame the handles are in */
export interface GizmoDrag {
  move: THREE.Vector3;
  /** The new orientation */
  quaternion: THREE.Quaternion;
  /** Factors, 1 when nothing is stretched */
  scale: THREE.Vector3;
}

export interface GizmoProps {
  mode: GizmoMode;
  position: [number, number, number];
  /** Orientation of the handles when turning and stretching. Moving follows the frame */
  rotation?: THREE.Euler;
  /** Which of X, Y and Z can be grabbed */
  axes?: [boolean, boolean, boolean];
  /** Distance that moving snaps to while Ctrl is held */
  step?: number;
  onStart?: () => void;
  onDrag: (drag: GizmoDrag) => void;
  onEnd?: () => void;
}

const MODES = { move: "translate", turn: "rotate", scale: "scale" } as const;
const SNAP_TURN = (15 * Math.PI) / 180;
const SNAP_SCALE = 0.1;

export function Gizmo(props: GizmoProps) {
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const scene = useThree((s) => s.scene);
  const invalidate = useThree((s) => s.invalidate);
  const proxy = useRef<THREE.Object3D>(null);
  const controls = useRef<TransformControls | null>(null);
  const dragging = useRef(false);
  const latest = useRef(props);
  latest.current = props;
  const { mode, position, rotation, axes = [true, true, true], step } = props;

  useEffect(() => {
    const object = proxy.current;
    const canvas = gl.domElement;
    // Listening around the canvas comes before the listeners of the scene itself
    const host = canvas.parentElement;
    if (!object || !host) return;
    const handles = new TransformControls(camera);
    handles.attach(object);
    handles.setSpace("local");
    handles.size = 0.85;
    const helper = handles.getHelper();
    helper.name = SELECTION_NAME;
    scene.add(helper);
    controls.current = handles;

    const start = new THREE.Vector3();
    handles.addEventListener("change", () => invalidate());
    handles.addEventListener("objectChange", () => {
      latest.current.onDrag({
        move: object.position.clone().sub(start),
        quaternion: object.quaternion.clone(),
        scale: object.scale.clone(),
      });
    });

    const pointer = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      return {
        x: ((e.clientX - rect.left) / rect.width) * 2 - 1,
        y: 1 - ((e.clientY - rect.top) / rect.height) * 2,
        button: e.button,
      } as unknown as PointerEvent;
    };
    let id: number | null = null;
    let swallow = false;

    const down = (e: PointerEvent) => {
      swallow = false;
      if (e.button !== 0 || id !== null) return;
      handles.pointerHover(pointer(e));
      if (!handles.axis) return;
      e.stopPropagation();
      e.preventDefault();
      id = e.pointerId;
      swallow = true;
      dragging.current = true;
      host.setPointerCapture(e.pointerId);
      start.copy(object.position);
      latest.current.onStart?.();
      handles.pointerDown(pointer(e));
    };
    const move = (e: PointerEvent) => {
      if (id === null) {
        const before = handles.axis;
        handles.pointerHover(pointer(e));
        if (handles.axis !== before) invalidate();
        return;
      }
      if (e.pointerId !== id) return;
      e.stopPropagation();
      handles.translationSnap = e.ctrlKey ? latest.current.step ?? null : null;
      handles.rotationSnap = e.ctrlKey ? SNAP_TURN : null;
      handles.scaleSnap = e.ctrlKey ? SNAP_SCALE : null;
      handles.pointerMove({ ...pointer(e), button: -1 } as unknown as PointerEvent);
    };
    const up = (e: PointerEvent) => {
      if (e.pointerId !== id) return;
      e.stopPropagation();
      id = null;
      handles.pointerUp({ ...pointer(e), button: 0 } as unknown as PointerEvent);
      dragging.current = false;
      // Where it ended up is now its place
      const { position: at, rotation: turned, mode: current } = latest.current;
      settle(object, at, turned, current);
      latest.current.onEnd?.();
      invalidate();
    };
    // The click that ends a drag must not select or deselect anything
    const click = (e: Event) => {
      if (swallow) e.stopPropagation();
      swallow = false;
    };

    host.addEventListener("pointerdown", down, true);
    host.addEventListener("pointermove", move, true);
    host.addEventListener("pointerup", up, true);
    host.addEventListener("pointercancel", up, true);
    host.addEventListener("click", click, true);
    invalidate();
    return () => {
      host.removeEventListener("pointerdown", down, true);
      host.removeEventListener("pointermove", move, true);
      host.removeEventListener("pointerup", up, true);
      host.removeEventListener("pointercancel", up, true);
      host.removeEventListener("click", click, true);
      scene.remove(helper);
      handles.detach();
      // Not `handles.dispose()`: that expects to have been listening itself
      (helper as unknown as { dispose: () => void }).dispose();
      controls.current = null;
      dragging.current = false;
      invalidate();
    };
  }, [gl, camera, scene, invalidate]);

  useLayoutEffect(() => {
    const handles = controls.current;
    if (!handles) return;
    handles.setMode(MODES[mode]);
    [handles.showX, handles.showY, handles.showZ] = axes;
    invalidate();
  });

  // The handles stay where the thing is, unless they are what moves it
  useLayoutEffect(() => {
    if (dragging.current || !proxy.current) return;
    settle(proxy.current, position, rotation, mode);
    invalidate();
  }, [position, rotation, mode, step, invalidate]);

  return <object3D ref={proxy} />;
}

function settle(object: THREE.Object3D, position: [number, number, number], rotation: THREE.Euler | undefined, mode: GizmoMode) {
  object.position.set(...position);
  object.quaternion.identity();
  if (rotation && mode !== "move") object.quaternion.setFromEuler(rotation);
  object.scale.set(1, 1, 1);
  object.updateMatrixWorld();
}

// ---------------------------------------------------------------------------
// Parts of a flat design or of a model
// ---------------------------------------------------------------------------

const PART_SIZE = { min: 0.1, max: 10 };
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const round = (value: number) => Math.round(value * 1000) / 1000;

export interface PartGizmoProps {
  mode: GizmoMode;
  /** Middle of the part, in the coordinates of the shape */
  center: THREE.Vector3;
  /** True when Y of the shape points down, as in SVG artwork */
  mirrored?: boolean;
  /** Length that a move of 1 stands for */
  unit: number;
  style: PartStyle;
  onChange: (change: PartStyle) => void;
}

/** Handles on one letter, shape or piece: they write its `PartStyle`. */
export function PartGizmo({ mode, center, mirrored = false, unit, style, onChange }: PartGizmoProps) {
  const from = useRef<PartStyle>(style);
  const turned = new THREE.Euler(0, -((style.turn ?? 0) * Math.PI) / 180, 0);
  // The handles are laid out with Z up: across and up move the part, the third axis is depth
  const position: [number, number, number] = [center.x, -center.z, mirrored ? -center.y : center.y];

  const drag = ({ move, quaternion, scale }: GizmoDrag) => {
    const base = from.current;
    if (mode === "move") {
      onChange({
        x: round(clamp((base.x ?? 0) + move.x / unit, -1, 1)),
        y: round(clamp((base.y ?? 0) + move.z / unit, -1, 1)),
      });
    } else if (mode === "turn") {
      // Turning about the axis that points away is clockwise on screen
      const angle = (2 * Math.atan2(quaternion.y, quaternion.w) * 180) / Math.PI;
      const turn = ((-angle + 540) % 360) - 180;
      onChange({ turn: Math.round(turn * 10) / 10 });
    } else {
      const across = Math.abs(scale.x);
      const up = Math.abs(scale.z);
      onChange(Math.abs(across - up) < 1e-3
        ? { size: round(clamp((base.size ?? 1) * across, PART_SIZE.min, PART_SIZE.max)) }
        : {
          stretchX: round(clamp((base.stretchX ?? 1) * across, PART_SIZE.min, PART_SIZE.max)),
          stretchY: round(clamp((base.stretchY ?? 1) * up, PART_SIZE.min, PART_SIZE.max)),
        });
    }
  };

  const handles = (
    <group rotation={[-Math.PI / 2, 0, 0]}>
      <Gizmo
        mode={mode}
        position={position}
        rotation={turned}
        axes={mode === "turn" ? [false, true, false] : [true, false, true]}
        step={unit / 50}
        onStart={() => { from.current = style; }}
        onDrag={drag}
      />
    </group>
  );
  return mirrored ? <group scale={[1, -1, 1]}>{handles}</group> : handles;
}
