/**
 * =============================================================================
 * Shape Settings
 * =============================================================================
 *
 * The "Shape" section of the settings panel: stretch and squeeze the whole
 * shape, bend it into a circle, a cylinder or a wave, twist it, lay it along a
 * line, and repeat it.
 */

"use client";

import type { CopyLayout } from "utraxis3d/types";
import { defaultCopies, defaultShape, type ResolvedCopies, type ResolvedShape } from "utraxis3d/arrange";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Amount, Choice, Group } from "@/components/setting-rows";
import { LinePad } from "@/components/line-pad";
import { LINE_PRESETS } from "@/lib/path-presets";
import type { Project } from "@/lib/project";
import { useT } from "@/lib/i18n";

const LAYOUTS: { value: CopyLayout; label: string }[] = [
  { value: "none", label: "Single" },
  { value: "ring", label: "Ring" },
  { value: "carousel", label: "Carousel" },
  { value: "grid", label: "Grid" },
  { value: "mirror", label: "Mirror" },
];

/** The shape settings that lay a shape along one of the ready-made lines */
const along = (name: string) => {
  const { points, size } = LINE_PRESETS.find((line) => line.name === name)!;
  return { path: points, pathSize: size };
};

/** Starting points, each replacing the current bends */
const FORMS: { label: string; shape?: Partial<ResolvedShape>; copies?: Partial<ResolvedCopies> }[] = [
  { label: "Flat" },
  { label: "Circle", shape: { circle: 360 } },
  { label: "Arch", shape: { circle: 150 } },
  { label: "Smile", shape: { circle: -150 } },
  { label: "Wave", shape: { wave: 0.6, waves: 2 } },
  { label: "Twist", shape: { twist: 180, keepParts: false } },
  { label: "Cylinder", shape: { wrap: 300 } },
  { label: "Dome", shape: { bulge: 1, keepParts: false } },
  { label: "Kaleido", copies: { layout: "ring", count: 6 } },
  { label: "Heart", shape: along("Heart") },
  { label: "Spiral", shape: along("Spiral") },
  { label: "Vortex", shape: { swirl: 220, keepParts: false } },
];

export function ShapeSettings({ project, onChange }: {
  project: Project;
  onChange: (patch: Partial<Project>) => void;
}) {
  const t = useT();
  const { shape, copies } = project;
  const set = (patch: Partial<ResolvedShape>) => onChange({ shape: { ...shape, ...patch } });
  const setCopies = (patch: Partial<ResolvedCopies>) => onChange({ copies: { ...copies, ...patch } });
  const degrees = (value: number) => `${Math.round(value)}°`;
  const percent = (value: number) => `${Math.round(value * 100)}%`;

  return (
    <>
      <div className="grid grid-cols-3 gap-1" role="group" aria-label={t("Forms")}>
        {FORMS.map((form) => (
          <Button
            key={form.label}
            variant="outline"
            size="sm"
            className="h-7 px-1 text-[11px]"
            onClick={() => onChange({
              shape: { ...defaultShape, keepParts: true, ...form.shape },
              copies: { ...defaultCopies, ...form.copies },
            })}
          >
            {t(form.label)}
          </Button>
        ))}
      </div>

      <Group title={t("Stretch and lean")} open>
        <Amount label={t("Width")} value={shape.stretchX} shown={percent(shape.stretchX)} min={0.25} max={4} step={0.05} onChange={(stretchX) => set({ stretchX })} />
        <Amount label={t("Height")} value={shape.stretchY} shown={percent(shape.stretchY)} min={0.25} max={4} step={0.05} onChange={(stretchY) => set({ stretchY })} />
        <Amount label={t("Thickness")} value={shape.stretchZ} shown={percent(shape.stretchZ)} min={0.25} max={4} step={0.05} onChange={(stretchZ) => set({ stretchZ })} />
        <Amount label={t("Lean")} value={shape.lean} shown={percent(shape.lean)} min={-1} max={1} step={0.05} onChange={(lean) => set({ lean })} />
      </Group>

      <Group title={t("Bend and twist")} open>
        <Amount label={t("Circle")} value={shape.circle} shown={degrees(shape.circle)} min={-360} max={360} step={5} onChange={(circle) => set({ circle })} />
        <Amount label={t("Wrap around")} value={shape.wrap} shown={degrees(shape.wrap)} min={-360} max={360} step={5} onChange={(wrap) => set({ wrap })} />
        <Amount label={t("Wave")} value={shape.wave} shown={percent(shape.wave)} min={-1} max={1} step={0.05} onChange={(wave) => set({ wave })} />
        {shape.wave !== 0 && (
          <Amount label={t("Waves")} value={shape.waves} shown={String(shape.waves)} min={0.5} max={8} step={0.5} onChange={(waves) => set({ waves })} />
        )}
        <Amount label={t("Twist")} value={shape.twist} shown={degrees(shape.twist)} min={-360} max={360} step={5} onChange={(twist) => set({ twist })} />
        <Amount label={t("Spin top")} value={shape.spin} shown={degrees(shape.spin)} min={-360} max={360} step={5} onChange={(spin) => set({ spin })} />
        <Amount label={t("Swirl")} value={shape.swirl} shown={degrees(shape.swirl)} min={-360} max={360} step={5} onChange={(swirl) => set({ swirl })} />
        <Amount label={t("Taper")} value={shape.taper} shown={percent(shape.taper)} min={-0.9} max={0.9} step={0.05} onChange={(taper) => set({ taper })} />
        <Amount label={t("Waist")} value={shape.pinch} shown={percent(shape.pinch)} min={-0.9} max={0.9} step={0.05} onChange={(pinch) => set({ pinch })} />
        <Amount label={t("Dome")} value={shape.bulge} shown={percent(shape.bulge)} min={-1.5} max={1.5} step={0.05} onChange={(bulge) => set({ bulge })} />
      </Group>

      <Group title={t("Follow a line")} open={shape.path.length > 0}>
        <LinePad line={shape.path} onChange={(path, pathSize = shape.pathSize) => set({ path, pathSize })} />
        {shape.path.length > 0 && (
          <Amount label={t("Line length")} value={shape.pathSize} shown={percent(shape.pathSize)} min={0.25} max={4} step={0.05} onChange={(pathSize) => set({ pathSize })} />
        )}
        <p className="text-[11px] text-muted-foreground">
          {t("The shape is read along the line, from the green dot.")}</p>
      </Group>

      <div className="flex items-center justify-between">
        <Label htmlFor="keep-parts" className="text-xs cursor-pointer" title={t("Letters and pieces keep their form and only take their place")}>
          {t("Keep letters straight")}</Label>
        <Switch id="keep-parts" checked={shape.keepParts} onCheckedChange={(keepParts) => set({ keepParts })} />
      </div>

      <Choice label={t("Copies")} value={copies.layout} options={LAYOUTS} onChange={(layout) => setCopies({ layout })} />
      {copies.layout !== "none" && copies.layout !== "mirror" && (
        <Amount label={t("How many")} value={copies.count} shown={String(copies.count)} min={2} max={24} step={1} onChange={(count) => setCopies({ count })} />
      )}
      {copies.layout !== "none" && (
        <Amount label={t("Spacing")} value={copies.spacing} shown={percent(copies.spacing)} min={0} max={1.5} step={0.05} onChange={(spacing) => setCopies({ spacing })} />
      )}
    </>
  );
}
