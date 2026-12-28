import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as THREE from "three";
import { strToU8 as toBytes, zipSync } from "three/examples/jsm/libs/fflate.module.js";
import { OBJExporter } from "three/examples/jsm/exporters/OBJExporter.js";
import { buildCad, detectModelFormat, dropBlankColors, loadSolid, type ModelFormat } from "../src/solid";
import { inspect } from "./helpers";

const require = createRequire(import.meta.url);

// jsdom has its own Uint8Array, which the ZIP writer does not recognize
const strToU8 = (text: string) => new Uint8Array(toBytes(text));
const buffer = (data: Uint8Array) => data.slice().buffer as ArrayBuffer;
const encode = (text: string) => buffer(strToU8(text));

// A 2 x 3 x 4 box, written by hand in every format
const CORNERS = [0, 1].flatMap((x) => [0, 1].flatMap((y) => [0, 1].map((z) => [x * 2, y * 3, z * 4])));
const QUADS = [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]];
const FACES = QUADS.flatMap(([a, b, c, d]) => [[a, b, c], [a, c, d]]);

const dae = `<?xml version="1.0"?><COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1"><asset><unit meter="1"/><up_axis>Y_UP</up_axis></asset>
<library_effects><effect id="e"><profile_COMMON><technique sid="common"><lambert><diffuse><color>1 0 0 1</color></diffuse></lambert></technique></profile_COMMON></effect></library_effects>
<library_materials><material id="m" name="Paint"><instance_effect url="#e"/></material></library_materials>
<library_geometries><geometry id="g"><mesh><source id="p"><float_array id="pa" count="24">${CORNERS.flat().join(" ")}</float_array><technique_common><accessor source="#pa" count="8" stride="3"><param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/></accessor></technique_common></source><vertices id="v"><input semantic="POSITION" source="#p"/></vertices><triangles count="12" material="s"><input semantic="VERTEX" source="#v" offset="0"/><p>${FACES.flat().join(" ")}</p></triangles></mesh></geometry></library_geometries>
<library_visual_scenes><visual_scene id="s"><node id="n" name="Crate"><instance_geometry url="#g"><bind_material><technique_common><instance_material symbol="s" target="#m"/></technique_common></bind_material></instance_geometry></node></visual_scene></library_visual_scenes><scene><instance_visual_scene url="#s"/></scene></COLLADA>`;

const amf = `<?xml version="1.0"?><amf unit="millimeter"><material id="1"><color><r>1</r><g>0</g><b>0</b></color></material><object id="0"><mesh><vertices>${CORNERS.map(([x, y, z]) => `<vertex><coordinates><x>${x}</x><y>${y}</y><z>${z}</z></coordinates></vertex>`).join("")}</vertices><volume materialid="1">${FACES.map(([a, b, c]) => `<triangle><v1>${a}</v1><v2>${b}</v2><v3>${c}</v3></triangle>`).join("")}</volume></mesh></object></amf>`;

const wrl = `#VRML V2.0 utf8
Shape {
  appearance Appearance { material Material { diffuseColor 1 0 0 } }
  geometry IndexedFaceSet {
    coord Coordinate { point [ ${CORNERS.map((c) => c.join(" ")).join(", ")} ] }
    coordIndex [ ${FACES.map((f) => `${f.join(" ")} -1`).join(" ")} ]
  }
}
`;

const fbx = `; FBX 7.4.0 project file
FBXHeaderExtension:  {
	FBXHeaderVersion: 1003
	FBXVersion: 7400
}
GlobalSettings:  {
	Version: 1000
	Properties70:  {
		P: "UpAxis", "int", "Integer", "",1
	}
}
Objects:  {
	Geometry: 1, "Geometry::", "Mesh" {
		Vertices: *24 {
			a: ${CORNERS.flat().join(",")}
		} 
		PolygonVertexIndex: *36 {
			a: ${FACES.map(([a, b, c]) => [a, b, -c - 1].join(",")).join(",")}
		} 
		GeometryVersion: 124
	}
	Model: 2, "Model::Crate", "Mesh" {
		Version: 232
	}
	Material: 3, "Material::Paint", "" {
		Version: 102
		ShadingModel: "phong"
		Properties70:  {
			P: "DiffuseColor", "Color", "", "A",1,0,0
		}
	}
}
Connections:  {
	C: "OO",2,0
	C: "OO",1,2
	C: "OO",3,2
}
`;

