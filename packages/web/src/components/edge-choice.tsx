/**
 * =============================================================================
 * Edge Choice
 * =============================================================================
 *
 * How the edges of a drawing look in 3D: sharp, soft, rounded, or, for lines,
 * round all over like a rod.
 */

"use client";

import { Button } from "@/components/ui/button";
import type { SketchEdge } from "@/lib/sketch";
import { useT } from "@/lib/i18n";

const CHOICES: { value: SketchEdge; label: string; hint: string }[] = [
  { value: "sharp", label: "Sharp", hint: "Crisp corners, no bevel" },
  { value: "soft", label: "Soft", hint: "The bevel of the scene, set in the controls" },
  { value: "round", label: "Round", hint: "Wide rounded edges" },
  { value: "rod", label: "Rod", hint: "Lines become round rods, as thick as they are wide" },
];

export function EdgeChoice({ value, onChange, rod = false }: { value: SketchEdge; onChange: (value: SketchEdge) => void; rod?: boolean }) {
  const t = useT();
  return (
    <div className="space-y-1">
      <span className="text-[11px] text-muted-foreground">{t("Edges in 3D")}</span>
      <div className="flex gap-1" role="group" aria-label={t("Edges in 3D")}>
        {CHOICES.filter((choice) => rod || choice.value !== "rod").map((choice) => (
          <Button
            key={choice.value}
            variant={value === choice.value ? "default" : "outline"}
            size="sm"
            className="h-7 flex-1 px-1 text-[11px]"
            aria-pressed={value === choice.value}
            title={t(choice.hint)}
            onClick={() => onChange(choice.value)}
          >
            {t(choice.label)}
          </Button>
        ))}
      </div>
    </div>
  );
}
