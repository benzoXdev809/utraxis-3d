/**
 * =============================================================================
 * Paint Bar
 * =============================================================================
 *
 * The floating tools shown while painting on the shape: brush, fill with colors
 * or patterns, dividers that the fill cannot cross, eraser, color picker and
 * sculpting. The brush draws freely or draws shapes.
 */

"use client";

import { motion } from "framer-motion";
import {
  Brush, Check, Circle, Eraser, Eye, EyeOff, FlipHorizontal2, Hammer, Heart, Minus, PaintBucket, Pencil, Pin, Pipette, Scissors,
  Square, Star, Trash2, Undo2, type LucideIcon,
} from "lucide-react";
import type { FillPattern, PaintTool, PatternKind, SculptMode, StrokeShape } from "utraxis3d/types";
import { PATTERN_SIZE } from "utraxis3d/patterns";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import type { Lines } from "@/lib/view-settings";
import { useT } from "@/lib/i18n";

export const PAINT_TOOLS: { tool: PaintTool["tool"]; label: string; key: string; icon: LucideIcon; hint: string }[] = [
  { tool: "brush", label: "Brush", key: "B", icon: Brush, hint: "Drag on the shape to paint." },
  { tool: "fill", label: "Fill", key: "G", icon: PaintBucket, hint: "Click an area to fill it. It stops at dividers and at other colors." },
  { tool: "cut", label: "Divider", key: "D", icon: Scissors, hint: "Draw a line or a loop. It is invisible, and Fill stops at it." },
  { tool: "erase", label: "Eraser", key: "E", icon: Eraser, hint: "Drag to get the original colors back." },
  { tool: "pick", label: "Picker", key: "I", icon: Pipette, hint: "Click the shape to take its color." },
  { tool: "sculpt", label: "Sculpt", key: "S", icon: Hammer, hint: "Drag on the shape to work it like clay." },
];

const COLORS = ["#ffd60a", "#ef233c", "#ff7a00", "#22c55e", "#06b6d4", "#3b82f6", "#a855f7", "#ec4899", "#ffffff", "#111111"];

export const BRUSH_SIZE = { min: 0.005, max: 0.2 };

const SHAPES: { value: StrokeShape; label: string; icon: LucideIcon }[] = [
  { value: "free", label: "Freehand", icon: Pencil },
  { value: "line", label: "Straight line", icon: Minus },
  { value: "rect", label: "Rectangle", icon: Square },
  { value: "ellipse", label: "Circle", icon: Circle },
  { value: "star", label: "Star", icon: Star },
  { value: "heart", label: "Heart", icon: Heart },
];

const SCULPT: { value: SculptMode; label: string; hint: string }[] = [
  { value: "push", label: "Push in", hint: "Dent the surface." },
  { value: "pull", label: "Pull out", hint: "Raise the surface." },
  { value: "inflate", label: "Inflate", hint: "Swell it in every direction." },
  { value: "smooth", label: "Smooth", hint: "Soften bumps and edges." },
  { value: "flatten", label: "Flatten", hint: "Level it to one plane." },
  { value: "pinch", label: "Pinch", hint: "Gather it into a crease." },
  { value: "grab", label: "Grab", hint: "Take hold of the surface and drag it where you want." },
];

const PATTERN_NAMES: Record<PatternKind, string> = {
  stripes: "Stripes",
  dots: "Dots",
  checker: "Checkerboard",
  waves: "Waves",
  gradient: "Gradient",
  speckle: "Speckles",
};

const DEFAULT_PATTERN: Omit<FillPattern, "kind"> = { color: "#111111", size: 0.12, angle: 45 };

const LINES: Record<Lines, { icon: LucideIcon; label: string }> = {
  painting: { icon: Eye, label: "Divider lines shown while painting" },
  always: { icon: Pin, label: "Divider lines always shown" },
  hidden: { icon: EyeOff, label: "Divider lines hidden" },
};

