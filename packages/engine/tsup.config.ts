import { defineConfig } from "tsup";

export default defineConfig({
  entry: [
    "src/index.tsx",
    "src/scene.tsx",
    "src/controls.tsx",
    "src/materials.ts",
    "src/types.ts",
    "src/use-font.ts",
    "src/mosaic.ts",
    "src/arrange.ts",
    "src/plate.ts",
    "src/finish.ts",
    "src/patterns.ts",
    "src/sculpt.ts",
    "src/solids.ts",
    // Started by its address, next to the file that asks for it
    "src/build-worker.ts",
  ],
  format: ["esm"],
  dts: true,
  // Entries share chunks, so state like the font cache exists only once
  splitting: true,
  sourcemap: false,
  clean: true,
  external: [
    "react",
    "react-dom",
    "three",
    "@react-three/fiber",
    "@react-three/drei",
  ],
  banner: {
    js: '"use client";',
  },
});
