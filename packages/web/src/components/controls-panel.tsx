/**
 * =============================================================================
 * Controls Panel
 * =============================================================================
 *
 * Settings sidebar with collapsible accordion sections for Object, Parts,
 * Background, Material, Texture, Animation, Interaction, and Lighting.
 * Rendered as a floating glassmorphic panel over the 3D canvas.
 */

"use client";

import { useRef, useState, useEffect, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Slider } from "@/components/ui/slider";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
  Collapsible,
  CollapsibleTrigger,
  CollapsibleContent,
} from "@/components/ui/collapsible";
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from "@/components/ui/tooltip";
import {
  type TextureSettings,
  type MaterialSettings,
  type MaterialPreset,
  type AnimationType,
  type LightSettings,
  materialPresets,
  defaultTextureSettings,
} from "@/lib/types";
import { PartsSettings, type PartsProps } from "@/components/parts-panel";
import { MosaicSettings } from "@/components/mosaic-settings";
import { NoticesDialog } from "@/components/notices-dialog";
import { ShapeSettings } from "@/components/shape-settings";
import { PlateSettings } from "@/components/plate-settings";
import { EffectSettings, FinishSettings } from "@/components/look-settings";
import { Choice } from "@/components/setting-rows";
import { BackgroundSettings } from "@/components/background-settings";
import { animationOf, defaultProject, readImage, type Project } from "@/lib/project";
import { texturePresets } from "@/lib/procedural-textures";
import {
  ChevronDown,
  Upload,
  Eraser,
  Box,
  Layers,
  Palette,
  Image,
  Play,
  MousePointer,
  Sun,
  Paintbrush,
  Save,
  FolderOpen,
  FilePlus,
  Keyboard,
  GraduationCap,
  RefreshCw,
  RotateCcw,
  Sparkles,
  X,
  Grid3x3,
  Orbit,
  Stamp,
  type LucideIcon,
} from "lucide-react";
import { LANGUAGES, setLanguage, useLanguage, useT } from "@/lib/i18n";
import { isDesktop } from "@/lib/save-file";
import { APP_VERSION, looksByItself, setLooksByItself } from "@/lib/updates";

interface ControlsPanelProps extends PartsProps {
  onChange: (patch: Partial<Project>) => void;
  paused: boolean;
  onPausedChange: (paused: boolean) => void;
  onReset: () => void;
  onClose: () => void;
  onLightingSectionChange?: (open: boolean) => void;
  onSaveProject: () => void;
  onOpenProject: (file: File) => void;
  onNewProject: () => void;
  onShowShortcuts: () => void;
  onShowTutorial: () => void;
  onShowNews: () => void;
  onLookForUpdate: () => void;
  /** A display preference: more pixels than the screen has */
  sharp: boolean;
  onSharpChange: (sharp: boolean) => void;
  onBurst: () => void;
  /** Show a section; a new count asks again */
  sectionRequest: { section: string; count: number };
}

const SHARPNESS: { value: "normal" | "sharp"; label: string }[] = [
  { value: "normal", label: "Normal" },
  { value: "sharp", label: "Extra sharp" },
];

const UPDATES: { value: "auto" | "manual"; label: string }[] = [
  { value: "auto", label: "Automatic" },
  { value: "manual", label: "When I ask" },
];

