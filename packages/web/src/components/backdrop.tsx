/**
 * =============================================================================
 * Backdrop
 * =============================================================================
 *
 * Draws the gradient, pattern or picture behind the shape as the background of
 * the scene, so that images and videos include it.
 */

"use client";

import { useEffect, useRef, useState } from "react";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import { backdropSource, drawBackdrop, type BackdropSettings } from "@/lib/backdrop";

/** Redraws the backdrop for another size, before an export is rendered. */
export type BackdropPainter = (width: number, height: number) => void;

/** Large enough for 4K, without spending memory on more */
const MAX_SIDE = 4096;

export function Backdrop({ color, settings, painterRef }: {
  color: string;
  settings: BackdropSettings;
  painterRef: React.RefObject<BackdropPainter | null>;
}) {
  const scene = useThree((s) => s.scene);
  const invalidate = useThree((s) => s.invalidate);
  const width = useThree((s) => Math.round(s.size.width * s.viewport.dpr));
  const height = useThree((s) => Math.round(s.size.height * s.viewport.dpr));

  const url = backdropSource(color, settings);
  const [picture, setPicture] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    if (!url) { setPicture(null); return; }
    let cancelled = false;
    const image = new Image();
    image.src = url;
    image.decode().then(() => { if (!cancelled) setPicture(image); }, () => { if (!cancelled) setPicture(null); });
    return () => { cancelled = true; };
  }, [url]);

  const latest = useRef({ color, settings, picture });
  latest.current = { color, settings, picture };
  const target = useRef<{ canvas: HTMLCanvasElement; texture: THREE.CanvasTexture } | null>(null);

  const paint = useRef<BackdropPainter>((w, h) => {
    const scale = Math.min(1, MAX_SIDE / Math.max(w, h, 1));
    const [across, down] = [Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale))];
    let current = target.current;
    // A texture cannot change size: it gets a new one
    if (!current || current.canvas.width !== across || current.canvas.height !== down) {
      current?.texture.dispose();
      const canvas = document.createElement("canvas");
      canvas.width = across;
      canvas.height = down;
      const texture = new THREE.CanvasTexture(canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.generateMipmaps = false;
      texture.minFilter = THREE.LinearFilter;
      current = target.current = { canvas, texture };
    }
    const { color, settings, picture } = latest.current;
    drawBackdrop(current.canvas.getContext("2d")!, across, down, color, settings, picture);
    current.texture.needsUpdate = true;
    scene.background = current.texture;
  }).current;

  useEffect(() => {
    paint(width, height);
    invalidate();
  }, [paint, invalidate, width, height, color, settings, picture]);

  useEffect(() => {
    painterRef.current = paint;
    return () => {
      painterRef.current = null;
      if (scene.background === target.current?.texture) scene.background = null;
      target.current?.texture.dispose();
      target.current = null;
      invalidate();
    };
  }, [paint, painterRef, scene, invalidate]);

  return null;
}
