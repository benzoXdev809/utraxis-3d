/**
 * =============================================================================
 * Background Settings
 * =============================================================================
 *
 * The "Background" section of the settings panel: nothing, a color, a
 * gradient, a pattern or your own picture.
 */

"use client";

import { useRef, useState } from "react";
import { Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Amount, Choice } from "@/components/setting-rows";
import {
  BACKDROP_PATTERNS, GRADIENTS, backdropStyle,
  type BackdropKind, type BackdropPattern, type BackdropSettings,
} from "@/lib/backdrop";
import { defaultProject, readImage, type Project } from "@/lib/project";
import { useT } from "@/lib/i18n";

const COLORS = [
  { hex: defaultProject.bgColor, name: "Violet" },
  { hex: "#000000", name: "Black" },
  { hex: "#ef4444", name: "Red" },
  { hex: "#f97316", name: "Orange" },
  { hex: "#eab308", name: "Yellow" },
  { hex: "#22c55e", name: "Green" },
  { hex: "#06b6d4", name: "Cyan" },
  { hex: "#3b82f6", name: "Blue" },
  { hex: "#8b5cf6", name: "Purple" },
  { hex: "#ec4899", name: "Pink" },
  { hex: "#ffffff", name: "White" },
];

const KINDS: { value: BackdropKind; label: string }[] = [
  { value: "color", label: "Color" },
  { value: "gradient", label: "Gradient" },
  { value: "pattern", label: "Pattern" },
  { value: "image", label: "Image" },
];

const PATTERNS = BACKDROP_PATTERNS.map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) }));

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (color: string) => void }) {
  return (
    <div className="relative flex items-center gap-2 h-8 rounded-md border border-input bg-background/30 px-2 cursor-pointer overflow-hidden">
      <input type="color" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10" />
      <div className="h-4 w-4 rounded-sm border border-white/10 shrink-0" style={{ backgroundColor: value }} />
      <span className="text-xs font-mono text-muted-foreground">{value}</span>
      <span className="ml-auto text-[11px] text-muted-foreground">{label}</span>
    </div>
  );
}

export function BackgroundSettings({ project, onChange }: {
  project: Project;
  onChange: (patch: Partial<Project>) => void;
}) {
  const t = useT();
  const { bgColor, transparentBg, backdrop } = project;
  const set = (patch: Partial<BackdropSettings>) => onChange({ backdrop: { ...backdrop, ...patch } });
  const fileRef = useRef<HTMLInputElement>(null);
  const [failed, setFailed] = useState(false);
  const percent = (value: number) => `${Math.round(value * 100)}%`;

  const pickImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setFailed(false);
    readImage(file, 1920).then((image) => {
      if (!image.startsWith("data:image/")) { setFailed(true); return; }
      set({ image, kind: "image" });
    }, () => setFailed(true));
  };

  return (
    <>
      <div className="flex items-center justify-between">
        <Label htmlFor="transparent-background" className="text-xs cursor-pointer">{t("Transparent")}</Label>
        <Switch id="transparent-background" checked={transparentBg} onCheckedChange={(v) => onChange({ transparentBg: v })} />
      </div>
      {transparentBg ? (
        <p className="text-[11px] text-muted-foreground">{t("Images are saved as PNG and videos as WebM or GIF, without a background.")}</p>
      ) : (
        <>
          <Choice label={t("Style")} value={backdrop.kind} options={KINDS} onChange={(kind) => set({ kind })} />

          {(backdrop.kind !== "image" || !backdrop.image) && (
            <>
              <ColorField label={t("Color")} value={bgColor} onChange={(color) => onChange({ bgColor: color })} />
              <div className="flex justify-between">
                {COLORS.map((preset) => (
                  <button
                    key={`bg-${preset.hex}`}
                    aria-label={t(preset.name)}
                    title={t(preset.name)}
                    className={`h-5 w-5 rounded-full border border-white/10 transition-transform hover:scale-110 ${bgColor.toLowerCase() === preset.hex.toLowerCase() ? "ring-2 ring-primary ring-offset-1 ring-offset-background" : ""}`}
                    style={{ backgroundColor: preset.hex }}
                    onClick={() => onChange({ bgColor: preset.hex })}
                  />
                ))}
              </div>
            </>
          )}

          {(backdrop.kind === "gradient" || backdrop.kind === "pattern") && (
            <ColorField label={t("Second color")} value={backdrop.color2} onChange={(color2) => set({ color2 })} />
          )}

          {backdrop.kind === "gradient" && (
            <>
              <div className="grid grid-cols-6 gap-1" role="group" aria-label={t("Gradients")}>
                {GRADIENTS.map(({ name, settings: { bgColor: first, ...rest } }) => (
                  <button
                    key={name}
                    aria-label={t(name)}
                    title={t(name)}
                    className="h-7 rounded-md border border-white/10 transition-transform hover:scale-110"
                    style={backdropStyle(first, { ...backdrop, ...rest, kind: "gradient" }, "")}
                    onClick={() => onChange({ bgColor: first, backdrop: { ...backdrop, ...rest, kind: "gradient" } })}
                  />
                ))}
              </div>
              <div className="flex items-center justify-between">
                <Label htmlFor="radial" className="text-xs cursor-pointer">{t("From the center")}</Label>
                <Switch id="radial" checked={backdrop.radial} onCheckedChange={(radial) => set({ radial })} />
              </div>
              {!backdrop.radial && (
                <Amount label={t("Direction")} value={backdrop.angle} shown={`${backdrop.angle}°`} min={0} max={360} step={5} onChange={(angle) => set({ angle })} />
              )}
            </>
          )}

          {backdrop.kind === "pattern" && (
            <>
              <Choice label={t("Pattern")} value={backdrop.pattern} options={PATTERNS} onChange={(pattern: BackdropPattern) => set({ pattern })} />
              <Amount label={t("Tile size")} value={backdrop.size} shown={percent(backdrop.size)} min={0.02} max={0.3} step={0.01} onChange={(size) => set({ size })} />
            </>
          )}

          {backdrop.kind === "image" && (
            <>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" className="flex-1 text-xs gap-1.5" onClick={() => fileRef.current?.click()}>
                  <Upload className="h-3.5 w-3.5" />
                  {backdrop.image ? t("Replace") : t("Choose a picture")}
                </Button>
                {backdrop.image && (
                  <Button variant="outline" size="sm" className="text-xs" onClick={() => set({ image: "" })}>{t("Remove")}</Button>
                )}
              </div>
              {backdrop.image && (
                <>
                  <Amount label={t("Blur")} value={backdrop.blur} shown={percent(backdrop.blur / 0.05)} min={0} max={0.05} step={0.0025} onChange={(blur) => set({ blur })} />
                  <Amount label={t("Darken")} value={backdrop.dim} shown={percent(backdrop.dim)} min={0} max={0.9} step={0.05} onChange={(dim) => set({ dim })} />
                </>
              )}
              {failed && <p className="text-[11px] text-destructive">{t("This picture could not be read.")}</p>}
            </>
          )}
          <input ref={fileRef} type="file" accept="image/*" aria-label={t("Background picture")} className="hidden" onChange={pickImage} />
        </>
      )}
    </>
  );
}
