/**
 * =============================================================================
 * What Changed Lately
 * =============================================================================
 *
 * A sculpting stroke moves a few thousand points of a surface that can have
 * hundreds of thousands. This remembers which ones, so that the view and the
 * search under the pointer only update those. Independent from React.
 *
 * @packageDocumentation
 */

import * as THREE from "three";

/** Whoever is further behind than this updates everything */
const REMEMBERED = 64;
/** Changed points closer than this are sent together: fewer, larger pieces */
const GAP = 128;

export interface Moved {
  /** Holds every point that moved, where it was and where it is */
  box: THREE.Box3;
  /** Vertices that changed, as [first, one past the last] in rising order */
  spans: [number, number][];
}

export class Changes {
  /** Changes each time the shape does */
  version = 0;
  private log: { box: THREE.Box3; vertices: Uint32Array }[] = [];

  record(box: THREE.Box3, vertices: Uint32Array) {
    this.version++;
    this.log.push({ box, vertices });
    if (this.log.length > REMEMBERED) this.log.shift();
  }

  /** Anything may have changed. */
  recordAll() {
    this.version++;
    this.log = [];
  }

  /** What changed after a version, or `null` when it may be anything. */
  since(version: number): Moved | null {
    const behind = this.version - version;
    if (behind < 0 || behind > this.log.length) return null;
    const box = new THREE.Box3();
    const recent = behind > 0 ? this.log.slice(-behind) : [];
    const vertices = new Uint32Array(recent.reduce((sum, entry) => sum + entry.vertices.length, 0));
    let at = 0;
    for (const entry of recent) {
      box.union(entry.box);
      vertices.set(entry.vertices, at);
      at += entry.vertices.length;
    }
    vertices.sort();
    const spans: [number, number][] = [];
    for (const v of vertices) {
      const last = spans[spans.length - 1];
      if (last && v <= last[1] + GAP) last[1] = Math.max(last[1], v + 1);
      else spans.push([v, v + 1]);
    }
    return { box, spans };
  }
}

/**
 * Send to the graphics card only what changed of an attribute that starts at
 * vertex `first` of the surface.
 */
export function refreshAttribute(attribute: THREE.BufferAttribute, moved: Moved | null, first = 0) {
  if (moved) {
    let changed = false;
    for (const [from, to] of moved.spans) {
      const start = Math.max(0, from - first);
      const end = Math.min(attribute.count, to - first);
      if (end <= start) continue;
      attribute.addUpdateRange(start * attribute.itemSize, (end - start) * attribute.itemSize);
      changed = true;
    }
    if (!changed) return;
  } else {
    // As a range, so that one added before the next image does not replace it
    attribute.clearUpdateRanges();
    attribute.addUpdateRange(0, attribute.array.length);
  }
  attribute.needsUpdate = true;
}
