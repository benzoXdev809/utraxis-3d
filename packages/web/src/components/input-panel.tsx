/**
 * =============================================================================
 * Input Panel
 * =============================================================================
 *
 * Vertical toolbar (top-left) + expandable content panel. Draw, text and code
 * produce an SVG string; the file tool takes SVGs, images and 3D models.
 */

"use client";

import { useState, useRef, useEffect, useCallback, useMemo } from "react";
import { motion } from "framer-motion";
import {
  Pencil,
  Type,
  FileUp,
  Upload,
  Code,
  FileCheck,
  Box,
  RotateCw,
  Shapes,
  X,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from "@/components/ui/tooltip";
import { BuildPanel, type ArtSource } from "@/components/build-panel";
import { PixelEditor } from "@/components/pixel-editor";
import { SketchPad } from "@/components/sketch-pad";
import { TextInput } from "@/components/text-input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { LetterChips } from "@/components/parts-panel";
import type { PartInfo, SolidShape } from "utraxis3d/types";
import { ACCEPTED_FILES } from "@/lib/import-file";
import type { ImageMode, InputTab, Project } from "@/lib/project";
import { useT } from "@/lib/i18n";

interface InputPanelProps {
  project: Project;
  onChange: (patch: Partial<Project>) => void;
  onPixelSvgChange: (svg: string) => void;
  onTextSvgChange: (svg: string) => void;
  /** Parts of the shape on screen */
  parts: PartInfo[];
  selectedPart: number | null;
  onSelectPart: (id: number | null) => void;
  /** Called with the files picked by the user */
  onFiles: (files: File[]) => void;
  /** Called when the user picks a tool, so the panel can come to the front */
  onFocus?: () => void;
  /** Changes each time a file is dropped or pasted on the page */
  dropCount: number;
  /** What the Shapes tool needs */
  onRemoveSolid: (id: number) => void;
  onShowModels: () => void;
  art: ArtSource[];
  builtSize: [number, number, number] | null;
}

const tabs: { value: InputTab; icon: LucideIcon; label: string }[] = [
  { value: "draw", icon: Pencil, label: "Draw" },
  { value: "text", icon: Type, label: "Text" },
  { value: "build", icon: Shapes, label: "Shapes and Holes" },
  { value: "code", icon: Code, label: "SVG Code" },
  { value: "file", icon: FileUp, label: "SVG, Image or 3D Model" },
];

const imageModes: { value: ImageMode; label: string; hint: string }[] = [
  { value: "photo", label: "Photo", hint: "Cut out, with the picture in full detail. Best for logos, stickers and photos." },
  { value: "colors", label: "Colors", hint: "One layer per color, each one editable. Best for drawings and icons." },
  { value: "shape", label: "Shape", hint: "One solid silhouette, in the color you want." },
  { value: "relief", label: "Relief", hint: "Bright areas rise. Best for photos." },
];

/** How an imported picture becomes 3D. */
function ImageSettings({ project, onChange: change }: Pick<InputPanelProps, "project" | "onChange">) {
  const t = useT();
  // Another mode or another number of colors means other parts
  const onChange = (patch: Partial<Project>) => change(
    "imageMode" in patch || "imageColors" in patch || "imageBackground" in patch
      ? { ...patch, partStyles: { ...project.partStyles, file: {} } }
      : patch
  );
  const { imageMode, imageThreshold, imageInvert, imageColors, imageBackground } = project;
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-4 gap-1" role="group" aria-label={t("Image mode")}>
        {imageModes.map(({ value, label }) => (
          <Button
            key={value}
            variant={imageMode === value ? "default" : "outline"}
            size="sm"
            aria-pressed={imageMode === value}
            className="h-7 px-1 text-xs"
            onClick={() => onChange({ imageMode: value })}
          >
            {t(label)}
          </Button>
        ))}
      </div>
      <p className="text-[10px] text-muted-foreground">{t(imageModes.find((m) => m.value === imageMode)?.hint ?? "")}</p>
      {(imageMode === "shape" || imageMode === "photo") && (
        <div className="space-y-1.5">
          <div className="flex justify-between">
            <Label className="text-[10px] text-muted-foreground">{t("Threshold")}</Label>
            <button
              className="text-[10px] text-muted-foreground font-mono hover:text-foreground transition-colors"
              title={t("Back to automatic")}
              onClick={() => onChange({ imageThreshold: -1 })}
            >
              {imageThreshold < 0 ? t("Auto") : `${Math.round(imageThreshold * 100)}%`}
            </button>
          </div>
          <Slider aria-label={t("Threshold")} value={[imageThreshold < 0 ? 0.5 : imageThreshold]} onValueChange={([v]) => onChange({ imageThreshold: v })} min={0.02} max={0.98} step={0.02} />
        </div>
      )}
      {imageMode === "colors" ? (
        <>
          <div className="space-y-1.5">
            <div className="flex justify-between">
              <Label className="text-[10px] text-muted-foreground">{t("Colors")}</Label>
              <span className="text-[10px] text-muted-foreground font-mono">{imageColors}</span>
            </div>
            <Slider aria-label={t("Colors")} value={[imageColors]} onValueChange={([v]) => onChange({ imageColors: v })} min={2} max={16} step={1} />
          </div>
          <div className="flex items-center justify-between">
            <Label htmlFor="image-background" className="text-xs cursor-pointer">{t("Keep Background")}</Label>
            <Switch id="image-background" checked={imageBackground} onCheckedChange={(v) => onChange({ imageBackground: v })} />
          </div>
        </>
      ) : (
        <div className="flex items-center justify-between">
          <Label htmlFor="image-invert" className="text-xs cursor-pointer">{t("Invert")}</Label>
          <Switch id="image-invert" checked={imageInvert} onCheckedChange={(v) => onChange({ imageInvert: v })} />
        </div>
      )}
    </div>
  );
}

