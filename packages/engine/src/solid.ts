/**
 * =============================================================================
 * Solids
 * =============================================================================
 *
 * Everything 3D that does not come from an SVG: imported model files, alone or
 * zipped with their textures, and reliefs built from an image. File loaders are
 * downloaded on first use, so plain SVG embeds never pay for them.
 *
 * @packageDocumentation
 */

import * as THREE from "three";
import { assetPaths } from "./asset-paths";
import type { PixelImage } from "./trace";
import type { PartInfo } from "./types";

export type ModelFormat =
  | "glb" | "gltf" | "stl" | "obj" | "ply" | "3mf" | "fbx" | "dae" | "3ds" | "usdz"
  | "amf" | "wrl" | "vox" | "step" | "iges" | "brep" | "zip";

export interface SolidPart {
  geometry: THREE.BufferGeometry;
  /** Material of the file, or null when it has none */
  material: THREE.Material | null;
  name?: string;
}

/** Ready-to-draw meshes, centered on the origin. */
export interface Solid {
  parts: SolidPart[];
  size: THREE.Vector3;
  triangles: number;
  /** Texture coordinates start at the top of the image, as in glTF */
  uvFromTop: boolean;
  /** What can be styled on its own, by index in `parts` */
  info: PartInfo[];
  /** Textures that the file asks for but that were not provided */
  missing: string[];
  dispose: () => void;
}

/** Edges sharper than this stay hard when a file has no usable normals */
const CREASE_COS = Math.cos((35 * Math.PI) / 180);

// ---------------------------------------------------------------------------
// Smooth normals
// ---------------------------------------------------------------------------

/**
 * Weld a triangle soup and give it smooth normals, keeping sharp edges sharp.
 * Returns an indexed geometry, several times smaller than the input.
 */
export function smoothGeometry(source: THREE.BufferGeometry): THREE.BufferGeometry {
  const soup = source.index ? source.toNonIndexed() : source;
  const pos = new Float32Array(soup.attributes.position.array);
  const extras = ["uv", "color"]
    .map((name) => ({ name, attribute: soup.attributes[name] as THREE.BufferAttribute | undefined }))
    .filter((e): e is { name: string; attribute: THREE.BufferAttribute } => !!e.attribute);
  const corners = Math.floor(pos.length / 9) * 3;
  const faces = corners / 3;

  // -0 and 0 are the same place but not the same bits
  for (let i = 0; i < pos.length; i++) pos[i] += 0;
  const bits = new Uint32Array(pos.buffer);
  let capacity = 1;
  while (capacity < corners * 2) capacity <<= 1;
  const mask = capacity - 1;
  const table = new Int32Array(capacity).fill(-1);
  const point = new Uint32Array(corners);
  const firstCorner = new Uint32Array(corners);
  let points = 0;
  for (let i = 0; i < corners; i++) {
    const a = bits[i * 3];
    const b = bits[i * 3 + 1];
    const c = bits[i * 3 + 2];
    let hash = Math.imul(a, 0x9e3779b1) ^ Math.imul(b, 0x85ebca6b) ^ Math.imul(c, 0xc2b2ae35);
    hash ^= hash >>> 15;
    hash = Math.imul(hash, 0x2c1b3c6d);
    hash = (hash ^ (hash >>> 13)) & mask;
    for (;;) {
      const candidate = table[hash];
      if (candidate < 0) {
        table[hash] = points;
        firstCorner[points] = i;
        point[i] = points++;
        break;
      }
      const f = firstCorner[candidate] * 3;
      if (bits[f] === a && bits[f + 1] === b && bits[f + 2] === c) {
        point[i] = candidate;
        break;
      }
      hash = (hash + 1) & mask;
    }
  }

  // Face normals: weighted by area to add up, and of length 1 to compare
  const weighted = new Float32Array(faces * 3);
  const direction = new Float32Array(faces * 3);
  for (let f = 0; f < faces; f++) {
    const o = f * 9;
    const ax = pos[o + 3] - pos[o], ay = pos[o + 4] - pos[o + 1], az = pos[o + 5] - pos[o + 2];
    const bx = pos[o + 6] - pos[o], by = pos[o + 7] - pos[o + 1], bz = pos[o + 8] - pos[o + 2];
    const x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx;
    const length = Math.sqrt(x * x + y * y + z * z) || 1;
    weighted[f * 3] = x; weighted[f * 3 + 1] = y; weighted[f * 3 + 2] = z;
    direction[f * 3] = x / length; direction[f * 3 + 1] = y / length; direction[f * 3 + 2] = z / length;
  }

  const start = new Uint32Array(points + 1);
  for (let i = 0; i < corners; i++) start[point[i] + 1]++;
  for (let i = 0; i < points; i++) start[i + 1] += start[i];
  const cursor = start.slice(0, points);
  const around = new Uint32Array(corners);
  for (let i = 0; i < corners; i++) around[cursor[point[i]]++] = (i / 3) | 0;

  // Corners of one point share a vertex when everything about them is equal
  const index = new Uint32Array(corners);
  const latest = new Int32Array(points).fill(-1);
  const previous = new Int32Array(corners);
  const origin = new Uint32Array(corners);
  const normals = new Float32Array(corners * 3);
  let vertices = 0;
  let used = 0;
  for (let f = 0; f < faces; f++) {
    // Needle and duplicate-point triangles are invisible and break exports
    if (point[f * 3] === point[f * 3 + 1] || point[f * 3 + 1] === point[f * 3 + 2] || point[f * 3] === point[f * 3 + 2]) continue;
    if (!Number.isFinite(weighted[f * 3] + weighted[f * 3 + 1] + weighted[f * 3 + 2])) continue;
    const ux = direction[f * 3], uy = direction[f * 3 + 1], uz = direction[f * 3 + 2];
    for (let i = f * 3; i < f * 3 + 3; i++) {
      const p = point[i];
      let x = 0, y = 0, z = 0;
      for (let k = start[p]; k < start[p + 1]; k++) {
        const g = around[k] * 3;
        if (ux * direction[g] + uy * direction[g + 1] + uz * direction[g + 2] < CREASE_COS) continue;
        x += weighted[g]; y += weighted[g + 1]; z += weighted[g + 2];
      }
      const length = Math.sqrt(x * x + y * y + z * z) || 1;
      x /= length; y /= length; z /= length;

      let vertex = latest[p];
      for (; vertex >= 0; vertex = previous[vertex]) {
        if (normals[vertex * 3] * x + normals[vertex * 3 + 1] * y + normals[vertex * 3 + 2] * z < 0.99999) continue;
        const other = origin[vertex];
        if (extras.every(({ attribute: { array, itemSize } }) => {
          for (let k = 0; k < itemSize; k++) if (array[i * itemSize + k] !== array[other * itemSize + k]) return false;
          return true;
        })) break;
      }
      if (vertex < 0) {
        vertex = vertices++;
        normals[vertex * 3] = x; normals[vertex * 3 + 1] = y; normals[vertex * 3 + 2] = z;
        origin[vertex] = i;
        previous[vertex] = latest[p];
        latest[p] = vertex;
      }
      index[used++] = vertex;
    }
  }

  const geometry = new THREE.BufferGeometry();
  const gather = (from: ArrayLike<number>, size: number) => {
    const out = new Float32Array(vertices * size);
    for (let v = 0; v < vertices; v++) for (let k = 0; k < size; k++) out[v * size + k] = from[origin[v] * size + k];
    return new THREE.BufferAttribute(out, size);
  };
  geometry.setAttribute("position", gather(pos, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normals.slice(0, vertices * 3), 3));
  for (const { name, attribute } of extras) geometry.setAttribute(name, gather(attribute.array, attribute.itemSize));
  geometry.setIndex(new THREE.BufferAttribute(index.slice(0, used), 1));
  return geometry;
}

