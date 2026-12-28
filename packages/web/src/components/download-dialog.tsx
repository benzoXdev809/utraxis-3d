/**
 * =============================================================================
 * Download Dialog
 * =============================================================================
 *
 * Dialog for exporting the current 3D scene as a mesh file. Surfaces GLB, STL
 * and 3MF as the recommended formats; OBJ and PLY live under an "Other
 * formats" disclosure for niche workflows. Print formats show the real size,
 * the material needed, and whether the mesh can be printed.
 */

"use client";

import { useEffect, useState } from "react";
import { ChevronDown, CircleCheck, Download, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import type { Export3DFormat } from "@/components/editor-canvas";
import { parseSize, SIZE_RANGE, type MeshReport } from "@/lib/mesh-tools";
import { useT } from "@/lib/i18n";

interface DownloadDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDownload: (format: Export3DFormat, sizeMm: number) => void;
  /** Measures the shape on screen */
  inspect: () => Promise<MeshReport | null>;
  /** The shape is a mosaic whose pieces do not form one solid */
  separatePieces?: boolean;
  /** The design is made to be printed, such as one with a plate */
  forPrinting?: boolean;
  /** Largest side of the shape as it was designed, in millimetres */
  designSize?: number;
}

type FormatInfo = {
  value: Export3DFormat;
  label: string;
  ext: string;
  tagline: string;
  detail: string;
};

const PRIMARY_FORMATS: FormatInfo[] = [
  {
    value: "glb",
    label: "GLB",
    ext: ".glb",
    tagline: "Recommended",
    detail: "Looks like the editor. Full color, materials, textures. Works in Blender, Unity, AR, web viewers.",
  },
  {
    value: "stl",
    label: "STL",
    ext: ".stl",
    tagline: "For 3D printing",
    detail: "Geometry only, laid flat and ready to print. Opens in any slicer (Cura, Bambu Studio, PrusaSlicer).",
  },
  {
    value: "3mf",
    label: "3MF",
    ext: ".3mf",
    tagline: "Color 3D printing",
    detail: "Like STL, with colors and exact units. For multi-color printers and recent slicers.",
  },
];

const SECONDARY_FORMATS: FormatInfo[] = [
  {
    value: "obj",
    label: "OBJ",
    ext: ".obj",
    tagline: "Universal mesh",
    detail: "Geometry only. Use when a tool doesn't accept GLB.",
  },
  {
    value: "ply",
    label: "PLY",
    ext: ".ply",
    tagline: "Scans / point clouds",
    detail: "Geometry only. Niche; most users should pick GLB instead.",
  },
];

/** Largest side of a printed model */
const DEFAULT_SIZE_MM = 80;

/** Weight of PLA, the most common filament */
const PLA_GRAMS_PER_MM3 = 0.00124;

/** What the user needs to know before printing. */
function PrintReport({ report, sizeMm }: { report: MeshReport; sizeMm: number }) {
  const t = useT();
  const size = report.size.map((side) => (side * sizeMm).toFixed(1)).join(" × ");
  const grams = report.volume * sizeMm ** 3 * PLA_GRAMS_PER_MM3;
  return (
    <div className="space-y-1.5 rounded-lg border border-white/[0.08] px-4 py-3 text-xs text-muted-foreground">
      <div className="flex justify-between"><span>{t("Size")}</span><span className="font-mono">{size} mm</span></div>
      <div className="flex justify-between"><span>{t("Solid PLA")}</span><span className="font-mono">≈ {grams.toFixed(grams < 10 ? 1 : 0)} g</span></div>
      <div className="flex items-center gap-1.5">
        {report.watertight
          ? <><CircleCheck className="h-3.5 w-3.5 shrink-0 text-primary" /> {t("No gaps or doubled faces found")}</>
          : <><TriangleAlert className="h-3.5 w-3.5 shrink-0 text-destructive" /> {t("The surface has gaps or doubled faces. Repair it in your slicer.")}</>}
      </div>
      {report.watertight && <p>{t("Check thin walls and overhangs in your slicer before printing.")}</p>}
    </div>
  );
}

