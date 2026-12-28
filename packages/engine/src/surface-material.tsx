/**
 * =============================================================================
 * Surface Material
 * =============================================================================
 *
 * The material presets as one component, shared by shapes, mosaic pieces and
 * painted areas, with the finish and the motion of the shape.
 *
 * @packageDocumentation
 */

import { useCallback } from "react";
import * as THREE from "three";
import { useShapeLook } from "./look";
import { type MaterialSettings, materialPresets } from "./materials";

export const GOLD = "#d4a017";

/** Glow and velvet follow the color of each part, not only the surface */
function tintEffects(shader: { fragmentShader: string }) {
  shader.fragmentShader = shader.fragmentShader.replace(
    "#include <emissivemap_fragment>",
    "#include <emissivemap_fragment>\n#ifdef USE_COLOR\n  totalEmissiveRadiance *= vColor.rgb;\n#endif"
  ).replace(
    "#include <lights_physical_fragment>",
    "#include <lights_physical_fragment>\n#if defined(USE_COLOR) && defined(USE_SHEEN)\n  material.sheenColor *= vColor.rgb;\n#endif"
  );
}

/** The light of a cartoon: three flat bands */
const toonBands = (() => {
  const bands = new THREE.DataTexture(new Uint8Array([90, 170, 255]), 3, 1, THREE.RedFormat);
  bands.needsUpdate = true;
  return bands;
})();

export function SurfaceMaterial({
  settings,
  color,
  texture,
  vertexColors = false,
  side = THREE.FrontSide,
  overlay = false,
}: {
  settings: MaterialSettings;
  color: string;
  texture: THREE.Texture | null;
  vertexColors?: boolean;
  side?: THREE.Side;
  /** Drawn over the same triangles, only where the vertex alpha is over one half */
  overlay?: boolean;
}) {
  const preset = materialPresets[settings.preset];
  const wantsTransparency = settings.transparent || settings.opacity < 1;
  const baseColor = texture || vertexColors ? "#ffffff" : settings.preset === "gold" ? GOLD : color;

  const effectColor = texture || vertexColors ? "#ffffff" : color;
  const look = useShapeLook();
  const compile = useCallback((shader: Parameters<typeof tintEffects>[0]) => {
    tintEffects(shader);
    look?.patch(shader as Parameters<NonNullable<typeof look>["patch"]>[0]);
  }, [look]);
  const cacheKey = useCallback(() => `utraxis3d-${look?.key ?? "plain"}`, [look]);
  // These switches change the shader, so they need a new material
  const key = `${texture ? "tex" : "notex"}-${settings.preset}-${wantsTransparency}-${vertexColors}-${overlay}-${look?.key}`;

  if (preset.toon) {
    return (
      <meshToonMaterial
        key={key}
        gradientMap={toonBands}
        alphaTest={overlay ? 0.5 : 0}
        alphaToCoverage={overlay}
        polygonOffset={overlay}
        polygonOffsetFactor={-2}
        polygonOffsetUnits={-2}
        color={baseColor}
        vertexColors={vertexColors}
        map={texture ?? undefined}
        opacity={settings.opacity}
        transparent={wantsTransparency}
        wireframe={settings.wireframe}
        onBeforeCompile={compile}
        customProgramCacheKey={cacheKey}
        side={side}
      />
    );
  }

  return (
    <meshPhysicalMaterial
      key={key}
      alphaTest={overlay ? 0.5 : 0}
      alphaToCoverage={overlay}
      polygonOffset={overlay}
      polygonOffsetFactor={-2}
      polygonOffsetUnits={-2}
      color={baseColor}
      vertexColors={vertexColors}
      map={texture ?? undefined}
      metalness={settings.metalness}
      roughness={wantsTransparency ? Math.max(0.02, settings.roughness * 0.3) : settings.roughness}
      transmission={wantsTransparency ? 1 - settings.opacity : 0}
      thickness={wantsTransparency ? 2.5 : 0}
      ior={wantsTransparency ? 1.5 : 1.45}
      opacity={1}
      transparent={false}
      wireframe={settings.wireframe}
      onBeforeCompile={compile}
      customProgramCacheKey={cacheKey}
      emissive={settings.preset === "emissive" ? effectColor : "#000000"}
      emissiveMap={settings.preset === "emissive" && texture ? texture : undefined}
      emissiveIntensity={preset.emissiveIntensity ?? 0}
      clearcoat={wantsTransparency ? 1 : (preset.clearcoat ?? 0)}
      clearcoatRoughness={0.05}
      iridescence={preset.iridescence ?? 0}
      iridescenceIOR={1.6}
      sheen={preset.sheen ?? 0}
      sheenRoughness={0.4}
      sheenColor={preset.sheen ? effectColor : "#000000"}
      side={side}
      envMapIntensity={1}
    />
  );
}
