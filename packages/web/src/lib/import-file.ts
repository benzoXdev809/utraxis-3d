/**
 * =============================================================================
 * File Import
 * =============================================================================
 *
 * Turns any supported file into a project change: SVG artwork, pictures, and
 * 3D models, alone or with their textures. Error messages are written for the
 * user.
 */

import { gunzipSync, zipSync } from "three/examples/jsm/libs/fflate.module.js";
import { readAsDataUrl, readImage, type Project } from "@/lib/project";

const MODEL_NAME = /\.(glb|gltf|stl|obj|ply|3mf|fbx|dae|3ds|usdz|amf|wrl|vrml|vox|step|stp|iges|igs|brep|zip)$/i;
const IMAGE_NAME = /\.(png|jpe?g|jfif|webp|gif|avif|bmp|ico|tiff?|tga)$/i;
const SVG_NAME = /\.svgz?$/i;

/** For file pickers. Companion files of models are included. */
export const ACCEPTED_FILES = [
  "svg", "svgz",
  "png", "jpg", "jpeg", "jfif", "webp", "gif", "avif", "bmp", "ico", "tif", "tiff", "tga",
  "glb", "gltf", "stl", "obj", "ply", "3mf", "fbx", "dae", "3ds", "usdz", "amf", "wrl", "vrml", "vox",
  "step", "stp", "iges", "igs", "brep", "zip",
  "mtl", "bin",
].map((extension) => `.${extension}`).join(",");

/** Bigger files would exhaust the memory of a browser tab */
const MAX_MODEL_BYTES = 150 * 1024 * 1024;

/** Side of the biggest picture kept in a project */
const MAX_IMAGE_SIZE = 2048;

/** Black artwork is meant to be recolored; anything else has colors to keep. */
export function hasOwnColors(svg: string): boolean {
  const paints = svg.matchAll(/(?:fill|stroke|stop-color)\s*[:=]\s*["']?\s*([^"';}>\s]+)/gi);
  for (const [, paint] of paints) {
    if (!/^(none|transparent|currentcolor|inherit|context-|black$|#0{3,8}$|#0{6}ff$|rgb\(0,?$|url|var)/i.test(paint)) return true;
  }
  return /<image[\s>]/i.test(svg);
}

async function readSvg(file: File): Promise<Partial<Project>> {
  let text: string;
  const bytes = new Uint8Array(await file.arrayBuffer());
  try {
    text = new TextDecoder().decode(bytes[0] === 0x1f && bytes[1] === 0x8b ? gunzipSync(bytes) : bytes);
  } catch {
    throw new Error("This SVGZ file is damaged.");
  }
  if (!/<svg[\s>]/i.test(text)) throw new Error("This file does not contain an SVG image.");
  return { inputTab: "file", fileKind: "svg", fileSvg: text, fileData: "", fileName: file.name, svgColors: hasOwnColors(text) };
}

/** Browsers cannot open these pictures on their own. */
async function decodePicture(file: File): Promise<Blob> {
  const buffer = await file.arrayBuffer();
  const { TIFFLoader } = await import("three/examples/jsm/loaders/TIFFLoader.js");
  const { TGALoader } = await import("three/examples/jsm/loaders/TGALoader.js");
  const isTga = /\.tga$/i.test(file.name);
  const { width, height, data } = (isTga ? new TGALoader().parse(buffer) : new TIFFLoader().parse(new Uint8Array(buffer))) as { width: number; height: number; data: Uint8Array };
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0);
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Empty image"))), "image/png"));
}

async function readPicture(file: File): Promise<Partial<Project>> {
  if (/\.hei[cf]$/i.test(file.name)) {
    throw new Error("HEIC photos can't be opened here. Save the photo as JPG or PNG first.");
  }
  let data: string;
  try {
    data = await readImage(/\.(tiff?|tga)$/i.test(file.name) ? await decodePicture(file) : file, MAX_IMAGE_SIZE);
  } catch {
    throw new Error("This image could not be read.");
  }
  return {
    inputTab: "file",
    fileKind: "image",
    fileData: data,
    fileSvg: "",
    fileName: file.name,
    imageThreshold: -1,
    imageInvert: false,
    svgColors: true,
  };
}

/** Models with separate textures travel as one ZIP file. */
async function readModel(model: File, companions: File[]): Promise<Partial<Project>> {
  const total = companions.reduce((sum, file) => sum + file.size, model.size);
  if (total > MAX_MODEL_BYTES) throw new Error("This model is too big. The limit is 150 MB.");
  let content: Blob = model;
  if (companions.length > 0) {
    const entries = await Promise.all([model, ...companions].map(async (file) =>
      [file.name, new Uint8Array(await file.arrayBuffer())] as const));
    // Already compressed for the most part: storing is much faster
    content = new Blob([zipSync(Object.fromEntries(entries), { level: 0 }) as Uint8Array<ArrayBuffer>]);
  }
  return {
    inputTab: "file",
    fileKind: "model",
    fileData: await readAsDataUrl(content),
    fileSvg: "",
    fileName: model.name,
    modelTurns: { x: 0, y: 0, z: 0 },
    svgColors: true,
  };
}

/** Import what the user picked. With several files, the model comes first. */
export async function importFiles(files: File[]): Promise<Partial<Project>> {
  const filled = files.filter((file) => file.size > 0);
  if (filled.length === 0) throw new Error("This file is empty.");

  const model = filled.find((file) => MODEL_NAME.test(file.name));
  if (model) return readModel(model, filled.filter((file) => file !== model));
  const svg = filled.find((file) => file.type === "image/svg+xml" || SVG_NAME.test(file.name));
  if (svg) return readSvg(svg);
  const picture = filled.find((file) => file.type.startsWith("image/") || IMAGE_NAME.test(file.name) || /\.hei[cf]$/i.test(file.name));
  if (picture) return readPicture(picture);

  if (filled.some((file) => /\.(mtl|bin)$/i.test(file.name))) {
    throw new Error("This file goes with a 3D model. Select both together.");
  }
  throw new Error("Use an SVG, an image (PNG, JPG, WebP, TIFF…) or a 3D model (GLB, FBX, OBJ, STL, STEP…).");
}

/** Files of a drop, with the content of folders. Call it right in the event: the list is emptied after. */
export async function droppedFiles(transfer: DataTransfer): Promise<File[]> {
  const entries = Array.from(transfer.items ?? [], (item) => item.webkitGetAsEntry?.()).filter((entry) => !!entry);
  if (!entries.some((entry) => entry.isDirectory)) return Array.from(transfer.files);
  const files: File[] = [];
  const visit = async (entry: FileSystemEntry): Promise<void> => {
    if (entry.isFile) {
      files.push(await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject)));
      return;
    }
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    // Folders are read in batches of 100 entries
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
      if (batch.length === 0) return;
      for (const child of batch) await visit(child);
    }
  };
  for (const entry of entries) await visit(entry);
  return files;
}
