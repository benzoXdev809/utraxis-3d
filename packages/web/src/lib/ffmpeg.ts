/**
 * =============================================================================
 * Video Converter
 * =============================================================================
 *
 * Turns a recording into MP4, WebM or GIF, with trim, crop and resize. Uses
 * FFmpeg compiled to WebAssembly.
 * Single-threaded core to skip SharedArrayBuffer requirement.
 */

import { FFmpeg } from "@ffmpeg/ffmpeg";
import { toBlobURL, fetchFile } from "@ffmpeg/util";
import { FFMPEG_URL } from "@/lib/offline";
import { isDesktop } from "@/lib/save-file";

let loadPromise: Promise<FFmpeg> | null = null;

function getFFmpeg(onStatus: (status: string) => void): Promise<FFmpeg> {
  if (!loadPromise) {
    onStatus(isDesktop ? "Starting converter..." : "Downloading converter (~30 MB, first time only)...");
    loadPromise = (async () => {
      const ffmpeg = new FFmpeg();
      const [coreURL, wasmURL] = await Promise.all([
        toBlobURL(`${FFMPEG_URL}/ffmpeg-core.js`, "text/javascript"),
        toBlobURL(`${FFMPEG_URL}/ffmpeg-core.wasm`, "application/wasm"),
      ]);
      await ffmpeg.load({ coreURL, wasmURL });
      return ffmpeg;
    })();
    // Let the next export try again after a network failure
    loadPromise.catch(() => { loadPromise = null; });
  }
  return loadPromise;
}

export type VideoFormat = "mp4" | "webm" | "gif";

export interface ConvertOptions {
  trimStart?: number;
  trimEnd?: number;
  filters?: string;
  bitrate?: string;
  format?: VideoFormat;
  /** Keep the transparency of a VP8 recording. Not possible in MP4 */
  transparent?: boolean;
  duration?: number; // total duration in seconds for progress estimation
}

export async function convertVideo(
  webmBlob: Blob,
  onStatus: (status: string) => void,
  options?: ConvertOptions
): Promise<Blob> {
  const ffmpeg = await getFFmpeg(onStatus);
  const format = options?.format ?? "mp4";
  const outputFile = `output.${format}`;
  const transparent = !!options?.transparent && format !== "mp4";

  const totalDuration = options?.duration ?? 0;

  const onProgress = ({ progress, time }: { progress: number; time: number }) => {
    let pct = 0;
    if (progress > 0 && progress <= 1) {
      pct = Math.round(progress * 100);
    } else if (time > 0 && totalDuration > 0) {
      pct = Math.round(Math.min(1, (time / 1_000_000) / totalDuration) * 100);
    }
    if (pct > 0) {
      onStatus(`${pct}%`);
    }
  };

  const onLog = ({ message }: { message: string }) => {
    // Silent — progress handler covers it
    if (message.includes("error")) {
      console.warn("[ffmpeg]", message);
    }
  };

  ffmpeg.on("progress", onProgress);
  ffmpeg.on("log", onLog);

  onStatus("Converting...");

  // Build FFmpeg command
  const args: string[] = [];

  // Trim: seek input before decoding (fast)
  if (options?.trimStart !== undefined) {
    args.push("-ss", String(options.trimStart));
  }

  // The default decoder ignores transparency
  if (transparent) args.push("-c:v", "libvpx");
  args.push("-i", "input.webm");

  if (options?.trimEnd !== undefined) {
    const duration = (options.trimEnd) - (options?.trimStart ?? 0);
    args.push("-t", String(duration));
  }

  // Video filters (crop + scale)
  const filters = options?.filters ? [options.filters] : [];
  if (format === "gif") {
    // 256 colors chosen for this video look much better than the standard ones
    filters.push(`fps=25,split[a][b];[a]palettegen=reserve_transparent=${transparent ? 1 : 0}[p];[b][p]paletteuse=dither=sierra2_4a`);
  }
  if (filters.length > 0) args.push("-vf", filters.join(","));

  if (format === "mp4") {
    // H.264 plays everywhere; browsers can't open the older mpeg4 codec
    args.push("-c:v", "libx264", "-preset", "ultrafast");
    args.push("-crf", options?.bitrate === "16M" ? "16" : options?.bitrate === "8M" ? "20" : "25");
  } else if (format === "webm") {
    // VP8, because the VP9 encoder crashes in this FFmpeg build
    args.push("-c:v", "libvpx", "-deadline", "realtime", "-cpu-used", "8");
    if (options?.bitrate) {
      args.push("-b:v", options.bitrate);
    }
  }

  // Browser recordings carry no frame rate, which FFmpeg reads as 1000 fps
  if (format !== "gif") {
    args.push("-r", "60");
    args.push("-pix_fmt", transparent ? "yuva420p" : "yuv420p");
    // Alternate frames can't carry transparency
    if (transparent) args.push("-auto-alt-ref", "0");
  } else {
    args.push("-loop", "0");
  }
  if (format === "mp4") {
    args.push("-movflags", "+faststart");
  }
  args.push("-an"); // no audio
  args.push(outputFile);

  try {
    await ffmpeg.writeFile("input.webm", await fetchFile(webmBlob));
    const exitCode = await ffmpeg.exec(args);
    if (exitCode !== 0) throw new Error(`FFmpeg exited with code ${exitCode}`);

    const outputData = await ffmpeg.readFile(outputFile);
    return new Blob([new Uint8Array(outputData as Uint8Array)], {
      type: format === "gif" ? "image/gif" : `video/${format}`,
    });
  } catch (error) {
    // A crashed converter can't be reused: the next export starts a new one
    loadPromise = null;
    ffmpeg.terminate();
    throw error;
  } finally {
    ffmpeg.off("progress", onProgress);
    ffmpeg.off("log", onLog);
    await ffmpeg.deleteFile("input.webm").catch(() => {});
    await ffmpeg.deleteFile(outputFile).catch(() => {});
  }
}
