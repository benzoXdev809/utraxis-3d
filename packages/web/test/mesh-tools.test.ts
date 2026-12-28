import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { strFromU8, unzipSync } from "three/examples/jsm/libs/fflate.module.js";
import { MESH_NAME, SHAPE_NAME } from "utraxis3d";
import { applyColors, applyShape, buildSvgGeometry } from "../../engine/src/geometry";
import { loadSolid } from "../../engine/src/solid";
import { arrange, defaultShape, resolveCopies, resolveShape } from "../../engine/src/arrange";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { buildExportGroup, inspectGroup, parseSize, subdivide, write3MF } from "@/lib/mesh-tools";

/** The same tree as the live scene: a posed group with mirrored SVG meshes. */
async function svgScene(content: string, colors = false, styles = {}) {
  const shape = (await buildSvgGeometry(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">${content}</svg>`,
    { smoothness: 0.5, bevel: 0, layered: colors }
  ))!;
  applyShape(shape, 1, styles);
  applyColors(shape, colors ? { original: true, main: "#ffffff" } : null);
  const mesh = new THREE.Mesh(shape.geometry, new THREE.MeshStandardMaterial({ color: "#ffffff", vertexColors: colors }));
  mesh.name = MESH_NAME;
  const group = new THREE.Group().add(mesh);
  group.name = SHAPE_NAME;
  group.scale.set(0.04, -0.04, 0.04);
  group.rotation.set(0.4, 1.1, 0);
  const scene = new THREE.Scene().add(group);
  scene.updateMatrixWorld(true);
  return scene;
}

const TWO_COLORS = '<rect x="10" y="10" width="60" height="20" fill="#ff8800"/><rect x="10" y="50" width="30" height="20" fill="#0044cc"/>';

describe("export for other programs", () => {
  /** A box of 40 × 20 × 60 mm, 15 mm above the floor, seen from an angle and in the middle of an animation */
  const solids = () => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(40, 60, 20).translate(10, 45, 0));
    mesh.name = MESH_NAME;
    const shape = new THREE.Group().add(mesh);
    shape.name = SHAPE_NAME;
    shape.userData = { upright: true, millimetres: true };
    shape.scale.setScalar(0.05);
    shape.rotation.set(0.5, -0.7, 0);
    const moving = new THREE.Group().add(shape);
    moving.rotation.y = 2;
    moving.position.y = 0.3;
    return new THREE.Scene().add(moving);
  };

  it("gives solids straight, on the ground and in their real size", () => {
    for (const [unit, factor] of [["m", 0.001], ["mm", 1]] as const) {
      const box = new THREE.Box3().setFromObject(buildExportGroup(solids(), { unit }));
      const expected = [-10, 0, -10, 30, 60, 10].map((v) => v * factor);
      [...box.min.toArray(), ...box.max.toArray()].forEach((value, i) => expect(value).toBeCloseTo(expected[i], unit === "m" ? 6 : 3));
    }
  });

  it("gives artwork facing the viewer, the right way up", async () => {
    const group = buildExportGroup(await svgScene('<path d="M0 0H20V80H60V100H0Z"/>'));
    const box = new THREE.Box3().setFromObject(group);
    expect(box.getSize(new THREE.Vector3()).x).toBeCloseTo(2.4, 4);
    expect(box.getSize(new THREE.Vector3()).y).toBeCloseTo(4, 4);
    expect(inspectGroup(group)!.volume).toBeGreaterThan(0);
    const { position } = (group.children[0] as THREE.Mesh).geometry.attributes;
    // Its foot points right, at the bottom
    for (let i = 0; i < position.count; i++) if (position.getX(i) > 1) expect(position.getY(i)).toBeLessThan(-3);
  });
});

describe("print export", () => {
  it("ignores the pose, lies on the plate and has the size asked for", async () => {
    const group = buildExportGroup(await svgScene('<rect x="10" y="10" width="60" height="30"/>'), { flat: true, size: 80 });
    const box = new THREE.Box3().setFromObject(group);
    const size = box.getSize(new THREE.Vector3());
    expect(size.x).toBeCloseTo(80, 2);
    expect(size.y).toBeCloseTo(40, 2);
    expect(box.min.z).toBeCloseTo(0, 4);
    const report = inspectGroup(group)!;
    expect(report.watertight).toBe(true);
    expect(report.volume * 80 ** 3).toBeCloseTo(size.x * size.y * size.z, -1);
  });

  it("does not mirror the artwork, and keeps faces outwards", async () => {
    // An L: its foot points right, at the bottom
    const group = buildExportGroup(await svgScene('<path d="M0 0H20V80H60V100H0Z"/>'), { flat: true });
    const { position, normal } = (group.children[0] as THREE.Mesh).geometry.attributes;
    const right = Array.from({ length: position.count }, (_, i) => i).filter((i) => position.getX(i) > 0.5);
    expect(right.length).toBeGreaterThan(0);
    for (const i of right) expect(position.getY(i)).toBeLessThan(0);
    const top = Array.from({ length: position.count }, (_, i) => i).filter((i) => normal.getZ(i) > 0.9);
    for (const i of top) expect(position.getZ(i)).toBeGreaterThan(0.01);
  });

  it("stands models upright along Z", async () => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 3, 1));
    mesh.name = MESH_NAME;
    const group = new THREE.Group().add(mesh);
    group.name = SHAPE_NAME;
    group.userData.upright = true;
    const box = new THREE.Box3().setFromObject(buildExportGroup(new THREE.Scene().add(group), { flat: true, size: 30 }));
    expect(box.max.z).toBeCloseTo(30, 3);
    expect(box.min.z).toBeCloseTo(0, 3);
  });

  it("leaves hidden parts out", async () => {
    const group = buildExportGroup(await svgScene(TWO_COLORS, true, { 0: { hidden: true } }), { flat: true, size: 60 });
    const report = inspectGroup(group)!;
    expect(report.triangles).toBe(12);
    expect(report.watertight).toBe(true);
    expect(buildExportGroup(await svgScene(TWO_COLORS, true, { 0: { hidden: true }, 1: { hidden: true } })).children).toHaveLength(0);
  });

  it("returns an empty group when there is nothing to export", () => {
    const group = buildExportGroup(new THREE.Scene(), { flat: true });
    expect(group.children).toHaveLength(0);
    expect(inspectGroup(group)).toBeNull();
  });

  it("reports gaps", () => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1));
    expect(inspectGroup(new THREE.Group().add(mesh))!.watertight).toBe(false);
  });

  it("refuses a surface that is there twice", () => {
    // Each copy closes the other's edges, and the volume is counted double
    const twice = mergeGeometries([new THREE.BoxGeometry(1, 1, 1), new THREE.BoxGeometry(1, 1, 1)])!;
    expect(inspectGroup(new THREE.Group().add(new THREE.Mesh(twice)))!.watertight).toBe(false);
  });
});

