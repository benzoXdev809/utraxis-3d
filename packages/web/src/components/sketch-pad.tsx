/**
 * =============================================================================
 * Sketch Pad
 * =============================================================================
 *
 * The free drawing pad of the draw tool: pen, shapes, fill, mirror and radial
 * symmetry, and an eraser. It can be opened large beside the 3D view.
 */

"use client";

import { memo, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Circle, Download, Eraser, FlipHorizontal2, Hexagon, Lasso, Maximize2, Minimize2,
  Minus, PaintBucket, Pencil, Square, Star, Trash2, WandSparkles, type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Amount } from "@/components/setting-rows";
import type { Project } from "@/lib/project";
import { saveFile } from "@/lib/save-file";
import { recognizeShape } from "@/lib/shape-recognition";
import { EdgeChoice } from "@/components/edge-choice";
import {
  MAX_RADIAL, PAD, WIDTH_RANGE, compact, itemAt, removeItem, shapesOf, sketchToSvg,
  type SketchEdge, type SketchItem, type SketchTool,
} from "@/lib/sketch";
import { useT } from "@/lib/i18n";

const TOOLS: { tool: SketchTool | "eraser"; icon: LucideIcon; label: string }[] = [
  { tool: "pen", icon: Pencil, label: "Pen" },
  { tool: "line", icon: Minus, label: "Line" },
  { tool: "rect", icon: Square, label: "Rectangle" },
  { tool: "ellipse", icon: Circle, label: "Ellipse" },
  { tool: "polygon", icon: Hexagon, label: "Hexagon" },
  { tool: "star", icon: Star, label: "Star" },
  { tool: "lasso", icon: Lasso, label: "Free shape" },
  { tool: "eraser", icon: Eraser, label: "Eraser" },
];

const COLORS = ["#ffffff", "#000000", "#ef233c", "#f97316", "#ffd60a", "#22c55e", "#06b6d4", "#3b82f6", "#8b5cf6", "#ec4899"];
/** A shape smaller than this is a click, not a drawing */
const SMALLEST = 12;

/** One item of the drawing, seen as its SVG will be. */
const Item = memo(function Item({ item }: { item: SketchItem }) {
  return (
    <>
      {shapesOf(item).map(({ path, dot, fill }, i) => {
        const square = item.tip === "square";
        if (dot) {
          return square
            ? <rect key={i} x={dot[0] - item.width / 2} y={dot[1] - item.width / 2} width={item.width} height={item.width} fill={item.color} />
            : <circle key={i} cx={dot[0]} cy={dot[1]} r={item.width / 2} fill={item.color} />;
        }
        return (
          <path
            key={i}
            d={path}
            fill={fill ? item.color : "none"}
            stroke={fill ? "none" : item.color}
            strokeWidth={item.width}
            strokeLinecap={square ? "square" : "round"}
            strokeLinejoin={square ? "miter" : "round"}
          />
        );
      })}
    </>
  );
});

interface SketchPadProps {
  project: Project;
  onChange: (patch: Partial<Project>) => void;
  /** Whether the draw tool is the one being used */
  active: boolean;
  large: boolean;
  onLargeChange: (large: boolean) => void;
}

