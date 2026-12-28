/**
 * =============================================================================
 * Welcome Dialog
 * =============================================================================
 *
 * The short tutorial of the first visit, followed by the ready models. It can
 * be opened again from the settings.
 */

"use client";

import { useState } from "react";
import Image, { type StaticImageData } from "next/image";
import { Box, Brush, Download, Move3d, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { LANGUAGES, setLanguage, useLanguage, useT } from "@/lib/i18n";
import { TEMPLATES, type TemplateId } from "@/lib/templates";
import type { DemoId } from "@/lib/demos";
import cathedral from "@/assets/demos/cathedral.webp";
import city from "@/assets/demos/city.webp";
import clock from "@/assets/demos/clock.webp";
import launchPad from "@/assets/demos/launch-pad.webp";
import locomotive from "@/assets/demos/locomotive.webp";
import moonStation from "@/assets/demos/moon-station.webp";

/** Made by tools/atelier */
const PREVIEWS: Record<DemoId, StaticImageData> = {
  cathedral, locomotive, clock, city, "launch-pad": launchPad, "moon-station": moonStation,
};

function DemoPreview({ id }: { id: TemplateId }) {
  const preview = id in PREVIEWS ? PREVIEWS[id as DemoId] : null;
  if (!preview) return null;
  return <Image src={preview} alt="" unoptimized loading="eager" className="w-full rounded-md object-cover" />;
}

const STEPS: { icon: LucideIcon; title: string; lines: string[] }[] = [
  {
    icon: Box,
    title: "Welcome to Utraxis 3D",
    lines: [
      "Make real 3D objects from a drawing, a text, simple shapes or a file.",
      "The left panel picks what you start from: draw, write, build with shapes, or import an image or a 3D model.",
    ],
  },
  {
    icon: Move3d,
    title: "Work it with the mouse",
    lines: [
      "Drag beside the object to turn around it.",
      "Click a letter or a piece, then move it (G), turn it (R) or stretch it (S) with the colored handles.",
    ],
  },
  {
    icon: Brush,
    title: "Paint and model",
    lines: [
      "The brush button paints and sculpts on the surface, like clay (P).",
      "The settings bend, twist and repeat the shape, add a plate, a texture or small moving pieces.",
    ],
  },
  {
    icon: Download,
    title: "Keep and share",
    lines: [
      "Download for 3D printing (STL, 3MF), for other programs (GLB), or as a picture or video.",
      "Your work is saved on this device as you go. The arrows at the top undo and redo. On a keyboard, ? shows every shortcut.",
    ],
  },
];

export function WelcomeDialog({ open, onOpenChange, onTemplate, requested, ready = true, modelsOnly = false }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onTemplate: (id: TemplateId) => void;
  requested?: TemplateId;
  ready?: boolean;
  modelsOnly?: boolean;
}) {
  const t = useT();
  const lang = useLanguage();
  const [step, setStep] = useState(0);
  const last = modelsOnly || step === STEPS.length;
  const change = (next: boolean) => {
    // Opened again, it starts from the beginning
    if (!next) setStep(0);
    onOpenChange(next);
  };
  const page = STEPS[step];
  const demo = requested && TEMPLATES.find(({ id }) => id === requested);
  if (demo) {
    return (
      <Dialog open={open} onOpenChange={change}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t(demo.label)}</DialogTitle>
            <DialogDescription>{t(demo.hint)}</DialogDescription>
          </DialogHeader>
          <DemoPreview id={demo.id} />
          <p className="text-sm text-muted-foreground">{t("Open the demo after the current project is loaded. Undo brings your work back.")}</p>
          <Button disabled={!ready} onClick={() => { onTemplate(demo.id); change(false); }}>
            {t("Open this demo")}
          </Button>
        </DialogContent>
      </Dialog>
    );
  }
  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent className="max-h-[85svh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{last ? t("Start from a model") : t(page.title)}</DialogTitle>
          <DialogDescription>
            {last ? t("Each one is a real project that you can change. Undo brings your work back.") : t("Step {step} of {count}", { step: step + 1, count: STEPS.length })}
          </DialogDescription>
        </DialogHeader>

        {last ? (
          <div className="grid gap-2 sm:grid-cols-2">
            {TEMPLATES.map(({ id, label, hint }) => (
              <button
                key={id}
                type="button"
                className="grid content-start gap-1 rounded-md border border-white/[0.12] px-2 py-2 text-left transition-colors hover:bg-white/[0.08] focus-visible:ring-2 focus-visible:ring-ring"
                disabled={!ready}
                onClick={() => { onTemplate(id); change(false); }}
              >
                <DemoPreview id={id} />
                <span className="block text-sm font-medium">{t(label)}</span>
                <span className="block text-xs text-muted-foreground">{t(hint)}</span>
              </button>
            ))}
          </div>
        ) : (
          <div className="flex gap-4">
            <page.icon aria-hidden="true" className="h-10 w-10 shrink-0 text-primary" />
            <div className="space-y-2 text-sm text-muted-foreground">
              {page.lines.map((line) => <p key={line}>{t(line)}</p>)}
            </div>
          </div>
        )}

        {!last && step === 0 && (
          <div className="flex items-center gap-1.5" role="group" aria-label={t("Language")}>
            {LANGUAGES.map(({ value, label }) => (
              <Button key={value} variant={lang === value ? "default" : "outline"} size="sm" className="h-7 text-xs" lang={value} aria-pressed={lang === value} onClick={() => setLanguage(value)}>
                {label}
              </Button>
            ))}
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          <Button variant="ghost" size="sm" onClick={() => change(false)}>
            {last ? t("Keep my project") : t("Skip")}
          </Button>
          <div className="flex gap-2">
            {!modelsOnly && step > 0 && <Button variant="outline" size="sm" onClick={() => setStep(step - 1)}>{t("Previous")}</Button>}
            {!last && <Button size="sm" onClick={() => setStep(step + 1)}>{t("Next")}</Button>}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
