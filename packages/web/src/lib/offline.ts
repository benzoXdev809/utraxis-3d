/**
 * =============================================================================
 * Offline Assets
 * =============================================================================
 *
 * The desktop app ships the files that the website loads from CDNs. Import
 * this module before anything that loads fonts or models.
 */

import { assetPaths } from "utraxis3d";
import { fonts } from "utraxis3d/use-font";
import { isDesktop } from "@/lib/save-file";

if (isDesktop) {
  assetPaths.draco = "/offline/draco/";
  assetPaths.emoji = "/offline/emoji/";
  assetPaths.occt = "/offline/occt/";
  assetPaths.manifold = "/offline/manifold/";
  for (const font of fonts) font.url = `/offline/fonts/${font.name.replaceAll(" ", "-")}.ttf`;
}

/** Folder of the video converter */
export const FFMPEG_URL = isDesktop
  ? "/offline/ffmpeg"
  : "https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/umd";