describe("print size", () => {
  it("reads what is typed, with a point or a comma", () => {
    expect([parseSize("80"), parseSize(" 12,5 "), parseSize("1"), parseSize("2000")]).toEqual([80, 12.5, 1, 2000]);
  });

  it("refuses what cannot be printed", () => {
    for (const text of ["", " ", "0", "-5", "0.5", "2001", "abc", "8 0", "Infinity"]) expect(parseSize(text), text).toBeNull();
  });
});

describe("3MF", () => {
  it("cuts surfaces finely enough for a picture, without opening them", () => {
    const box = new THREE.BoxGeometry(4, 3, 0.5);
    const fine = subdivide(box, 0.2);
    const report = inspectGroup(new THREE.Group().add(new THREE.Mesh(fine)))!;
    expect(report.watertight).toBe(true);
    expect(report.volume * 64).toBeCloseTo(6, 3);
    const { position, uv } = fine.attributes;
    for (let t = 0; t < fine.index!.count; t += 3) {
      const corner = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(position, fine.index!.getX(t + k)));
      expect(Math.max(corner[0].distanceTo(corner[1]), corner[1].distanceTo(corner[2]), corner[2].distanceTo(corner[0]))).toBeLessThanOrEqual(0.2);
    }
    expect(uv.count).toBe(position.count);
  });

  it("round-trips through the importer with size and exact colors", async () => {
    const group = buildExportGroup(await svgScene(TWO_COLORS, true), { flat: true, size: 50 });
    const file = write3MF(group);
    const xml = strFromU8(unzipSync(file)["3D/3dmodel.model"]);
    expect(new DOMParser().parseFromString(xml, "text/xml").querySelector("parsererror")).toBeNull();
    expect(xml).toContain('unit="millimeter"');
    expect(xml).toContain("#FF8800");
    expect(xml).toContain("#0044CC");
    const solid = await loadSolid(file.buffer);
    expect(Math.max(solid.size.x, solid.size.z)).toBeCloseTo(50, 1);
    expect(solid.triangles).toBe(24);
  });
});

describe("baked shapes", () => {
  it("exports what the mosaic or the paint bakes instead of the plain shape", async () => {
    const scene = await svgScene('<rect x="10" y="10" width="60" height="30"/>');
    const shape = scene.getObjectByName(SHAPE_NAME)!;
    const cube = new THREE.Mesh(new THREE.BoxGeometry(10, 20, 5), new THREE.MeshStandardMaterial());
    cube.matrixAutoUpdate = false;
    shape.userData.bake = () => [cube];
    const group = buildExportGroup(scene, { flat: true, size: 80 });
    const size = new THREE.Box3().setFromObject(group).getSize(new THREE.Vector3());
    expect([size.x, size.y, size.z].map((v) => Math.round(v))).toEqual([40, 80, 20]);
    expect(inspectGroup(group)!.watertight).toBe(true);
  });
});

describe("export of a modeled shape", () => {
  it("is a closed solid without the editor's own data, copies included", async () => {
    const svg = (await buildSvgGeometry(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect x="0" y="40" width="30" height="20"/><rect x="40" y="40" width="60" height="20"/></svg>',
      { smoothness: 0.5, bevel: 0 }
    ))!;
    const modeled = arrange(
      [{ geometry: svg.geometry, partOf: () => 0 }],
      { shape: resolveShape({ ...defaultShape, circle: 360, twist: 40 }), copies: resolveCopies({ layout: "ring", count: 3 }), up: -1 }
    );
    const group = new THREE.Group();
    group.name = SHAPE_NAME;
    group.scale.set(0.04, -0.04, 0.04);
    for (const { geometry } of modeled.geometries) {
      for (const copy of modeled.copies) {
        const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial());
        mesh.name = MESH_NAME;
        mesh.matrixAutoUpdate = false;
        mesh.matrix.copy(copy);
        group.add(mesh);
      }
    }
    const exported = buildExportGroup(new THREE.Scene().add(group), { flat: true });
    expect(exported.children).toHaveLength(3);
    for (const child of exported.children) {
      const { attributes } = (child as THREE.Mesh).geometry;
      expect(Object.keys(attributes).filter((name) => name.startsWith("rest"))).toEqual([]);
    }
    // The scene keeps what painting needs
    expect(modeled.geometries[0].geometry.attributes.rest).toBeDefined();
    const report = inspectGroup(exported)!;
    expect(report.watertight).toBe(true);
    expect(report.volume).toBeGreaterThan(0);
  });
});
