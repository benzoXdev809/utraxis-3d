/**
 * =============================================================================
 * Frame Counter
 * =============================================================================
 *
 * Frames per second and triangles of the 3D view. The scene only draws when
 * something moves, so a still view shows "idle" rather than a low number.
 */

"use client";

import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";

/** Frames further apart than this belong to different movements */
const GAP = 250;
const REFRESH = 250;

export function frameRate(times: number[], now: number): number | null {
  if (times.length < 2 || now - times[times.length - 1] > GAP) return null;
  return Math.round((1000 * (times.length - 1)) / (times[times.length - 1] - times[0]));
}

/** Runs inside the canvas and writes into an element of the page. */
export function FrameProbe({ output }: { output: React.RefObject<HTMLElement | null> }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const times = useRef<number[]>([]);
  const drawn = useRef(0);

  useFrame(() => {
    const now = performance.now();
    const list = times.current;
    if (list.length > 0 && now - list[list.length - 1] > GAP) list.length = 0;
    list.push(now);
    while (now - list[0] > 1000) list.shift();
  });

  // Read right after the scene: what is drawn next may only be a finished image
  useEffect(() => {
    const { onAfterRender } = scene;
    scene.onAfterRender = (...args) => {
      onAfterRender.apply(scene, args);
      drawn.current = gl.info.render.triangles;
    };
    return () => { scene.onAfterRender = onAfterRender; };
  }, [gl, scene]);

  useEffect(() => {
    const timer = setInterval(() => {
      const element = output.current;
      if (!element) return;
      const rate = frameRate(times.current, performance.now());
      const triangles = drawn.current;
      const amount = triangles >= 1e6 ? `${(triangles / 1e6).toFixed(1)} M` : triangles >= 1000 ? `${Math.round(triangles / 1000)} k` : String(triangles);
      element.textContent = `${rate === null ? "idle" : `${rate} FPS`} · ${amount} triangles`;
      // For tests: memory that must not grow while the editor is used
      element.dataset.geometries = String(gl.info.memory.geometries);
      element.dataset.textures = String(gl.info.memory.textures);
    }, REFRESH);
    return () => clearInterval(timer);
  }, [gl, output]);

  return null;
}