/** Quarter turns, for files made with another "up" direction. */
function ModelSettings({ project, onChange }: Pick<InputPanelProps, "project" | "onChange">) {
  const t = useT();
  const { modelTurns } = project;
  return (
    <div className="flex items-center gap-2">
      <Label className="text-xs flex-1">{t("Rotate 90°")}</Label>
      {(["x", "y", "z"] as const).map((axis) => (
        <Button
          key={axis}
          variant="outline"
          size="sm"
          className="h-7 px-2 text-xs gap-1"
          aria-label={t("Rotate around {axis}", { axis: axis.toUpperCase() })}
          onClick={() => onChange({ modelTurns: { ...modelTurns, [axis]: (modelTurns[axis] + 1) % 4 } })}
        >
          <RotateCw className="h-3 w-3" />
          {axis.toUpperCase()}
        </Button>
      ))}
    </div>
  );
}

export function InputPanel({
  project,
  onChange,
  onPixelSvgChange,
  onTextSvgChange,
  parts,
  selectedPart,
  onSelectPart,
  onFiles,
  onFocus,
  dropCount,
  onRemoveSolid,
  onShowModels,
  art,
  builtSize,
}: InputPanelProps) {
  const t = useT();
  const { inputTab, customSvg, fileKind, fileSvg, fileData, fileName } = project;
  const [expanded, setExpanded] = useState(true);
  const [largePad, setLargePad] = useState(false);

  // Collapse on mobile after mount
  useEffect(() => {
    if (window.innerWidth < 768) setExpanded(false);
  }, []);
  const svgFileInputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  // Reveal the panel when a file is dropped on the page
  useEffect(() => {
    if (dropCount > 0) setExpanded(true);
  }, [dropCount]);

  const hasFile = !!(fileKind === "svg" ? fileSvg : fileData);

  // Render the uploaded SVG preview as an inert image. Encoding the markup as a
  // data URL and rendering it via <img> means the browser treats it as a static
  // image — embedded scripts and event-handler attributes never execute — so an
  // untrusted upload can't run JavaScript in the editor's origin.
  const previewUrl = useMemo(() => {
    if (fileKind === "image") return fileData;
    return fileKind === "svg" && fileSvg ? `data:image/svg+xml;utf8,${encodeURIComponent(fileSvg)}` : null;
  }, [fileKind, fileSvg, fileData]);

  // Close panel when clicking outside, unless a large drawing pad is in use:
  // the view is turned while drawing
  const padOpen = largePad && inputTab === "draw" && project.sketchMode === "free";
  useEffect(() => {
    // Building is done in the view: the settings of a solid stay beside it, where there is room
    if (!expanded || padOpen || (inputTab === "build" && window.innerWidth >= 768)) return;
    const handleClickOutside = (e: MouseEvent) => {
      if ((e.target as Element).closest?.("[data-panel-popover], [role=toolbar]")) return;
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setExpanded(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [expanded, padOpen, inputTab]);

  const handlePixelsChange = useCallback((pixels: string) => onChange({ pixels }), [onChange]);

  const handleTabClick = (value: InputTab) => {
    if (inputTab === value && expanded) {
      setExpanded(false);
    } else {
      onChange({ inputTab: value });
      onFocus?.();
      setExpanded(true);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (files.length > 0) onFiles(files);
  };

  return (
    <div ref={panelRef} className="flex items-start gap-2 pointer-events-none">
      {/* Vertical toolbar */}
      <div className="flex flex-col gap-1 rounded-xl bg-card/70 backdrop-blur-xl border border-white/[0.06] shadow-[0_8px_32px_oklch(0_0_0/0.4)] p-1.5 pointer-events-auto">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isSelected = inputTab === tab.value;
          const isOpen = isSelected && expanded;
          return (
            <Tooltip key={tab.value}>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t(tab.label)}
                  aria-expanded={isOpen}
                  className={`h-8 w-8 ${
                    isOpen
                      ? "bg-accent text-accent-foreground ring-1 ring-primary"
                      : isSelected
                        ? "bg-accent/50 text-foreground"
                        : "text-muted-foreground hover:text-foreground"
                  }`}
                  onClick={() => handleTabClick(tab.value)}
                >
                  <Icon className="h-[18px] w-[18px]" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="right">{t(tab.label)}</TooltipContent>
            </Tooltip>
          );
        })}
      </div>

      {/* Expandable content panel. Closed, it holds neither the keyboard focus nor the Tab key */}
      <motion.div
        inert={!expanded}
        animate={expanded ? { opacity: 1, x: 0, pointerEvents: "auto" as const } : { opacity: 0, x: -8, pointerEvents: "none" as const }}
        transition={{ duration: 0.15 }}
        className="w-80 rounded-xl bg-card/70 backdrop-blur-xl border border-white/[0.06] shadow-[0_8px_32px_oklch(0_0_0/0.4)] p-3"
      >
            <div className={inputTab === "draw" ? "space-y-2" : "hidden"}>
              <div className="grid grid-cols-2 gap-1" role="group" aria-label={t("Kind of drawing")}>
                {(["free", "pixel"] as const).map((mode) => (
                  <Button
                    key={mode}
                    variant={project.sketchMode === mode ? "default" : "outline"}
                    size="sm"
                    className="h-7 text-xs"
                    aria-pressed={project.sketchMode === mode}
                    onClick={() => onChange({ sketchMode: mode })}
                  >
                    {mode === "free" ? t("Free") : t("Pixels")}
                  </Button>
                ))}
              </div>
              {project.sketchMode === "free" && (
                <SketchPad project={project} onChange={onChange} active={inputTab === "draw" && expanded} large={largePad} onLargeChange={setLargePad} />
              )}
              {/* Stays mounted: it is the one that turns its pixels into a shape */}
              <div className={project.sketchMode === "pixel" ? "" : "hidden"}>
                <PixelEditor
                  pixels={project.pixels} onPixelsChange={handlePixelsChange} onSvgChange={onPixelSvgChange}
                  edge={project.pixelEdge} onEdgeChange={(pixelEdge) => onChange({ pixelEdge })}
                />
              </div>
            </div>
            <div className={inputTab === "text" ? "" : "hidden"}>
              <TextInput project={project} onChange={onChange} onSvgChange={onTextSvgChange} active={inputTab === "text" && expanded}>
                {inputTab === "text" && (
                  <LetterChips project={project} parts={parts} styles={project.partStyles.text} selected={selectedPart} onSelect={onSelectPart} />
                )}
              </TextInput>
            </div>
            {inputTab === "build" && (
              <BuildPanel
                solids={project.solids}
                selected={selectedPart}
                onSelect={onSelectPart}
                onChange={(solids: SolidShape[]) => onChange({ solids })}
                onRemove={onRemoveSolid}
                onShowModels={onShowModels}
                colorOf={(solid) => project.partStyles.build[solid.id]?.color ?? solid.color ?? project.color}
                onColor={(id, color) => onChange({
                  partStyles: { ...project.partStyles, build: { ...project.partStyles.build, [id]: { ...project.partStyles.build[id], color } } },
                })}
                art={art}
                size={builtSize}
                explode={project.explode}
                onExplode={(explode) => onChange({ explode })}
              />
            )}
            <div className={inputTab === "code" ? "" : "hidden"}>
              <div className="space-y-2">
                <textarea
                  className="w-full rounded-md border border-input bg-background/50 px-3 py-2 text-xs font-mono h-32 resize-none focus:outline-none focus:ring-1 focus:ring-ring"
                  placeholder={t("<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\"0 0 24 24\">\n  <path d=\"...\" fill=\"black\"/>\n</svg>")}
                  value={customSvg}
                  onChange={(e) => onChange({ customSvg: e.target.value })}
                />
                {!customSvg && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="text-xs w-full"
                    onClick={() => onChange({ customSvg: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" fill="currentColor"/></svg>' })}
                  >
                    {t("Load example (star)")}</Button>
                )}
              </div>
            </div>
            <div className={inputTab === "file" ? "" : "hidden"}>
              {hasFile ? (
                <div className="space-y-3">
                  {previewUrl ? (
                    <img
                      src={previewUrl}
                      alt={fileName}
                      className={`rounded-lg border border-white/[0.06] bg-white p-4 w-full object-contain block ${fileKind === "svg" ? "aspect-square" : "h-40"}`}
                    />
                  ) : (
                    <div className="flex h-24 items-center justify-center rounded-lg border border-white/[0.06]">
                      <Box className="h-10 w-10 text-muted-foreground" />
                    </div>
                  )}
                  {fileKind === "image" && <ImageSettings project={project} onChange={onChange} />}
                  {fileKind === "model" && <ModelSettings project={project} onChange={onChange} />}
                  <div className="flex items-center gap-3 rounded-md border border-input p-3">
                    <FileCheck className="h-5 w-5 text-primary shrink-0" />
                    <span className="text-xs text-foreground truncate flex-1">{fileName}</span>
                    <button
                      aria-label={t("Remove file")}
                      onClick={() => onChange({ fileKind: "svg", fileSvg: "", fileData: "", fileName: "", partStyles: { ...project.partStyles, file: {} } })}
                      className="shrink-0 p-1 rounded hover:bg-accent text-muted-foreground hover:text-foreground transition-colors"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                ) : (
                  <div className="flex flex-col items-center gap-3 rounded-md border border-dashed p-6">
                    <Upload className="h-8 w-8 text-muted-foreground" />
                    <p className="text-xs text-muted-foreground text-center">
                      {t("SVG, image or 3D model")}
                      <span className="block text-[10px] mt-1">{t("PNG · JPG · WebP · AVIF · TIFF · TGA · ICO")}</span>
                      <span className="block text-[10px]">{t("GLB · FBX · OBJ · STL · 3MF · STEP · IGES · DAE · 3DS · USDZ · PLY · VOX · ZIP")}</span>
                      <span className="block text-[10px] mt-1">{t("Select a model together with its textures to keep its look.")}</span>
                    </p>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => svgFileInputRef.current?.click()}
                    >
                      {t("Choose File")}</Button>
                  </div>
                )}
                <input
                  ref={svgFileInputRef}
                  type="file"
                  multiple
                  accept={ACCEPTED_FILES}
                  className="hidden"
                  onChange={handleFileUpload}
                />
            </div>
      </motion.div>
    </div>
  );
}
