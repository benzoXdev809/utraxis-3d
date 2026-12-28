/**
 * =============================================================================
 * Line Pad
 * =============================================================================
 *
 * A small square where the user draws the line that the shape follows, or picks
 * a ready-made one.
 */

"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { LINE_PRESETS, evenLine } from "@/lib/path-presets";
import { useT } from "@/lib/i18n";

/** A line as the points of an SVG: the pad counts y downwards */
const toPoints = (line: number[]) =>
  Array.from({ length: line.length / 2 }, (_, i) => `${line[i * 2]},${-line[i * 2 + 1]}`).join(" ");

export function LinePad({ line, onChange }: {
  line: number[];
  /** A ready-made line comes with the length that suits it */
  onChange: (line: number[], size?: number) => void;
}) {
  const t = useT();
  const [drawn, setDrawn] = useState<number[] | null>(null);
  const shown = drawn ?? line;

  const pointAt = (event: React.PointerEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const scale = (value: number, start: number, size: number) => Math.min(1, Math.max(-1, ((value - start) / size) * 2.2 - 1.1));
    return [scale(event.clientX, box.left, box.width), -scale(event.clientY, box.top, box.height)];
  };

  const finish = () => {
    if (!drawn) return;
    setDrawn(null);
    const next = evenLine(drawn);
    if (next.length > 0) onChange(next);
  };

  return (
    <div className="space-y-2">
      <svg
        viewBox="-1.1 -1.1 2.2 2.2"
        role="img"
        aria-label={t("Draw the line that the shape follows")}
        className="aspect-square w-full cursor-crosshair touch-none rounded-md border border-input bg-background/30"
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          setDrawn(pointAt(event));
        }}
        onPointerMove={(event) => {
          if (!drawn) return;
          const [x, y] = pointAt(event);
          if (Math.hypot(x - drawn[drawn.length - 2], y - drawn[drawn.length - 1]) < 0.03) return;
          setDrawn([...drawn, x, y]);
        }}
        onPointerUp={finish}
        onPointerCancel={finish}
      >
        <path d="M-1.1 0H1.1M0 -1.1V1.1" stroke="currentColor" strokeWidth={0.008} className="text-white/10" />
        {shown.length >= 4 ? (
          <>
            <polyline points={toPoints(shown)} fill="none" stroke="currentColor" strokeWidth={0.045} strokeLinecap="round" strokeLinejoin="round" className="text-primary" />
            <circle cx={shown[0]} cy={-shown[1]} r={0.07} className="fill-emerald-400" />
          </>
        ) : (
          <text x={0} y={-0.15} textAnchor="middle" fontSize={0.16} className="pointer-events-none fill-muted-foreground">
            {t("Draw a line here")}</text>
        )}
      </svg>
      <div className="grid grid-cols-4 gap-1" role="group" aria-label={t("Ready-made lines")}>
        {LINE_PRESETS.map((preset) => (
          <Button key={preset.name} variant="outline" size="sm" className="h-7 px-1 text-[11px]" onClick={() => onChange(preset.points, preset.size)}>
            {t(preset.name)}
          </Button>
        ))}
        <Button variant="ghost" size="sm" className="h-7 px-1 text-[11px]" disabled={line.length === 0} onClick={() => onChange([])}>
          {t("Remove")}</Button>
      </div>
    </div>
  );
}
