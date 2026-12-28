/**
 * =============================================================================
 * Parts Panel
 * =============================================================================
 *
 * Styles single letters, shapes or model pieces: a palette that recolors
 * everything of one color, the list of parts, and a floating bar for the part
 * selected in the 3D view.
 */

"use client";

import { useState } from "react";
import { Eye, EyeOff, Move, RotateCcw, X } from "lucide-react";
import { motion } from "framer-motion";
import type { PartInfo, PartStyle, PartStyles } from "utraxis3d/types";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { PART_MOVE, PART_RANGE, restyle, type Project } from "@/lib/project";
import { translateName, useT, type Translate } from "@/lib/i18n";

/** Enough for any logo; longer lists would slow the panel down */
const MAX_ROWS = 80;
const MAX_SWATCHES = 24;

const RAINBOW = ["#ef233c", "#ff8800", "#ffd60a", "#22c55e", "#06b6d4", "#3b82f6", "#a855f7"];
const QUICK_STYLES = [
  { label: "Duo", colors: ["#ef233c", "#ffd60a"] },
  { label: "Rainbow", colors: RAINBOW },
  { label: "Neon", colors: ["#ff2d95", "#00e5ff", "#b6ff00"] },
];

export interface PartsProps {
  project: Project;
  parts: PartInfo[];
  /** Styles of the shape on screen */
  styles: PartStyles;
  selected: number | null;
  onSelect: (id: number | null) => void;
  onStylesChange: (styles: PartStyles) => void;
}

/** What a part looks like now. Null when its picture or its material decides. */
function currentColor(part: PartInfo, styles: PartStyles, project: Project): string | null {
  const own = styles[part.id]?.color;
  if (own) return own;
  if (!project.svgColors) return project.color;
  if (part.color === null) return project.inputTab === "file" && project.fileKind !== "svg" ? null : project.color;
  return part.color;
}