/** Chunks of a 3DS file: id, size, content */
function tds(): ArrayBuffer {
  const chunk = (id: number, ...content: number[][]) => {
    const body = content.flat();
    const size = body.length + 6;
    return [id & 255, id >> 8, size & 255, (size >> 8) & 255, (size >> 16) & 255, 0, ...body];
  };
  const u16 = (...values: number[]) => values.flatMap((v) => [v & 255, v >> 8]);
  const f32 = (...values: number[]) => [...new Uint8Array(new Float32Array(values).buffer)];
  const name = (text: string) => [...strToU8(text), 0];
  return buffer(new Uint8Array(chunk(0x4d4d, chunk(0x3d3d,
    chunk(0xafff, chunk(0xa000, name("Paint")), chunk(0xa020, chunk(0x0011, [255, 0, 0]))),
    chunk(0x4000, name("Crate"), chunk(0x4100,
      chunk(0x4110, u16(8), f32(...CORNERS.flat())),
      chunk(0x4120, u16(12), u16(...FACES.flatMap((f) => [...f, 7])), chunk(0x4130, name("Paint"), u16(12, ...FACES.keys())))
    ))
  ))));
}

function vox(): ArrayBuffer {
  const u32 = (...values: number[]) => [...new Uint8Array(new Uint32Array(values).buffer)];
  const chunk = (id: string, body: number[], children: number[] = []) => [...strToU8(id), ...u32(body.length, children.length), ...body, ...children];
  const voxels = Array.from({ length: 24 }, (_, i) => [i % 2, Math.floor(i / 2) % 3, Math.floor(i / 6), 1]);
  const palette = Array.from({ length: 256 }, () => [255, 0, 0, 255]).flat();
  return buffer(new Uint8Array([...strToU8("VOX "), ...u32(150),
    ...chunk("MAIN", [], [...chunk("SIZE", u32(2, 3, 4)), ...chunk("XYZI", [...u32(24), ...voxels.flat()]), ...chunk("RGBA", palette)])]));
}

const usda = `#usda 1.0
( upAxis = "Y" )
def Xform "Root"
{
    def Mesh "Crate"
    {
        int[] faceVertexCounts = [${FACES.map(() => 3).join(", ")}]
        int[] faceVertexIndices = [${FACES.flat().join(", ")}]
        point3f[] points = [${CORNERS.map((c) => `(${c.join(", ")})`).join(", ")}]
    }
}
`;

function gltf(): { json: string; bin: Uint8Array } {
  const bin = new Uint8Array(96 + 72);
  bin.set(new Uint8Array(new Float32Array(CORNERS.flat()).buffer));
  bin.set(new Uint8Array(new Uint16Array(FACES.flat()).buffer), 96);
  return {
    bin,
    json: JSON.stringify({
      asset: { version: "2.0" }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, name: "Crate" }],
      materials: [{ pbrMetallicRoughness: { baseColorFactor: [1, 0, 0, 1] } }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
      buffers: [{ uri: "my%20crate.bin", byteLength: bin.length }],
      bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 96 }, { buffer: 0, byteOffset: 96, byteLength: 72 }],
      accessors: [
        { bufferView: 0, componentType: 5126, count: 8, type: "VEC3", min: [0, 0, 0], max: [2, 3, 4] },
        { bufferView: 1, componentType: 5123, count: 36, type: "SCALAR" },
      ],
    }),
  };
}

const obj = `mtllib crate.mtl\no Crate\n${CORNERS.map((c) => `v ${c.join(" ")}`).join("\n")}\nusemtl Paint\n${FACES.map((f) => `f ${f.map((i) => i + 1).join(" ")}`).join("\n")}\n`;

