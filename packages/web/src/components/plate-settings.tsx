/**
 * =============================================================================
 * Plate Settings
 * =============================================================================
 *
 * The "Plate" section of the settings panel: a base behind the artwork, which
 * stands on it, is engraved into it or is cut through it, ready to be printed.
 */

"use client";

import type { PlateSettings as Plate } from "utraxis3d/types";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Amount, Choice, Swatch } from "@/components/setting-rows";
import type { Project } from "@/lib/project";
import { useT } from "@/lib/i18n";

const STYLES: { value: NonNullable<Plate["style"]>; label: string }[] = [
  { value: "none", label: "No plate" },
  { value: "raised", label: "Raised" },
  { value: "engraved", label: "Engraved" },
  { value: "cut", label: "Cut through" },
];

const SHAPES: { value: NonNullable<Plate["shape"]>; label: string }[] = [
  { value: "rounded", label: "Rounded" },
  { value: "circle", label: "Circle" },
  { value: "hexagon", label: "Hexagon" },
  { value: "heart", label: "Heart" },
  { value: "shield", label: "Shield" },
];

export function PlateSettings({ project, onChange }: {
  project: Project;
  onChange: (patch: Partial<Project>) => void;
}) {
  const t = useT();
  const { plate } = project;
  const set = (patch: Partial<Project["plate"]>) => onChange({ plate: { ...plate, ...patch } });
  const percent = (value: number) => `${Math.round(value * 100)}%`;
  const fileKind = project.inputTab === "file" ? project.fileKind : "svg";
  const isPhoto = fileKind === "image" && (project.imageMode === "photo" || project.imageMode === "relief");

  if (fileKind === "model" || isPhoto || project.inputTab === "build") {
    return (
      <p className="text-[11px] text-muted-foreground">
        {t("A plate goes behind text, drawings and SVG files, and behind pictures turned into shapes or colors.")}</p>
    );
  }

  return (
    <>
      <Choice label={t("Style")} value={plate.style} options={STYLES} onChange={(style) => set({ style })} />
      {plate.style !== "none" && (
        <>
          <Choice label={t("Form")} value={plate.shape} options={SHAPES} onChange={(shape) => set({ shape })} />
          <Amount label={t("Margin")} value={plate.margin} shown={percent(plate.margin)} min={0} max={1} step={0.02} onChange={(margin) => set({ margin })} />
          <Amount label={t("Plate thickness")} value={plate.thickness} shown={percent(plate.thickness)} min={0.01} max={0.3} step={0.01} onChange={(thickness) => set({ thickness })} />
          <Swatch label={t("Plate color")} value={plate.color} onChange={(color) => set({ color })} />
          <div className="flex items-center justify-between">
            <Label htmlFor="keyring" className="cursor-pointer text-xs">{t("Key ring")}</Label>
            <Switch id="keyring" checked={plate.keyring} onCheckedChange={(keyring) => set({ keyring })} />
          </div>
          {plate.style === "cut" && (
            <p className="text-[11px] text-muted-foreground">
              {t("Thin bridges hold the middle of letters like O or A, so that nothing falls out.")}</p>
          )}
        </>
      )}
    </>
  );
}
