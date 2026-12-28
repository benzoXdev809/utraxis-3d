/**
 * =============================================================================
 * Mesh Tools
 * =============================================================================
 *
 * Prepares the shape on screen for other software: baked and correctly oriented
 * meshes, 3D-printing checks, and a 3MF writer that keeps colors.
 */

import * as THREE from "three";
import { strToU8, zipSync } from "three/examples/jsm/libs/fflate.module.js";
import { MESH_NAME, SHAPE_NAME, textureSampler } from "utraxis3d";

/** Reverse triangle order, needed after a mirroring transform is baked in. */
function flipWinding(geometry: THREE.BufferGeometry) {
  const index = geometry.index;
  if (!index) return;
  for (let i = 0; i < index.count; i += 3) {
    const b = index.getX(i + 1);
    index.setX(i + 1, index.getX(i + 2));
    index.setX(i + 2, b);
  }
}

/**
 * Copy the meshes with their transforms baked in, straight: neither the angle
 * of the view nor the animation belong to the object. Y points up, and things
 * that stand upright stand on the ground. Solids keep their real size, given
 * in metres (as glTF asks) or millimetres. `flat` is for printing: Z points
 * up, and everything lies in the middle of the build plate.
 */
export function buildExportGroup(
  scene: THREE.Scene,
  { flat = false, size, unit = "m" }: { flat?: boolean; size?: number; unit?: "m" | "mm" } = {}
): THREE.Group {
  const group = new THREE.Group();
  const shape = scene.getObjectByName(SHAPE_NAME);
  if (!shape) return group;
  shape.updateWorldMatrix(true, true);

  const scale = shape.scale.clone();
  if (shape.userData.millimetres && !flat) scale.setScalar(unit === "m" ? 0.001 : 1);
  const base = new THREE.Matrix4().makeScale(scale.x, scale.y, scale.z).multiply(shape.matrixWorld.clone().invert());
  if (flat && shape.userData.upright) base.premultiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));
  // Mosaics and painted shapes are built by the engine, in the coordinates of the shape
  const baked: THREE.Mesh[] | undefined = shape.userData.bake?.();
  const meshes: THREE.Object3D[] = baked ?? [];
  if (!baked) shape.traverse((mesh) => { if (mesh.name === MESH_NAME) meshes.push(mesh); });
  for (const mesh of meshes) {
    if (!(mesh instanceof THREE.Mesh)) continue;
    const matrix = base.clone().multiply(baked ? shape.matrixWorld : mesh.matrixWorld);
    const geometry: THREE.BufferGeometry = baked ? mesh.geometry : mesh.geometry.clone();
    // Hidden parts are only left out of what is drawn
    const { start, count } = geometry.drawRange;
    if (geometry.index && count < geometry.index.count) {
      geometry.setIndex(Array.from(geometry.index.array.slice(start, start + count)));
      geometry.setDrawRange(0, Infinity);
    }
    if (geometry.index?.count === 0) continue;
    // Where a modeled shape was before is only of use to the editor
    geometry.deleteAttribute("rest");
    geometry.deleteAttribute("restNormal");
    geometry.applyMatrix4(matrix);
    // The scene mirrors Y (SVG points down); keep the exported faces outwards
    if (matrix.determinant() < 0) flipWinding(geometry);
    group.add(new THREE.Mesh(geometry, (mesh.material as THREE.Material).clone()));
  }
  if (group.children.length === 0) return group;

  const bounds = new THREE.Box3().setFromObject(group);
  if (!flat) {
    if (shape.userData.upright) for (const child of group.children) (child as THREE.Mesh).geometry.translate(0, -bounds.min.y, 0);
    return group;
  }
  const extent = bounds.getSize(new THREE.Vector3());
  const factor = size ? size / Math.max(extent.x, extent.y, extent.z) : 1;
  const center = bounds.getCenter(new THREE.Vector3());
  for (const child of group.children) {
    (child as THREE.Mesh).geometry.translate(-center.x, -center.y, -bounds.min.z).scale(factor, factor, factor);
  }
  return group;
}

export interface MeshReport {
  triangles: number;
  /** Relative to the largest side, which is 1 */
  size: [number, number, number];
  volume: number;
  /** Every edge is shared by two faces, and no surface is there twice */
  watertight: boolean;
}

/** Largest side a printed model may be given, in millimetres */
export const SIZE_RANGE = { min: 1, max: 2000 };

/** A size as it is typed, with a point or a comma. Null when it cannot be used. */
export function parseSize(text: string): number | null {
  const value = text.trim() === "" ? NaN : Number(text.trim().replace(",", "."));
  return value >= SIZE_RANGE.min && value <= SIZE_RANGE.max ? value : null;
}

