/**
 * =============================================================================
 * Mosaic Settings
 * =============================================================================
 *
 * The "Mosaic" section of the settings panel: rebuild the shape from small
 * pieces and choose how they answer the pointer.
 */

"use client";

import { Sparkles } from "lucide-react";
import type { MosaicMotion, MosaicReaction, PieceShape } from "utraxis3d/types";
import { defaultMosaic, type ResolvedMosaic } from "utraxis3d/mosaic";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Amount, Choice } from "@/components/setting-rows";
import type { Project } from "@/lib/project";
import { useT } from "@/lib/i18n";

const PIECES: { value: PieceShape; label: string }[] = [
  { value: "cube", label: "Cube" },
  { value: "sphere", label: "Ball" },
  { value: "brick", label: "Brick" },
  { value: "pin", label: "Pin" },
  { value: "crystal", label: "Gem" },
];

const REACTIONS: { value: MosaicReaction; label: string }[] = [
  { value: "none", label: "Off" },
  { value: "repel", label: "Move away" },
  { value: "attract", label: "Gather" },
  { value: "swirl", label: "Swirl" },
  { value: "lift", label: "Rise" },
  { value: "grow", label: "Grow" },
];

const WHERE: { value: ResolvedMosaic["where"]; label: string }[] = [
  { value: "all", label: "The whole shape" },
  { value: "pointer", label: "Around the mouse" },
];

const MOTIONS: { value: MosaicMotion; label: string }[] = [
  { value: "none", label: "Still" },
  { value: "wave", label: "Wave" },
  { value: "breathe", label: "Breathe" },
  { value: "jitter", label: "Shiver" },
];

/** Starting points, each a full look */
const LOOKS: { label: string; settings: Partial<ResolvedMosaic> }[] = [
  { label: "Voxel", settings: { piece: "cube", count: 32, gap: 0, reaction: "lift" } },
  { label: "Balls", settings: { piece: "sphere", count: 36, gap: 0.08, reaction: "repel" } },
  { label: "Bricks", settings: { piece: "brick", count: 28, gap: 0.04, reaction: "none" } },
  { label: "Swarm", settings: { piece: "sphere", count: 56, gap: 0.45, reaction: "swirl", motion: "jitter", elasticity: 0.8 } },
];

export function MosaicSettings({ project, onChange, onBurst }: {
  project: Project;
  onChange: (patch: Partial<Project>) => void;
  onBurst: () => void;
}) {
  const t = useT();
  const settings = project.mosaicSettings;
  const set = (patch: Partial<ResolvedMosaic>) => onChange({ mosaicSettings: { ...settings, ...patch } });
  const percent = (value: number) => `${Math.round(value * 100)}%`;
  const springs = settings.reaction !== "none" || settings.burstOnClick || settings.assemble;

  return (
    <>
      <div className="flex items-center justify-between">
        <Label htmlFor="mosaic" className="text-xs cursor-pointer">{t("Build from pieces")}</Label>
        <Switch id="mosaic" checked={project.mosaic} onCheckedChange={(mosaic) => onChange({ mosaic })} />
      </div>

      <div className="grid grid-cols-4 gap-1">
        {LOOKS.map((look) => (
          <Button
            key={look.label}
            variant="outline"
            size="sm"
            className="h-7 px-1 text-[11px]"
            onClick={() => onChange({ mosaic: true, mosaicSettings: { ...defaultMosaic, ...look.settings } })}
          >
            {t(look.label)}
          </Button>
        ))}
      </div>

      {!project.mosaic ? (
        <p className="text-[11px] text-muted-foreground">
          {t("Turns a square into many small squares or balls that move out of the way of your mouse.")}</p>
      ) : (
        <>
          <div className="grid grid-cols-5 gap-1" role="group" aria-label={t("Piece")}>
            {PIECES.map((piece) => (
              <Button
                key={piece.value}
                variant={settings.piece === piece.value ? "default" : "outline"}
                size="sm"
                className="h-7 px-0 text-[11px]"
                aria-pressed={settings.piece === piece.value}
                onClick={() => set({ piece: piece.value })}
              >
                {t(piece.label)}
              </Button>
            ))}
          </div>

          <Choice label={t("Break up")} value={settings.where} options={WHERE} onChange={(where) => set(where === "pointer" && settings.reaction === "none" ? { where, reaction: "lift" } : { where })} />
          {settings.where === "pointer" && (
            <p className="text-[11px] text-muted-foreground">{t("The shape stays whole, with all its details. Pieces come off where your mouse passes.")}</p>
          )}
          <Amount label={t("Pieces across")} value={settings.count} shown={String(settings.count)} min={6} max={160} step={1} onChange={(count) => set({ count })} />
          <Amount label={t("Gap")} value={settings.gap} shown={percent(settings.gap)} min={0} max={0.8} step={0.01} onChange={(gap) => set({ gap })} />

          <Choice label={t("Mouse")} value={settings.reaction} options={REACTIONS} onChange={(reaction) => set({ reaction })} />
          {settings.reaction !== "none" && (
            <>
              <Amount label={t("Reach")} value={settings.radius} shown={percent(settings.radius)} min={0.03} max={0.8} step={0.01} onChange={(radius) => set({ radius })} />
              <Amount label={t("Strength")} value={settings.strength} shown={percent(settings.strength)} min={0} max={1} step={0.05} onChange={(strength) => set({ strength })} />
            </>
          )}
          {springs && (
            <Amount label={t("Bounce")} value={settings.elasticity} shown={percent(settings.elasticity)} min={0} max={1} step={0.05} onChange={(elasticity) => set({ elasticity })} />
          )}

          <Choice label={t("Movement")} value={settings.motion} options={MOTIONS} onChange={(motion) => set({ motion })} />

          <div className="flex items-center justify-between">
            <Label htmlFor="burst-click" className="text-xs cursor-pointer" title={t("A click then scatters the pieces instead of selecting a part")}>{t("Explode on click")}</Label>
            <Switch id="burst-click" checked={settings.burstOnClick} onCheckedChange={(burstOnClick) => set({ burstOnClick })} />
          </div>
          <div className="flex items-center justify-between">
            <Label htmlFor="assemble" className="text-xs cursor-pointer">{t("Fly in when it appears")}</Label>
            <Switch id="assemble" checked={settings.assemble} onCheckedChange={(assemble) => set({ assemble })} />
          </div>
          <Button variant="outline" size="sm" className="w-full gap-1.5 text-xs" onClick={onBurst}>
            <Sparkles className="h-3.5 w-3.5" />
            {t("Explode now")}</Button>
        </>
      )}
    </>
  );
}
