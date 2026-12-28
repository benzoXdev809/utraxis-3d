/**
 * =============================================================================
 * Piece Shapes
 * =============================================================================
 *
 * The small solids that mosaics are made of, and the geometry of a mosaic as
 * one mesh for exports.
 *
 * @packageDocumentation
 */

import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Pieces } from "./mosaic";
import type { PieceShape } from "./types";

/** One piece, one unit wide. `fine` pieces have rounder edges, for the screen. */
export function pieceGeometry(shape: PieceShape, fine: boolean): THREE.BufferGeometry {
  // Cylinders point towards the viewer
  const cylinder = (radius: number, height: number, z: number, sides: number) =>
    new THREE.CylinderGeometry(radius, radius, height, sides).rotateX(Math.PI / 2).translate(0, 0, z);
  switch (shape) {
    case "sphere":
      return new THREE.IcosahedronGeometry(0.62, fine ? 2 : 1);
    case "pin":
      return cylinder(0.5, 1, 0, fine ? 24 : 10);
    case "crystal":
      return new THREE.OctahedronGeometry(0.75);
    case "brick": {
      const body = new THREE.BoxGeometry(1, 1, 0.8).translate(0, 0, -0.1);
      const stud = cylinder(0.3, 0.22, 0.4, fine ? 20 : 8);
      const brick = mergeGeometries([body, stud])!;
      body.dispose();
      stud.dispose();
      return brick;
    }
    default:
      return fine ? new RoundedBoxGeometry(1, 1, 1, 1, 0.1) : new THREE.BoxGeometry(1, 1, 1);
  }
}

/** Every piece in its place, as one mesh with a color per vertex. */
export function mergePieces(pieces: Pieces, shape: PieceShape, side: number, colors: Float32Array): THREE.BufferGeometry {
  const template = pieceGeometry(shape, false);
  const { position, normal } = template.attributes;
  const corners = template.index ? Array.from(template.index.array) : Array.from({ length: position.count }, (_, i) => i);
  const count = position.count;
  const positions = new Float32Array(pieces.count * count * 3);
  const normals = new Float32Array(pieces.count * count * 3);
  const shades = new Float32Array(pieces.count * count * 3);
  const index = new Uint32Array(pieces.count * corners.length);
  for (let n = 0; n < pieces.count; n++) {
    for (let i = 0; i < count; i++) {
      const at = (n * count + i) * 3;
      positions[at] = pieces.home[n * 3] + position.getX(i) * side;
      positions[at + 1] = pieces.home[n * 3 + 1] + position.getY(i) * side;
      positions[at + 2] = pieces.home[n * 3 + 2] + position.getZ(i) * side;
      normals[at] = normal.getX(i);
      normals[at + 1] = normal.getY(i);
      normals[at + 2] = normal.getZ(i);
      shades.set(colors.subarray(n * 3, n * 3 + 3), at);
    }
    for (let i = 0; i < corners.length; i++) index[n * corners.length + i] = n * count + corners[i];
  }
  template.dispose();
  return buffers(positions, normals, shades, index);
}

function buffers(positions: Float32Array, normals: Float32Array, colors: Float32Array, index: Uint32Array) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  return geometry;
}

/**
 * Touching cubes as one solid: only the faces between a full and an empty
 * cell. Unlike separate cubes, this can be printed as one piece.
 */
export function cubeShell(pieces: Pieces, colors: Float32Array): THREE.BufferGeometry {
  const { grid: [nx, ny, nz], origin, cell, filled, cells } = pieces;
  const colorOfCell = new Map<number, number>();
  cells.forEach((at, n) => colorOfCell.set(at, n));
  const positions: number[] = [];
  const normals: number[] = [];
  const shades: number[] = [];
  const index: number[] = [];
  const full = (i: number, j: number, k: number) => i >= 0 && j >= 0 && k >= 0 && i < nx && j < ny && k < nz && filled[i + nx * (j + ny * k)] === 1;
  for (let k = 0; k < nz; k++) {
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        if (!full(i, j, k)) continue;
        const n = colorOfCell.get(i + nx * (j + ny * k));
        if (n === undefined) continue; // surrounded: it has no free side
        for (let axis = 0; axis < 3; axis++) {
          for (const way of [-1, 1]) {
            const beside = [i, j, k];
            beside[axis] += way;
            if (full(beside[0], beside[1], beside[2])) continue;
            const normal = [0, 0, 0];
            normal[axis] = way;
            const first = positions.length / 3;
            // The two other axes, in the order that turns around the normal
            const u = (axis + 1) % 3;
            const v = (axis + 2) % 3;
            for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
              const corner = [i, j, k];
              corner[axis] += way > 0 ? 1 : 0;
              corner[u] += a;
              corner[v] += b;
              positions.push(origin[0] + corner[0] * cell, origin[1] + corner[1] * cell, origin[2] + corner[2] * cell);
              normals.push(...normal);
              shades.push(colors[n * 3], colors[n * 3 + 1], colors[n * 3 + 2]);
            }
            const quad = way > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
            index.push(...quad.map((q) => first + q));
          }
        }
      }
    }
  }
  return buffers(new Float32Array(positions), new Float32Array(normals), new Float32Array(shades), new Uint32Array(index));
}