/** Give vertices at the same place the same number. */
function weld(geometry: THREE.BufferGeometry): { points: number[]; ids: Uint32Array } {
  const { position } = geometry.attributes;
  geometry.computeBoundingSphere();
  const grid = 1 / ((geometry.boundingSphere!.radius || 1) * 1e-5);
  const seen = new Map<string, number>();
  const points: number[] = [];
  const ids = new Uint32Array(position.count);
  for (let i = 0; i < position.count; i++) {
    const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
    const key = `${Math.round(x * grid)},${Math.round(y * grid)},${Math.round(z * grid)}`;
    let id = seen.get(key);
    if (id === undefined) {
      seen.set(key, (id = points.length / 3));
      points.push(x, y, z);
    }
    ids[i] = id;
  }
  return { points, ids };
}

/** Measure a flat export group and check that it can be printed. */
export function inspectGroup(group: THREE.Group): MeshReport | null {
  if (group.children.length === 0) return null;
  let triangles = 0;
  let volume = 0;
  let watertight = true;
  for (const child of group.children) {
    const { geometry } = child as THREE.Mesh;
    const { points, ids } = weld(geometry);
    const index = geometry.index!;
    const count = points.length / 3;
    const edges = new Map<number, number>();
    const faces = new Set<string>();
    triangles += index.count / 3;
    for (let t = 0; t < index.count; t += 3) {
      const face = [ids[index.getX(t)], ids[index.getX(t + 1)], ids[index.getX(t + 2)]];
      const [a, b, c] = face.map((id) => id * 3);
      volume += (
        points[a] * (points[b + 1] * points[c + 2] - points[b + 2] * points[c + 1]) +
        points[a + 1] * (points[b + 2] * points[c] - points[b] * points[c + 2]) +
        points[a + 2] * (points[b] * points[c + 1] - points[b + 1] * points[c])
      ) / 6;
      // Two copies of a surface close each other's edges, yet cannot be printed as
      // one. Faces back to back, where two solids touch, are another matter
      if (face[0] !== face[1] && face[1] !== face[2] && face[0] !== face[2]) {
        const first = face.indexOf(Math.min(...face));
        const key = `${face[first]},${face[(first + 1) % 3]},${face[(first + 2) % 3]}`;
        if (faces.has(key)) watertight = false;
        faces.add(key);
      }
      for (let k = 0; k < 3; k++) {
        const from = face[k];
        const to = face[(k + 1) % 3];
        if (from === to) continue;
        const key = Math.min(from, to) * count + Math.max(from, to);
        edges.set(key, (edges.get(key) ?? 0) + (from < to ? 1 : -1));
      }
    }
    for (const balance of edges.values()) if (balance !== 0) { watertight = false; break; }
  }
  const extent = new THREE.Box3().setFromObject(group).getSize(new THREE.Vector3());
  const largest = Math.max(extent.x, extent.y, extent.z);
  return {
    triangles,
    size: [extent.x / largest, extent.y / largest, extent.z / largest],
    volume: Math.abs(volume) / largest ** 3,
    watertight,
  };
}

/** Details of a printed picture, relative to the largest side */
const PRINTED_DETAIL = 1 / 140;

/**
 * Cut every edge longer than `limit` in half until none is left, so a picture
 * can be printed as one color per triangle. Neighbors cut the edge they share
 * in the same place, which keeps the surface closed.
 */
export function subdivide(geometry: THREE.BufferGeometry, limit: number): THREE.BufferGeometry {
  const kept = ["position", "uv", "color"].filter((name) => geometry.attributes[name]).map((name) => {
    const { itemSize, count } = geometry.attributes[name];
    const values = Array.from({ length: count * itemSize }, (_, i) =>
      geometry.attributes[name].getComponent(Math.floor(i / itemSize), i % itemSize));
    return { name, itemSize, values };
  });
  const position = kept[0].values;
  let index = Array.from(geometry.index!.array);
  const middles = new Map<string, number>();
  const middle = (a: number, b: number) => {
    const length = Math.hypot(position[a * 3] - position[b * 3], position[a * 3 + 1] - position[b * 3 + 1], position[a * 3 + 2] - position[b * 3 + 2]);
    if (length <= limit) return -1;
    const key = a < b ? `${a},${b}` : `${b},${a}`;
    let id = middles.get(key);
    if (id === undefined) {
      middles.set(key, (id = position.length / 3));
      for (const { values, itemSize } of kept) {
        for (let k = 0; k < itemSize; k++) values.push((values[a * itemSize + k] + values[b * itemSize + k]) / 2);
      }
    }
    return id;
  };
  for (let changed = true; changed; ) {
    changed = false;
    const next: number[] = [];
    for (let t = 0; t < index.length; t += 3) {
      let corner = [index[t], index[t + 1], index[t + 2]];
      let cut = [middle(corner[0], corner[1]), middle(corner[1], corner[2]), middle(corner[2], corner[0])];
      const cuts = cut.filter((id) => id >= 0).length;
      if (cuts === 0) { next.push(...corner); continue; }
      changed = true;
      if (cuts === 3) {
        next.push(corner[0], cut[0], cut[2], cut[0], corner[1], cut[1], cut[2], cut[1], corner[2], cut[0], cut[1], cut[2]);
        continue;
      }
      // Turn the triangle so that its first edge is cut, and its last one is not
      while (cut[0] < 0 || cut[2] >= 0) {
        corner = [corner[1], corner[2], corner[0]];
        cut = [cut[1], cut[2], cut[0]];
      }
      const [a, b, c] = corner;
      if (cuts === 1) next.push(a, cut[0], c, cut[0], b, c);
      else next.push(a, cut[0], c, cut[0], b, cut[1], cut[0], cut[1], c);
    }
    index = next;
  }
  const result = new THREE.BufferGeometry();
  for (const { name, values, itemSize } of kept) result.setAttribute(name, new THREE.Float32BufferAttribute(values, itemSize));
  result.setIndex(index);
  return result;
}

