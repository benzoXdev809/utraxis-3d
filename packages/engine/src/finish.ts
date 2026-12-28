/**
 * =============================================================================
 * Finishes and Effects
 * =============================================================================
 *
 * Small additions to the shaders of three.js: how a surface feels (brushed,
 * leather, wood…) and how it moves (wave, jelly…). Both are computed from the
 * place of each point, so they need no texture, no unwrapping and no extra
 * triangles. They are seen on screen, in images and in videos, not in exported
 * 3D files.
 *
 * @packageDocumentation
 */

import type { EffectKind, FinishKind } from "./types";

export const FINISHES: FinishKind[] = [
  "none", "polished", "grain", "rough", "hammered", "brushed", "leather", "fabric", "wood", "marble", "concrete", "carbon",
];
export const EFFECTS: EffectKind[] = ["none", "wave", "ripple", "jelly", "glitch", "sparkles"];
/** Seconds after which every effect starts over, for videos that loop */
export const EFFECT_CYCLE = 4;

/** Values shared by every material of a shape: changed without a new shader */
export interface LookUniforms {
  uFinishScale: { value: number };
  uFinishStrength: { value: number };
  uEffectTime: { value: number };
  uEffectStrength: { value: number };
}

interface Shader {
  vertexShader: string;
  fragmentShader: string;
  uniforms: Record<string, { value: unknown }>;
}

/**
 * What each finish does at a point `p` of the surface, `q` being the same point
 * on the plane that the surface mostly faces. It may set the height of the
 * relief, tint the color and change the roughness. The height never jumps: a
 * step would show as a bright dotted line.
 */
const FINISH_CODE: Record<Exclude<FinishKind, "none">, string> = {
  polished: `
    finishRough = 0.04;`,
  grain: `
    height = finishNoise(p * 55.0) * 0.006;
    finishRough = min(1.0, finishRough + 0.15);`,
  rough: `
    height = finishFbm(p * 11.0) * 0.045;
    finishRough = 0.95;`,
  hammered: `
    vec2 cell = finishCells(p * 6.5);
    height = smoothstep(0.0, 0.75, cell.x) * 0.045;`,
  brushed: `
    float streak = finishNoise(vec3(q.x * 1.5, q.y * 190.0, q.x * 0.5));
    height = streak * 0.0025;
    finishRough = clamp(finishRough + (streak - 0.5) * 0.45, 0.05, 1.0);
    tint *= 0.92 + streak * 0.16;`,
  leather: `
    vec2 cell = finishCells(p * 17.0);
    float groove = 1.0 - smoothstep(0.02, 0.22, cell.y - cell.x);
    height = -groove * 0.009 + finishNoise(p * 70.0) * 0.002;
    finishRough = 0.62;
    tint *= 1.0 - groove * 0.28;`,
  fabric: `
    vec2 thread = q * 42.0;
    vec2 inner = fract(thread);
    float over = step(0.5, fract((floor(thread.x) + floor(thread.y)) * 0.5));
    vec2 way = over > 0.5 ? inner : inner.yx;
    // A thread is round across, and dips under its neighbors at its ends
    float weave = sin(way.y * 3.14159) * smoothstep(0.0, 0.25, min(way.x, 1.0 - way.x));
    height = weave * 0.006;
    finishRough = 0.92;
    tint *= 0.78 + weave * 0.3;`,
  wood: `
    float ring = length(vec2(p.x * 0.35 + finishFbm(p * 1.7) * 0.5, p.z + p.y * 0.55 - 1.3));
    float year = fract(ring * 6.0);
    float grain = smoothstep(0.15, 0.85, year) * (1.0 - smoothstep(0.88, 1.0, year));
    float fiber = finishNoise(vec3(p.x * 4.0, p.y * 60.0, p.z * 60.0));
    height = (grain * 0.7 + fiber * 0.3) * 0.005;
    finishRough = 0.55 + fiber * 0.2;
    tint *= mix(1.18, 0.52, grain) * (0.9 + fiber * 0.2);`,
  marble: `
    float flow = finishFbm(p * 1.8);
    float vein = pow(1.0 - abs(sin(p.x * 2.6 + p.y * 1.4 + flow * 7.0)), 7.0);
    finishRough = 0.14;
    tint *= 1.0 + (flow - 0.5) * 0.45;
    tint = mix(tint, vec3(dot(tint, vec3(0.333)) * 0.28), vein * 0.85);`,
  concrete: `
    float stain = finishFbm(p * 4.0);
    float pit = smoothstep(0.72, 0.9, finishNoise(p * 38.0));
    height = stain * 0.008 - pit * 0.008;
    finishRough = 0.93;
    tint *= (0.82 + stain * 0.36) * (1.0 - pit * 0.4);`,
  carbon: `
    vec2 weave = q * 16.0;
    float turn = step(0.5, fract((floor(weave.x) + floor(weave.y)) * 0.25 + 0.001));
    vec2 inner = fract(weave);
    vec2 way = turn > 0.5 ? inner : inner.yx;
    float sheen = sin(way.x * 3.14159) * smoothstep(0.0, 0.15, min(way.y, 1.0 - way.y));
    height = sheen * 0.006;
    finishRough = 0.28;
    tint *= 0.25 + sheen * 0.75;`,
};