/** Project a texture from the side each vertex faces, for meshes without UVs. */
function addBoxUVs(geometry: THREE.BufferGeometry, bounds: THREE.Box3) {
  const position = geometry.attributes.position;
  const normal = geometry.attributes.normal;
  const size = bounds.getSize(new THREE.Vector3());
  const scale = 1 / (Math.max(size.x, size.y, size.z) || 1);
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    const x = (position.getX(i) - bounds.min.x) * scale;
    const y = (position.getY(i) - bounds.min.y) * scale;
    const z = (position.getZ(i) - bounds.min.z) * scale;
    const nx = Math.abs(normal.getX(i));
    const ny = Math.abs(normal.getY(i));
    const nz = Math.abs(normal.getZ(i));
    const side = nx > ny && nx > nz ? [z, y] : ny > nz ? [x, z] : [x, y];
    uv.set(side, i * 2);
  }
  geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
}

// ---------------------------------------------------------------------------
// Model files
// ---------------------------------------------------------------------------

/** Recognize a model file from its content. Names and extensions can lie. */
export function detectModelFormat(buffer: ArrayBuffer): ModelFormat | null {
  const bytes = new Uint8Array(buffer);
  const text = (from: number, length: number) => String.fromCharCode(...bytes.subarray(from, from + length));
  if (text(0, 4) === "glTF") return "glb";
  if (text(0, 4) === "VOX ") return "vox";
  if (text(0, 18) === "Kaydara FBX Binary") return "fbx";
  if (text(0, 4) === "PK\x03\x04") {
    // Names of zipped files are written in clear at the end of the archive
    const names = new TextDecoder("latin1").decode(bytes.subarray(Math.max(0, bytes.length - 65536)));
    if (/3D\/[^\x00]*?\.model/i.test(names)) return "3mf";
    if (/PK\x01\x02[\s\S]{42}[^\x00]*?\.usd[ac]?(?!z)/i.test(names)) return "usdz";
    return "zip";
  }
  if (/^ply\s/.test(text(0, 4))) return "ply";
  // Some binary STL files also start with "solid", so check their exact size first
  if (bytes.length >= 84 && 84 + new DataView(buffer).getUint32(80, true) * 50 === bytes.length) return "stl";
  if (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes.length > 6 && new DataView(buffer).getUint32(2, true) === bytes.length) return "3ds";
  const head = new TextDecoder().decode(bytes.subarray(0, 65536));
  if (/^\s*solid\b/.test(head) && /\bfacet\b/.test(head)) return "stl";
  if (/^\uFEFF?\s*\{/.test(head)) return "gltf";
  if (/^\s*ISO-10303-21/.test(head)) return "step";
  if (/^\s*(DBRep_DrawableShape|CASCADE Topology)/.test(head)) return "brep";
  if (/^.{72}S\s*\d+\s*$/m.test(head.slice(0, 400))) return "iges";
  if (/^#VRML V2/.test(head)) return "wrl";
  if (/<COLLADA[\s>]/.test(head)) return "dae";
  if (/<amf[\s>]/i.test(head)) return "amf";
  if (/^\s*;\s*FBX|FBXHeaderExtension/.test(head)) return "fbx";
  if (/^\s*v\s+[-\d.]/m.test(head)) return "obj";
  return null;
}

/** Files that come with a model, by lowercase name without folders. */
type Companions = Map<string, Uint8Array>;

const baseName = (path: string) => decodeURIComponentSafe(path).split(/[\\/]/).pop()!.toLowerCase();
function decodeURIComponentSafe(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** Which file of an archive is the model, best first */
const MODEL_IN_ZIP = [/\.gltf$/i, /\.glb$/i, /\.fbx$/i, /\.dae$/i, /\.obj$/i, /\.3ds$/i, /\.usdz$/i, /\.3mf$/i, /\.(step|stp|iges|igs|brep)$/i, /\.(wrl|amf|ply|stl|vox)$/i];

/** Longest wait for the textures of a file, in ms */
const TEXTURE_TIMEOUT = 20_000;

/**
 * Loads the files a model refers to: from its archive first, then from where
 * the model was, and never from anywhere else.
 */
function createManager(companions: Companions, basePath: string) {
  const urls: string[] = [];
  const missing = new Set<string>();
  const manager = new THREE.LoadingManager();
  let pending = 0;
  let done = () => {};
  const start = manager.itemStart;
  const end = manager.itemEnd;
  manager.itemStart = (url) => { pending++; start(url); };
  manager.itemEnd = (url) => { end(url); if (--pending === 0) done(); };
  manager.onError = (url) => { if (!/^(data|blob):/.test(url)) missing.add(baseName(url)); };
  manager.setURLModifier((url) => {
    if (/^(data|blob):/.test(url)) return url;
    const name = baseName(url);
    const file = companions.get(name);
    if (file) {
      const blob = URL.createObjectURL(new Blob([file as BlobPart]));
      urls.push(blob);
      return blob;
    }
    // Paths from someone else's computer lead nowhere
    if (!basePath) {
      missing.add(name);
      return "data:,";
    }
    return url;
  });
  return {
    manager,
    missing,
    /** Some loaders return before their textures have arrived */
    settle: async () => {
      if (pending > 0) {
        await Promise.race([
          new Promise<void>((resolve) => { done = resolve; }),
          new Promise((resolve) => setTimeout(resolve, TEXTURE_TIMEOUT)),
        ]);
      }
      for (const url of urls) URL.revokeObjectURL(url);
    },
  };
}

type CadColor = [number, number, number];

export interface CadMesh {
  name?: string;
  color?: CadColor;
  /** Triangles of each face of the part, which may have its own color */
  brep_faces?: { first: number; last: number; color: CadColor | null }[];
  attributes: { position: { array: number[] }; normal?: { array: number[] } };
  index: { array: number[] };
}

/** IGES files saved without colors come out all black: drop those colors. */
export function dropBlankColors(meshes: CadMesh[]): CadMesh[] {
  const colors = meshes.flatMap((mesh) => [mesh.color, ...(mesh.brep_faces ?? []).map((face) => face.color)]);
  if (colors.some((color) => color?.some((value) => value > 0))) return meshes;
  return meshes.map((mesh) => ({ ...mesh, color: undefined, brep_faces: mesh.brep_faces?.map((face) => ({ ...face, color: null })) }));
}

/** Turn the parts of a CAD file into meshes, with one material per color. */
export function buildCad(meshes: CadMesh[]): THREE.Group {
  const group = new THREE.Group();
  for (const { name, color, brep_faces: faces, attributes, index } of meshes) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(attributes.position.array, 3));
    if (attributes.normal) geometry.setAttribute("normal", new THREE.Float32BufferAttribute(attributes.normal.array, 3));

    const byColor = new Map<string, { color?: CadColor; indices: number[] }>();
    for (const face of faces?.length ? faces : [{ first: 0, last: index.array.length / 3 - 1, color: null }]) {
      const own = face.color ?? color;
      const key = String(own);
      if (!byColor.has(key)) byColor.set(key, { color: own, indices: [] });
      const { indices } = byColor.get(key)!;
      for (let i = face.first * 3; i < (face.last + 1) * 3; i++) indices.push(index.array[i]);
    }
    const sorted: number[] = [];
    const materials = [...byColor.values()].map(({ color: own, indices }, i) => {
      geometry.addGroup(sorted.length, indices.length, i);
      for (const vertex of indices) sorted.push(vertex);
      const material = new THREE.MeshStandardMaterial({ color: "#b8bcc4", metalness: 0.2, roughness: 0.45 });
      // The reader gives linear colors
      if (own) material.color.setRGB(...own);
      return material;
    });
    geometry.setIndex(sorted);
    const mesh = new THREE.Mesh(geometry, materials);
    mesh.name = name ?? "";
    group.add(mesh);
  }
  // CAD software points up along Z
  group.rotateX(-Math.PI / 2);
  return group;
}

/** Detail of the triangles that replace curved CAD surfaces */
const CAD_QUALITY = { linearDeflectionType: "bounding_box_ratio", linearDeflection: 0.0005, angularDeflection: 0.25 };

/** Longest wait for a CAD file, in ms */
const CAD_TIMEOUT = 120_000;

/**
 * Start the CAD reader. It writes some of its own code, which strict security
 * policies refuse: served from the same site, its worker has its own policy
 * and leaves the one of the page alone.
 */
function startCadReader(): Worker {
  const folder = new URL(assetPaths.occt, window.location.href);
  if (folder.origin === window.location.origin) return new Worker(new URL("occt-import-js-worker.js", folder));
  // Browsers only start workers from the same site
  const code = `importScripts(${JSON.stringify(`${folder.href}occt-import-js.js`)});
    onmessage = async ({ data }) => {
      try {
        const occt = await occtimportjs({ locateFile: (name) => ${JSON.stringify(folder.href)} + name });
        postMessage(occt.ReadFile(data.format, data.buffer, data.params));
      } catch { postMessage({ success: false }); }
    };`;
  const url = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
  const worker = new Worker(url);
  // The worker has started loading: the address is no longer needed after a moment
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return worker;
}

/** Read a CAD file. The reader runs in a worker, since big parts take seconds. */
async function parseCad(buffer: ArrayBuffer, format: "step" | "iges" | "brep"): Promise<THREE.Object3D> {
  const worker = startCadReader();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await new Promise<{ success: boolean; meshes?: CadMesh[] }>((resolve, reject) => {
      worker.onmessage = ({ data }) => resolve(data);
      worker.onerror = () => reject(new Error("The CAD reader could not be loaded. Check your connection."));
      // Some failures inside the reader, such as a lack of memory, are silent
      timer = setTimeout(() => reject(new Error("This CAD file is too complex to be read here.")), CAD_TIMEOUT);
      worker.postMessage({ format, buffer: new Uint8Array(buffer), params: CAD_QUALITY });
    });
    if (!result.success) throw new Error("This CAD file could not be read.");
    if (!result.meshes?.length) throw new Error("This CAD file has no solid of its own. If it is an assembly, open the files of its parts.");
    return buildCad(format === "iges" ? dropBlankColors(result.meshes) : result.meshes);
  } finally {
    clearTimeout(timer);
    worker.terminate();
  }
}

