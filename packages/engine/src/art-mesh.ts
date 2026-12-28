/**
 * =============================================================================
 * Artwork for Solids
 * =============================================================================
 *
 * Reads a drawing or a text so that it can be joined to other solids. Apart
 * from the rest of solid modeling, because it needs a DOM and a worker has none.
 *
 * @packageDocumentation
 */

import { applyShape, buildSvgGeometry } from "./geometry";

/** The extruded pieces of a drawing or a text, ready to be made solid */
export interface ArtMesh {
  parts: { positions: Float32Array; triangles: Uint32Array }[];
}

/** Read the artwork of an "art" solid. */
export async function prepareArt(svg: string): Promise<ArtMesh> {
  const source = await buildSvgGeometry(svg, { smoothness: 0.6, bevel: 0 });
  if (!source) return { parts: [] };
  applyShape(source, 1);
  const position = source.geometry.attributes.position.array as Float32Array;
  const parts = source.ranges.map(({ start, count, indexStart, indexCount }) => ({
    positions: position.slice(start * 3, (start + count) * 3),
    triangles: source.triangles.slice(indexStart, indexStart + indexCount).map((v) => v - start),
  }));
  source.geometry.dispose();
  return { parts };
}
