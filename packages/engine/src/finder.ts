/**
 * =============================================================================
 * Finding the Surface Under the Pointer
 * =============================================================================
 *
 * Which point of a large surface a ray meets first, while that surface is being
 * sculpted, independent from React. The triangles are sorted into cells, each
 * with its own search tree: a tree is only made when a ray comes near, and only
 * the cells that a stroke touched are measured again.
 *
 * @packageDocumentation
 */

import * as THREE from "three";
import { MeshBVH } from "three-mesh-bvh";

/** Cells along the largest side */
const CELLS = 14;

interface Cell {
  index: Uint32Array;
  box: THREE.Box3;
  tree?: MeshBVH;
}

export interface SurfaceHit {
  point: THREE.Vector3;
  /** The vertices of the triangle */
  face: { a: number; b: number; c: number };
}

export class SurfaceFinder {
  private cells: Cell[];
  private attribute: THREE.BufferAttribute;

  /** `positions` may change later: `update` has to be told where. */
  constructor(readonly positions: Float32Array, index: Uint32Array) {
    this.attribute = new THREE.BufferAttribute(positions, 3);
    const bounds = new THREE.Box3().setFromBufferAttribute(this.attribute);
    const extent = bounds.getSize(new THREE.Vector3());
    const cell = Math.max(extent.x, extent.y, extent.z) / CELLS || 1;
    const nx = Math.floor(extent.x / cell) + 1;
    const ny = Math.floor(extent.y / cell) + 1;
    const nz = Math.floor(extent.z / cell) + 1;
    const { min } = bounds;
    const middle = (t: number, axis: number, from: number) =>
      Math.floor(((positions[index[t] * 3 + axis] + positions[index[t + 1] * 3 + axis] + positions[index[t + 2] * 3 + axis]) / 3 - from) / cell);

    const count = index.length / 3;
    const cellOf = new Uint32Array(count);
    const sizes = new Uint32Array(nx * ny * nz);
    for (let t = 0; t < count; t++) {
      // A middle can be rounded just past the last cell
      const x = Math.min(nx - 1, Math.max(0, middle(t * 3, 0, min.x)));
      const y = Math.min(ny - 1, Math.max(0, middle(t * 3, 1, min.y)));
      const z = Math.min(nz - 1, Math.max(0, middle(t * 3, 2, min.z)));
      cellOf[t] = (z * ny + y) * nx + x;
      sizes[cellOf[t]]++;
    }
    const filled = Array.from(sizes, (size) => (size > 0 ? { index: new Uint32Array(size * 3), box: new THREE.Box3() } : null));
    const cursor = new Uint32Array(sizes.length);
    for (let t = 0; t < count; t++) {
      const into = filled[cellOf[t]]!.index;
      const at = cursor[cellOf[t]];
      into[at] = index[t * 3];
      into[at + 1] = index[t * 3 + 1];
      into[at + 2] = index[t * 3 + 2];
      cursor[cellOf[t]] += 3;
    }
    this.cells = filled.filter((found) => found !== null);
    for (const found of this.cells) this.measure(found);
  }

  /** Points inside this box have moved, or any of them when there is none. */
  update(moved: THREE.Box3 | null) {
    for (const cell of this.cells) {
      if (moved && !moved.intersectsBox(cell.box)) continue;
      this.measure(cell);
      cell.tree?.refit();
    }
  }

  /** The first triangle that a ray meets, from either side. */
  cast(ray: THREE.Ray): SurfaceHit | null {
    const entry = new THREE.Vector3();
    const near: { cell: Cell; distance: number }[] = [];
    for (const cell of this.cells) {
      if (cell.box.containsPoint(ray.origin)) near.push({ cell, distance: 0 });
      else if (ray.intersectBox(cell.box, entry)) near.push({ cell, distance: entry.distanceTo(ray.origin) });
    }
    near.sort((a, b) => a.distance - b.distance);
    let closest = Infinity;
    let hit: SurfaceHit | null = null;
    for (const { cell, distance } of near) {
      if (distance > closest) break;
      const found = this.treeOf(cell).raycastFirst(ray, THREE.DoubleSide);
      if (!found?.face || found.distance >= closest) continue;
      closest = found.distance;
      hit = { point: found.point, face: found.face };
    }
    return hit;
  }

  private treeOf(cell: Cell): MeshBVH {
    if (!cell.tree) {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", this.attribute);
      geometry.setIndex(new THREE.BufferAttribute(cell.index, 1));
      cell.tree = new MeshBVH(geometry);
    }
    return cell.tree;
  }

  private measure({ index, box }: Cell) {
    const { positions } = this;
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < index.length; i++) {
      const v = index[i] * 3;
      const x = positions[v], y = positions[v + 1], z = positions[v + 2];
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      if (z < z0) z0 = z;
      if (z > z1) z1 = z;
    }
    box.min.set(x0, y0, z0);
    box.max.set(x1, y1, z1);
  }
}