const NOISE = `
  float finishHash(vec3 p) {
    p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float finishNoise(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(finishHash(i), finishHash(i + vec3(1, 0, 0)), f.x), mix(finishHash(i + vec3(0, 1, 0)), finishHash(i + vec3(1, 1, 0)), f.x), f.y),
      mix(mix(finishHash(i + vec3(0, 0, 1)), finishHash(i + vec3(1, 0, 1)), f.x), mix(finishHash(i + vec3(0, 1, 1)), finishHash(i + vec3(1, 1, 1)), f.x), f.y),
      f.z);
  }
  float finishFbm(vec3 p) {
    return finishNoise(p) * 0.57 + finishNoise(p * 2.03) * 0.29 + finishNoise(p * 4.01) * 0.14;
  }
  // Distances to the two nearest of scattered points
  vec2 finishCells(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    vec2 best = vec2(8.0);
    for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
      vec3 g = vec3(x, y, z);
      vec3 o = vec3(finishHash(i + g), finishHash(i + g + 19.1), finishHash(i + g + 47.3));
      float d = length(g + o - f);
      if (d < best.x) best = vec2(d, best.x);
      else if (d < best.y) best.y = d;
    }
    return best;
  }
  // Tilt the normal along the slope of a height, as a bump map does
  vec3 finishTilt(vec3 position, vec3 normal, float height) {
    vec3 sx = dFdx(position);
    vec3 sy = dFdy(position);
    vec3 r1 = cross(sy, normal);
    vec3 r2 = cross(normal, sx);
    float det = dot(sx, r1);
    vec3 slope = sign(det) * (dFdx(height) * r1 + dFdy(height) * r2);
    return normalize(abs(det) * normal - slope);
  }
`;

/** Where each motion takes a point of the world at time `t`, as an offset */
const EFFECT_CODE: Partial<Record<EffectKind, string>> = {
  wave: `
    move.z = sin(world.x * 2.2 - t * 3.14159265) * 0.22;`,
  ripple: `
    float far = length(world.xy);
    move.z = sin(far * 5.0 - t * 6.2831853) * 0.2 / (1.0 + far * 0.45);`,
  jelly: `
    float beat = sin(t * 4.712389 + world.y * 1.7);
    move = vec3(world.x, 0.0, world.z) * beat * 0.09;
    move.y = sin(t * 4.712389) * world.y * -0.07;`,
  glitch: `
    float band = floor(world.y * 7.0);
    float frame = floor(mod(t, 4.0) * 9.0);
    float seed = fract(sin(band * 12.9898 + frame * 78.233) * 43758.5453);
    move.x = seed > 0.82 ? (fract(seed * 91.7) - 0.5) * 0.7 : 0.0;`,
};

/** Name of the shader that this pair needs */
export const lookKey = (finish: FinishKind, effect: EffectKind) => `${finish}-${effect in EFFECT_CODE ? effect : "none"}`;

/** Add a finish and a motion to a shader of three.js. */
export function patchShader(shader: Shader, finish: FinishKind, effect: EffectKind, uniforms: LookUniforms) {
  const code = finish === "none" ? undefined : FINISH_CODE[finish];
  const motion = EFFECT_CODE[effect];
  if (!code && !motion) return;
  Object.assign(shader.uniforms, uniforms);

  if (motion) {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uEffectTime;\nuniform float uEffectStrength;")
      .replace("#include <begin_vertex>", `#include <begin_vertex>
  {
    mat4 place = modelMatrix;
    #ifdef USE_INSTANCING
      place = modelMatrix * instanceMatrix;
    #endif
    vec3 world = (place * vec4(transformed, 1.0)).xyz;
    float t = uEffectTime;
    vec3 move = vec3(0.0);
    ${motion}
    transformed += inverse(mat3(place)) * (move * uEffectStrength * 2.0);
  }`);
  }

  if (!code) return;
  // Sizes of the world, and turning with the object: the pattern stays on it
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", "#include <common>\nvarying vec3 vFinishPosition;\nvarying vec3 vFinishNormal;")
    .replace("#include <project_vertex>", `{
    vec3 grown = vec3(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz), length(modelMatrix[2].xyz));
    vec3 point = position;
    #ifdef USE_INSTANCING
      point = (instanceMatrix * vec4(position, 1.0)).xyz;
    #endif
    vFinishPosition = point * grown;
    vFinishNormal = normal;
  }
  #include <project_vertex>`);
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", `#include <common>
varying vec3 vFinishPosition;
varying vec3 vFinishNormal;
uniform float uFinishScale;
uniform float uFinishStrength;
${NOISE}`)
    .replace("#include <color_fragment>", `#include <color_fragment>
  float finishHeight = 0.0;
  float finishRough = 0.5;
  #ifdef STANDARD
    finishRough = roughness;
  #endif
  {
    vec3 p = vFinishPosition / uFinishScale;
    vec3 n = abs(vFinishNormal);
    vec2 q = n.z >= n.x && n.z >= n.y ? p.xy : (n.x >= n.y ? p.zy : p.xz);
    float height = 0.0;
    vec3 tint = vec3(1.0);
    ${code}
    finishHeight = height * uFinishScale * uFinishStrength * 2.0;
    diffuseColor.rgb *= mix(vec3(1.0), tint, uFinishStrength);
    #ifdef STANDARD
      finishRough = mix(roughness, finishRough, uFinishStrength);
    #endif
  }`)
    .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\n  roughnessFactor = finishRough;")
    .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\n  if (finishHeight != 0.0) normal = finishTilt(-vViewPosition, normal, finishHeight);");
}
