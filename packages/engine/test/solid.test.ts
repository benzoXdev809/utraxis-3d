import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { STLExporter } from "three/examples/jsm/exporters/STLExporter.js";
import { OBJExporter } from "three/examples/jsm/exporters/OBJExporter.js";
import { PLYExporter } from "three/examples/jsm/exporters/PLYExporter.js";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { buildCad, buildRelief, detectModelFormat, dropBlankColors, loadSolid, smoothGeometry, type CadMesh } from "../src/solid";
import { draw, inspect } from "./helpers";

const encode = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer;
const bytes = (view: DataView | ArrayBuffer) =>
  (view instanceof DataView ? view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength) : view) as ArrayBuffer;
const box = () => new THREE.Mesh(new THREE.BoxGeometry(2, 3, 4), new THREE.MeshStandardMaterial({ color: "#ff0000" }));
const ball = () => new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24));

async function toGlb(object: THREE.Object3D): Promise<ArrayBuffer> {
  // The exporter relies on this browser API, which jsdom reads differently
  return (await new GLTFExporter().parseAsync(object, { binary: true })) as ArrayBuffer;
}

describe("model files", () => {
  it("opens every format with the right size and orientation", async () => {
    const files: Record<string, [ArrayBuffer, number[]]> = {
      stl: [bytes(new STLExporter().parse(box(), { binary: true }) as unknown as DataView), [2, 4, 3]],
      "stl-text": [encode(new STLExporter().parse(box()) as string), [2, 4, 3]],
      obj: [encode(new OBJExporter().parse(box())), [2, 3, 4]],
      ply: [bytes(new PLYExporter().parse(box(), () => {}, { binary: true }) as ArrayBuffer), [2, 3, 4]],
      glb: [await toGlb(box()), [2, 3, 4]],
    };
    for (const [name, [file, size]] of Object.entries(files)) {
      expect(detectModelFormat(file), name).toBe(name.split("-")[0]);
      const solid = await loadSolid(file);
      expect(solid.triangles, name).toBe(12);
      expect(solid.size.toArray().map((v) => +v.toFixed(3)), name).toEqual(size);
      const report = inspect(solid.parts[0].geometry);
      expect(report.volume, name).toBeCloseTo(24, 2);
      expect(report.openEdges, name).toBe(0);
      expect(report.badNormals, name).toBe(0);
      expect(solid.parts[0].geometry.attributes.uv, name).toBeDefined();
    }
  });

  it("keeps GLB materials and bakes transforms, mirrors included", async () => {
    const mesh = box();
    mesh.scale.set(-2, 1, 1);
    const solid = await loadSolid(await toGlb(new THREE.Group().add(mesh)));
    expect((solid.parts[0].material as THREE.MeshStandardMaterial).color.getHexString()).toBe("ff0000");
    expect(solid.size.x).toBeCloseTo(4);
    expect(inspect(solid.parts[0].geometry).volume).toBeCloseTo(48, 2);
  });

  it("makes curved STL files smooth, and keeps hard edges hard", async () => {
    const round = await loadSolid(bytes(new STLExporter().parse(ball(), { binary: true }) as unknown as DataView));
    const { position, normal } = round.parts[0].geometry.attributes;
    let worst = 1;
    const [p, n] = [new THREE.Vector3(), new THREE.Vector3()];
    for (let i = 0; i < position.count; i++) {
      worst = Math.min(worst, p.fromBufferAttribute(position, i).normalize().dot(n.fromBufferAttribute(normal, i)));
    }
    expect(worst).toBeGreaterThan(0.99);
    // 24 vertices: every corner of a box keeps three separate normals
    expect(smoothGeometry(new THREE.BoxGeometry()).attributes.position.count).toBe(24);
  });

  it("drops degenerate triangles", () => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, NaN, 0, 0, 1, 0, 0, 0, 1, 0], 3));
    expect(smoothGeometry(geometry).index!.count).toBe(3);
  });

  it("explains what is wrong with a bad file", async () => {
    await expect(loadSolid(encode("hello"))).rejects.toThrow(/not a supported/);
    await expect(loadSolid(encode(""))).rejects.toThrow(/not a supported/);
    await expect(loadSolid(encode("ply\nformat ascii 1.0\nelement vertex 1\nproperty float x\nproperty float y\nproperty float z\nend_header\n0 0 0\n"))).rejects.toThrow(/point cloud/);
    await expect(loadSolid(encode("v 0 0 0\nv 1 0 0\n"))).rejects.toThrow(/no 3D surface/);
  });
});

describe("reliefs", () => {
  const ramp = draw(200, 100, (x) => [x * 1.27, x * 1.27, x * 1.27]);

  it("is a watertight plate that follows brightness", () => {
    const { parts, size } = buildRelief(ramp, { depth: 2, smoothness: 0 });
    const report = inspect(parts[0].geometry);
    expect(report.openEdges).toBe(0);
    expect(report.volume).toBeGreaterThan(0);
    expect(report.badNormals).toBe(0);
    expect(size.x).toBeCloseTo(1);
    expect(size.y).toBeCloseTo(0.5, 1);
  });

  it("inverts, and rises with depth", () => {
    const heightOnLeft = (invert: boolean) => {
      const { attributes } = buildRelief(ramp, { depth: 2, smoothness: 0, invert }).parts[0].geometry;
      return attributes.position.getZ(0) - attributes.position.getZ(90);
    };
    expect(heightOnLeft(false)).toBeLessThan(0);
    expect(heightOnLeft(true)).toBeGreaterThan(0);
    const thickness = (depth: number) => buildRelief(ramp, { depth, smoothness: 0 }).size.z;
    expect(thickness(4)).toBeGreaterThan(thickness(1) * 1.8);
  });
});

describe("CAD colors", () => {
  const part = (color: [number, number, number], face: [number, number, number] | null = null): CadMesh => ({
    color,
    brep_faces: [{ first: 0, last: 0, color: face }],
    attributes: { position: { array: [0, 0, 0, 1, 0, 0, 0, 1, 0] } },
    index: { array: [0, 1, 2] },
  });
  const shade = (meshes: CadMesh[]) => buildCad(meshes).children.map((mesh) =>
    ((mesh as THREE.Mesh).material as THREE.MeshStandardMaterial[])[0].color.getHexString());

  it("shows a file without any color in gray instead of black", () => {
    expect(shade([part([0, 0, 0], [0, 0, 0])])).toEqual(["000000"]);
    expect(shade(dropBlankColors([part([0, 0, 0], [0, 0, 0])]))).toEqual(["b8bcc4"]);
  });

  it("keeps black parts of a colored file", () => {
    const meshes = [part([0, 0, 0]), part([1, 0, 0])];
    expect(dropBlankColors(meshes)).toBe(meshes);
    expect(shade(meshes)).toEqual(["000000", "ff0000"]);
  });
});
