/**
 * =============================================================================
 * The Film, on its Page
 * =============================================================================
 */

"use client";

import { useT } from "@/lib/i18n";

export function FilmPage() {
  const t = useT();
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-6xl flex-col justify-center gap-5 px-4 py-8">
      <h1 className="text-2xl font-semibold">{t("What will you raise?")}</h1>
      {/* There is no speech: what matters is written in the picture */}
      <video controls playsInline preload="metadata" poster="/film/poster.jpg" className="aspect-video w-full rounded-xl border bg-black">
        <source src="/film/utraxis-3d.mp4" type="video/mp4" />
      </video>
      <p className="text-secondary-foreground">{t("Every image comes from the tool itself, and the music was computed for it.")}</p>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        {/* The whole page loads again: the editor starts with its own state */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/" className="rounded-md bg-primary px-4 py-2 font-medium text-primary-foreground hover:bg-primary/90">{t("Make yours")}</a>
        <a href="/compare" className="text-sm underline underline-offset-4">{t("From flat to 3D")}</a>
        <a href="https://github.com/benzoXdev809/utraxis-3d" className="text-sm underline underline-offset-4">GitHub</a>
      </div>
    </main>
  );
}
