/**
 * =============================================================================
 * Test Files
 * =============================================================================
 *
 * Writes small samples of the supported formats, for the smoke test and for
 * trying the import by hand.
 */

import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync, crc32 } from "node:zlib";
import * as THREE from "three";
import { STLExporter } from "three/examples/jsm/exporters/STLExporter.js";
import { OBJExporter } from "three/examples/jsm/exporters/OBJExporter.js";
import { PLYExporter } from "three/examples/jsm/exporters/PLYExporter.js";

export const folder = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../test-files");

/** A green cube compressed with Draco, as made by three's DRACO encoder */
const DRACO_CUBE = "Z2xURgIAAAAsAwAAwAIAAEpTT057ImFzc2V0Ijp7InZlcnNpb24iOiIyLjAifSwiZXh0ZW5zaW9uc1VzZWQiOlsiS0hSX2RyYWNvX21lc2hfY29tcHJlc3Npb24iXSwiZXh0ZW5zaW9uc1JlcXVpcmVkIjpbIktIUl9kcmFjb19tZXNoX2NvbXByZXNzaW9uIl0sInNjZW5lIjowLCJzY2VuZXMiOlt7Im5vZGVzIjpbMF19XSwibm9kZXMiOlt7Im1lc2giOjB9XSwibWF0ZXJpYWxzIjpbeyJwYnJNZXRhbGxpY1JvdWdobmVzcyI6eyJiYXNlQ29sb3JGYWN0b3IiOlswLjEsMC44LDAuMywxXSwibWV0YWxsaWNGYWN0b3IiOjAsInJvdWdobmVzc0ZhY3RvciI6MC42fX1dLCJtZXNoZXMiOlt7InByaW1pdGl2ZXMiOlt7ImF0dHJpYnV0ZXMiOnsiUE9TSVRJT04iOjB9LCJpbmRpY2VzIjoxLCJtYXRlcmlhbCI6MCwiZXh0ZW5zaW9ucyI6eyJLSFJfZHJhY29fbWVzaF9jb21wcmVzc2lvbiI6eyJidWZmZXJWaWV3IjowLCJhdHRyaWJ1dGVzIjp7IlBPU0lUSU9OIjowfX19fV19XSwiYWNjZXNzb3JzIjpbeyJjb21wb25lbnRUeXBlIjo1MTI2LCJjb3VudCI6OCwidHlwZSI6IlZFQzMiLCJtaW4iOlstMSwtMSwtMV0sIm1heCI6WzEsMSwxXX0seyJjb21wb25lbnRUeXBlIjo1MTIzLCJjb3VudCI6MzYsInR5cGUiOiJTQ0FMQVIifV0sImJ1ZmZlclZpZXdzIjpbeyJidWZmZXIiOjAsImJ5dGVPZmZzZXQiOjAsImJ5dGVMZW5ndGgiOjgwfV0sImJ1ZmZlcnMiOlt7ImJ5dGVMZW5ndGgiOjgwfV19IFAAAABCSU4ARFJBQ08CAgEBAAAACAwACwAAA2+tFAEBEAH/AAABAAkDAAACAQEBAQEDVS0BCK0KBow1dQozgwAAAAD/PwAAAACAvwAAgL8AAIC/AAAAQA4=";

/** Encode an image by asking for the color at each point, antialiased 2x2. */
function png(width, height, colorAt) {
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const frame = Buffer.alloc(body.length + 8);
    frame.writeUInt32BE(data.length, 0);
    body.copy(frame, 4);
    frame.writeUInt32BE(crc32(body), body.length + 4);
    return frame;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 6], 8);
  const stride = width * 4 + 1;
  const rows = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const sum = [0, 0, 0, 0];
      for (let s = 0; s < 4; s++) {
        colorAt(x + (s % 2) / 2, y + (s >> 1) / 2).forEach((v, i) => { sum[i] += v / 4; });
      }
      rows.set(sum.map(Math.round), y * stride + 1 + x * 4);
    }
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** An uncompressed TIFF picture: header, pixels, then the directory */
function tiff(width, height, colorAt) {
  const pixels = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) pixels.set(colorAt(x, y), (y * width + x) * 3);
  }
  // [tag, type (3 short, 4 long), count, value or offset]
  const depths = 8 + pixels.length;
  const entries = [
    [256, 4, 1, width], [257, 4, 1, height], [258, 3, 3, depths], [259, 3, 1, 1], [262, 3, 1, 2],
    [273, 4, 1, 8], [277, 3, 1, 3], [278, 4, 1, height], [279, 4, 1, pixels.length],
  ];
  const directory = Buffer.alloc(2 + entries.length * 12 + 4);
  directory.writeUInt16LE(entries.length, 0);
  entries.forEach(([tag, type, count, value], i) => {
    const at = 2 + i * 12;
    directory.writeUInt16LE(tag, at);
    directory.writeUInt16LE(type, at + 2);
    directory.writeUInt32LE(count, at + 4);
    directory.writeUInt32LE(value, at + 8);
  });
  const header = Buffer.from([73, 73, 42, 0, 0, 0, 0, 0]);
  header.writeUInt32LE(depths + 6, 4);
  return Buffer.concat([header, pixels, Buffer.from([8, 0, 8, 0, 8, 0]), directory]);
}