describe("more model formats", () => {
  afterEach(() => vi.unstubAllGlobals());

  const upright = [2, 3, 4];
  const tipped = [2, 4, 3];
  const files: [string, ModelFormat, () => ArrayBuffer, number[], boolean][] = [
    ["Collada", "dae", () => encode(dae), upright, true],
    ["AMF", "amf", () => encode(amf), tipped, true],
    ["VRML", "wrl", () => encode(wrl), upright, true],
    ["FBX", "fbx", () => encode(fbx), upright, true],
    ["3DS", "3ds", tds, tipped, true],
    ["USDZ", "usdz", () => buffer(zipSync({ "model.usda": strToU8(usda) }, { level: 0 })), upright, false],
    ["zipped OBJ", "zip", () => buffer(zipSync({ "crate/crate.obj": strToU8(obj), "crate/crate.mtl": strToU8("newmtl Paint\nKd 1 0 0\n") })), upright, true],
  ];
  for (const [name, format, make, size, isRed] of files) {
    it(`opens ${name} with its size, colors and faces`, async () => {
      const file = make();
      expect(detectModelFormat(file)).toBe(format);
      const solid = await loadSolid(file);
      expect(solid.triangles).toBe(12);
      expect(solid.size.toArray().map((v) => +v.toFixed(3))).toEqual(size);
      const report = inspect(solid.parts[0].geometry);
      expect(report.openEdges).toBe(0);
      expect(report.badNormals).toBe(0);
      expect(Math.abs(report.volume)).toBeCloseTo(24, 2);
      expect(solid.missing).toEqual([]);
      if (isRed) {
        expect(solid.info[0].color).toBe("#ff0000");
        expect(solid.parts[0].material).toBeInstanceOf(THREE.MeshStandardMaterial);
      }
    });
  }

  it("opens MagicaVoxel files with their palette", async () => {
    const file = vox();
    expect(detectModelFormat(file)).toBe("vox");
    const solid = await loadSolid(file);
    expect(solid.size.toArray().sort()).toEqual([2, 3, 4]);
    expect([...solid.parts[0].geometry.attributes.color.array.slice(0, 3)]).toEqual([1, 0, 0]);
  });

  it("finds the companions of a zipped glTF, whatever their folder", async () => {
    // jsdom cannot download blobs, so serve them from memory
    const blobs = new Map<string, Blob>();
    vi.stubGlobal("URL", Object.assign(class extends URL {}, {
      createObjectURL: (blob: Blob) => { const url = `blob:test/${blobs.size}`; blobs.set(url, blob); return url; },
      revokeObjectURL: (url: string) => blobs.delete(url),
    }));
    vi.stubGlobal("fetch", async (request: Request | string) => new Response(await blobs.get(typeof request === "string" ? request : request.url)!.arrayBuffer()));
    const { json, bin } = gltf();
    const solid = await loadSolid(buffer(zipSync({ "scene.gltf": strToU8(json), "data/My Crate.bin": bin })));
    expect(solid.triangles).toBe(12);
    expect(solid.info).toEqual([{ id: 0, color: "#ff0000", label: "Crate" }]);
    expect(blobs.size).toBe(0);
  });

  it("explains what is missing or broken", async () => {
    await expect(loadSolid(buffer(zipSync({ "a.txt": strToU8("hi") })))).rejects.toThrow(/no 3D model/);
    await expect(loadSolid(encode("PK\u0003\u0004 broken"))).rejects.toThrow(/damaged/);
    const plain = await loadSolid(encode(new OBJExporter().parse(new THREE.Mesh(new THREE.BoxGeometry()))));
    expect(plain.info[0].color).toBeNull();
  });

  it("keeps the color of each face of a CAD part", async () => {
    const { default: open } = await import("occt-import-js");
    const occt = await open();
    const file = readFileSync(require.resolve("occt-import-js/test/testfiles/cube-fcstd/cube.step"));
    const { children: [cube] } = buildCad(occt.ReadStepFile(new Uint8Array(file), null).meshes);
    const { geometry, material } = cube as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial[]>;
    // FreeCAD wrote 0.8 for the gray and 0.667 for the green
    expect(material.map(({ color }) => color.getHexString())).toEqual(["ff0000", "cccccc", "0000ff", "00aa00"]);
    expect(geometry.groups.map(({ count }) => count)).toEqual([6, 18, 6, 6]);
    expect(geometry.index!.count).toBe(36);
  });

  it("does not paint an IGES part without colors black", async () => {
    const { default: open } = await import("occt-import-js");
    const occt = await open();
    const file = readFileSync(require.resolve("occt-import-js/test/testfiles/cube-10x10mm/Cube 10x10.igs"));
    const { children: [cube] } = buildCad(dropBlankColors(occt.ReadIgesFile(new Uint8Array(file), null).meshes));
    const { material } = cube as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial[]>;
    expect(material.map(({ color }) => color.getHexString())).toEqual(["b8bcc4"]);
  });

  it("leaves the sky of a VRML scene out", async () => {
    const world = `#VRML V2.0 utf8
Group { children [
  Background { skyColor [0 0 1, 1 1 1] skyAngle [1.57] }
  Shape { appearance Appearance { material Material { diffuseColor 1 0 0 } } geometry Box { size 2 4 6 } }
] }`;
    const solid = await loadSolid(encode(world));
    expect(solid.parts).toHaveLength(1);
    expect(solid.size.toArray()).toEqual([2, 4, 6]);
  });

  it("recognizes CAD files", () => {
    expect(detectModelFormat(encode("ISO-10303-21;\nHEADER;"))).toBe("step");
    expect(detectModelFormat(encode("\nCASCADE Topology V1, (c) Matra-Datavision"))).toBe("brep");
    expect(detectModelFormat(encode(`${"Example".padEnd(72)}S      1\n`))).toBe("iges");
  });
});
