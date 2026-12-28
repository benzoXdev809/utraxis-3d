import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { applyShape, buildSvgGeometry } from "../../engine/src/geometry";
import { pixelsToSvg, resizePixels } from "@/components/pixel-editor";
import { LOGO_PIXELS, gridSizeOf } from "@/lib/logo-pixels";
import { inspectGroup } from "@/lib/mesh-tools";
import { defaultProject, parseProject } from "@/lib/project";

const SIZE = 16;

async function check(pixels: string, bevel: number) {
  const size = gridSizeOf(pixels);
  const rows = Array.from({ length: size }, (_, y) => [...pixels.slice(y * size, (y + 1) * size)].map((c) => c === "1"));
  const shape = (await buildSvgGeometry(pixelsToSvg(rows, size), { smoothness: 0.3, bevel }))!;
  applyShape(shape, 1);
  return inspectGroup(new THREE.Group().add(new THREE.Mesh(shape.geometry)))!;
}

describe("pixel art", () => {
  it("prints the default drawing without gaps", async () => {
    expect((await check(defaultProject.pixels, 0)).watertight).toBe(true);
    expect((await check(defaultProject.pixels, 0.5)).watertight).toBe(true);
  });

  it("prints any drawing without gaps, even with pixels touching by a corner", async () => {
    let seed = 1;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 25; i++) {
      const pixels = Array.from({ length: SIZE * SIZE }, () => (random() < 0.5 ? "1" : "0")).join("");
      expect((await check(pixels, i % 2 ? 0 : 0.4)).watertight, `drawing ${i}`).toBe(true);
    }
  });
});

describe("the drawing that projects start with", () => {
  it("is the logo, on 64 cells", () => {
    expect(defaultProject.pixels).toBe(LOGO_PIXELS);
    expect(LOGO_PIXELS).toMatch(/^[01]{4096}$/);
    expect(defaultProject.inputTab).toBe("draw");
    expect(defaultProject.sketchMode).toBe("pixel");
  });

  it("replaces the drawing that was there before, not one somebody made", () => {
    const former = "0".repeat(64) + [
      "0000100000010000", "0000010000100000", "0000111111110000", "0001101111011000",
      "0011111111111100", "0010111111110100", "0010100000010100", "0000011001100000",
    ].join("") + "0".repeat(64);
    expect(parseProject({ version: 2, pixels: former }).pixels).toBe(LOGO_PIXELS);
    expect(parseProject({ version: 2, pixels: "1".repeat(256) }).pixels).toBe("1".repeat(256));
    expect(parseProject({ version: 2, pixels: "1".repeat(100) }).pixels).toBe(LOGO_PIXELS);
  });

  it("changes size without losing its shape", () => {
    const corner = "1" + "0".repeat(255);
    expect(resizePixels(corner, 32)).toBe("11" + "0".repeat(30) + "11" + "0".repeat(1024 - 34));
    expect(resizePixels(resizePixels(corner, 64), 16)).toBe(corner);
  });
});
