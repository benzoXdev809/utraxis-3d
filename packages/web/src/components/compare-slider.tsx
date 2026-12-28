/**
 * =============================================================================
 * Before and After Slider
 * =============================================================================
 *
 * A flat picture over its 3D shape, with a bar to slide between them. The bar is
 * a range input, so that it works with the mouse, a finger and the keyboard.
 * The pictures are made by `tools/atelier`, with the engine itself.
 */

"use client";

import Image, { type StaticImageData } from "next/image";
import { useState } from "react";
import logoFlat from "@/assets/compare/logo-flat.webp";
import logoSolid from "@/assets/compare/logo-solid.webp";
import pictureFlat from "@/assets/compare/picture-flat.webp";
import pictureSolid from "@/assets/compare/picture-solid.webp";
import pixelsFlat from "@/assets/compare/pixels-flat.webp";
import pixelsSolid from "@/assets/compare/pixels-solid.webp";
import reliefFlat from "@/assets/compare/relief-flat.webp";
import reliefSolid from "@/assets/compare/relief-solid.webp";
import shapesFlat from "@/assets/compare/shapes-flat.webp";
import shapesSolid from "@/assets/compare/shapes-solid.webp";
import sketchFlat from "@/assets/compare/sketch-flat.webp";
import sketchSolid from "@/assets/compare/sketch-solid.webp";
import wordsFlat from "@/assets/compare/words-flat.webp";
import wordsSolid from "@/assets/compare/words-solid.webp";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

interface Pair {
  label: string;
  /** What the editor does with it */
  hint: string;
  flat: StaticImageData;
  solid: StaticImageData;
}

const PAIRS: Pair[] = [
  { label: "Logo", hint: "The logo is cut out of its picture and keeps its lines.", flat: logoFlat, solid: logoSolid },
  { label: "Sketch", hint: "Every stroke becomes a round rod.", flat: sketchFlat, solid: sketchSolid },
  { label: "Pixels", hint: "Every pixel becomes a block.", flat: pixelsFlat, solid: pixelsSolid },
  { label: "Words", hint: "Every letter is a solid part.", flat: wordsFlat, solid: wordsSolid },
  { label: "Photo", hint: "One layer for each color.", flat: pictureFlat, solid: pictureSolid },
  { label: "Relief", hint: "Light shades rise, dark ones sink.", flat: reliefFlat, solid: reliefSolid },
  { label: "Shapes", hint: "Outlines become rounded solids.", flat: shapesFlat, solid: shapesSolid },
];

export function CompareSlider({ pair }: { pair: Pair }) {
  const t = useT();
  const [at, setAt] = useState(50);
  const picture = "pointer-events-none absolute inset-0 size-full object-cover select-none";

  return (
    <div className="relative aspect-[8/5] w-full overflow-hidden rounded-xl border has-focus-visible:ring-2 has-focus-visible:ring-ring">
      <Image src={pair.flat} alt="" unoptimized loading="eager" className={picture} />
      <Image src={pair.solid} alt="" unoptimized loading="eager" className={picture} style={{ clipPath: `inset(0 0 0 ${at}%)` }} />
      <div className="pointer-events-none absolute inset-y-0 w-1 -translate-x-1/2 bg-amber-400" style={{ left: `${at}%` }}>
        <div className="absolute top-1/2 left-1/2 flex size-11 -translate-1/2 items-center justify-center gap-1.5 rounded-full bg-amber-400 shadow-lg">
          <span className="border-y-6 border-r-8 border-y-transparent border-r-black" />
          <span className="border-y-6 border-l-8 border-y-transparent border-l-black" />
        </div>
      </div>
      <span className={cn("pointer-events-none absolute bottom-3 left-3 rounded-md bg-black/80 px-2.5 py-1 text-sm transition-opacity", at < 18 && "opacity-0")}>
        {t("Flat")}
      </span>
      <span className={cn("pointer-events-none absolute right-3 bottom-3 rounded-md bg-black/80 px-2.5 py-1 text-sm text-amber-400 transition-opacity", at > 82 && "opacity-0")}>
        3D
      </span>
      <input
        type="range" min={0} max={100} step={0.5} value={at}
        onChange={(event) => setAt(Number(event.target.value))}
        aria-label={t("Slide between flat and 3D")}
        className="absolute inset-0 size-full cursor-ew-resize touch-pan-y opacity-0"
      />
    </div>
  );
}

export function CompareGallery() {
  const t = useT();
  const [index, setIndex] = useState(0);
  const pair = PAIRS[index];

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-4xl flex-col justify-center gap-5 px-4 py-8">
      <div>
        <h1 className="text-2xl font-semibold">{t("From flat to 3D")}</h1>
        <p className="mt-1 text-secondary-foreground">{t("Slide the bar to see what a flat picture becomes.")}</p>
      </div>
      <CompareSlider key={index} pair={pair} />
      <div className="flex flex-wrap gap-2">
        {PAIRS.map(({ label }, i) => (
          <button
            key={label} type="button" aria-pressed={i === index} onClick={() => setIndex(i)}
            className={cn("rounded-md border px-3 py-1.5 text-sm transition-colors hover:bg-accent", i === index && "border-primary bg-primary text-primary-foreground hover:bg-primary")}
          >
            {t(label)}
          </button>
        ))}
      </div>
      <p className="text-secondary-foreground">{t(pair.hint)}</p>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        {/* The whole page loads again: the editor starts with its own state */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/" className="rounded-md bg-primary px-4 py-2 font-medium text-primary-foreground hover:bg-primary/90">{t("Make yours")}</a>
        <a href="/film" className="text-sm underline underline-offset-4">{t("Watch the film")}</a>
        <a href="https://github.com/benzoXdev809/utraxis-3d" className="text-sm underline underline-offset-4">GitHub</a>
      </div>
    </main>
  );
}