/** Wait for the textures of a loader that does not tell when they are there. */
async function loadedTextures(root: THREE.Object3D) {
  const textures = new Set<THREE.Texture>();
  root.traverse((mesh) => {
    if (!(mesh instanceof THREE.Mesh)) return;
    for (const material of [mesh.material].flat()) {
      for (const value of Object.values(material)) if (value instanceof THREE.Texture) textures.add(value);
    }
  });
  const deadline = performance.now() + 5_000;
  while ([...textures].some(({ image }) => !image) && performance.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

/** Read a file as Three.js objects. */
async function parseModel(
  buffer: ArrayBuffer,
  format: Exclude<ModelFormat, "zip">,
  basePath: string,
  manager: THREE.LoadingManager,
  companions: Companions
): Promise<THREE.Object3D> {
  const wrap = (geometry: THREE.BufferGeometry) => new THREE.Group().add(new THREE.Mesh(geometry));
  switch (format) {
    case "glb":
    case "gltf": {
      const [{ GLTFLoader }, { DRACOLoader }, { MeshoptDecoder }] = await Promise.all([
        import("three/examples/jsm/loaders/GLTFLoader.js"),
        import("three/examples/jsm/loaders/DRACOLoader.js"),
        import("three/examples/jsm/libs/meshopt_decoder.module.js"),
      ]);
      // The Draco decoder is only downloaded for files that need it
      const draco = new DRACOLoader().setDecoderPath(assetPaths.draco);
      try {
        const loader = new GLTFLoader(manager).setDRACOLoader(draco).setMeshoptDecoder(MeshoptDecoder);
        return (await loader.parseAsync(buffer, basePath)).scene;
      } finally {
        draco.dispose();
      }
    }
    case "stl": {
      const { STLLoader } = await import("three/examples/jsm/loaders/STLLoader.js");
      const geometry = new STLLoader().parse(buffer);
      // One normal per facet is all STL has: smooth ones are computed later
      geometry.deleteAttribute("normal");
      // Printing formats point up along Z
      return wrap(geometry.rotateX(-Math.PI / 2));
    }
    case "obj": {
      const [{ OBJLoader }, { MTLLoader }] = await Promise.all([
        import("three/examples/jsm/loaders/OBJLoader.js"),
        import("three/examples/jsm/loaders/MTLLoader.js"),
      ]);
      const text = new TextDecoder().decode(buffer);
      const loader = new OBJLoader(manager);
      const wanted = text.match(/^mtllib\s+(.+?)\s*$/m)?.[1];
      // Exporters often rename the pair: any material file will do
      const materials = companions.get(baseName(wanted ?? ""))
        ?? [...companions].find(([name]) => name.endsWith(".mtl"))?.[1];
      if (materials) {
        const creator = new MTLLoader(manager).parse(new TextDecoder().decode(materials), basePath);
        creator.preload();
        loader.setMaterials(creator);
      }
      const group = loader.parse(text);
      group.traverse((child) => {
        if (!(child instanceof THREE.Mesh)) return;
        if (!/^vn\s/m.test(text)) child.geometry.deleteAttribute("normal");
        // Without its .mtl file, the materials are placeholders
        if (!materials && !child.geometry.attributes.color) child.material = null as unknown as THREE.Material;
      });
      return group;
    }
    case "ply": {
      const { PLYLoader } = await import("three/examples/jsm/loaders/PLYLoader.js");
      const geometry = new PLYLoader().parse(buffer);
      if (!geometry.index) throw new Error("This PLY file is a point cloud. Only files with faces can be shown.");
      return wrap(geometry);
    }
    case "3mf": {
      const { ThreeMFLoader } = await import("three/examples/jsm/loaders/3MFLoader.js");
      const group = new ThreeMFLoader(manager).parse(buffer);
      group.rotateX(-Math.PI / 2);
      return group;
    }
    case "fbx": {
      const { FBXLoader } = await import("three/examples/jsm/loaders/FBXLoader.js");
      return new FBXLoader(manager).parse(buffer, basePath);
    }
    case "dae": {
      const { ColladaLoader } = await import("three/examples/jsm/loaders/ColladaLoader.js");
      const collada = new ColladaLoader(manager).parse(new TextDecoder().decode(buffer), basePath);
      if (!collada) throw new Error("This Collada file could not be read.");
      return collada.scene;
    }
    case "3ds": {
      const { TDSLoader } = await import("three/examples/jsm/loaders/TDSLoader.js");
      const group = new TDSLoader(manager).parse(buffer, basePath);
      // 3ds Max points up along Z
      group.rotateX(-Math.PI / 2);
      return group;
    }
    case "usdz": {
      const { USDLoader } = await import("three/examples/jsm/loaders/USDLoader.js");
      const scene = new USDLoader(manager).parse(buffer);
      await loadedTextures(scene);
      return scene;
    }
    case "amf": {
      const { AMFLoader } = await import("three/examples/jsm/loaders/AMFLoader.js");
      const group = new AMFLoader(manager).parse(buffer);
      group.rotateX(-Math.PI / 2);
      return group;
    }
    case "wrl": {
      const { VRMLLoader } = await import("three/examples/jsm/loaders/VRMLLoader.js");
      const scene = new VRMLLoader(manager).parse(new TextDecoder().decode(buffer), basePath);
      // The sky is a huge sphere around the model
      const skies: THREE.Object3D[] = [];
      scene.traverse((node) => { if (node.renderOrder === -Infinity) skies.push(node); });
      for (const sky of skies) sky.removeFromParent();
      return scene;
    }
    case "vox": {
      const { VOXLoader, buildMesh } = await import("three/examples/jsm/loaders/VOXLoader.js");
      const { chunks, scene } = new VOXLoader(manager).parse(buffer);
      if (scene) return scene;
      // Files from before MagicaVoxel 0.99 are a plain list of models
      if (!chunks.length) throw new Error("This VOX file is empty.");
      const palette = chunks[chunks.length - 1].palette;
      return new THREE.Group().add(...chunks.map((chunk) => buildMesh({ ...chunk, palette })));
    }
    case "step":
    case "iges":
    case "brep":
      return parseCad(buffer, format);
  }
}

/** Older formats have older materials, which ignore the studio lighting. */
function toStandard(material: THREE.Material): THREE.Material {
  for (const key of ["map", "normalMap", "bumpMap", "emissiveMap", "alphaMap", "aoMap", "roughnessMap", "metalnessMap", "specularMap"] as const) {
    const holder = material as unknown as Record<string, THREE.Texture | null>;
    // A texture that never arrived would turn the surface black
    if (holder[key] && !(holder[key]!.image as { width?: number } | null)?.width) holder[key] = null;
  }
  if (material instanceof THREE.MeshStandardMaterial) return material;
  const old = material as THREE.MeshPhongMaterial;
  const next = new THREE.MeshStandardMaterial({
    name: old.name,
    color: old.color ?? new THREE.Color("#ffffff"),
    map: old.map ?? null,
    normalMap: old.normalMap ?? null,
    bumpMap: old.bumpMap ?? null,
    alphaMap: old.alphaMap ?? null,
    emissiveMap: old.emissiveMap ?? null,
    vertexColors: old.vertexColors,
    side: old.side,
    transparent: old.transparent,
    opacity: old.opacity,
    alphaTest: old.alphaTest,
    metalness: 0,
    // Same highlight size as the old shininess
    roughness: old.shininess === undefined ? 0.7 : Math.min(0.9, Math.max(0.15, Math.sqrt(2 / (old.shininess + 2)))),
  });
  if (old.emissive) next.emissive.copy(old.emissive);
  material.dispose();
  return next;
}

/** Copy the useful attributes as plain floats, whatever their storage. */
function readGeometry(mesh: THREE.Mesh): THREE.BufferGeometry {
  const source = mesh.geometry as THREE.BufferGeometry;
  const geometry = new THREE.BufferGeometry();
  for (const name of ["position", "normal", "uv", "uv1", "color", "tangent"]) {
    const attribute = source.attributes[name];
    if (!attribute) continue;
    const { count, itemSize } = attribute;
    const values = new Float32Array(count * itemSize);
    for (let i = 0; i < count; i++) for (let k = 0; k < itemSize; k++) values[i * itemSize + k] = attribute.getComponent(i, k);
    geometry.setAttribute(name, new THREE.BufferAttribute(values, itemSize));
  }
  if (source.index) geometry.setIndex(Array.from(source.index.array));

  // Freeze characters and morphs in the pose the file describes
  if (mesh instanceof THREE.SkinnedMesh || source.morphAttributes.position) {
    const position = geometry.attributes.position as THREE.BufferAttribute;
    const vertex = new THREE.Vector3();
    for (let i = 0; i < position.count; i++) {
      mesh.getVertexPosition(i, vertex);
      position.setXYZ(i, vertex.x, vertex.y, vertex.z);
    }
    geometry.deleteAttribute("normal");
    geometry.deleteAttribute("tangent");
  }
  return geometry;
}

function flipFaces(geometry: THREE.BufferGeometry) {
  const index = geometry.index!;
  for (let i = 0; i < index.count; i += 3) {
    const b = index.getX(i + 1);
    index.setX(i + 1, index.getX(i + 2));
    index.setX(i + 2, b);
  }
}

function makeSolid(parts: SolidPart[], uvFromTop = false, missing: string[] = []): Solid {
  const bounds = new THREE.Box3();
  for (const { geometry } of parts) {
    geometry.computeBoundingBox();
    bounds.union(geometry.boundingBox!);
  }
  const size = bounds.getSize(new THREE.Vector3());
  if (parts.length === 0 || !(Math.max(size.x, size.y, size.z) > 0) || !Number.isFinite(size.lengthSq())) {
    throw new Error("This file contains no 3D surface.");
  }
  const center = bounds.getCenter(new THREE.Vector3());
  let triangles = 0;
  for (const { geometry } of parts) {
    if (!geometry.attributes.uv) addBoxUVs(geometry, bounds);
    geometry.translate(-center.x, -center.y, -center.z);
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    triangles += geometry.index!.count / 3;
  }
  return {
    parts,
    size,
    triangles,
    uvFromTop,
    info: parts.map(({ material, name }, id) => {
      const { color, map, vertexColors } = (material ?? {}) as THREE.MeshStandardMaterial;
      return { id, color: color && !map && !vertexColors ? `#${color.getHexString()}` : null, label: name || undefined };
    }),
    missing,
    dispose: () => {
      for (const { geometry, material } of parts) {
        geometry.dispose();
        if (!material) continue;
        for (const value of Object.values(material)) if (value instanceof THREE.Texture) value.dispose();
        material.dispose();
      }
    },
  };
}

/** Unpack an archive into its model and everything else. */
async function openArchive(buffer: ArrayBuffer): Promise<{ model: ArrayBuffer; companions: Companions }> {
  const { unzipSync } = await import("three/examples/jsm/libs/fflate.module.js");
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(new Uint8Array(buffer));
  } catch {
    throw new Error("This ZIP file is damaged.");
  }
  const names = Object.keys(files).filter((name) => files[name].length > 0 && !name.startsWith("__MACOSX/"));
  const wanted = MODEL_IN_ZIP.map((pattern) => names.find((name) => pattern.test(name))).find(Boolean);
  if (!wanted) throw new Error("This ZIP file contains no 3D model.");
  return {
    model: files[wanted].slice().buffer as ArrayBuffer,
    companions: new Map(names.filter((name) => name !== wanted).map((name) => [baseName(name), files[name]])),
  };
}

/**
 * Parse a model file, or a ZIP with a model and its textures. Transforms,
 * instances and poses are baked in, so the result is always a flat list of
 * simple meshes.
 */
export async function loadSolid(buffer: ArrayBuffer, basePath = ""): Promise<Solid> {
  let companions: Companions = new Map();
  let format = detectModelFormat(buffer);
  if (format === "zip") {
    ({ model: buffer, companions } = await openArchive(buffer));
    format = detectModelFormat(buffer);
  }
  if (!format || format === "zip") throw new Error("This file is not a supported 3D model.");
  const files = createManager(companions, basePath);
  let root: THREE.Object3D;
  try {
    root = await parseModel(buffer, format, basePath, files.manager, companions);
  } finally {
    await files.settle();
  }
  root.updateMatrixWorld(true);
  const converted = new Map<THREE.Material, THREE.Material>();
  const convert = (material: THREE.Material) => {
    if (!converted.has(material)) converted.set(material, toStandard(material));
    return converted.get(material)!;
  };

  const parts: SolidPart[] = [];
  const instance = new THREE.Matrix4();
  root.traverse((mesh) => {
    if (!(mesh instanceof THREE.Mesh) || !mesh.geometry.attributes.position) return;
    const base = readGeometry(mesh);
    const copies = mesh instanceof THREE.InstancedMesh ? mesh.count : 1;
    // Files may use several materials per mesh: split them into parts
    const materials: (THREE.Material | null)[] = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const total = base.index?.count ?? base.attributes.position.count;
    const groups = Array.isArray(mesh.material) && mesh.geometry.groups.length > 0
      ? mesh.geometry.groups
      : [{ start: 0, count: total, materialIndex: 0 }];

    for (let copy = 0; copy < copies; copy++) {
      const matrix = mesh.matrixWorld.clone();
      if (mesh instanceof THREE.InstancedMesh) {
        mesh.getMatrixAt(copy, instance);
        matrix.multiply(instance);
      }
      for (const { start, count, materialIndex = 0 } of groups) {
        const end = Math.min(total, start + count);
        const indices: number[] = [];
        for (let i = start; i < end; i++) indices.push(base.index ? base.index.getX(i) : i);
        if (indices.length < 3) continue;
        let geometry = new THREE.BufferGeometry();
        for (const [name, attribute] of Object.entries(base.attributes)) geometry.setAttribute(name, attribute.clone());
        geometry.setIndex(indices);
        geometry.applyMatrix4(matrix);
        if (matrix.determinant() < 0) flipFaces(geometry);
        if (!geometry.attributes.normal) geometry = smoothGeometry(geometry);
        if (geometry.index!.count === 0) continue;

        const found = format === "stl" || format === "ply" ? null : materials[materialIndex] ?? null;
        const material = found && convert(found);
        parts.push({
          name: mesh.name || mesh.parent?.name || material?.name,
          geometry,
          // Files with vertex colors but no material still show their colors
          material: material ?? (geometry.attributes.color
            ? new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 })
            : null),
        });
      }
    }
  });
  const isGltf = format === "glb" || format === "gltf";
  return makeSolid(parts, isGltf && parts.some(({ geometry }) => geometry.attributes.uv), [...files.missing]);
}