const COLOR_PRESETS = [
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


const MATERIAL_PRESET_NAMES: Record<MaterialPreset, string> = {
  default: "Default",
  plastic: "Plastic",
  metal: "Metal",
  glass: "Glass",
  rubber: "Rubber",
  chrome: "Chrome",
  gold: "Gold",
  clay: "Clay",
  emissive: "Emissive",
  holographic: "Holographic",
  pearl: "Pearl",
  velvet: "Velvet",
  toon: "Cartoon",
};

const EDGES: { value: Project["edge"]; label: string }[] = [
  { value: "round", label: "Round" },
  { value: "flat", label: "Chamfer" },
  { value: "cove", label: "Cove" },
];

const ANIMATION_OPTIONS: { value: AnimationType; label: string }[] = [
  { value: "none", label: "None" },
  { value: "spin", label: "Spin" },
  { value: "float", label: "Float" },
  { value: "pulse", label: "Pulse" },
  { value: "wobble", label: "Wobble" },
  { value: "swing", label: "Swing" },
  { value: "spinFloat", label: "Spin + Float" },
  { value: "bounce", label: "Bounce" },
  { value: "flip", label: "Flip" },
  { value: "heartbeat", label: "Heartbeat" },
  { value: "tumble", label: "Tumble" },
  { value: "orbit", label: "Orbit" },
  { value: "rise", label: "Flat to 3D" },
  { value: "assemble", label: "Builds itself" },
];

// ---------------------------------------------------------------------------
// Collapsible Section component
// ---------------------------------------------------------------------------

function Section({
  icon: Icon,
  title,
  open,
  onToggle,
  onOpenChange,
  children,
}: {
  icon: LucideIcon;
  title: string;
  open: boolean;
  onToggle: () => void;
  onOpenChange?: (open: boolean) => void;
  children: ReactNode;
}) {
  const toggle = () => {
    onToggle();
    onOpenChange?.(!open);
  };

  return (
    <div className="border-b border-white/[0.06]">
      <button
        type="button"
        aria-expanded={open}
        onClick={toggle}
        className={`flex w-full items-center gap-2 py-3 px-4 cursor-pointer transition-colors ${open ? "bg-white/[0.03]" : "hover:bg-white/[0.03]"}`}
      >
        <Icon className="h-4 w-4 text-muted-foreground" />
        <span className="text-sm font-medium flex-1 text-left">{title}</span>
        <ChevronDown
          className={`h-4 w-4 text-muted-foreground transition-transform duration-200 ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: "easeInOut" }}
            className="overflow-hidden"
          >
            <div className="px-4 pt-4 pb-4 space-y-3">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// ---------------------------------------------------------------------------
// ControlsPanel
// ---------------------------------------------------------------------------

export function ControlsPanel({
  project,
  onChange,
  paused,
  onPausedChange,
  onReset,
  onClose,
  onLightingSectionChange,
  onSaveProject,
  onOpenProject,
  onNewProject,
  onShowShortcuts,
  onShowTutorial,
  onShowNews,
  onLookForUpdate,
  sharp,
  onSharpChange,
  onBurst,
  sectionRequest,
  ...partsProps
}: ControlsPanelProps) {
  const t = useT();
  const language = useLanguage();
  const {
    depth, smoothness, bevel, color, svgColors, toneMapping, textureUrl, textureSettings, materialSettings,
    animateSpeed, animateReverse, lightSettings, studio, cursorOrbit, orbitStrength,
    resetOnIdle, resetDelay, zoom,
  } = project;
  const animate = animationOf(project);
  // Models and solids already have a shape, and traced images choose their own colors
  const fileKind = project.inputTab === "file" ? project.fileKind : project.inputTab === "build" ? "model" : "svg";
  const isRelief = fileKind === "image" && project.imageMode === "relief";
  const isExtruded = fileKind !== "model" && !isRelief;
  const onMaterialSettingsChange = (s: MaterialSettings) => onChange({ materialSettings: s });
  const onLightSettingsChange = (s: LightSettings) => onChange({ lightSettings: s });
  const onTextureUpload = (url: string | null) =>
    onChange(url ? { textureUrl: url } : { textureUrl: "", textureSettings: defaultTextureSettings });
  const projectInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [notices, setNotices] = useState(false);
  // Read after mount, so server and client HTML match
  const [autoUpdate, setAutoUpdate] = useState(true);
  useEffect(() => setAutoUpdate(looksByItself()), []);
  const [textureError, setTextureError] = useState(false);
  const [transformOpen, setTransformOpen] = useState(false);
  const [openSection, setOpenSection] = useState<string | null>("object");
  const toggleSection = (name: string) => setOpenSection((prev) => prev === name ? null : name);
  const [seenRequest, setSeenRequest] = useState(sectionRequest.count);
  if (seenRequest !== sectionRequest.count) {
    setSeenRequest(sectionRequest.count);
    setOpenSection(sectionRequest.section);
  }

  const handleTextureUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) readImage(file).then(onTextureUpload, () => setTextureError(true));
    setTextureError(false);
  };

  const updateTexture = (partial: Partial<TextureSettings>) => {
    onChange({ textureSettings: { ...textureSettings, ...partial } });
  };

  return (
    <div className="w-72 max-md:w-full rounded-xl bg-card/70 backdrop-blur-xl border border-white/[0.06] shadow-[0_8px_32px_oklch(0_0_0/0.4)] h-full flex flex-col overflow-hidden">
      {/* Header -- fixed at top */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-white/[0.06] shrink-0">
        <span className="text-xs font-medium text-muted-foreground uppercase tracking-wider">{t("Settings")}</span>
        <button aria-label={t("Close settings")} onClick={onClose} className="text-muted-foreground hover:text-foreground transition-colors">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto scrollbar-none">
      {/* 1. Object */}
      <Section icon={Box} title={t("Object")} open={openSection === "object"} onToggle={() => toggleSection("object")}>
        <div className="space-y-2">
          <div className="relative flex items-center gap-2 h-8 rounded-md border border-input bg-background/30 px-2 cursor-pointer overflow-hidden">
            <input type="color" aria-label={t("Color")} value={color} onChange={(e) => onChange({ color: e.target.value })} className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10" />
            <div className="h-4 w-4 rounded-sm border border-white/10 shrink-0" style={{ backgroundColor: color }} />
            <span className="text-xs font-mono text-muted-foreground">{color}</span>
          </div>
          <div className="flex gap-1.5">
            {COLOR_PRESETS.map((preset) => (
              <button
                key={preset.hex}
                aria-label={t(preset.name)}
                title={t(preset.name)}
                className={`h-5 w-5 rounded-full border border-white/10 transition-transform hover:scale-110 ${color.toLowerCase() === preset.hex.toLowerCase() ? "ring-2 ring-primary ring-offset-1 ring-offset-background" : ""}`}
                style={{ backgroundColor: preset.hex }}
                onClick={() => onChange({ color: preset.hex })}
              />
            ))}
          </div>
        </div>

        {(fileKind !== "image" || isRelief) && (
          <div className="flex items-center justify-between">
            <Label htmlFor="svg-colors" className="text-xs cursor-pointer">{t("Original Colors")}</Label>
            <Switch id="svg-colors" checked={svgColors} onCheckedChange={(v) => onChange({ svgColors: v })} />
          </div>
        )}

        <div className="flex items-center justify-between">
          <Label htmlFor="true-colors" className="text-xs cursor-pointer" title={t("Show colors as you picked them. Turn off for a softer, cinematic look.")}>{t("True Colors")}</Label>
          <Switch id="true-colors" checked={toneMapping === "neutral"} onCheckedChange={(v) => onChange({ toneMapping: v ? "neutral" : "filmic" })} />
        </div>

        {fileKind !== "model" && <>
        <div className="space-y-2">
          <div className="flex justify-between">
            <Label className="text-xs font-medium text-muted-foreground">{t("Depth")}</Label>
            <span className="text-xs text-muted-foreground font-mono">{depth.toFixed(1)}</span>
          </div>
          <Slider aria-label={t("Depth")} value={[depth]} onValueChange={([v]) => onChange({ depth: v })} min={0.5} max={10} step={0.1} />
        </div>

        <div className="space-y-2">
          <div className="flex justify-between">
            <Label className="text-xs font-medium text-muted-foreground">{t("Smoothness")}</Label>
            <span className="text-xs text-muted-foreground font-mono">{(smoothness * 100).toFixed(0)}%</span>
          </div>
          <Slider aria-label={t("Smoothness")} value={[smoothness]} onValueChange={([v]) => onChange({ smoothness: v })} min={0} max={1} step={0.05} />
        </div>
        </>}

        {isExtruded && <div className="space-y-2">
          <div className="flex justify-between">
            <Label className="text-xs font-medium text-muted-foreground">{t("Bevel")}</Label>
            <button
              className="text-xs text-muted-foreground font-mono hover:text-foreground transition-colors"
              title={t("Back to automatic")}
              onClick={() => onChange({ bevel: -1 })}
            >
              {bevel < 0 ? t("Auto") : `${(bevel * 100).toFixed(0)}%`}
            </button>
          </div>
          <Slider aria-label={t("Bevel")} value={[Math.max(0, bevel)]} onValueChange={([v]) => onChange({ bevel: v })} min={0} max={1} step={0.05} />
        </div>}

        {isExtruded && <Choice label={t("Edge profile")} value={project.edge} options={EDGES} onChange={(edge) => onChange({ edge })} />}

        <div className="space-y-2">
          <div className="flex justify-between">
            <Label className="text-xs font-medium text-muted-foreground">{t("Zoom")}</Label>
            <span className="text-xs text-muted-foreground font-mono">{zoom.toFixed(1)}</span>
          </div>
          <Slider aria-label={t("Zoom")} value={[zoom]} onValueChange={([v]) => onChange({ zoom: v })} min={2} max={20} step={0.5} />
        </div>

        <Button
          variant="outline"
          size="sm"
          className="text-xs gap-1.5 w-full"
          onClick={() => {
            onChange({ zoom: 8 });
            onReset();
          }}
        >
          <RotateCcw className="h-3.5 w-3.5" />
          {t("Reset Position")}</Button>
      </Section>

      {/* 2. Parts */}
      <Section icon={Layers} title={t("Parts")} open={openSection === "parts"} onToggle={() => toggleSection("parts")}>
        <PartsSettings project={project} {...partsProps} />
      </Section>

      {/* Modeling */}
      <Section icon={Orbit} title={t("Shape")} open={openSection === "shape"} onToggle={() => toggleSection("shape")}>
        <ShapeSettings project={project} onChange={onChange} />
      </Section>

      {/* Plate */}
      <Section icon={Stamp} title={t("Plate and engraving")} open={openSection === "plate"} onToggle={() => toggleSection("plate")}>
        <PlateSettings project={project} onChange={onChange} />
      </Section>

      {/* Mosaic */}
      <Section icon={Grid3x3} title={t("Mosaic")} open={openSection === "mosaic"} onToggle={() => toggleSection("mosaic")}>
        <MosaicSettings project={project} onChange={onChange} onBurst={onBurst} />
      </Section>

      {/* 3. Background */}
      <Section icon={Paintbrush} title={t("Background")} open={openSection === "background"} onToggle={() => toggleSection("background")}>
        <BackgroundSettings project={project} onChange={onChange} />
      </Section>

      {/* 4. Material */}
      <Section icon={Palette} title={t("Material")} open={openSection === "material"} onToggle={() => toggleSection("material")}>
        <div className="space-y-2">
          <select
            value={materialSettings.preset}
            onChange={(e) => {
              const key = e.target.value as MaterialPreset;
              const p = materialPresets[key];
              onMaterialSettingsChange({
                ...materialSettings,
                preset: key,
                metalness: p.metalness,
                roughness: p.roughness,
                opacity: p.opacity,
                transparent: p.transparent,
              });
            }}
            className="w-full h-8 rounded-md border border-input bg-background/30 px-3 pr-8 text-xs ring-offset-background focus:outline-none focus:ring-1 focus:ring-ring appearance-none bg-no-repeat bg-[right_8px_center] bg-[length:12px]"
            style={{ backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%239ca3af' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E")` }}
          >
            {(Object.keys(materialPresets) as MaterialPreset[]).map((key) => (
              <option key={key} value={key}>
                {t(MATERIAL_PRESET_NAMES[key])}
              </option>
            ))}
          </select>
        </div>

        <FinishSettings project={project} onChange={onChange} />

        <Collapsible open={advancedOpen} onOpenChange={setAdvancedOpen}>
          <CollapsibleTrigger className="flex w-full items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors">
            <ChevronDown className={`h-3.5 w-3.5 transition-transform ${advancedOpen ? "rotate-0" : "-rotate-90"}`} />
            {t("Advanced")}</CollapsibleTrigger>
          <CollapsibleContent className="space-y-3 pt-3">
            <div className="space-y-2">
              <div className="flex justify-between">
                <Label className="text-xs">{t("Metalness")}</Label>
                <span className="text-xs text-muted-foreground font-mono">{materialSettings.metalness.toFixed(2)}</span>
              </div>
              <Slider aria-label={t("Metalness")} value={[materialSettings.metalness]} onValueChange={([v]) => onMaterialSettingsChange({ ...materialSettings, metalness: v })} min={0} max={1} step={0.01} />
            </div>
            <div className="space-y-2">
              <div className="flex justify-between">
                <Label className="text-xs">{t("Roughness")}</Label>
                <span className="text-xs text-muted-foreground font-mono">{materialSettings.roughness.toFixed(2)}</span>
              </div>
              <Slider aria-label={t("Roughness")} value={[materialSettings.roughness]} onValueChange={([v]) => onMaterialSettingsChange({ ...materialSettings, roughness: v })} min={0} max={1} step={0.01} />
            </div>
            <div className="space-y-2">
              <div className="flex justify-between">
                <Label className="text-xs">{t("Opacity")}</Label>
                <span className="text-xs text-muted-foreground font-mono">{materialSettings.opacity.toFixed(2)}</span>
              </div>
              <Slider aria-label={t("Opacity")} value={[materialSettings.opacity]} onValueChange={([v]) => onMaterialSettingsChange({ ...materialSettings, opacity: v, transparent: v < 1 })} min={0} max={1} step={0.01} />
            </div>
            <div className="flex items-center justify-between pt-1">
              <Label htmlFor="wireframe" className="text-xs cursor-pointer">{t("Wireframe")}</Label>
              <Switch id="wireframe" checked={materialSettings.wireframe} onCheckedChange={(checked) => onMaterialSettingsChange({ ...materialSettings, wireframe: checked })} />
            </div>
          </CollapsibleContent>
        </Collapsible>
      </Section>

      {/* 5. Texture */}
      <Section icon={Image} title={t("Texture")} open={openSection === "texture"} onToggle={() => toggleSection("texture")}>
        <div className="space-y-2">
          <TexturePresetPicker activeUrl={textureUrl || null} onSelect={onTextureUpload} />
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" className="text-xs gap-1.5" onClick={() => fileInputRef.current?.click()}>
            <Upload className="h-3.5 w-3.5" />
            {t("Upload")}</Button>
          {textureUrl && (
            <Button variant="outline" size="sm" className="text-xs gap-1.5" onClick={() => onTextureUpload(null)}>
              <Eraser className="h-3.5 w-3.5" />
              {t("Clear")}</Button>
          )}
        </div>

        <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={handleTextureUpload} />

        {textureError && <p className="text-[10px] text-destructive">{t("This image could not be read.")}</p>}

        {textureUrl && (
          <Collapsible open={transformOpen} onOpenChange={setTransformOpen}>
            <CollapsibleTrigger className="flex w-full items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors">
              <ChevronDown className={`h-3.5 w-3.5 transition-transform ${transformOpen ? "rotate-0" : "-rotate-90"}`} />
              {t("Transform")}</CollapsibleTrigger>
            <CollapsibleContent className="space-y-3 pt-3">
              {[
                { label: "Repeat X", key: "repeatX" as const, min: 0.1, max: 5, step: 0.05, format: (v: number) => `${v.toFixed(2)}x` },
                { label: "Repeat Y", key: "repeatY" as const, min: 0.1, max: 5, step: 0.05, format: (v: number) => `${v.toFixed(2)}x` },
                { label: "Rotation", key: "rotation" as const, min: -Math.PI, max: Math.PI, step: 0.01, format: (v: number) => `${((v * 180) / Math.PI).toFixed(0)}\u00B0` },
                { label: "Offset X", key: "offsetX" as const, min: -2, max: 2, step: 0.01, format: (v: number) => v.toFixed(2) },
                { label: "Offset Y", key: "offsetY" as const, min: -2, max: 2, step: 0.01, format: (v: number) => v.toFixed(2) },
              ].map(({ label, key, min, max, step, format }) => (
                <div key={key} className="space-y-2">
                  <div className="flex justify-between">
                    <Label className="text-xs">{t(label)}</Label>
                    <span className="text-xs text-muted-foreground font-mono">{format(textureSettings[key])}</span>
                  </div>
                  <Slider aria-label={t(label)} value={[textureSettings[key]]} onValueChange={([v]) => updateTexture({ [key]: v })} min={min} max={max} step={step} />
                </div>
              ))}
            </CollapsibleContent>
          </Collapsible>
        )}
      </Section>

      {/* 6. Animation */}
      <Section icon={Play} title={t("Animation and effects")} open={openSection === "animation"} onToggle={() => toggleSection("animation")}>
        <div className="space-y-2">
          <select
            value={animate}
            onChange={(e) => onChange({ [project.inputTab === "build" ? "buildAnimate" : "animate"]: e.target.value as AnimationType })}
            className="w-full h-8 rounded-md border border-input bg-background/30 px-3 pr-8 text-xs ring-offset-background focus:outline-none focus:ring-1 focus:ring-ring appearance-none bg-no-repeat bg-[right_8px_center] bg-[length:12px]"
            style={{ backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%239ca3af' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E")` }}
          >
            {ANIMATION_OPTIONS.filter(({ value }) => value !== "assemble" || project.inputTab === "build" || animate === value).map((opt) => (
              <option key={opt.value} value={opt.value}>
                {t(opt.label)}
              </option>
            ))}
          </select>
        </div>

        {animate === "assemble" && (
          <p className="text-[11px] text-muted-foreground">{t("Each part lands in turn, from the ground up. A painted or bent object only turns.")}</p>
        )}

        {animate === "rise" && (
          <p className="text-[11px] text-muted-foreground">{t("Starts as the flat picture, then gains its thickness. Record a loop in Video to show both.")}</p>
        )}

        {animate !== "none" && (
          <>
            <div className="flex items-center justify-between">
              <Label htmlFor="paused" className="text-xs cursor-pointer">{t("Paused")}</Label>
              <Switch id="paused" checked={paused} onCheckedChange={onPausedChange} />
            </div>

            <div className="space-y-2">
              <div className="flex justify-between">
                <Label className="text-xs font-medium text-muted-foreground">{t("Speed")}</Label>
                <span className="text-xs text-muted-foreground font-mono">{animateSpeed.toFixed(1)}x</span>
              </div>
              <Slider aria-label={t("Speed")} value={[animateSpeed]} onValueChange={([v]) => onChange({ animateSpeed: v })} min={0.1} max={5} step={0.1} />
            </div>

            {["spin", "spinFloat", "wobble", "swing", "flip", "tumble", "orbit", "rise", "assemble"].includes(animate) && (
              <div className="flex items-center justify-between">
                <Label htmlFor="reverse" className="text-xs cursor-pointer">{t("Reverse Direction")}</Label>
                <Switch id="reverse" checked={animateReverse} onCheckedChange={(v) => onChange({ animateReverse: v })} />
              </div>
            )}
          </>
        )}

        <EffectSettings project={project} onChange={onChange} />
        {animate === "none" && project.effect !== "none" && (
          <div className="flex items-center justify-between">
            <Label htmlFor="paused-effect" className="text-xs cursor-pointer">{t("Paused")}</Label>
            <Switch id="paused-effect" checked={paused} onCheckedChange={onPausedChange} />
          </div>
        )}
      </Section>

      {/* 7. Interaction */}
      <Section icon={MousePointer} title={t("Interaction")} open={openSection === "interaction"} onToggle={() => toggleSection("interaction")}>
        <div className="flex items-center justify-between">
          <Label htmlFor="cursor-orbit" className="text-xs cursor-pointer">{t("Follow Cursor")}</Label>
          <Switch id="cursor-orbit" checked={cursorOrbit} onCheckedChange={(v) => onChange({ cursorOrbit: v })} />
        </div>
        {cursorOrbit && (
          <div className="space-y-2">
            <div className="flex justify-between">
              <Label className="text-xs font-medium text-muted-foreground">{t("Strength")}</Label>
              <span className="text-xs text-muted-foreground font-mono">{orbitStrength.toFixed(2)}</span>
            </div>
            <Slider aria-label={t("Strength")} value={[orbitStrength]} onValueChange={([v]) => onChange({ orbitStrength: v })} min={0.01} max={0.5} step={0.01} />
          </div>
        )}
        <div className="flex items-center justify-between">
          <Label htmlFor="reset-idle" className="text-xs cursor-pointer">{t("Reset on Idle")}</Label>
          <Switch id="reset-idle" checked={resetOnIdle} onCheckedChange={(v) => onChange({ resetOnIdle: v })} />
        </div>
        {resetOnIdle && (
          <div className="space-y-2">
            <div className="flex justify-between">
              <Label className="text-xs font-medium text-muted-foreground">{t("Delay")}</Label>
              <span className="text-xs text-muted-foreground font-mono">{resetDelay.toFixed(1)}s</span>
            </div>
            <Slider aria-label={t("Delay")} value={[resetDelay]} onValueChange={([v]) => onChange({ resetDelay: v })} min={0.5} max={10} step={0.5} />
          </div>
        )}
      </Section>

      {/* 8. Lighting */}
      <Section icon={Sun} title={t("Lighting")} open={openSection === "lighting"} onToggle={() => toggleSection("lighting")} onOpenChange={onLightingSectionChange}>
        <div className="space-y-2">
          <div className="flex justify-between">
            <Label className="text-xs font-medium text-muted-foreground">{t("Key Light X")}</Label>
            <span className="text-xs text-muted-foreground font-mono">{lightSettings.keyX.toFixed(1)}</span>
          </div>
          <Slider aria-label={t("Key Light X")} value={[lightSettings.keyX]} onValueChange={([v]) => onLightSettingsChange({ ...lightSettings, keyX: v })} min={-10} max={10} step={0.5} />
        </div>

        <div className="space-y-2">
          <div className="flex justify-between">
            <Label className="text-xs font-medium text-muted-foreground">{t("Key Light Y")}</Label>
            <span className="text-xs text-muted-foreground font-mono">{lightSettings.keyY.toFixed(1)}</span>
          </div>
          <Slider aria-label={t("Key Light Y")} value={[lightSettings.keyY]} onValueChange={([v]) => onLightSettingsChange({ ...lightSettings, keyY: v })} min={-10} max={10} step={0.5} />
        </div>

        <div className="space-y-2">
          <div className="flex justify-between">
            <Label className="text-xs font-medium text-muted-foreground">{t("Key Light Z")}</Label>
            <span className="text-xs text-muted-foreground font-mono">{lightSettings.keyZ.toFixed(1)}</span>
          </div>
          <Slider aria-label={t("Key Light Z")} value={[lightSettings.keyZ]} onValueChange={([v]) => onLightSettingsChange({ ...lightSettings, keyZ: v })} min={-10} max={10} step={0.5} />
        </div>

        <div className="space-y-2">
          <div className="flex justify-between">
            <Label className="text-xs font-medium text-muted-foreground">{t("Key Intensity")}</Label>
            <span className="text-xs text-muted-foreground font-mono">{lightSettings.keyIntensity.toFixed(1)}</span>
          </div>
          <Slider aria-label={t("Key Intensity")} value={[lightSettings.keyIntensity]} onValueChange={([v]) => onLightSettingsChange({ ...lightSettings, keyIntensity: v })} min={0} max={5} step={0.1} />
        </div>

        <div className="space-y-2">
          <div className="flex justify-between">
            <Label className="text-xs font-medium text-muted-foreground">{t("Ambient")}</Label>
            <span className="text-xs text-muted-foreground font-mono">{lightSettings.ambientIntensity.toFixed(2)}</span>
          </div>
          <Slider aria-label={t("Ambient")} value={[lightSettings.ambientIntensity]} onValueChange={([v]) => onLightSettingsChange({ ...lightSettings, ambientIntensity: v })} min={0} max={2} step={0.05} />
        </div>

        <div className="flex items-center justify-between pt-1">
          <Label htmlFor="shadow" className="text-xs cursor-pointer">{t("Shadows")}</Label>
          <Switch id="shadow" checked={lightSettings.shadowEnabled} onCheckedChange={(checked) => onLightSettingsChange({ ...lightSettings, shadowEnabled: checked })} />
        </div>
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <Label htmlFor="studio" className="text-xs cursor-pointer">{t("Studio rendering")}</Label>
            <Switch id="studio" aria-describedby="studio-hint" checked={studio} onCheckedChange={(checked) => onChange({ studio: checked })} />
          </div>
          <p id="studio-hint" className="text-[11px] text-muted-foreground">{t("Real shadows and darker hollows. The image gets finer once nothing moves.")}</p>
        </div>
      </Section>

      {/* 9. Project */}
      <Section icon={FolderOpen} title={t("Project")} open={openSection === "project"} onToggle={() => toggleSection("project")}>
        <p className="text-[11px] text-muted-foreground">
          {isDesktop
            ? t("Your work is saved automatically and comes back at the next start. Save a file to back it up or share it.")
            : t("The page starts over when it is reloaded. Save a file to keep your project or share it.")}</p>
        <div className="grid grid-cols-3 gap-2">
          <Button variant="outline" size="sm" className="text-xs gap-1.5" onClick={onSaveProject}>
            <Save className="h-3.5 w-3.5" />
            {t("Save")}</Button>
          <Button variant="outline" size="sm" className="text-xs gap-1.5" onClick={() => projectInputRef.current?.click()}>
            <FolderOpen className="h-3.5 w-3.5" />
            {t("Open file")}</Button>
          <Button variant="outline" size="sm" className="text-xs gap-1.5" onClick={onNewProject}>
            <FilePlus className="h-3.5 w-3.5" />
            {t("New")}</Button>
        </div>
        <input
          ref={projectInputRef}
          type="file"
          accept=".json"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) onOpenProject(file);
          }}
        />
        <Choice label={t("Sharpness")} value={sharp ? "sharp" : "normal"} options={SHARPNESS} onChange={(value) => onSharpChange(value === "sharp")} />
        <Choice label={t("Language")} value={language} options={LANGUAGES} onChange={setLanguage} />
        <Button variant="outline" size="sm" className="w-full text-xs gap-1.5" onClick={onShowTutorial}>
          <GraduationCap className="h-3.5 w-3.5" />
          {t("Tutorial and models")}
        </Button>
        <Button variant="outline" size="sm" className="w-full text-xs gap-1.5" onClick={onShowShortcuts}>
          <Keyboard className="h-3.5 w-3.5" />
          {t("Keyboard shortcuts (?)")}</Button>
        <Choice
          label={t("Look for new versions")} value={autoUpdate ? "auto" : "manual"} options={UPDATES}
          onChange={(value) => { setLooksByItself(value === "auto"); setAutoUpdate(value === "auto"); }}
        />
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" size="sm" className="text-xs gap-1.5" onClick={onShowNews}>
            <Sparkles className="h-3.5 w-3.5" />
            {t("What's new")}</Button>
          <Button variant="outline" size="sm" className="text-xs gap-1.5" onClick={onLookForUpdate}>
            <RefreshCw className="h-3.5 w-3.5" />
            {t("Look now")}</Button>
        </div>
        <p className="text-[11px] text-muted-foreground">
          {t("Utraxis 3D by benzoXdev")} · {APP_VERSION} ·{" "}
          <button type="button" onClick={() => setNotices(true)} className="underline underline-offset-2 hover:text-foreground">
            {t("Open source notices")}</button>
        </p>
        <NoticesDialog open={notices} onOpenChange={setNotices} />
      </Section>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// TexturePresetPicker -- grid of procedural texture thumbnails
// ---------------------------------------------------------------------------

function TexturePresetPicker({
  activeUrl,
  onSelect,
}: {
  activeUrl: string | null;
  onSelect: (url: string | null) => void;
}) {
  const t = useT();
  const [previews, setPreviews] = useState<Record<string, string>>({});

  useEffect(() => {
    const generated: Record<string, string> = {};
    texturePresets.forEach((preset) => {
      generated[preset.name] = preset.generate();
    });
    setPreviews(generated);
  }, []);

  return (
    <div className="flex flex-wrap gap-2">
      {texturePresets.map((preset) => {
        const previewUrl = previews[preset.name];
        const isActive = !!previewUrl && activeUrl === previewUrl;
        return (
          <Tooltip key={preset.name}>
            <TooltipTrigger asChild>
              <button
                onClick={() => {
                  if (!previewUrl) return;
                  onSelect(isActive ? null : previewUrl);
                }}
                className={`h-10 w-10 rounded-full overflow-hidden border border-white/10 transition-all hover:scale-110 ${isActive ? "ring-2 ring-primary" : ""} ${!previewUrl ? "bg-muted animate-pulse" : ""}`}
              >
                {previewUrl && <img src={previewUrl} alt={t(preset.name)} className="h-full w-full object-cover" />}
              </button>
            </TooltipTrigger>
            <TooltipContent side="top">{t(preset.name)}</TooltipContent>
          </Tooltip>
        );
      })}
    </div>
  );
}
