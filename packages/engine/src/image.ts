/**
 * =============================================================================
 * Image Loader
 * =============================================================================
 *
 * Reads PNG, JPEG, WebP, GIF, AVIF and BMP images as raw pixels, scaled down to
 * a size that keeps tracing and reliefs fast.
 *
 * @packageDocumentation
 */

import { useEffect, useRef, useState } from "react";
import { cleanPicture, traceImage, type PixelImage, type TraceOptions } from "./trace";

/** Load the pixels of an image, at most `maxSize` wide and high. */
export async function loadPixels(url: string, maxSize: number): Promise<PixelImage> {
  const image = new Image();
  // Without this, images from other sites can be shown but not read
  if (/^https?:/.test(url)) image.crossOrigin = "anonymous";
  image.src = url;
  try {
    await image.decode();
  } catch {
    throw new Error("The image could not be loaded.");
  }
  const scale = Math.min(1, maxSize / Math.max(image.naturalWidth, image.naturalHeight));
  const width = Math.max(1, Math.round(image.naturalWidth * scale));
  const height = Math.max(1, Math.round(image.naturalHeight * scale));
  if (!image.naturalWidth) throw new Error("The image is empty.");

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("The image could not be read.");
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, width, height);
  const { data } = context.getImageData(0, 0, width, height);
  return { width, height, data };
}

/** Enough for sharp outlines, while a slider still updates the shape right away */
const TRACE_SIZE = { shape: 1024, photo: 1024, colors: 640 };
/** Pictures shown on a shape keep their details, within what every GPU accepts */
export const PICTURE_SIZE = 2048;

/** A picture to project on a shape, and the space it covers in SVG units. */
export interface Picture {
  image: PixelImage;
  width: number;
  height: number;
}

interface Traced {
  svg: string;
  picture?: Picture;
}
const NOTHING: Traced = { svg: "" };

/** Trace an image into SVG markup, empty until it is ready. */
export function useTracedImage(
  url: string | undefined,
  { mode = "shape", threshold, invert, colors, background }: TraceOptions,
  onError?: (error: Error) => void,
  onLoadingChange?: (loading: boolean, progress: number) => void
): Traced {
  const [result, setResult] = useState(NOTHING);
  const callbacks = useRef({ onError, onLoadingChange });
  callbacks.current = { onError, onLoadingChange };
  // Moving a slider only traces again: the picture is read once
  const pixels = useRef<{ key: string; image: Promise<PixelImage>; full?: Promise<PixelImage> } | null>(null);

  useEffect(() => {
    if (!url) {
      pixels.current = null;
      setResult(NOTHING);
      return;
    }
    let cancelled = false;
    const key = `${mode} ${url}`;
    if (pixels.current?.key !== key) {
      pixels.current = {
        key,
        image: loadPixels(url, TRACE_SIZE[mode]),
        full: mode === "photo" ? loadPixels(url, PICTURE_SIZE) : undefined,
      };
    }
    callbacks.current.onLoadingChange?.(true, 0);
    Promise.all([pixels.current.image, pixels.current.full])
      .then(async ([image, full]): Promise<Traced> => ({
        svg: await traceImage(image, { mode, threshold, invert, colors, background }, { isCancelled: () => cancelled }),
        picture: full && { image: cleanPicture(full, { threshold, invert }), width: image.width, height: image.height },
      }))
      .then((traced) => {
        if (cancelled) return;
        setResult(traced);
        callbacks.current.onLoadingChange?.(false, 100);
        if (!traced.svg) throw new Error("No shape was found in this image. Try another mode or threshold.");
      })
      .catch((error: Error) => {
        if (cancelled) return;
        console.warn(`[Utraxis 3D] ${error.message}`);
        setResult(NOTHING);
        callbacks.current.onLoadingChange?.(false, 0);
        callbacks.current.onError?.(error);
      });
    return () => { cancelled = true; };
  }, [url, mode, threshold, invert, colors, background]);

  return result;
}
