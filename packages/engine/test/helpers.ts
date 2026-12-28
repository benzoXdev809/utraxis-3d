import * as THREE from "three";
import type { PixelImage } from "../src/trace";

type Color = [number, number, number, number?];

/** Draw an image by asking for the color at each pixel, with 4x4 antialiasing. */
export function draw(width: number, height: number, colorAt: (x: number, y: number) => Color): PixelImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const sum = [0, 0, 0, 0];
      for (let s = 0; s < 16; s++) {
        const [r, g, b, a = 255] = colorAt(x + ((s % 4) + 0.5) / 4, y + ((s >> 2) + 0.5) / 4);
        sum[0] += r; sum[1] += g; sum[2] += b; sum[3] += a;
      }
      data.set(sum.map((v) => v / 16), (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

export interface MeshReport {
  triangles: number;
  /** Signed: negative means the faces point inwards */
  volume: number;
  /** Directed edges with no opposite one. 0 means the mesh is watertight */
  openEdges: number;
  /** Vertex normals that point away from their face */
  badNormals: number;
  size: THREE.Vector3;
}

/**
 * `thinnest`: triangles lower than this share of the largest side are left out
 * of the normal check. A hard deformation can tip such a sliver over, which is
 * less than a pixel on screen.
 */
export function inspect(geometry: THREE.BufferGeometry, thinnest = 0): MeshReport {
  const position = geometry.attributes.position;
  const normal = geometry.attributes.normal;
  const index = geometry.index!;
  geometry.computeBoundingBox();
  const size = geometry.boundingBox!.getSize(new THREE.Vector3());
  const grid = Math.max(size.x, size.y, size.z) * 1e-5;
  const ids = new Map<string, number>();
  const point = Array.from({ length: position.count }, (_, i) => {
    const key = [position.getX(i), position.getY(i), position.getZ(i)].map((v) => Math.round(v / grid)).join();
    if (!ids.has(key)) ids.set(key, ids.size);
    return ids.get(key)!;
  });
  const edges = new Map<string, number>();
  const [a, b, c, n, face] = Array.from({ length: 5 }, () => new THREE.Vector3());
  let volume = 0;
  let badNormals = 0;
  for (let t = 0; t < index.count; t += 3) {
    const corner = [index.getX(t), index.getX(t + 1), index.getX(t + 2)];
    a.fromBufferAttribute(position, corner[0]);
    b.fromBufferAttribute(position, corner[1]);
    c.fromBufferAttribute(position, corner[2]);
    volume += a.dot(face.crossVectors(b, c)) / 6;
    face.subVectors(b, a).cross(n.subVectors(c, a));
    const longest = Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a));
    if (face.length() > grid * grid && face.length() / longest >= thinnest * Math.max(size.x, size.y, size.z)) {
      for (const i of corner) if (n.fromBufferAttribute(normal, i).dot(face) <= 0) badNormals++;
    }
    for (let k = 0; k < 3; k++) {
      const [from, to] = [point[corner[k]], point[corner[(k + 1) % 3]]];
      if (from === to) continue;
      const key = `${from},${to}`;
      const opposite = `${to},${from}`;
      if (edges.get(opposite)) edges.set(opposite, edges.get(opposite)! - 1);
      else edges.set(key, (edges.get(key) ?? 0) + 1);
    }
  }
  let openEdges = 0;
  for (const count of edges.values()) openEdges += count;
  return { triangles: index.count / 3, volume, openEdges, badNormals, size };
}
