/**
 * =============================================================================
 * Worker That Joins Solids
 * =============================================================================
 *
 * The other end of `joiner.ts`. Keeps its composer between two messages, so
 * that joining a scene again only makes what changed.
 *
 * @packageDocumentation
 */

import { assetPaths } from "./asset-paths";
import { loadManifold, SolidComposer } from "./build";
import { packSolids, type JoinAnswer, type JoinRequest } from "./join-messages";

/** The part of a worker's own scope used here: its types clash with those of a page */
const scope = globalThis as unknown as {
  onmessage: ((event: MessageEvent<JoinRequest>) => void) | null;
  postMessage: (message: JoinAnswer, buffers?: ArrayBuffer[]) => void;
};

let composer: SolidComposer | null = null;

scope.onmessage = async ({ data: { id, solids, art, manifold } }) => {
  try {
    assetPaths.manifold = manifold;
    composer ??= new SolidComposer(await loadManifold());
    const { packed, buffers } = packSolids(composer.compose(solids, art));
    scope.postMessage({ id, built: packed }, buffers);
  } catch (error) {
    scope.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
  }
};
