/**
 * Shared Types — Web editor only
 *
 * Material types come from the engine ("utraxis3d").
 * Texture and light settings are web-editor-specific.
 */

// Re-export engine types so existing imports from "@/lib/types" still work
// (subpath imports keep Three.js out of the initial page bundle)
export type { MaterialSettings } from "utraxis3d/materials";
export type { MaterialPreset, AnimationType } from "utraxis3d/types";
export { materialPresets } from "utraxis3d/materials";
import { materialPresets, type MaterialSettings } from "utraxis3d/materials";

export const defaultMaterialSettings: MaterialSettings = {
  preset: "default",
  metalness: materialPresets.default.metalness,
  roughness: materialPresets.default.roughness,
  opacity: materialPresets.default.opacity,
  transparent: materialPresets.default.transparent,
  wireframe: false,
};

export interface TextureSettings {
  offsetX: number;
  offsetY: number;
  repeatX: number;
  repeatY: number;
  rotation: number;
}

export const defaultTextureSettings: TextureSettings = {
  offsetX: 0,
  offsetY: 0,
  repeatX: 1,
  repeatY: 1,
  rotation: 0,
};

export interface LightSettings {
  keyX: number;
  keyY: number;
  keyZ: number;
  keyIntensity: number;
  ambientIntensity: number;
  shadowEnabled: boolean;
}

export const defaultLightSettings: LightSettings = {
  keyX: 2,
  keyY: 2,
  keyZ: 4,
  keyIntensity: 1.2,
  ambientIntensity: 0.3,
  shadowEnabled: true,
};