export function SketchPad({ project, onChange, active, large, onLargeChange }: SketchPadProps) {
  const t = useT();
  const [tool, setTool] = useState<SketchTool | "eraser">("pen");
  const [color, setColor] = useState("#ffd60a");
  const [width, setWidth] = useState(48);
  const [fill, setFill] = useState(false);
  const [mirror, setMirror] = useState(false);
  const [radial, setRadial] = useState(1);
  const [square, setSquare] = useState(false);
  const [edge, setEdge] = useState<SketchEdge>("soft");
  /** A hand drawn shape becomes the clean one */
  const [tidy, setTidy] = useState(true);
  const [recognized, setRecognized] = useState<string | null>(null);
  const [draft, setDraft] = useState<SketchItem | null>(null);
  const drawing = useRef<{ pointer: number; item: SketchItem | null } | null>(null);
  const latest = useRef(project);
  latest.current = project;

  useEffect(() => {
    if (!large) return;
    const close = (e: KeyboardEvent) => { if (e.key === "Escape") onLargeChange(false); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [large, onLargeChange]);

  const at = (e: { clientX: number; clientY: number }, pad: Element): [number, number] => {
    const rect = pad.getBoundingClientRect();
    const round = (value: number) => Math.round(value * 10) / 10;
    return [round(((e.clientX - rect.left) / rect.width) * PAD), round(((e.clientY - rect.top) / rect.height) * PAD)];
  };

  const erase = (point: [number, number]) => {
    const { sketch, partStyles, paint } = latest.current;
    const index = itemAt(sketch, point);
    if (index < 0) return;
    const rest = removeItem(sketch, index, partStyles.draw, paint.draw);
    const patch = { sketch: rest.items, partStyles: { ...partStyles, draw: rest.styles }, paint: { ...paint, draw: rest.paint } };
    // The next move may come before the new project does
    latest.current = { ...latest.current, ...patch };
    onChange(patch);
  };

  const start = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0 || drawing.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const point = at(e, e.currentTarget);
    setRecognized(null);
    if (tool === "eraser") {
      drawing.current = { pointer: e.pointerId, item: null };
      erase(point);
      return;
    }
    const shaped = tool !== "pen" && tool !== "lasso";
    const item: SketchItem = {
      tool, color, width, fill, mirror, radial, ...(square ? { tip: "square" as const } : {}),
      ...(edge !== "soft" ? { edge } : {}),
      points: shaped ? [...point, ...point] : [...point],
    };
    drawing.current = { pointer: e.pointerId, item };
    setDraft(item);
  };

  const move = (e: React.PointerEvent<SVGSVGElement>) => {
    const current = drawing.current;
    if (!current || e.pointerId !== current.pointer) return;
    const pad = e.currentTarget;
    let point = at(e, pad);
    const { item } = current;
    if (!item) { erase(point); return; }
    if (item.tool === "pen" || item.tool === "lasso") {
      // Fast moves report several places at once
      const moves = e.nativeEvent.getCoalescedEvents?.() ?? [];
      const points = item.points.slice();
      for (const entry of moves.length > 0 ? moves : [e.nativeEvent]) {
        const [x, y] = at(entry, pad);
        if (Math.hypot(x - points[points.length - 2], y - points[points.length - 1]) >= 3) points.push(x, y);
      }
      current.item = { ...item, points };
    } else {
      const [x, y] = item.points;
      if (e.shiftKey) {
        // Squares and circles; lines every 45 degrees
        const [dx, dy] = [point[0] - x, point[1] - y];
        if (item.tool === "line") {
          const step = Math.PI / 4;
          const angle = Math.round(Math.atan2(dy, dx) / step) * step;
          point = [x + Math.hypot(dx, dy) * Math.cos(angle), y + Math.hypot(dx, dy) * Math.sin(angle)];
        } else {
          const side = Math.max(Math.abs(dx), Math.abs(dy));
          point = [x + side * Math.sign(dx || 1), y + side * Math.sign(dy || 1)];
        }
      }
      current.item = { ...item, points: [x, y, ...point] };
    }
    setDraft(current.item);
  };

  const finish = (e: React.PointerEvent<SVGSVGElement>) => {
    const current = drawing.current;
    if (!current || e.pointerId !== current.pointer) return;
    drawing.current = null;
    setDraft(null);
    let { item } = current;
    if (!item) return;
    const freehand = item.tool === "pen" || item.tool === "lasso";
    // Read from every point of the hand, before they are thinned out
    const shape = tidy && freehand ? recognizeShape(item.points, item.tool === "lasso") : null;
    if (freehand) item = { ...item, points: compact(item.points) };
    else if (Math.hypot(item.points[2] - item.points[0], item.points[3] - item.points[1]) < SMALLEST) return;
    const { sketch } = latest.current;
    onChange({ sketch: [...sketch, item] });
    if (!shape) return;
    // A second step, so that undo gives the stroke back as it was drawn
    const clean: SketchItem = { ...item, tool: shape.tool, points: shape.points, fill: item.fill || item.tool === "lasso" };
    onChange({ sketch: [...sketch, clean] });
    setRecognized(shape.kind);
  };

  const clear = () => {
    const { partStyles, paint } = latest.current;
    onChange({ sketch: [], partStyles: { ...partStyles, draw: {} }, paint: { ...paint, draw: [] } });
  };

  /** Give the strokes already drawn the edges chosen now */
  const applyEdge = () => {
    onChange({
      sketch: latest.current.sketch.map(({ edge: _, ...item }) => (edge === "soft" ? item : { ...item, edge })),
    });
  };
  const differs = project.sketch.some((item) => (item.edge ?? "soft") !== edge);

  const items = useMemo(
    () => project.sketch.map((item, i) => <Item key={i} item={item} />),
    [project.sketch]
  );

  const toggle = (label: string, Icon: LucideIcon, pressed: boolean, onPress: () => void) => (
    <Button variant={pressed ? "default" : "outline"} size="sm" className="h-7 gap-1 px-2 text-[11px]" aria-pressed={pressed} onClick={onPress}>
      <Icon className="h-3.5 w-3.5" />
      {t(label)}
    </Button>
  );

  const pad = (
    <div className="space-y-2">
      <div className="grid grid-cols-8 gap-1" role="group" aria-label={t("Drawing tool")}>
        {TOOLS.map(({ tool: value, icon: Icon, label }) => (
          <Button
            key={value}
            variant={tool === value ? "default" : "outline"}
            size="sm"
            className="h-8 px-0"
            aria-label={t(label)}
            aria-pressed={tool === value}
            title={t(label)}
            onClick={() => setTool(value)}
          >
            <Icon className="h-4 w-4" />
          </Button>
        ))}
      </div>
      <svg
        viewBox={`0 0 ${PAD} ${PAD}`}
        role="img"
        aria-label={t("Drawing pad")}
        className="aspect-square w-full touch-none select-none rounded-md border border-input bg-background/60 cursor-crosshair"
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={finish}
        onPointerCancel={finish}
      >
        <g stroke="#ffffff" strokeOpacity={0.07} strokeWidth={2}>
          {[125, 250, 375, 625, 750, 875].map((v) => <path key={v} d={`M${v} 0V${PAD}M0 ${v}H${PAD}`} />)}
          <path d={`M500 0V${PAD}M0 500H${PAD}`} strokeOpacity={0.14} />
        </g>
        <g stroke="#22e3ff" strokeOpacity={0.5} strokeWidth={3} strokeDasharray="14 12">
          {mirror && <path d={`M500 0V${PAD}`} />}
          {radial > 1 && Array.from({ length: radial }, (_, k) => {
            const angle = (2 * Math.PI * k) / radial - Math.PI / 2;
            return <path key={k} d={`M500 500L${500 + 720 * Math.cos(angle)} ${500 + 720 * Math.sin(angle)}`} />;
          })}
        </g>
        {items}
        {draft && <Item item={draft} />}
      </svg>

      <div className="flex items-center justify-between gap-1">
        {COLORS.map((value) => (
          <button
            key={value}
            aria-label={t("Draw in {color}", { color: value })}
            title={value}
            className={`h-5 w-5 rounded-full border border-white/20 transition-transform hover:scale-110 ${color === value ? "ring-2 ring-primary ring-offset-1 ring-offset-background" : ""}`}
            style={{ backgroundColor: value }}
            onClick={() => setColor(value)}
          />
        ))}
        <label className="relative h-5 w-5 cursor-pointer overflow-hidden rounded-full border border-white/20 bg-[conic-gradient(red,yellow,lime,cyan,blue,magenta,red)]" title={t("Another color")}>
          <input type="color" aria-label={t("Drawing color")} value={color} onChange={(e) => setColor(e.target.value)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
        </label>
      </div>

      <Amount label={t("Thickness")} value={width} shown={String(width)} min={WIDTH_RANGE.min} max={WIDTH_RANGE.max} step={2} onChange={setWidth} />
      <div className="flex flex-wrap gap-1">
        {toggle("Filled", PaintBucket, fill, () => setFill((v) => !v))}
        {toggle("Mirror", FlipHorizontal2, mirror, () => setMirror((v) => !v))}
        {toggle("Tidy shapes", WandSparkles, tidy, () => setTidy((v) => !v))}
      </div>
      <div className="flex gap-1" role="group" aria-label={t("Line ends")}>
        {toggle("Round tip", Circle, !square, () => setSquare(false))}
        {toggle("Square tip", Square, square, () => setSquare(true))}
      </div>
      <EdgeChoice value={edge} onChange={setEdge} rod />
      {differs && (
        <Button variant="outline" size="sm" className="h-7 w-full text-[11px]" onClick={applyEdge}>
          {t("Apply these edges to the whole drawing")}</Button>
      )}
      <Amount label={t("Around the center")} value={radial} shown={radial === 1 ? t("Off") : `×${radial}`} min={1} max={MAX_RADIAL} step={1} onChange={setRadial} />

      <div className="flex items-center gap-1">
        <span className="flex-1 text-[11px] text-muted-foreground" aria-live="polite">
          {recognized
            ? t("{shape} recognized. Undo keeps your stroke", { shape: t(`${recognized[0].toUpperCase()}${recognized.slice(1)}`) })
            : project.sketch.length === 0 ? t("Draw: every stroke becomes 3D") : t(project.sketch.length > 1 ? "{count} strokes" : "{count} stroke", { count: project.sketch.length })}
        </span>
        <Button
          variant="outline" size="sm" className="h-7 px-2" aria-label={t("Save drawing as SVG")} title={t("Save as SVG")}
          disabled={project.sketch.length === 0}
          onClick={() => void saveFile(new Blob([sketchToSvg(project.sketch, true)], { type: "image/svg+xml" }), "drawing.svg")}
        >
          <Download className="h-3.5 w-3.5" />
        </Button>
        <Button variant="outline" size="sm" className="h-7 px-2" aria-label={t("Clear drawing")} title={t("Clear (Ctrl+Z brings it back)")} disabled={project.sketch.length === 0} onClick={clear}>
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
        <Button variant="outline" size="sm" className="h-7 px-2" aria-label={large ? t("Smaller pad") : t("Larger pad")} title={large ? t("Smaller pad (Esc)") : t("Larger pad")} onClick={() => onLargeChange(!large)}>
          {large ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
        </Button>
      </div>
    </div>
  );

  if (!large) return pad;
  return (
    <>
      <p className="text-[11px] text-muted-foreground">{t("The drawing pad is open beside the 3D view.")}</p>
      <Button variant="outline" size="sm" className="mt-2 w-full text-xs" onClick={() => onLargeChange(false)}>{t("Bring it back here")}</Button>
      {active && createPortal(
        // Sized by the height of the window, so that the tools below stay on screen
        <div data-panel-popover className="fixed left-5 top-1/2 z-[75] max-h-[calc(100svh-1.5rem)] w-[min(calc(100svh-17rem),calc(100vw-2.5rem))] min-w-72 -translate-y-1/2 overflow-y-auto rounded-xl border border-white/[0.1] bg-card/90 p-3 shadow-[0_8px_32px_oklch(0_0_0/0.5)] backdrop-blur-xl">
          {pad}
        </div>,
        document.body
      )}
    </>
  );
}