export function PaintBar({ tool, onChange, onClear, onUndo, onDone, canClear, canUndo, lines, onCycleLines }: {
  tool: PaintTool;
  onChange: (tool: PaintTool) => void;
  onClear: () => void;
  onUndo: () => void;
  onDone: () => void;
  canClear: boolean;
  canUndo: boolean;
  lines: Lines;
  onCycleLines: () => void;
}) {
  const t = useT();
  const current = PAINT_TOOLS.find((entry) => entry.tool === tool.tool)!;
  const set = (patch: Partial<PaintTool>) => onChange({ ...tool, ...patch });
  const sized = tool.tool === "brush" || tool.tool === "erase" || tool.tool === "sculpt";
  const tipped = tool.tool === "brush" || tool.tool === "erase";
  const shaped = tipped || tool.tool === "cut";
  const colored = tool.tool === "brush" || tool.tool === "fill";
  const mode = tool.mode ?? "push";
  const stroke = tool.stroke ?? "free";
  const pattern = tool.pattern ?? null;
  const setPattern = (patch: Partial<FillPattern>) => set({ pattern: { ...DEFAULT_PATTERN, kind: "stripes", ...pattern, ...patch } });
  const { icon: LinesIcon, label: linesLabel } = LINES[lines];

  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      role="toolbar"
      aria-label={t("Paint")}
      className="fixed bottom-6 left-1/2 z-[55] flex w-max max-w-[calc(100vw-1.5rem)] -translate-x-1/2 flex-col items-center gap-2 rounded-2xl border border-white/[0.06] bg-card/85 px-3 py-2.5 shadow-[0_8px_32px_oklch(0_0_0/0.4)] backdrop-blur-xl"
    >
      <div className="flex flex-wrap items-center justify-center gap-1">
        {PAINT_TOOLS.map(({ tool: value, label, key, icon: Icon }) => (
          <Button
            key={value}
            variant={tool.tool === value ? "default" : "ghost"}
            size="sm"
            className="h-8 gap-1.5 px-2.5 text-xs"
            aria-pressed={tool.tool === value}
            aria-label={t(label)}
            title={`${t(label)} (${key})`}
            onClick={() => set({ tool: value })}
          >
            <Icon className="h-4 w-4" />
            <span className="max-sm:hidden">{t(label)}</span>
          </Button>
        ))}
        <span className="mx-1 h-5 w-px bg-white/10" />
        <Button
          variant={tool.mirror ? "default" : "ghost"}
          size="icon"
          className="h-8 w-8"
          aria-label={t("Mirror painting")}
          aria-pressed={!!tool.mirror}
          title={t("Paint both sides at once (M)")}
          onClick={() => set({ mirror: !tool.mirror })}
        >
          <FlipHorizontal2 className="h-4 w-4" />
        </Button>
        <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={t(linesLabel)} title={`${t(linesLabel)} (H)`} onClick={onCycleLines}>
          <LinesIcon className="h-4 w-4" />
        </Button>
        <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={t("Undo paint step")} title={t("Undo (Ctrl+Z)")} disabled={!canUndo} onClick={onUndo}>
          <Undo2 className="h-4 w-4" />
        </Button>
        <Button variant="ghost" size="icon" className="h-8 w-8" aria-label={t("Clear paint")} title={t("Remove all paint, dividers and sculpting")} disabled={!canClear} onClick={onClear}>
          <Trash2 className="h-4 w-4" />
        </Button>
        <Button variant="outline" size="sm" className="h-8 gap-1.5 px-2.5 text-xs" onClick={onDone}>
          <Check className="h-4 w-4" />
          {t("Done")}</Button>
      </div>

      {tool.tool === "sculpt" && (
        <div className="flex flex-wrap items-center justify-center gap-1" role="group" aria-label={t("What sculpting does")}>
          {SCULPT.map(({ value, label, hint }) => (
            <Button
              key={value}
              variant={mode === value ? "default" : "outline"}
              size="sm"
              className="h-7 px-2 text-[11px]"
              aria-pressed={mode === value}
              title={t(hint)}
              onClick={() => set({ mode: value })}
            >
              {t(label)}
            </Button>
          ))}
        </div>
      )}

      {tool.tool !== "pick" && (
        <div className="flex flex-wrap items-center justify-center gap-3">
          {colored && (
            <div className="flex flex-wrap items-center justify-center gap-1" role="group" aria-label={t("Paint color")}>
              <span className="relative h-7 w-7 overflow-hidden rounded-md border border-white/30" style={{ backgroundColor: tool.color }} title={t("Any color")}>
                <input
                  type="color"
                  aria-label={t("Paint color")}
                  value={tool.color}
                  onChange={(e) => set({ color: e.target.value })}
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                />
              </span>
              {COLORS.map((color) => (
                <button
                  key={color}
                  aria-label={t("Paint with {color}", { color })}
                  aria-pressed={tool.color === color}
                  className={`h-5 w-5 rounded-full border border-white/20 transition-transform hover:scale-110 ${tool.color === color ? "ring-2 ring-white/80" : ""}`}
                  style={{ backgroundColor: color }}
                  onClick={() => set({ color })}
                />
              ))}
            </div>
          )}
          {sized && <Gauge label={t("Size")} name={t("Brush size")} value={tool.size} min={BRUSH_SIZE.min} max={BRUSH_SIZE.max} step={0.005} onChange={(size) => set({ size })} />}
          {tool.tool === "sculpt" && mode !== "grab" && <Gauge label={t("Strength")} value={tool.strength ?? 0.5} min={0.05} max={1} step={0.05} onChange={(strength) => set({ strength })} />}
          {shaped && (
            <div className="flex items-center gap-0.5" role="group" aria-label={t("What a drag draws")}>
              {SHAPES.map(({ value, label, icon: Icon }) => (
                <Button
                  key={value}
                  variant={stroke === value ? "secondary" : "ghost"}
                  size="icon"
                  className="h-7 w-7"
                  aria-label={t(label)}
                  aria-pressed={stroke === value}
                  title={value === "free" ? t(label) : t("{name} (Shift keeps proportions)", { name: t(label) })}
                  onClick={() => set({ stroke: value })}
                >
                  <Icon className="h-3.5 w-3.5" />
                </Button>
              ))}
            </div>
          )}
          {tipped && (
            <div className="flex items-center gap-0.5" role="group" aria-label={t("Tip of the brush")}>
              {(["round", "square"] as const).map((tip) => (
                <Button
                  key={tip}
                  variant={(tool.tip ?? "round") === tip ? "secondary" : "ghost"}
                  size="sm"
                  className="h-7 px-2 text-[11px]"
                  aria-pressed={(tool.tip ?? "round") === tip}
                  onClick={() => set({ tip })}
                >
                  {tip === "round" ? t("Round tip") : t("Square tip")}
                </Button>
              ))}
            </div>
          )}
          {tool.tool === "fill" && (
            <>
              <Gauge label={t("Tolerance")} title={t("How different a color may be and still be filled")} value={tool.tolerance} min={0} max={1} step={0.02} onChange={(tolerance) => set({ tolerance })} />
              <div className="flex items-center gap-2" title={t("Stop at hard edges, so the sides keep their color")}>
                <Label htmlFor="stay-on-face" className="cursor-pointer text-[11px] text-muted-foreground">{t("Stay on face")}</Label>
                <Switch id="stay-on-face" checked={tool.face} onCheckedChange={(face) => set({ face })} />
              </div>
            </>
          )}
        </div>
      )}

      {tool.tool === "fill" && (
        <div className="flex flex-wrap items-center justify-center gap-3">
          <label className="flex items-center gap-2 text-[11px] text-muted-foreground">
            {t("Pattern")}
            <select
              value={pattern?.kind ?? ""}
              onChange={(e) => (e.target.value ? setPattern({ kind: e.target.value as PatternKind }) : set({ pattern: null }))}
              className="h-7 rounded-md border border-input bg-card px-2 text-[11px] text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
            >
              <option value="">{t("Plain color")}</option>
              {(Object.keys(PATTERN_NAMES) as PatternKind[]).map((kind) => (
                <option key={kind} value={kind}>{t(PATTERN_NAMES[kind])}</option>
              ))}
            </select>
          </label>
          {pattern && (
            <>
              <span className="relative h-7 w-7 overflow-hidden rounded-md border border-white/30" style={{ backgroundColor: pattern.color }} title={t("Second color")}>
                <input
                  type="color"
                  aria-label={t("Second color of the pattern")}
                  value={pattern.color}
                  onChange={(e) => setPattern({ color: e.target.value })}
                  className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                />
              </span>
              <Gauge label={t("Scale")} name={t("Pattern size")} value={pattern.size} min={PATTERN_SIZE.min} max={PATTERN_SIZE.max} step={0.01} onChange={(size) => setPattern({ size })} />
              <Gauge label={t("Angle")} name={t("Pattern angle")} value={pattern.angle} min={0} max={180} step={5} shown={`${pattern.angle}°`} onChange={(angle) => setPattern({ angle })} />
            </>
          )}
        </div>
      )}

      <p className="text-center text-[11px] text-muted-foreground" aria-live="polite">
        {t(current.hint)} {t("Drag beside the shape, or with the right button, to turn it.")}
      </p>
    </motion.div>
  );
}

/** A short slider with its name and value, for the toolbar */
function Gauge({ label, name = label, title, value, min, max, step, shown = `${Math.round(value * 100)}%`, onChange }: {
  label: string;
  name?: string;
  title?: string;
  value: number;
  min: number;
  max: number;
  step: number;
  shown?: string;
  onChange: (value: number) => void;
}) {
  return (
    <div className="flex w-44 items-center gap-2" title={title}>
      <Label className="text-[11px] text-muted-foreground">{label}</Label>
      <Slider aria-label={name} value={[value]} onValueChange={([next]) => onChange(next)} min={min} max={max} step={step} />
      <span className="w-8 text-right font-mono text-[10px] text-muted-foreground">{shown}</span>
    </div>
  );
}