/** Write a 3MF package: like STL, with real units and colors. */
export function write3MF(group: THREE.Group): Uint8Array<ArrayBuffer> {
  const palette = new Map<string, number>();
  // Artwork keeps its exact colors. Photos have thousands: round theirs, or
  // slicers choke on the palette.
  const shadeCount = new Set(group.children.flatMap((child) => {
    const { geometry, material } = child as THREE.Mesh;
    const { color } = geometry.attributes;
    if (!color || !(material as THREE.MeshStandardMaterial).vertexColors) return [];
    return Array.from({ length: color.count }, (_, i) => new THREE.Color().fromBufferAttribute(color as THREE.BufferAttribute, i).getHex());
  })).size;
  const samplers = group.children.map((child) => textureSampler(((child as THREE.Mesh).material as THREE.MeshStandardMaterial).map));
  const levels = shadeCount > 64 || samplers.some(Boolean) ? 7 : 255;
  const colorId = (color: THREE.Color) => {
    const { r, g, b } = color.clone().convertLinearToSRGB();
    const hex = `#${[r, g, b]
      .map((v) => Math.round((Math.round(Math.min(1, Math.max(0, v)) * levels) / levels) * 255).toString(16).padStart(2, "0"))
      .join("")}`.toUpperCase();
    let id = palette.get(hex);
    if (id === undefined) palette.set(hex, (id = palette.size));
    return id;
  };

  const number = (n: number) => String(Math.round(n * 1e4) / 1e4);
  const objects: string[] = [];
  const color = new THREE.Color();
  const tint = new THREE.Color();
  const extent = new THREE.Box3().setFromObject(group).getSize(new THREE.Vector3());
  group.children.forEach((child, i) => {
    const { geometry: original, material } = child as THREE.Mesh;
    const sample = original.attributes.uv ? samplers[i] : null;
    const geometry = sample
      ? subdivide(original, Math.max(extent.x, extent.y, extent.z) * PRINTED_DETAIL)
      : original;
    const { uv } = geometry.attributes;
    const { points, ids } = weld(geometry);
    const base = (material as THREE.MeshStandardMaterial).color ?? new THREE.Color("#ffffff");
    const shades = (material as THREE.MeshStandardMaterial).vertexColors ? geometry.attributes.color : undefined;
    const vertices: string[] = [];
    for (let p = 0; p < points.length; p += 3) {
      vertices.push(`<vertex x="${number(points[p])}" y="${number(points[p + 1])}" z="${number(points[p + 2])}"/>`);
    }
    const plain = colorId(base);
    const triangles: string[] = [];
    const index = geometry.index!;
    for (let t = 0; t < index.count; t += 3) {
      const corner = index.getX(t);
      const [a, b, c] = [ids[corner], ids[index.getX(t + 1)], ids[index.getX(t + 2)]];
      if (a === b || b === c || a === c) continue;
      color.copy(base);
      if (shades) color.multiply(tint.fromBufferAttribute(shades as THREE.BufferAttribute, corner));
      if (sample) {
        const [q, r] = [index.getX(t + 1), index.getX(t + 2)];
        color.multiply(sample((uv.getX(corner) + uv.getX(q) + uv.getX(r)) / 3, (uv.getY(corner) + uv.getY(q) + uv.getY(r)) / 3, tint));
      }
      const shade = shades || sample ? colorId(color) : plain;
      triangles.push(`<triangle v1="${a}" v2="${b}" v3="${c}" pid="1" p1="${shade}"/>`);
    }
    objects.push(`<object id="${i + 2}" type="model" pid="1" pindex="${plain}"><mesh><vertices>${vertices.join("")}</vertices><triangles>${triangles.join("")}</triangles></mesh></object>`);
  });

  const materials = [...palette.keys()].map((hex) => `<base name="${hex}" displaycolor="${hex}FF"/>`).join("");
  const items = objects.map((_, i) => `<item objectid="${i + 2}"/>`).join("");
  const header = '<?xml version="1.0" encoding="UTF-8"?>\n';
  return zipSync({
    "[Content_Types].xml": strToU8(`${header}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>`),
    "_rels/.rels": strToU8(`${header}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`),
    "3D/3dmodel.model": strToU8(`${header}<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources><basematerials id="1">${materials}</basematerials>${objects.join("")}</resources><build>${items}</build></model>`),
  }) as Uint8Array<ArrayBuffer>;
}