// ---------------------------------------------------------------------------
// Reliefs
// ---------------------------------------------------------------------------

export interface ReliefOptions {
  depth: number;
  /** Mesh resolution, 0–1 */
  smoothness: number;
  /** Raise the dark areas instead of the bright ones */
  invert?: boolean;
}

/** Thickness of the plate under a relief, relative to its largest side */
const PLATE = 0.03;

/** Turn an image into a solid plate whose height follows its brightness. */
export function buildRelief(image: PixelImage, { depth, smoothness, invert = false }: ReliefOptions): Solid {
  const largest = Math.max(image.width, image.height);
  const resolution = Math.min(largest, Math.round(96 + 288 * Math.min(1, Math.max(0, smoothness))));
  const columns = Math.max(2, Math.round((image.width / largest) * resolution));
  const rows = Math.max(2, Math.round((image.height / largest) * resolution));
  const scale = 1 / Math.max(columns - 1, rows - 1);
  const height = Math.max(0.001, depth / 10) * 0.5;

  // Average the pixels under each grid point, so noise and moiré stay out
  const levels = new Float32Array(columns * rows);
  const colors = new Float32Array(columns * rows * 3);
  const color = new THREE.Color();
  for (let r = 0; r < rows; r++) {
    const y0 = Math.floor((r / rows) * image.height);
    const y1 = Math.max(y0 + 1, Math.floor(((r + 1) / rows) * image.height));
    for (let c = 0; c < columns; c++) {
      const x0 = Math.floor((c / columns) * image.width);
      const x1 = Math.max(x0 + 1, Math.floor(((c + 1) / columns) * image.width));
      let red = 0, green = 0, blue = 0, alpha = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const i = (y * image.width + x) * 4;
          const a = image.data[i + 3] / 255;
          red += image.data[i] * a; green += image.data[i + 1] * a; blue += image.data[i + 2] * a;
          alpha += a;
        }
      }
      const cell = r * columns + c;
      const weight = alpha * 255 || 1;
      const level = (0.299 * red + 0.587 * green + 0.114 * blue) / weight;
      // Transparent areas stay flat
      levels[cell] = (invert ? 1 - level : level) * (alpha / ((y1 - y0) * (x1 - x0)));
      color.setRGB(red / weight, green / weight, blue / weight, THREE.SRGBColorSpace).toArray(colors, cell * 3);
    }
  }

  // The four sides run around the plate, each with its own hard-edged wall
  const line = (from: number, step: number, length: number) => Array.from({ length }, (_, i) => from + i * step);
  const last = columns * rows - 1;
  const sides: { cells: number[]; facing: [number, number, number] }[] = [
    { cells: line(0, 1, columns), facing: [0, 1, 0] },
    { cells: line(columns - 1, columns, rows), facing: [1, 0, 0] },
    { cells: line(last, -1, columns), facing: [0, -1, 0] },
    { cells: line(last - columns + 1, -columns, rows), facing: [-1, 0, 0] },
  ];

  const count = columns * rows;
  const vertices = count + 6 * (columns + rows) + 1;
  const position = new Float32Array(vertices * 3);
  const normal = new Float32Array(vertices * 3);
  const uv = new Float32Array(vertices * 2);
  const shade = new Float32Array(vertices * 3);
  const indices: number[] = [];
  const heightAt = (c: number, r: number) =>
    levels[Math.min(rows - 1, Math.max(0, r)) * columns + Math.min(columns - 1, Math.max(0, c))] * height;

  for (let r = 0, i = 0; r < rows; r++) {
    for (let c = 0; c < columns; c++, i++) {
      position.set([c * scale, -r * scale, PLATE + levels[i] * height], i * 3);
      const dx = (heightAt(c + 1, r) - heightAt(c - 1, r)) / (2 * scale);
      const dy = (heightAt(c, r - 1) - heightAt(c, r + 1)) / (2 * scale);
      const length = Math.hypot(dx, dy, 1);
      normal.set([-dx / length, -dy / length, 1 / length], i * 3);
      uv.set([c / (columns - 1), 1 - r / (rows - 1)], i * 2);
      if (r === rows - 1 || c === columns - 1) continue;
      indices.push(i, i + columns, i + 1, i + 1, i + columns, i + columns + 1);
    }
  }
  shade.set(colors);

  let next = count;
  /** Copy a border cell, at its own height or down at the back */
  const addVertex = (cell: number, facing: [number, number, number], atBack: boolean) => {
    position.set(position.subarray(cell * 3, cell * 3 + 3), next * 3);
    if (atBack) position[next * 3 + 2] = 0;
    normal.set(facing, next * 3);
    uv.set(uv.subarray(cell * 2, cell * 2 + 2), next * 2);
    shade.set(shade.subarray(cell * 3, cell * 3 + 3), next * 3);
    return next++;
  };
  const center = vertices - 1;
  for (const { cells, facing } of sides) {
    const wall = cells.map((cell) => [addVertex(cell, facing, false), addVertex(cell, facing, true), addVertex(cell, [0, 0, -1], true)]);
    for (let k = 0; k < wall.length - 1; k++) {
      const [top, bottom, back] = wall[k];
      const [nextTop, nextBottom, nextBack] = wall[k + 1];
      indices.push(top, nextTop, bottom, nextTop, nextBottom, bottom);
      indices.push(back, nextBack, center);
    }
  }
  position.set([((columns - 1) * scale) / 2, (-(rows - 1) * scale) / 2, 0], center * 3);
  normal.set([0, 0, -1], center * 3);
  uv.set([0.5, 0.5], center * 2);
  shade.set([0.5, 0.5, 0.5], center * 3);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
  geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  geometry.setAttribute("color", new THREE.BufferAttribute(shade, 3));
  geometry.setIndex(indices);
  return makeSolid([{
    geometry,
    material: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }),
  }]);
}
