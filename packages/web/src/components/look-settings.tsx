/**
 * =============================================================================
 * Finish and Effect Settings
 * =============================================================================
 *
 * How the surface feels (brushed, leather, wood…) and how it moves on its own
 * (wave, jelly…).
 */

"use client";

import type { EffectKind, FinishKind } from "utraxis3d/types";
import { Amount, Choice } from "@/components/setting-rows";
import type { Project } from "@/lib/project";
import { useT } from "@/lib/i18n";

const FINISH_NAMES: Record<FinishKind, string> = {
  none: "Smooth",
  polished: "Polished",
  grain: "Fine grain",
  rough: "Rough",
  hammered: "Hammered",
  brushed: "Brushed",
  leather: "Leather",
  fabric: "Fabric",
  wood: "Wood",
  marble: "Marble",
  concrete: "Concrete",
  carbon: "Carbon fiber",
};

const EFFECT_NAMES: Record<EffectKind, string> = {
  none: "No effect",
  wave: "Wave",
  ripple: "Ripple",
  jelly: "Jelly",
  glitch: "Glitch",
  sparkles: "Sparkles",
};

const options = <T extends string>(names: Record<T, string>) =>
  (Object.entries(names) as [T, string][]).map(([value, label]) => ({ value, label }));

const percent = (value: number) => `${Math.round(value * 100)}%`;

export function FinishSettings({ project, onChange }: {
  project: Project;
  onChange: (patch: Partial<Project>) => void;
}) {
  const t = useT();
  const { finish, finishScale, finishStrength } = project;
  return (
    <>
      <Choice label={t("Surface")} value={finish} options={options(FINISH_NAMES)} onChange={(value) => onChange({ finish: value })} />
      {finish !== "none" && (
        <>
          <Amount label={t("Grain size")} value={finishScale} shown={percent(finishScale)} min={0.25} max={4} step={0.05} onChange={(value) => onChange({ finishScale: value })} />
          <Amount label={t("Surface strength")} value={finishStrength} shown={percent(finishStrength)} min={0} max={1} step={0.05} onChange={(value) => onChange({ finishStrength: value })} />
          <p className="text-[11px] text-muted-foreground">
            {t("Seen in pictures and videos. Exported 3D files stay smooth.")}</p>
        </>
      )}
    </>
  );
}

export function EffectSettings({ project, onChange }: {
  project: Project;
  onChange: (patch: Partial<Project>) => void;
}) {
  const t = useT();
  const { effect, effectStrength } = project;
  return (
    <>
      <Choice label={t("Effect")} value={effect} options={options(EFFECT_NAMES)} onChange={(value) => onChange({ effect: value })} />
      {effect !== "none" && (
        <Amount label={t("Effect strength")} value={effectStrength} shown={percent(effectStrength)} min={0} max={1} step={0.05} onChange={(value) => onChange({ effectStrength: value })} />
      )}
    </>
  );
}