/** Color pickers only take six digits. */
function toHex(color: string | null): string {
  if (color && /^#[0-9a-f]{6}$/i.test(color)) return color.toLowerCase();
  if (color && /^#[0-9a-f]{3}$/i.test(color)) return `#${[...color.slice(1)].map((c) => c + c).join("")}`.toLowerCase();
  if (!color || typeof document === "undefined") return "#ffffff";
  const context = document.createElement("canvas").getContext("2d");
  if (!context) return "#ffffff";
  context.fillStyle = color;
  return /^#/.test(context.fillStyle) ? context.fillStyle : "#ffffff";
}

export const partName = (part: PartInfo, project: Project, t: Translate = (text) => text) =>
  translateName(part.label || `${project.inputTab === "file" && project.fileKind === "model" ? "Piece" : "Shape"} ${part.id + 1}`, t);

function ColorSwatch({ color, label, onChange, className = "h-6 w-6" }: {
  color: string | null;
  label: string;
  onChange: (color: string) => void;
  className?: string;
}) {
  return (
    <span
      title={label}
      className={`relative shrink-0 overflow-hidden rounded-md border border-white/20 ${className}`}
      style={color
        ? { backgroundColor: color }
        : { backgroundImage: "conic-gradient(#ef4444, #eab308, #22c55e, #06b6d4, #8b5cf6, #ef4444)" }}
    >
      <input
        type="color"
        aria-label={label}
        value={toHex(color)}
        onChange={(e) => onChange(e.target.value)}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
      />
    </span>
  );
}

/** Palette and list, for the settings panel. */
export function PartsSettings({ project, parts, styles, selected, onSelect, onStylesChange }: PartsProps) {
  const t = useT();
  const isPicture = project.inputTab === "file" && project.fileKind === "image" && project.imageMode === "photo";
  if (parts.length === 0) return <p className="text-[11px] text-muted-foreground">{t("Nothing to color yet.")}</p>;

  const palette = new Map<string, number[]>();
  for (const part of parts) {
    const color = toHex(currentColor(part, styles, project));
    if (currentColor(part, styles, project) === null) continue;
    palette.set(color, [...(palette.get(color) ?? []), part.id]);
  }
  const change = (ids: number[], style: PartStyle) => onStylesChange(restyle(styles, ids, style));

  return (
    <>
      {palette.size > 0 && (
        <div className="space-y-1.5">
          <Label className="text-xs font-medium text-muted-foreground">{t("Palette")}</Label>
          <div className="flex flex-wrap gap-1.5">
            {[...palette].slice(0, MAX_SWATCHES).map(([color, ids]) => (
              <ColorSwatch
                key={ids.join()}
                color={color}
                label={t(ids.length === 1 ? "Change {color} everywhere ({count} part)" : "Change {color} everywhere ({count} parts)", { color, count: ids.length })}
                onChange={(next) => change(ids, { color: next })}
              />
            ))}
          </div>
        </div>
      )}

      {parts.length > 1 && (
        <div className="grid grid-cols-4 gap-1">
          {QUICK_STYLES.map(({ label, colors }) => (
            <Button
              key={label}
              variant="outline"
              size="sm"
              className="h-7 px-1 text-[11px]"
              onClick={() => onStylesChange(parts.reduce((all, part, i) => restyle(all, [part.id], { color: colors[i % colors.length] }), styles))}
            >
              {t(label)}
            </Button>
          ))}
          <Button
            variant="outline"
            size="sm"
            className="h-7 px-1 text-[11px]"
            disabled={Object.keys(styles).length === 0}
            onClick={() => onStylesChange({})}
          >
            {t("Reset")}</Button>
        </div>
      )}

      <div className="max-h-56 space-y-0.5 overflow-y-auto scrollbar-none">
        {parts.slice(0, MAX_ROWS).map((part) => {
          const name = partName(part, project, t);
          const hidden = !!styles[part.id]?.hidden;
          return (
            <div
              key={part.id}
              className={`flex items-center gap-2 rounded-md px-1.5 py-1 ${selected === part.id ? "bg-accent" : "hover:bg-white/[0.04]"}`}
            >
              <ColorSwatch
                color={currentColor(part, styles, project)}
                label={t("Color of {name}", { name })}
                onChange={(color) => change([part.id], { color })}
                className="h-5 w-5"
              />
              <button
                className={`min-w-0 flex-1 truncate text-left text-xs ${hidden ? "text-muted-foreground line-through" : ""}`}
                aria-pressed={selected === part.id}
                onClick={() => onSelect(selected === part.id ? null : part.id)}
              >
                {name}
              </button>
              <button
                className="p-0.5 text-muted-foreground hover:text-foreground transition-colors"
                aria-label={t(hidden ? "Show {name}" : "Hide {name}", { name })}
                onClick={() => change([part.id], { hidden: !hidden })}
              >
                {hidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              </button>
            </div>
          );
        })}
      </div>
      <p className="text-[11px] text-muted-foreground">
        {parts.length > MAX_ROWS && t("{count} more parts.", { count: parts.length - MAX_ROWS }) + " "}
        {isPicture
          ? t("The picture is kept whole. Use the Colors mode to edit its colors one by one.")
          : t("Click a part in the 3D view to change its color, size and height.")}
      </p>
    </>
  );
}

/** The letters of a text, to pick one without aiming in the 3D view. */
export function LetterChips({ project, parts, styles, selected, onSelect }: Omit<PartsProps, "onStylesChange">) {
  const t = useT();
  if (parts.length === 0 || parts.length > MAX_ROWS) return null;
  return (
    <div className="flex max-h-24 flex-wrap gap-1 overflow-y-auto scrollbar-none" role="group" aria-label={t("Letters")}>
      {parts.map((part) => (
        <button
          key={part.id}
          aria-pressed={selected === part.id}
          onClick={() => onSelect(selected === part.id ? null : part.id)}
          className={`flex h-7 min-w-7 items-center justify-center gap-1 rounded-md border px-1.5 text-xs transition-colors ${
            selected === part.id ? "border-primary bg-accent" : "border-white/[0.08] hover:bg-white/[0.06]"
          } ${styles[part.id]?.hidden ? "opacity-40" : ""}`}
        >
          <span className="h-2 w-2 rounded-full border border-white/20" style={{ backgroundColor: currentColor(part, styles, project) ?? undefined }} />
          {translateName(part.label ?? "", t)}
        </button>
      ))}
    </div>
  );
}

const percent = (value: number) => `${Math.round(value * 100)}%`;

function BarSlider({ label, value, onChange, min = PART_RANGE.min, max = PART_RANGE.max, step = 0.05, show = percent }: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  show?: (value: number) => string;
}) {
  return (
    <div className="w-28 space-y-1.5 max-md:flex-1">
      <div className="flex justify-between text-[10px] text-muted-foreground">
        <span>{label}</span>
        <span className="font-mono">{show(value)}</span>
      </div>
      <Slider aria-label={label} value={[value]} onValueChange={([v]) => onChange(v)} min={min} max={max} step={step} />
    </div>
  );
}

/** Floating settings of the selected part. */
export function PartBar({ project, parts, styles, selected, onSelect, onStylesChange, handles }: PartsProps & { handles?: React.ReactNode }) {
  const t = useT();
  const [moving, setMoving] = useState(false);
  const part = parts.find(({ id }) => id === selected);
  if (!part) return null;
  const style = styles[part.id] ?? {};
  const change = (patch: PartStyle) => onStylesChange(restyle(styles, [part.id], patch));
  const name = partName(part, project, t);
  const isModel = project.inputTab === "file" && project.fileKind === "model";
  return (
    <motion.div
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      role="toolbar"
      aria-label={t("Settings of {name}", { name })}
      className="fixed top-20 left-1/2 z-[55] flex max-w-[calc(100vw-2.5rem)] -translate-x-1/2 flex-col gap-2 rounded-xl border border-white/[0.06] bg-card/80 px-3 py-2 shadow-[0_8px_32px_oklch(0_0_0/0.4)] backdrop-blur-xl max-md:w-full max-sm:top-28 xl:top-9"
    >
      <div className="flex items-center gap-3 max-md:flex-wrap">
      <span className="max-w-24 truncate text-xs font-medium" title={name}>{name}</span>
      <ColorSwatch color={currentColor(part, styles, project)} label={t("Color of {name}", { name })} onChange={(color) => change({ color })} className="h-7 w-7" />
      <BarSlider label={t("Size")} value={style.size ?? 1} onChange={(size) => change({ size })} />
      {!isModel && <BarSlider label={t("Height")} value={style.depth ?? 1} onChange={(depth) => change({ depth })} />}
      {handles}
      <div className="flex gap-0.5">
        <Button
          variant={moving ? "default" : "ghost"}
          size="icon"
          className="h-7 w-7"
          aria-label={t("Move and turn")}
          aria-pressed={moving}
          title={t("Exact place and angle (arrow keys, [ and ])")}
          onClick={() => setMoving((v) => !v)}
        >
          <Move className="h-3.5 w-3.5" />
        </Button>
        <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={style.hidden ? t("Show") : t("Hide")} onClick={() => change({ hidden: !style.hidden })}>
          {style.hidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          aria-label={t("Reset this part")}
          disabled={Object.keys(style).length === 0}
          onClick={() => change({ color: undefined, size: undefined, depth: undefined, hidden: undefined, x: undefined, y: undefined, turn: undefined, stretchX: undefined, stretchY: undefined })}
        >
          <RotateCcw className="h-3.5 w-3.5" />
        </Button>
        <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={t("Close")} onClick={() => onSelect(null)}>
          <X className="h-3.5 w-3.5" />
        </Button>
      </div>
      </div>
      {moving && (
        <div className="flex items-center justify-center gap-3">
          <BarSlider label={t("Left / right")} value={style.x ?? 0} onChange={(x) => change({ x })} min={-PART_MOVE} max={PART_MOVE} step={0.01} />
          <BarSlider label={t("Down / up")} value={style.y ?? 0} onChange={(y) => change({ y })} min={-PART_MOVE} max={PART_MOVE} step={0.01} />
          <BarSlider label={t("Turn")} value={style.turn ?? 0} onChange={(turn) => change({ turn })} min={-180} max={180} step={1} show={(v) => `${v}°`} />
        </div>
      )}
    </motion.div>
  );
}
