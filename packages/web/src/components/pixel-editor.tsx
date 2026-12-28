/**
 * =============================================================================
 * Pixel Editor
 * =============================================================================
 *
 * Drawing on a grid of 16 to 64 cells. The filled cells are traced into an
 * SVG path for 3D extrusion.
 */

"use client";

import { useState, useRef, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { EdgeChoice } from "@/components/edge-choice";
import { GRID_SIZES, LOGO_PIXELS, gridSizeOf } from "@/lib/logo-pixels";
import type { SketchEdge } from "@/lib/sketch";
import { Eraser, Paintbrush, RotateCcw } from "lucide-react";
import { useT } from "@/lib/i18n";

interface PixelEditorProps {
  /** One "0"/"1" per cell, row by row */
  pixels: string;
  onPixelsChange: (pixels: string) => void;
  onSvgChange: (svg: string) => void;
  edge: SketchEdge;
  onEdgeChange: (edge: SketchEdge) => void;
}

// Traces outlines of filled pixel regions using edge detection.
// Produces clean merged shapes instead of individual rectangles,
// which is critical for transparent materials (no internal faces).
export function pixelsToSvg(pixels: boolean[][], gridSize: number, edge: SketchEdge = "soft"): string {
  const cellSize = Math.floor(200 / gridSize);
  const totalSize = cellSize * gridSize;

  const isFilled = (x: number, y: number) =>
    x >= 0 && x < gridSize && y >= 0 && y < gridSize && pixels[y][x];

  // Collect all horizontal and vertical edges between filled/empty cells
  type Edge = { x1: number; y1: number; x2: number; y2: number };
  const edges: Edge[] = [];

  for (let y = 0; y <= gridSize; y++) {
    for (let x = 0; x <= gridSize; x++) {
      const above = isFilled(x, y - 1);
      const below = isFilled(x, y);
      const left = isFilled(x - 1, y);
      const right = isFilled(x, y);

      // Horizontal edge (between rows y-1 and y)
      if (above !== below) {
        edges.push({
          x1: x * cellSize,
          y1: y * cellSize,
          x2: (x + 1) * cellSize,
          y2: y * cellSize,
        });
      }
      // Vertical edge (between cols x-1 and x)
      if (left !== right) {
        edges.push({
          x1: x * cellSize,
          y1: y * cellSize,
          x2: x * cellSize,
          y2: (y + 1) * cellSize,
        });
      }
    }
  }

  if (edges.length === 0) return "";

  // Build adjacency: for each point, which edges connect to it
  const pointKey = (x: number, y: number) => `${x},${y}`;
  const adj = new Map<string, Edge[]>();
  for (const e of edges) {
    const k1 = pointKey(e.x1, e.y1);
    const k2 = pointKey(e.x2, e.y2);
    if (!adj.has(k1)) adj.set(k1, []);
    if (!adj.has(k2)) adj.set(k2, []);
    adj.get(k1)!.push(e);
    adj.get(k2)!.push(e);
  }

  // Trace closed loops
  const used = new Set<Edge>();
  const loops: Array<Array<{ x: number; y: number }>> = [];

  for (const edge of edges) {
    if (used.has(edge)) continue;
    const loop: Array<{ x: number; y: number }> = [];
    let cur = edge;
    let px = cur.x1,
      py = cur.y1;
    loop.push({ x: px, y: py });

    while (true) {
      used.add(cur);
      // Move to the other end
      let nx: number, ny: number;
      if (cur.x1 === px && cur.y1 === py) {
        nx = cur.x2;
        ny = cur.y2;
      } else {
        nx = cur.x1;
        ny = cur.y1;
      }
      loop.push({ x: nx, y: ny });

      if (nx === edge.x1 && ny === edge.y1 && loop.length > 2) break;

      // Find next unused edge from this point
      const key = pointKey(nx, ny);
      const candidates = adj.get(key) ?? [];
      const next = candidates.find((e) => !used.has(e));
      if (!next) break;
      cur = next;
      px = nx;
      py = ny;
    }

    if (loop.length > 2) loops.push(loop);
  }

  // Convert loops to SVG path data
  let pathData = "";
  for (const loop of loops) {
    pathData += `M${loop[0].x},${loop[0].y}`;
    for (let i = 1; i < loop.length; i++) {
      pathData += `L${loop[i].x},${loop[i].y}`;
    }
    pathData += "Z ";
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${totalSize}" height="${totalSize}" viewBox="0 0 ${totalSize} ${totalSize}"><path data-max-bevel="${cellSize * 0.4}" ${edge === "soft" ? "" : `data-edge="${edge}" `}d="${pathData.trim()}" fill="currentColor" fill-rule="evenodd"/></svg>`;
}

function decodePixels(encoded: string, size: number): boolean[][] {
  return Array.from({ length: size }, (_, y) => Array.from({ length: size }, (_, x) => encoded[y * size + x] === "1"));
}

/** The same drawing on a grid of another size */
export function resizePixels(encoded: string, size: number): string {
  const from = gridSizeOf(encoded);
  const source = (i: number) => Math.min(from - 1, Math.floor(((i + 0.5) * from) / size));
  return Array.from({ length: size * size }, (_, i) => encoded[source(Math.floor(i / size)) * from + source(i % size)]).join("");
}

/** Cells on the way from one to another, so that a fast hand leaves no hole */
function cellsBetween([x0, y0]: [number, number], [x1, y1]: [number, number]): [number, number][] {
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
  return Array.from({ length: steps + 1 }, (_, i) => [
    Math.round(x0 + ((x1 - x0) * i) / (steps || 1)),
    Math.round(y0 + ((y1 - y0) * i) / (steps || 1)),
  ]);
}

export function PixelEditor({ pixels: encoded, onPixelsChange, onSvgChange, edge, onEdgeChange }: PixelEditorProps) {
  const t = useT();
  const gridSize = gridSizeOf(encoded);
  const [tool, setTool] = useState<"draw" | "erase">("draw");
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [width, setWidth] = useState(0);
  /** The pointer that draws, and the cell it was on last */
  const drawing = useRef<{ pointer: number; cell: [number, number] } | null>(null);

  // Measure the canvas: it is drawn at the size it is shown
  useEffect(() => {
    if (!canvasRef.current) return;
    const observer = new ResizeObserver((entries) => setWidth(Math.floor(entries[0]?.contentRect.width ?? 0)));
    observer.observe(canvasRef.current);
    return () => observer.disconnect();
  }, []);

  // Emit SVG when pixels change
  useEffect(() => {
    onSvgChange(pixelsToSvg(decodePixels(encoded, gridSize), gridSize, edge));
  }, [encoded, gridSize, edge, onSvgChange]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context || width === 0) return;
    const side = Math.round(width * (window.devicePixelRatio || 1));
    canvas.width = canvas.height = side;
    const cell = side / gridSize;
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, side, side);
    context.fillStyle = "#000000";
    for (let i = 0; i < encoded.length; i++) {
      if (encoded[i] !== "1") continue;
      const x = Math.round((i % gridSize) * cell);
      const y = Math.round(Math.floor(i / gridSize) * cell);
      context.fillRect(x, y, Math.round((i % gridSize + 1) * cell) - x, Math.round((Math.floor(i / gridSize) + 1) * cell) - y);
    }
    context.fillStyle = "rgba(0,0,0,0.1)";
    for (let i = 1; i < gridSize; i++) {
      context.fillRect(Math.round(i * cell), 0, 1, side);
      context.fillRect(0, Math.round(i * cell), side, 1);
    }
  }, [encoded, gridSize, width]);

  // Several pixels can change before the next render, so build on the latest value
  const latest = useRef(encoded);
  latest.current = encoded;

  const put = (cells: [number, number][]) => {
    const value = tool === "draw" ? "1" : "0";
    const next = latest.current.split("");
    let changed = false;
    for (const [x, y] of cells) {
      if (x < 0 || y < 0 || x >= gridSize || y >= gridSize || next[y * gridSize + x] === value) continue;
      next[y * gridSize + x] = value;
      changed = true;
    }
    if (!changed) return;
    latest.current = next.join("");
    onPixelsChange(latest.current);
  };

  const cellAt = (e: React.PointerEvent<HTMLCanvasElement>): [number, number] => {
    const rect = e.currentTarget.getBoundingClientRect();
    return [Math.floor(((e.clientX - rect.left) / rect.width) * gridSize), Math.floor(((e.clientY - rect.top) / rect.height) * gridSize)];
  };
  const stop = (e: React.PointerEvent) => {
    if (drawing.current?.pointer === e.pointerId) drawing.current = null;
  };

  return (
    <div className="space-y-3">
      {/* Toolbar */}
      <div className="flex items-center gap-1.5">
        <Button variant={tool === "draw" ? "default" : "outline"} size="sm" onClick={() => setTool("draw")} className="h-7 w-7 p-0" title={t("Draw")} aria-label={t("Draw")} aria-pressed={tool === "draw"}>
          <Paintbrush className="h-3.5 w-3.5" />
        </Button>
        <Button variant={tool === "erase" ? "default" : "outline"} size="sm" onClick={() => setTool("erase")} className="h-7 w-7 p-0" title={t("Erase")} aria-label={t("Erase")} aria-pressed={tool === "erase"}>
          <Eraser className="h-3.5 w-3.5" />
        </Button>
        <Button variant="outline" size="sm" onClick={() => onPixelsChange("0".repeat(gridSize * gridSize))} className="h-7 w-7 p-0" title={t("Clear")} aria-label={t("Clear")}>
          <RotateCcw className="h-3.5 w-3.5" />
        </Button>
        <Button variant="outline" size="sm" onClick={() => onPixelsChange(LOGO_PIXELS)} className="h-7 px-2 text-[11px]" title={t("Bring back the Utraxis 3D logo")} disabled={encoded === LOGO_PIXELS}>
          {t("Logo")}</Button>
        <div className="ml-auto flex gap-0.5" role="group" aria-label={t("Cells across")}>
          {GRID_SIZES.map((size) => (
            <Button
              key={size}
              variant={gridSize === size ? "default" : "outline"}
              size="sm"
              className="h-7 px-1.5 text-[11px]"
              aria-pressed={gridSize === size}
              title={t("{size} cells across", { size })}
              onClick={() => { if (size !== gridSize) onPixelsChange(resizePixels(encoded, size)); }}
            >
              {size}
            </Button>
          ))}
        </div>
      </div>

      {/* Pixel grid */}
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={t("Pixel drawing, {size} by {size} cells", { size: gridSize })}
        className="aspect-square w-full touch-none select-none rounded-md border bg-white cursor-crosshair"
        onPointerDown={(e) => {
          if (e.button !== 0 || drawing.current) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          const cell = cellAt(e);
          drawing.current = { pointer: e.pointerId, cell };
          put([cell]);
        }}
        onPointerMove={(e) => {
          const current = drawing.current;
          if (!current || current.pointer !== e.pointerId) return;
          const cell = cellAt(e);
          put(cellsBetween(current.cell, cell));
          current.cell = cell;
        }}
        onPointerUp={stop}
        onPointerCancel={stop}
        onLostPointerCapture={stop}
      />
      <EdgeChoice value={edge} onChange={onEdgeChange} />
    </div>
  );
}
