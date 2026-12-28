/**
 * =============================================================================
 * Controls & Animations
 * =============================================================================
 *
 * Camera controls and animation primitives. Provides smooth orbit with
 * momentum, intro transitions (zoom/fade), and looping animations driven by
 * useFrame. All motion is time-based (same feel at 60, 120 or 144 Hz) and only
 * requests new frames while something is actually moving.
 *
 * @packageDocumentation
 */

import { useRef, useEffect, useLayoutEffect } from "react";
import { useThree, useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { getAnimationCycle, type AnimationType } from "./types";

export { getAnimationCycle } from "./types";
export type { AnimationType } from "./types";

/** Shared fallback used when a component is not given its own `introRef`. */
export const introComplete = { current: false };

/** Longest time step, so motion never jumps after a stall or a hidden tab */
const MAX_DELTA = 1 / 20;

/** Seconds between two images from which a device is not animating any more, and how many of them tell it for sure */
const CRAWL = 0.12;
const CRAWLS = 3;

/** Images in a row, close to each other, after which a device is quick after all */
const QUICK = 1 / 25;
const QUICKS = 20;

/**
 * Tells a device that cannot animate from one that stalled once, while shaders
 * were made. Give it the time of every image: it answers when it is sure.
 */
export class Pace {
  private late = 0;
  private quick = 0;
  read(delta: number): "crawling" | "quick" | null {
    this.late = delta > CRAWL ? this.late + 1 : 0;
    this.quick = delta < QUICK ? this.quick + 1 : 0;
    return this.late >= CRAWLS ? "crawling" : this.quick >= QUICKS ? "quick" : null;
  }
}

/** Movement below this is invisible, so the scene is considered at rest */
const REST_EPSILON = 1e-4;

/** Convert a per-frame factor tuned at 60 fps into one for any time step. */
function damp(factor: number, delta: number): number {
  return 1 - Math.pow(1 - factor, delta * 60);
}

/** Push the camera back on narrow/portrait viewports so the object still fits. */
function responsiveFactor(size: { width: number; height: number }): number {
  const aspect = size.width / (size.height || 1);
  return aspect > 0 && aspect < 1 ? 1 / aspect : 1;
}

// ---------------------------------------------------------------------------
// IntroAnimation
// ---------------------------------------------------------------------------

export interface IntroAnimationProps {
  type: "zoom" | "fade" | "none";
  duration: number;
  from: { zoom?: number; opacity?: number };
  to: { zoom?: number; opacity?: number };
  onComplete?: () => void;
  /** Set to true once the intro is over. Give each scene its own. */
  introRef?: { current: boolean };
  /** The device is too slow to animate: the intro was cut short */
  onCrawl?: () => void;
}

export function IntroAnimation({
  type,
  duration,
  from,
  to,
  onComplete,
  introRef = introComplete,
  onCrawl,
}: IntroAnimationProps) {
  const camera = useThree((s) => s.camera);
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  const progress = useRef(0);
  const pace = useRef(new Pace());

  // Start state — applied once, before the first frame is drawn
  useLayoutEffect(() => {
    const animated = type !== "none";
    introRef.current = !animated;
    progress.current = animated ? 0 : 1;
    gl.domElement.style.opacity = animated ? String(from.opacity ?? 0) : "1";
    if (!animated) camera.position.z = to.zoom ?? 8;
    else if (type === "zoom") camera.position.z = from.zoom ?? 18;
    invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useFrame(({ size }, rawDelta) => {
    if (progress.current >= 1) return;

    const delta = Math.min(rawDelta, MAX_DELTA);
    // Every image counts as a short step, or a stall would skip the intro. At a
    // few images per second, the scene would then stay dark for long: end it
    const crawling = pace.current.read(rawDelta) === "crawling";
    progress.current = type === "none" || duration <= 0 || crawling ? 1 : Math.min(1, progress.current + delta / duration);
    if (crawling) onCrawl?.();
    const t = 1 - Math.pow(1 - progress.current, 4); // easeOutQuart

    // Land exactly where SmoothControls takes over, so there is no second move
    const toZ = (to.zoom ?? 8) * responsiveFactor(size);
    const fromZ = Math.max(from.zoom ?? 18, type === "zoom" ? toZ : 0);
    const fromOpacity = from.opacity ?? 0;
    const toOpacity = to.opacity ?? 1;
    const fade = type === "zoom" ? Math.min(1, t * 1.5) : t;

    camera.position.z = type === "zoom" ? fromZ + (toZ - fromZ) * t : toZ;
    gl.domElement.style.opacity = String(fromOpacity + (toOpacity - fromOpacity) * fade);

    if (progress.current >= 1) {
      introRef.current = true;
      gl.domElement.style.opacity = String(toOpacity);
      camera.position.z = toZ;
      onComplete?.();
    }
    invalidate();
  });

  return null;
}

// ---------------------------------------------------------------------------
// LoopAnimation
// ---------------------------------------------------------------------------

export interface LoopAnimationProps {
  type: AnimationType;
  speed: number;
  reverse: boolean;
  meshRef: React.RefObject<THREE.Group | null>;
  /** Freeze the animation in its current pose */
  paused?: boolean;
  /** Where the time of the animation is written, in seconds at speed 1 */
  clock?: { current: number };
  /** Turn around the vertical axis of this group, like an object on a turntable, instead of the one of the screen */
  turntable?: React.RefObject<THREE.Group | null>;
  /** The group that is turned to where the shape is seen from */
  viewRef?: React.RefObject<THREE.Group | null>;
}

interface Pose {
  y: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  scale: number;
  /** 0: flat and seen from the front. 1: as thick as it is, seen from where it is seen */
  relief: number;
}

const REST: Pose = { y: 0, rotX: 0, rotY: 0, rotZ: 0, scale: 1, relief: 1 };
const POSE_KEYS = Object.keys(REST) as (keyof Pose)[];

/** Goes a little past its goal, then comes back to it */
const overshoot = (p: number) => 1 + 2.2 * (p - 1) ** 3 + 1.2 * (p - 1) ** 2;
const between = (p: number, from: number, to: number) => Math.min(1, Math.max(0, (p - from) / (to - from)));
const gentle = (p: number) => p * p * (3 - 2 * p);

/** Pose of an animation at time t — a pure function, so loops never drift. */
export function getPose(type: AnimationType, t: number, dir: number): Pose {
  switch (type) {
    case "spin":
      return { ...REST, rotY: t * 0.5 * dir };
    case "float":
      return { ...REST, y: Math.sin(t * 1.5) * 0.3 * dir };
    case "pulse":
      return { ...REST, scale: 1 + Math.sin(t * 2) * 0.05 * dir };
    case "wobble":
      return { ...REST, rotZ: Math.sin(t * 2) * 0.1 * dir };
    case "swing":
      return { ...REST, rotY: Math.sin(t * 1.5) * 0.26 * dir };
    case "spinFloat":
      // Three floats per turn, so the recorded loop closes perfectly
      return { ...REST, rotY: t * 0.4 * dir, y: Math.sin(t * 1.2) * 0.25 };
    case "bounce": {
      const p = (t / 1.4) % 1;
      return { ...REST, y: 4 * p * (1 - p) * 0.8 * dir };
    }
    case "flip": {
      // Turn during the first 60% of the cycle, then hold
      const cycle = t / 3;
      const p = Math.min(1, (cycle % 1) / 0.6);
      const eased = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
      return { ...REST, rotX: (eased % 1) * 2 * Math.PI * dir };
    }
    case "heartbeat": {
      // Two beats close together, then a rest
      const p = (t / 1.2) % 1;
      const beat = (at: number, size: number) => size * Math.exp(-(((p - at) / 0.055) ** 2));
      return { ...REST, scale: 1 + beat(0.16, 0.13) + beat(0.36, 0.08) };
    }
    case "tumble":
      // Whole turns on each axis in eight seconds, so that a video loops
      return { ...REST, rotX: (t * Math.PI) / 4 * dir, rotY: (t * Math.PI) / 2 * dir };
    case "orbit": {
      const angle = (t * Math.PI) / 2;
      return { ...REST, y: Math.sin(angle * 2) * 0.15, rotY: Math.sin(angle) * 0.6 * dir, rotX: (Math.cos(angle) - 1) * 0.15 };
    }
    case "assemble":
      return { ...REST, rotY: ((t * Math.PI * 2) / getAnimationCycle("assemble")!) * dir };
    case "rise": {
      // Flat, up, a look around, and flat again
      const p = (t / getAnimationCycle("rise")!) % 1;
      const relief = p < 0.7 ? overshoot(between(p, 0.12, 0.34)) : 1 - gentle(between(p, 0.86, 0.98));
      return { ...REST, relief, rotY: Math.sin(between(p, 0.3, 0.86) * Math.PI * 2) * 0.32 * dir };
    }
    default:
      return REST;
  }
}

/** A shape without any thickness would flicker, and could not be lit */
const THINNEST = 0.02;

/**
 * Between flat, seen from the front, and as thick as it is, seen turned by
 * `view`. For a group that holds a shape which has that rotation.
 */
export function reliefMatrix(relief: number, view: THREE.Quaternion, target: THREE.Matrix4): THREE.Matrix4 {
  const turned = new THREE.Quaternion().slerp(view, Math.min(1, Math.max(0, relief)));
  return target
    .compose(new THREE.Vector3(), turned, new THREE.Vector3(1, 1, Math.max(THINNEST, relief)))
    .multiply(new THREE.Matrix4().makeRotationFromQuaternion(view.clone().invert()));
}

const VERTICAL = new THREE.Vector3(0, 1, 0);

/** Rotation of a pose around the vertical axis of an object that leans by `lean`, and not around the one of the screen. */
export function turnUpright(pose: Pick<Pose, "rotX" | "rotY" | "rotZ">, lean: THREE.Quaternion, target: THREE.Quaternion): THREE.Quaternion {
  const axis = VERTICAL.clone().applyQuaternion(lean);
  return target
    .setFromEuler(new THREE.Euler(pose.rotX, 0, pose.rotZ))
    .multiply(new THREE.Quaternion().setFromAxisAngle(axis, pose.rotY));
}

export function LoopAnimation({ type, speed, reverse, meshRef, paused = false, clock, turntable, viewRef }: LoopAnimationProps) {
  const invalidate = useThree((s) => s.invalidate);
  const elapsed = useRef(0);
  const pose = useRef<Pose>({ ...REST });
  /** Leftover from the previous animation, eased out for a seamless switch */
  const residual = useRef<Pose>({ y: 0, rotX: 0, rotY: 0, rotZ: 0, scale: 0, relief: 0 });
  const settling = useRef(false);
  const dir = reverse ? -1 : 1;

  useEffect(() => {
    const next = getPose(type, 0, dir);
    elapsed.current = 0;
    if (clock) clock.current = 0;
    for (const key of POSE_KEYS) {
      let gap = pose.current[key] - next[key];
      // Unwind rotations the short way round
      if (key.startsWith("rot")) gap = Math.atan2(Math.sin(gap), Math.cos(gap));
      residual.current[key] = gap;
      if (Math.abs(gap) > REST_EPSILON) settling.current = true;
    }
    invalidate();
  }, [type, dir, clock, invalidate]);

  useEffect(() => invalidate(), [paused, speed, invalidate]);

  useFrame((_, rawDelta) => {
    const group = meshRef.current;
    if (!group || paused || (type === "none" && !settling.current)) return;

    const delta = Math.min(rawDelta, MAX_DELTA);
    elapsed.current += delta * speed;
    if (clock) clock.current = elapsed.current;
    const target = getPose(type, elapsed.current, dir);

    let moving = false;
    const decay = 1 - damp(0.1, delta);
    for (const key of POSE_KEYS) {
      const left = residual.current[key] * decay;
      residual.current[key] = Math.abs(left) > REST_EPSILON ? left : 0;
      if (residual.current[key] !== 0) moving = true;
      pose.current[key] = target[key] + residual.current[key];
    }
    settling.current = moving;

    group.position.y = pose.current.y;
    if (turntable?.current) turnUpright(pose.current, turntable.current.quaternion, group.quaternion);
    else group.rotation.set(pose.current.rotX, pose.current.rotY, pose.current.rotZ);
    group.scale.setScalar(pose.current.scale);
    // Flattening a shape that is turned is not a scale of this group
    group.matrixAutoUpdate = pose.current.relief === 1 || !viewRef?.current;
    if (!group.matrixAutoUpdate) {
      group.updateMatrix();
      group.matrix.multiply(reliefMatrix(pose.current.relief, viewRef!.current!.quaternion, new THREE.Matrix4()));
      group.matrixWorldNeedsUpdate = true;
    }

    if (type !== "none" || moving) invalidate();
  });

  return null;
}

// ---------------------------------------------------------------------------
// SmoothControls
// ---------------------------------------------------------------------------

export interface SmoothControlsProps {
  rotationX: number;
  rotationY: number;
  meshRef: React.RefObject<THREE.Group | null>;
  cursorOrbit: boolean;
  orbitStrength: number;
  draggable: boolean;
  scrollZoom: boolean;
  zoom: number;
  resetOnIdle: boolean;
  resetDelay: number;
  resetKey?: number;
  /** Tells when the intro is over. Must match the one given to IntroAnimation. */
  introRef?: { current: boolean };
  /** Let every mouse button turn the shape, when the left one is used for something else */
  anyButton?: boolean;
}

const MIN_ZOOM = 2;
const MAX_ZOOM = 20;
const DRAG_SENSITIVITY = 0.01;
/** Fastest throw after a drag, in radians per second */
const MAX_THROW = 8;

export function SmoothControls({
  rotationX,
  rotationY,
  meshRef,
  cursorOrbit,
  orbitStrength,
  draggable,
  scrollZoom,
  zoom,
  resetOnIdle,
  resetDelay,
  resetKey,
  introRef = introComplete,
  anyButton = false,
}: SmoothControlsProps) {
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const invalidate = useThree((s) => s.invalidate);

  const isDragging = useRef(false);
  const baseRotation = useRef({ x: rotationX, y: rotationY });
  const velocity = useRef({ x: 0, y: 0 }); // radians per second
  const cursorOffset = useRef({ x: 0, y: 0 });
  const targetZoom = useRef(zoom);

  // Idle-reset tracking — start with "now" so we don't reset before any interaction
  const lastInteraction = useRef(performance.now());
  const cursorInWindow = useRef(true);
  const idleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const markActive = useRef(() => {});
  markActive.current = () => {
    lastInteraction.current = performance.now();
    invalidate();
    if (!resetOnIdle) return;
    // The scene may be asleep when the delay runs out, so wake it up
    if (idleTimer.current) clearTimeout(idleTimer.current);
    idleTimer.current = setTimeout(() => invalidate(), resetDelay * 1000 + 50);
  };
  useEffect(() => () => { if (idleTimer.current) clearTimeout(idleTimer.current); }, []);

  // Sync from props (reset button). resetKey forces re-sync even when values haven't changed.
  useEffect(() => {
    baseRotation.current = { x: rotationX, y: rotationY };
    velocity.current = { x: 0, y: 0 };
    invalidate();
  }, [rotationX, rotationY, resetKey, invalidate]);

  useEffect(() => {
    targetZoom.current = zoom;
    invalidate();
  }, [zoom, resetKey, invalidate]);

  useFrame(({ size }, rawDelta) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const delta = Math.min(rawDelta, MAX_DELTA);
    const base = baseRotation.current;
    const speed = velocity.current;
    const cursor = cursorOffset.current;

    const idle = performance.now() - lastInteraction.current;
    const resetting =
      resetOnIdle &&
      introRef.current &&
      !isDragging.current &&
      (!cursorInWindow.current || idle > resetDelay * 1000);

    if (resetting) {
      const k = damp(0.03, delta);
      velocity.current = { x: 0, y: 0 };
      base.x += (rotationX - base.x) * k;
      base.y += (rotationY - base.y) * k;
      cursor.x -= cursor.x * k;
      cursor.y -= cursor.y * k;
      targetZoom.current += (zoom - targetZoom.current) * k;
    } else if (!isDragging.current && (speed.x !== 0 || speed.y !== 0)) {
      // Drag momentum
      base.x += speed.x * delta;
      base.y += speed.y * delta;
      const friction = Math.pow(0.92, delta * 60);
      speed.x *= friction;
      speed.y *= friction;
      if (Math.hypot(speed.x, speed.y) < 0.005) velocity.current = { x: 0, y: 0 };
    }

    // Follow the pointer tightly while dragging, softly otherwise
    const follow = damp(isDragging.current ? 0.35 : cursorOrbit ? 0.04 : 0.08, delta);
    const dx = base.x + (cursorOrbit ? cursor.x : 0) - mesh.rotation.x;
    const dy = base.y + (cursorOrbit ? cursor.y : 0) - mesh.rotation.y;
    mesh.rotation.x += dx * follow;
    mesh.rotation.y += dy * follow;

    let dz = 0;
    if (introRef.current) {
      dz = targetZoom.current * responsiveFactor(size) - camera.position.z;
      camera.position.z += dz * damp(0.08, delta);
    }

    const settled =
      Math.abs(dx) < REST_EPSILON &&
      Math.abs(dy) < REST_EPSILON &&
      Math.abs(dz) < REST_EPSILON * 10 &&
      velocity.current.x === 0 &&
      velocity.current.y === 0;
    if (!settled || isDragging.current) invalidate();
  });

  // Track cursor leaving/entering the browser window
  useEffect(() => {
    if (!resetOnIdle) return;
    markActive.current();

    const onDocLeave = () => {
      cursorInWindow.current = false;
      invalidate();
    };
    const onDocEnter = () => {
      cursorInWindow.current = true;
      markActive.current();
    };

    document.addEventListener("mouseleave", onDocLeave);
    document.addEventListener("mouseenter", onDocEnter);
    return () => {
      cursorInWindow.current = true;
      document.removeEventListener("mouseleave", onDocLeave);
      document.removeEventListener("mouseenter", onDocEnter);
    };
  }, [resetOnIdle, resetDelay, invalidate]);

  useEffect(() => {
    if (!cursorOrbit) {
      cursorOffset.current = { x: 0, y: 0 };
      invalidate();
      return;
    }

    const onPointerMove = (e: PointerEvent) => {
      if (isDragging.current || e.pointerType === "touch") return;
      cursorOffset.current = {
        x: (e.clientY / window.innerHeight - 0.5) * 2 * orbitStrength,
        y: (e.clientX / window.innerWidth - 0.5) * 2 * orbitStrength,
      };
      markActive.current();
    };

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    return () => window.removeEventListener("pointermove", onPointerMove);
  }, [cursorOrbit, orbitStrength, invalidate]);

  useEffect(() => {
    const canvas = gl.domElement;
    const pointers = new Map<number, { x: number; y: number }>();
    let pinchDistance = 0;
    let lastMove = 0;

    const zoomTo = (value: number) => {
      // Respect a `zoom` prop that sits outside the usual range
      const min = Math.min(MIN_ZOOM, zoom);
      const max = Math.max(MAX_ZOOM, zoom);
      targetZoom.current = Math.max(min, Math.min(max, value));
      markActive.current();
    };
    const spread = () => {
      const [a, b] = [...pointers.values()];
      return Math.hypot(a.x - b.x, a.y - b.y);
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === "mouse" && e.button !== 0 && !anyButton) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      velocity.current = { x: 0, y: 0 };
      if (pointers.size === 2) {
        isDragging.current = false;
        pinchDistance = spread();
      } else if (pointers.size === 1 && draggable) {
        isDragging.current = true;
        lastMove = e.timeStamp;
      }
      if (draggable || scrollZoom) canvas.setPointerCapture(e.pointerId);
      markActive.current();
    };

    const onPointerMove = (e: PointerEvent) => {
      const last = pointers.get(e.pointerId);
      if (!last) return;
      const dx = e.clientX - last.x;
      const dy = e.clientY - last.y;
      last.x = e.clientX;
      last.y = e.clientY;

      if (pointers.size === 2) {
        const distance = spread();
        if (scrollZoom && distance > 0 && pinchDistance > 0) {
          zoomTo(targetZoom.current * (pinchDistance / distance));
        }
        pinchDistance = distance;
        return;
      }
      if (!isDragging.current) return;

      const rx = dy * DRAG_SENSITIVITY;
      const ry = dx * DRAG_SENSITIVITY;
      baseRotation.current.x += rx;
      baseRotation.current.y += ry;

      // Blend samples, so the throw doesn't depend on the mouse polling rate
      const dt = Math.max(1, e.timeStamp - lastMove) / 1000;
      lastMove = e.timeStamp;
      const blend = 1 - Math.exp(-dt / 0.03);
      velocity.current.x += (rx / dt - velocity.current.x) * blend;
      velocity.current.y += (ry / dt - velocity.current.y) * blend;
      markActive.current();
    };

    const onPointerEnd = (e: PointerEvent) => {
      if (!pointers.delete(e.pointerId)) return;
      const wasDragging = isDragging.current;
      isDragging.current = false;
      // No throw after a pinch, a cancelled gesture, or a pause before release
      if (!wasDragging || e.type !== "pointerup" || e.timeStamp - lastMove > 60) {
        velocity.current = { x: 0, y: 0 };
      } else {
        const { x, y } = velocity.current;
        const scale = Math.min(1, MAX_THROW / (Math.hypot(x, y) || 1));
        velocity.current = { x: x * scale, y: y * scale };
      }
      if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
      markActive.current();
    };

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
      const delta = Math.max(-240, Math.min(240, e.deltaY * unit));
      zoomTo(targetZoom.current * Math.exp(delta * 0.00125));
    };

    // Rotate with one finger, but leave vertical swipes to the page when embedded
    const previousTouchAction = canvas.style.touchAction;
    canvas.style.touchAction = scrollZoom ? "none" : draggable ? "pan-y" : "auto";

    canvas.addEventListener("pointerdown", onPointerDown);
    canvas.addEventListener("pointermove", onPointerMove);
    canvas.addEventListener("pointerup", onPointerEnd);
    canvas.addEventListener("pointercancel", onPointerEnd);
    canvas.addEventListener("lostpointercapture", onPointerEnd);
    if (scrollZoom) canvas.addEventListener("wheel", onWheel, { passive: false });

    return () => {
      isDragging.current = false;
      canvas.style.touchAction = previousTouchAction;
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerup", onPointerEnd);
      canvas.removeEventListener("pointercancel", onPointerEnd);
      canvas.removeEventListener("lostpointercapture", onPointerEnd);
      canvas.removeEventListener("wheel", onWheel);
    };
  }, [gl, draggable, scrollZoom, zoom, anyButton]);

  return null;
}
