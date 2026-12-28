/**
 * =============================================================================
 * Solids Joined in the Background
 * =============================================================================
 *
 * Joining a thousand solids takes more than a second. It is done in a worker,
 * so that the view keeps answering meanwhile. Where a worker cannot start, for
 * instance with an unusual bundler, the caller does the work itself.
 *
 * @packageDocumentation
 */

import type { ArtMesh } from "./art-mesh";
import { assetPaths } from "./asset-paths";
import type { BuiltSolids } from "./build";
import { unpackSolids, type JoinAnswer, type JoinRequest } from "./join-messages";
import type { SolidShape } from "./types";

/** A worker that never answers must not keep the shape unfinished */
const PATIENCE = 30_000;

/** Joins one scene at a time. Only the last one asked for matters. */
export class SolidJoiner {
  private worker: Worker | null = null;
  private count = 0;
  private busy: { id: number; settle: (built: BuiltSolids | null | Error) => void } | null = null;
  private waiting: (() => void) | null = null;

  constructor(private start: () => Worker = () => new Worker(new URL("./build-worker.js", import.meta.url), { type: "module" })) {}

  /** The joined solids, or null when something newer was asked for since. Fails where workers do. */
  async join(solids: SolidShape[], art: Map<string, ArtMesh>): Promise<BuiltSolids | null> {
    const id = ++this.count;
    // The kernel cannot be stopped halfway: the newest scene waits for its turn, older ones are dropped
    this.waiting?.();
    this.waiting = null;
    if (this.busy) await new Promise<void>((resolve) => { this.waiting = resolve; });
    if (id !== this.count) return null;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => this.fail(new Error("The worker does not answer")), PATIENCE);
      const settle = (built: BuiltSolids | null | Error) => {
        clearTimeout(timer);
        this.busy = null;
        if (built instanceof Error) reject(built);
        else resolve(built && id === this.count ? built : null);
        this.waiting?.();
        this.waiting = null;
      };
      this.busy = { id, settle };
      try {
        const worker = (this.worker ??= this.open());
        const manifold = assetPaths.manifold && new URL(assetPaths.manifold, document.baseURI).href;
        worker.postMessage({ id, solids, art, manifold } satisfies JoinRequest);
      } catch (error) {
        this.fail(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  private open(): Worker {
    const worker = this.start();
    worker.onmessage = ({ data }: MessageEvent<JoinAnswer>) => {
      if (data.id !== this.busy?.id) return;
      this.busy.settle("error" in data ? new Error(data.error) : unpackSolids(data.built));
    };
    worker.onerror = (event) => {
      event.preventDefault();
      this.fail(new Error(event.message || "The worker could not start"));
    };
    return worker;
  }

  private fail(error: Error) {
    this.worker?.terminate();
    this.worker = null;
    this.busy?.settle(error);
  }

  dispose() {
    this.count++;
    this.worker?.terminate();
    this.worker = null;
    this.busy?.settle(null);
  }
}
