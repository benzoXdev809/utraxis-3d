/**
 * =============================================================================
 * Dragging Parts
 * =============================================================================
 *
 * Move the selected letter, shape or piece with the pointer. A drag that
 * starts anywhere else still turns the whole shape.
 *
 * @packageDocumentation
 */

import { useEffect, useRef } from "react";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import { PART_STRIDE } from "./arrange";
import { MESH_NAME } from "./names";
import type { PartStyles } from "./types";

/** Pixels the pointer may move during a click */
const CLICK_TOLERANCE = 4;

interface PartDragProps {
  groupRef: React.RefObject<THREE.Group | null>;
  selected: number | null;
  styles?: PartStyles;
  /** Length that a move of 1 stands for, in the units of the shape */
  unit: number;
  /** -1 when Y of the shape points down */
  up: 1 | -1;
  onMove: (id: number, x: number, y: number) => void;
}

export function PartDrag(props: PartDragProps) {
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const latest = useRef(props);
  latest.current = props;

  useEffect(() => {
    const canvas = gl.domElement;
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    let drag: {
      pointer: number; part: number; x: number; y: number; clientX: number; clientY: number;
      from: THREE.Vector3; plane: THREE.Plane; inverse: THREE.Matrix4; moved: boolean;
    } | null = null;
    let moved = false;

    const aim = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, 1 - ((e.clientY - rect.top) / rect.height) * 2);
      raycaster.setFromCamera(ndc, camera);
    };

    const down = (e: PointerEvent) => {
      moved = false;
      const { groupRef, selected, styles } = latest.current;
      const shape = groupRef.current;
      if (e.button !== 0 || drag || selected === null || !shape) return;
      aim(e);
      shape.updateWorldMatrix(true, true);
      const meshes: THREE.Object3D[] = [];
      shape.traverse((object) => { if (object.name === MESH_NAME && object.visible) meshes.push(object); });
      const hit = raycaster.intersectObjects(meshes, false)[0];
      if (!hit?.face) return;
      const { userData } = hit.object;
      const part = (userData.partOf ? userData.partOf(hit.face.a) : userData.part ?? 0) % PART_STRIDE;
      if (part !== selected) return;
      // The part slides in the plane of the face that was grabbed
      const inverse = shape.matrixWorld.clone().invert();
      const from = hit.point.clone().applyMatrix4(inverse);
      const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -from.z);
      const { x = 0, y = 0 } = styles?.[part] ?? {};
      drag = { pointer: e.pointerId, part, x, y, clientX: e.clientX, clientY: e.clientY, from, plane, inverse, moved: false };
      e.stopImmediatePropagation();
      canvas.setPointerCapture(e.pointerId);
    };

    const move = (e: PointerEvent) => {
      if (e.pointerId !== drag?.pointer) return;
      e.stopImmediatePropagation();
      if (!drag.moved && Math.hypot(e.clientX - drag.clientX, e.clientY - drag.clientY) <= CLICK_TOLERANCE) return;
      drag.moved = true;
      aim(e);
      const ray = raycaster.ray.clone().applyMatrix4(drag.inverse);
      const at = ray.intersectPlane(drag.plane, new THREE.Vector3());
      if (!at) return;
      const { unit, up, onMove } = latest.current;
      const round = (value: number) => Math.round(Math.min(1, Math.max(-1, value)) * 1000) / 1000;
      onMove(drag.part, round(drag.x + (at.x - drag.from.x) / unit), round(drag.y + (up * (at.y - drag.from.y)) / unit));
    };

    const release = (e: PointerEvent) => {
      if (e.pointerId !== drag?.pointer) return;
      e.stopImmediatePropagation();
      moved = drag.moved;
      drag = null;
    };

    // The click that ends a move must not select anything else
    const click = (e: Event) => { if (moved) e.stopImmediatePropagation(); };

    // Capture, to come before the controls and the clicks of the scene
    canvas.addEventListener("pointerdown", down, true);
    canvas.addEventListener("pointermove", move, true);
    canvas.addEventListener("pointerup", release, true);
    canvas.addEventListener("pointercancel", release, true);
    canvas.addEventListener("click", click, true);
    return () => {
      canvas.removeEventListener("pointerdown", down, true);
      canvas.removeEventListener("pointermove", move, true);
      canvas.removeEventListener("pointerup", release, true);
      canvas.removeEventListener("pointercancel", release, true);
      canvas.removeEventListener("click", click, true);
    };
  }, [gl, camera]);

  return null;
}
