/**
 * =============================================================================
 * Asset Paths
 * =============================================================================
 *
 * Where to find the optional files the engine loads on demand. Change them to
 * host these files yourself, for offline apps or strict security policies.
 *
 * @packageDocumentation
 */

export const assetPaths = {
  /** Decoder for Draco-compressed GLB files. Only downloaded when needed. */
  draco: "https://www.gstatic.com/draco/versioned/decoders/1.5.7/",
  /** Emoji drawings (Twemoji, CC-BY 4.0), one SVG per emoji */
  emoji: "https://cdn.jsdelivr.net/npm/@discordapp/twemoji@17.0.3/dist/svg/",
  /** Reader for STEP, IGES and BREP files (Open CASCADE, LGPL 2.1) */
  occt: "https://cdn.jsdelivr.net/npm/occt-import-js@0.0.23/dist/",
  /**
   * Folder of the `manifold.wasm` geometry kernel (Apache 2.0), used by solid
   * modeling. Empty when the bundler serves it, as most do.
   */
  manifold: "",
};
