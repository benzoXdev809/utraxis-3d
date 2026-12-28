/**
 * =============================================================================
 * Look
 * =============================================================================
 *
 * Gives every material of a shape its finish and its motion, keeps the time of
 * the motion running, and draws the sparkles.
 *
 * @packageDocumentation
 */

import { createContext, useContext, useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { EFFECT_CYCLE, lookKey, patchShader, type LookUniforms } from "./finish";
import type { EffectKind, FinishKind } from "./types";

export interface Look {
  /** Materials with another key need another shader */
  key: string;
  patch: (shader: Parameters<typeof patchShader>[0]) => void;
}

export interface LookSettings {
  finish: FinishKind;
  finishScale: number;
  finishStrength: number;
  effect: EffectKind;
  effectStrength: number;
}

const LookContext = createContext<Look | null>(null);
export const useShapeLook = () => useContext(LookContext);

const within = (value: number, min: number, max: number) => (Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min);

const SPARKLE_VERTEX = `
  attribute float phase;
  uniform float uTime;
  uniform float uHeight;
  varying float vShine;
  void main() {
    float turn = uTime / ${EFFECT_CYCLE.toFixed(1)} * 6.2831853;
    float beat = 0.5 + 0.5 * sin(turn * (2.0 + floor(mod(phase * 7.0, 3.0))) + phase * 6.2831853);
    vShine = beat * beat;
    vec3 drift = vec3(sin(turn + phase * 40.0), cos(turn + phase * 23.0), 0.0) * 0.12;
    vec4 seen = modelViewMatrix * vec4(position + drift, 1.0);
    gl_Position = projectionMatrix * seen;
    gl_PointSize = uHeight * 0.18 * (0.35 + vShine) / max(1.0, -seen.z);
  }
`;
const SPARKLE_FRAGMENT = `
  varying float vShine;
  void main() {
    vec2 p = gl_PointCoord - 0.5;
    float core = smoothstep(0.22, 0.0, length(p));
    float rays = max(0.0, 1.0 - abs(p.x) * 16.0 - abs(p.y) * 2.2) + max(0.0, 1.0 - abs(p.y) * 16.0 - abs(p.x) * 2.2);
    float alpha = clamp(core + rays * 0.8, 0.0, 1.0) * vShine;
    if (alpha < 0.02) discard;
    gl_FragColor = vec4(1.0, 0.94, 0.65, alpha);
    #include <colorspace_fragment>
  }
`;

/** Numbers that look random but are the same every time, so that a picture matches the screen */
const scatter = (i: number) => {
  const value = Math.sin(i * 12.9898 + 4.1) * 43758.5453;
  return value - Math.floor(value);
};

function Glints({ count, time }: { count: number; time: { value: number } }) {
  const points = useMemo(() => {
    const geometry = new THREE.BufferGeometry();
    const position = new Float32Array(count * 3);
    const phase = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      position.set([(scatter(i * 4) - 0.5) * 6.5, (scatter(i * 4 + 1) - 0.5) * 4.5, scatter(i * 4 + 2) * 2 - 0.4], i * 3);
      phase[i] = scatter(i * 4 + 3);
    }
    geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
    geometry.setAttribute("phase", new THREE.BufferAttribute(phase, 1));
    const height = { value: 1 };
    const material = new THREE.ShaderMaterial({
      uniforms: { uTime: time, uHeight: height },
      vertexShader: SPARKLE_VERTEX,
      fragmentShader: SPARKLE_FRAGMENT,
      transparent: true,
      depthWrite: false,
    });
    const glints = new THREE.Points(geometry, material);
    // The size follows the image being drawn, which is larger for an export
    const size = new THREE.Vector2();
    glints.onBeforeRender = (renderer) => { height.value = renderer.getDrawingBufferSize(size).y; };
    glints.raycast = () => {};
    return glints;
  }, [count, time]);
  useEffect(() => () => {
    points.geometry.dispose();
    (points.material as THREE.Material).dispose();
  }, [points]);
  return <primitive object={points} />;
}

/**
 * `still` holds the motion, while the shape is painted: the pointer would not
 * find a surface that moves. `loop` is the duration of the loop animation: the
 * motion then fits a whole number of times in it, so that videos loop.
 */
export function ShapeLook({
  finish, finishScale, finishStrength, effect, effectStrength, paused, still, loop, children,
}: LookSettings & { paused?: boolean; still?: boolean; loop?: number | null; children: React.ReactNode }) {
  const invalidate = useThree((s) => s.invalidate);
  const uniforms = useRef<LookUniforms>({
    uFinishScale: { value: 1 }, uFinishStrength: { value: 0 }, uEffectTime: { value: 0 }, uEffectStrength: { value: 0 },
  });
  const moving = effect !== "none" && !still;
  const rate = loop && loop > 0 ? (Math.max(1, Math.round(loop / EFFECT_CYCLE)) * EFFECT_CYCLE) / loop : 1;

  useEffect(() => {
    uniforms.current.uFinishScale.value = within(finishScale, 0.25, 4);
    uniforms.current.uFinishStrength.value = within(finishStrength, 0, 1);
    uniforms.current.uEffectStrength.value = still ? 0 : within(effectStrength, 0, 1);
    invalidate();
  }, [finishScale, finishStrength, effectStrength, still, invalidate]);

  const look = useMemo<Look | null>(() => {
    if (finish === "none" && (effect === "none" || effect === "sparkles")) return null;
    return { key: lookKey(finish, effect), patch: (shader) => patchShader(shader, finish, effect, uniforms.current) };
  }, [finish, effect]);

  useFrame((_, delta) => {
    if (!moving || paused) return;
    const time = uniforms.current.uEffectTime;
    time.value = (time.value + Math.min(delta, 0.05) * rate) % EFFECT_CYCLE;
    invalidate();
  });
  useEffect(() => { invalidate(); }, [moving, paused, invalidate]);

  return (
    <LookContext.Provider value={look}>
      {children}
      {effect === "sparkles" && !still && (
        <Glints count={Math.round(20 + within(effectStrength, 0, 1) * 100)} time={uniforms.current.uEffectTime} />
      )}
    </LookContext.Provider>
  );
}

/** Materials that come with a model, with the finish and the motion of the shape. */
export function useLookedMaterials<T extends THREE.Material | THREE.Material[] | undefined>(materials: T[]): T[] {
  const look = useShapeLook();
  const looked = useMemo(() => {
    if (!look) return { materials, made: [] as THREE.Material[] };
    const made: THREE.Material[] = [];
    const dress = (material: THREE.Material) => {
      const copy = material.clone();
      copy.onBeforeCompile = (shader) => look.patch(shader);
      copy.customProgramCacheKey = () => look.key;
      made.push(copy);
      return copy;
    };
    return {
      materials: materials.map((material) => (material && (Array.isArray(material) ? material.map(dress) : dress(material))) as T),
      made,
    };
  }, [look, materials]);
  useEffect(() => () => looked.made.forEach((material) => material.dispose()), [looked]);
  return looked.materials;
}
