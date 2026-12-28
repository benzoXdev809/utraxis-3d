/**
 * =============================================================================
 * Guides
 * =============================================================================
 *
 * A floor grid and the three axes, as in most 3D software: X red to the right,
 * Y green away from the viewer, Z blue up. They are never part of a picture or
 * of an export.
 *
 * @packageDocumentation
 */

import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { SELECTION_NAME } from "./names";

export const AXIS_COLORS = { x: "#ff4d5e", y: "#5ccf3f", z: "#3d8bff" };

const noRaycast = () => {};

function segments(points: number[]) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
  return geometry;
}

/** A letter that always faces the viewer */
function letter(text: string, color: string) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const context = canvas.getContext("2d");
  if (context) {
    context.font = "bold 48px system-ui, sans-serif";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillStyle = color;
    context.fillText(text, 32, 34);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return new THREE.SpriteMaterial({ map: texture, depthTest: false, transparent: true, toneMapped: false });
}

/**
 * Drawn in a frame whose Z points up. `span` is the side of the floor,
 * `step` the size of one square.
 */
export function Guides({ span, step, floor = 0 }: { span: number; step: number; floor?: number }) {
  const half = span / 2;
  const { grid, axes, letters } = useMemo(() => {
    const lines: number[] = [];
    for (let at = step; at <= half + step / 100; at += step) {
      for (const v of [at, -at]) lines.push(v, -half, 0, v, half, 0, -half, v, 0, half, v, 0);
    }
    const reach = half * 1.08;
    return {
      grid: segments(lines),
      axes: (["x", "y", "z"] as const).map((axis, i) => {
        const from = [0, 0, 0];
        const to = [0, 0, 0];
        from[i] = axis === "z" ? 0 : -reach;
        to[i] = reach;
        return { axis, geometry: segments([...from, ...to]) };
      }),
      letters: (["x", "y", "z"] as const).map((axis, i) => {
        const at: [number, number, number] = [0, 0, 0];
        at[i] = reach + span * 0.04;
        return { axis, at, material: letter(axis.toUpperCase(), AXIS_COLORS[axis]) };
      }),
    };
  }, [span, step, half]);

  useEffect(() => () => {
    grid.dispose();
    axes.forEach(({ geometry }) => geometry.dispose());
    letters.forEach(({ material }) => {
      material.map?.dispose();
      material.dispose();
    });
  }, [grid, axes, letters]);

  return (
    <group name={SELECTION_NAME} position={[0, 0, floor]}>
      <lineSegments geometry={grid} raycast={noRaycast}>
        <lineBasicMaterial color="#ffffff" transparent opacity={0.18} toneMapped={false} depthWrite={false} />
      </lineSegments>
      {axes.map(({ axis, geometry }) => (
        <lineSegments key={axis} geometry={geometry} raycast={noRaycast}>
          <lineBasicMaterial color={AXIS_COLORS[axis]} toneMapped={false} />
        </lineSegments>
      ))}
      {letters.map(({ axis, at, material }) => (
        <sprite key={axis} position={at} scale={span * 0.06} material={material} raycast={noRaycast} />
      ))}
    </group>
  );
}