function FormatCard({
  format,
  selected,
  onSelect,
}: {
  format: FormatInfo;
  selected: boolean;
  onSelect: () => void;
}) {
  const t = useT();
  return (
    <label
      className={`block w-full cursor-pointer rounded-lg border px-4 py-3 transition-colors has-focus-visible:ring-2 has-focus-visible:ring-primary ${
        selected
          ? "border-primary bg-primary/10"
          : "border-white/[0.08] hover:bg-white/[0.04]"
      }`}
    >
      <input type="radio" name="export-format" value={format.value} checked={selected} onChange={onSelect} className="sr-only" />
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-baseline gap-2">
          <span className="text-sm font-semibold">{t(format.label)}</span>
          <span className="text-xs text-muted-foreground font-mono">{format.ext}</span>
          {format.tagline && (
            <span className="text-[10px] uppercase tracking-wider text-primary/80 font-medium ml-1">
              {t(format.tagline)}
            </span>
          )}
        </div>
        <div
          className={`h-4 w-4 rounded-full border-2 transition-colors shrink-0 ${
            selected ? "border-primary bg-primary" : "border-white/20"
          }`}
        />
      </div>
      <p className="text-xs text-muted-foreground mt-1">{t(format.detail)}</p>
    </label>
  );
}

export function DownloadDialog({ open, onOpenChange, onDownload, inspect, separatePieces, forPrinting, designSize }: DownloadDialogProps) {
  const t = useT();
  const [format, setFormat] = useState<Export3DFormat>("glb");
  const [sizeMm, setSizeMm] = useState(String(DEFAULT_SIZE_MM));
  const [otherOpen, setOtherOpen] = useState(false);
  const [report, setReport] = useState<MeshReport | null>(null);
  const size = parseSize(sizeMm);
  const forPrint = format === "stl" || format === "3mf";
  const badSize = forPrint && size === null;

  // What was built in millimetres prints at that size unless another one is typed
  useEffect(() => {
    setSizeMm(String(designSize ?? DEFAULT_SIZE_MM));
  }, [designSize]);

  // A plate is made to be printed, and only 3MF keeps its colors
  useEffect(() => {
    if (open && forPrinting) setFormat("3mf");
  }, [open, forPrinting]);

  useEffect(() => {
    setReport(null);
    if (!open || !forPrint) return;
    let current = true;
    // Without a report, the dialog simply shows none
    inspect().then((found) => { if (current) setReport(found); }, () => {});
    return () => { current = false; };
  }, [open, forPrint, inspect]);

  const activeFormat =
    [...PRIMARY_FORMATS, ...SECONDARY_FORMATS].find((f) => f.value === format) ??
    PRIMARY_FORMATS[0];

  const handleDownload = () => {
    onDownload(format, size ?? DEFAULT_SIZE_MM);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("Download 3D model")}</DialogTitle>
          <DialogDescription className="sr-only">{t("Pick a format, and a size when it is to be printed.")}</DialogDescription>
        </DialogHeader>

        <div role="radiogroup" aria-label={t("File format")} className="space-y-2 py-2">
          {PRIMARY_FORMATS.map((f) => (
            <FormatCard
              key={f.value}
              format={f}
              selected={format === f.value}
              onSelect={() => setFormat(f.value)}
            />
          ))}

          <Collapsible open={otherOpen} onOpenChange={setOtherOpen}>
            <CollapsibleTrigger className="flex w-full items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors pt-1">
              <ChevronDown className={`h-3.5 w-3.5 transition-transform ${otherOpen ? "rotate-0" : "-rotate-90"}`} />
              {t("Other formats")}</CollapsibleTrigger>
            <CollapsibleContent className="space-y-2 pt-2">
              {SECONDARY_FORMATS.map((f) => (
                <FormatCard
                  key={f.value}
                  format={f}
                  selected={format === f.value}
                  onSelect={() => setFormat(f.value)}
                />
              ))}
            </CollapsibleContent>
          </Collapsible>
        </div>

        {forPrint && (
          <label className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
            {t("Largest side")}
            <span className="flex items-center gap-2">
              <Input
                inputMode="decimal"
                aria-invalid={badSize}
                value={sizeMm}
                onChange={(e) => setSizeMm(e.target.value)}
                className="h-8 w-20 text-xs"
              />
              {t("mm")}</span>
          </label>
        )}

        {badSize && (
          <p role="alert" className="text-[11px] text-destructive">{t("Enter a size from {min} to {max} mm.", { min: SIZE_RANGE.min, max: SIZE_RANGE.max })}</p>
        )}

        {forPrint && report && size !== null && <PrintReport report={report} sizeMm={size} />}

        {forPrint && separatePieces && (
          <p className="text-[11px] text-muted-foreground">
            {t("The mosaic is made of separate pieces, which print loose. For one solid object, use Cube pieces with a gap of 0%.")}</p>
        )}

        <Button onClick={handleDownload} disabled={badSize} className="w-full gap-2">
          <Download className="h-4 w-4" />
          {t("Download {format}", { format: activeFormat.ext })}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
