/**
 * =============================================================================
 * Shape Helpers
 * =============================================================================
 *
 * What every kind of shape on screen shares: the selection frame, clicks on
 * parts and the bent or repeated versions of a mesh.
 *
 * @packageDocumentation
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useThree, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import { PART_STRIDE, type Arranged, type Placement } from "./arrange";
import { SELECTION_NAME } from "./names";
import type { PartInfo } from "./types";

/** Frame around the selected part. */
export function SelectionFrame({ bounds }: { bounds: THREE.Box3 }) {
  const geometry = useMemo(() => {
    const size = bounds.getSize(new THREE.Vector3());
    const margin = Math.max(size.x, size.y, size.z) * 0.04;
    const box = new THREE.BoxGeometry(size.x + margin, size.y + margin, size.z + margin);
    const edges = new THREE.EdgesGeometry(box);
    box.dispose();
    return edges;
  }, [bounds]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  if (bounds.isEmpty()) return null;
  return (
    <lineSegments name={SELECTION_NAME} geometry={geometry} position={bounds.getCenter(new THREE.Vector3())} renderOrder={10}>
      <lineBasicMaterial color="#ffffff" depthTest={false} transparent opacity={0.9} toneMapped={false} />
    </lineSegments>
  );
}

/** Report a click on a part, but not the end of a drag. */
export function usePartClick(onPartClick: ((id: number | null) => void) | undefined, findPart: (event: ThreeEvent<MouseEvent>) => number | null) {
  if (!onPartClick) return undefined;
  return (event: ThreeEvent<MouseEvent>) => {
    if (event.delta > CLICK_TOLERANCE) return;
    event.stopPropagation();
    onPartClick(findPart(event));
  };
}

/** Pixels the pointer may move during a click */
const CLICK_TOLERANCE = 4;

/** Tell the page which parts exist, each time they change. */
export function useReportParts(parts: PartInfo[] | undefined, onPartsChange?: (parts: PartInfo[]) => void) {
  const callback = useRef(onPartsChange);
  callback.current = onPartsChange;
  const reported = useRef("");
  useEffect(() => {
    if (!parts) return;
    // Moving a part makes the shape again, with the same parts
    const key = JSON.stringify(parts);
    if (key === reported.current) return;
    reported.current = key;
    callback.current?.(parts);
  }, [parts]);
}

/** The bent and repeated version of the shape, rebuilt when `revision` changes. */
export function useArranged(build: (() => Arranged) | null, revision: unknown): Arranged | null {
  const [arranged, setArranged] = useState<Arranged | null>(null);
  const latest = useRef(build);
  latest.current = build;
  const active = !!build;
  // Runs after the meshes have their depth, places and colors
  useLayoutEffect(() => {
    if (!latest.current) { setArranged(null); return; }
    const next = latest.current();
    setArranged(next);
    return () => next.geometries.forEach(({ geometry }) => geometry.dispose());
  }, [active, revision]);
  return active ? arranged : null;
}

/** Where a painted point goes, in the coordinates of the centered shape. */
export function usePlacement(arranged: Arranged | null): Placement | undefined {
  return useMemo(() => arranged
    ? (part, position, normal) => {
        arranged.place(part, position, normal);
        position.sub(arranged.center);
      }
    : undefined, [arranged]);
}

/** A matrix as the props of an object. */
export function placed(matrix: THREE.Matrix4) {
  const position = new THREE.Vector3();
  const quaternion = new THREE.Quaternion();
  const scale = new THREE.Vector3();
  matrix.decompose(position, quaternion, scale);
  return { position, quaternion, scale };
}

/** Space taken by one part of a bent geometry. */
export function boundsOfPart(geometry: THREE.BufferGeometry, partOf: (vertex: number) => number, part: number): THREE.Box3 {
  const box = new THREE.Box3();
  const point = new THREE.Vector3();
  const position = geometry.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < position.count; i++) {
    if (partOf(i) === part) box.expandByPoint(point.fromBufferAttribute(position, i));
  }
  return box;
}

/** The part that was hit, whatever copy it is in. */
export const partHit = ({ object, face }: ThreeEvent<MouseEvent>): number | null =>
  face && object.userData.partOf ? object.userData.partOf(face.a) % PART_STRIDE : object.userData.part ?? null;

/** Load a texture, dropping stale requests and freeing GPU memory. */
function useSurfaceTexture(url: string | undefined, onError?: (error: Error) => void): THREE.Texture | null {
  const [texture, setTexture] = useState<THREE.Texture | null>(null);
  const maxAnisotropy = useThree((s) => s.gl.capabilities.getMaxAnisotropy());
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  useEffect(() => {
    if (!url) {
      setTexture(null);
      return;
    }
    let cancelled = false;
    new THREE.TextureLoader().load(
      url,
      (loaded) => {
        if (cancelled) {
          loaded.dispose();
          return;
        }
        loaded.wrapS = THREE.RepeatWrapping;
        loaded.wrapT = THREE.RepeatWrapping;
        loaded.colorSpace = THREE.SRGBColorSpace;
        loaded.anisotropy = Math.min(8, maxAnisotropy);
        loaded.center.set(0.5, 0.5);
        setTexture(loaded);
      },
      undefined,
      () => {
        if (cancelled) return;
        console.warn("[Utraxis 3D] The texture could not be loaded.");
        setTexture(null);
        onErrorRef.current?.(new Error("The texture could not be loaded."));
      }
    );
    return () => { cancelled = true; };
  }, [url, maxAnisotropy]);

  useEffect(() => () => texture?.dispose(), [texture]);

  return texture;
}

/** Load a texture and keep its placement in sync with the texture props. */
export function usePlacedTexture(
  url: string | undefined,
  repeat: number | [number, number],
  rotation: number,
  [offsetX, offsetY]: [number, number],
  onError?: (error: Error) => void
): THREE.Texture | null {
  const invalidate = useThree((state) => state.invalidate);
  const texture = useSurfaceTexture(url, onError);
  const [repeatX, repeatY] = Array.isArray(repeat) ? repeat : [repeat, repeat];
  useLayoutEffect(() => {
    if (!texture) return;
    texture.offset.set(offsetX, offsetY);
    texture.repeat.set(repeatX, repeatY);
    texture.rotation = rotation;
    invalidate();
  }, [texture, repeatX, repeatY, rotation, offsetX, offsetY, invalidate]);
  return texture;
}