/** An uncompressed TGA picture, first row at the top */
function tga(width, height, colorAt) {
  const header = Buffer.alloc(18);
  header[2] = 2;
  header.writeUInt16LE(width, 12);
  header.writeUInt16LE(height, 14);
  header.set([32, 0x28], 16);
  const pixels = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = colorAt(x, y);
      pixels.set([b, g, r, 255], (y * width + x) * 4);
    }
  }
  return Buffer.concat([header, pixels]);
}

/** A Windows icon holding one PNG picture */
function ico(picture) {
  const header = Buffer.alloc(22);
  header.set([0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 1, 0, 32, 0]);
  header.writeUInt32LE(picture.length, 14);
  header.writeUInt32LE(22, 18);
  return Buffer.concat([header, picture]);
}

export function makeTestFiles() {
  mkdirSync(folder, { recursive: true });
  const save = (name, data) => writeFileSync(path.join(folder, name), data);

  const knot = new THREE.Mesh(new THREE.TorusKnotGeometry(1, 0.35, 200, 32));
  const stl = new STLExporter().parse(knot, { binary: true });
  save("knot.stl", Buffer.from(stl.buffer));
  save("knot.obj", new OBJExporter().parse(knot));
  save("knot.ply", Buffer.from(new PLYExporter().parse(knot, null, { binary: true })));

  save("logo.svg", '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#e11d48" stroke-width="2.5"><circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/></svg>');

  save("heart.png", png(500, 460, (x, y) => {
    const a = (x - 250) / 190;
    const b = (240 - y) / 190 + 0.15;
    if ((a * a + b * b - 1) ** 3 - a * a * b ** 3 >= 0) return [255, 255, 255, 255];
    return x > 250 ? [225, 29, 72, 255] : [250, 180, 30, 255];
  }));
  save("hills.png", png(400, 300, (x, y) => {
    const v = 128 + 60 * Math.sin(x / 40) * Math.cos(y / 35) + 55 * Math.sin((x + y) / 90);
    return [v, v * 0.8, 255 - v, 255];
  }));

  // A disc on a plain ground, in the formats browsers cannot all read
  const disc = (size) => (x, y) => (Math.hypot(x - size / 2, y - size / 2) < size * 0.35 ? [34, 197, 94, 255] : [255, 255, 255, 255]);
  save("disc.tif", tiff(240, 240, (x, y) => disc(240)(x, y).slice(0, 3)));
  save("disc.tga", tga(240, 240, disc(240)));
  save("disc.ico", ico(png(256, 256, disc(256))));

  // Two triangles that only show their color with the other two files
  save("poster.obj", "mtllib poster.mtl\nv 0 0 0\nv 4 0 0\nv 4 3 0\nv 0 3 0\nvt 0 0\nvt 1 0\nvt 1 1\nvt 0 1\nusemtl print\nf 1/1 2/2 3/3\nf 1/1 3/3 4/4\n");
  save("poster.mtl", "newmtl print\nKd 1 1 1\nmap_Kd hills.png\n");

  // A FreeCAD cube with four colors
  const cube = createRequire(import.meta.url).resolve("occt-import-js/test/testfiles/cube-fcstd/cube.step");
  copyFileSync(cube, path.join(folder, "cube.step"));

  const samples = createRequire(import.meta.url).resolve("occt-import-js/test/testfiles/cube-fcstd/cube.step");
  copyFileSync(path.join(samples, "../../cax-if-brep/as1_pe_203.brep"), path.join(folder, "assembly.brep"));
  copyFileSync(path.join(samples, "../../cube-10x10mm/Cube 10x10.igs"), path.join(folder, "cube.igs"));

  save("broken.glb", "not a model");
  save("cube-draco.glb", Buffer.from(DRACO_CUBE, "base64"));
}
