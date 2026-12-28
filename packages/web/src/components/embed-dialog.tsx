/**
 * =============================================================================
 * Embed Dialog
 * =============================================================================
 *
 * Dialog that generates copyable embed code for the current editor state.
 * Styled as numbered installation steps with syntax-highlighted code blocks.
 */

"use client";

import { useState, useMemo } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { defaultProps } from "utraxis3d/types";
import { defaultMosaic } from "utraxis3d/mosaic";
import { defaultPlate } from "utraxis3d/plate";
import { defaultCopies, defaultShape, resolveCopies, resolveShape } from "utraxis3d/arrange";
import { materialPresets } from "@/lib/types";
import { backdropKind, backdropStyle } from "@/lib/backdrop";
import { animationOf, visibleText, type Project } from "@/lib/project";
import { useT } from "@/lib/i18n";
import { APP_VERSION } from "@/lib/updates";

interface EmbedDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  project: Project;
  activeSvg: string;
}

/** Uploaded files only exist in this browser, so the code points to a path to fill in. */
const isUpload = (url: string) => url.startsWith("data:") || url.startsWith("blob:");

/** Images and models are files, so the code points to where they should be hosted. */
const fileKindOf = (p: Project) => (p.inputTab === "file" ? p.fileKind : "svg");
const publicPath = (name: string, fallback: string) => `/${encodeURIComponent(name || fallback)}`;

/** Only props that differ from the engine's defaults are written out. */
export function generateProps(p: Project): string {
  const lines: string[] = [];
  const kind = fileKindOf(p);
  const add = (name: string, value: unknown, fallback?: unknown) => {
    if (JSON.stringify(value) === JSON.stringify(fallback)) return;
    if (value === true) lines.push(`  ${name}`);
    // Plain strings can be attributes; anything needing an escape becomes an expression
    else if (typeof value === "string" && !/["\\\n{}<>&]/.test(value)) lines.push(`  ${name}="${value}"`);
    else lines.push(`  ${name}={${JSON.stringify(value)}}`);
  };

  if (p.inputTab === "text") {
    add("text", visibleText(p.text));
    add("font", isUpload(p.font) ? `/fonts/${p.fontLabel || "your-font.ttf"}` : p.font, defaultProps.font);
    add("textAlign", p.textAlign, defaultProps.textAlign);
    add("letterSpacing", round(p.letterSpacing), defaultProps.letterSpacing);
    add("lineHeight", round(p.lineHeight), defaultProps.lineHeight);
  } else if (p.inputTab === "build") {
    add("solids", p.solids);
  } else if (kind === "model") {
    add("model", publicPath(p.fileName, "model.glb"));
    const { x, y, z } = p.modelTurns;
    add("modelRotation", [x, y, z].map((turns) => round((turns * Math.PI) / 2, 4)), defaultProps.modelRotation);
  } else if (kind === "image") {
    add("image", publicPath(p.fileName, "image.png"));
    add("imageMode", p.imageMode, defaultProps.imageMode);
    if ((p.imageMode === "shape" || p.imageMode === "photo") && p.imageThreshold >= 0) add("imageThreshold", round(p.imageThreshold));
    if (p.imageMode !== "colors") add("imageInvert", p.imageInvert, defaultProps.imageInvert);
    if (p.imageMode === "colors") {
      add("imageColors", p.imageColors, defaultProps.imageColors);
      add("imageBackground", p.imageBackground, defaultProps.imageBackground);
    }
  } else {
    lines.push(`  svg={mySvg}`);
  }

  const isRelief = kind === "image" && p.imageMode === "relief";
  if (kind !== "model" && p.inputTab !== "build") {
    add("depth", round(p.depth), defaultProps.depth);
    add("smoothness", round(p.smoothness), defaultProps.smoothness);
    if (p.bevel >= 0 && !isRelief) add("bevel", round(p.bevel));
    if (!isRelief) add("edge", p.edge, "round");
    if (!isRelief && p.plate.style !== "none") {
      add("plate", { style: p.plate.style, ...Object.fromEntries(Object.entries(p.plate).filter(([key, value]) => defaultPlate[key as keyof typeof defaultPlate] !== value)) });
    }
  }
  add("color", p.color, defaultProps.color);
  // Text shows its emoji in color by default
  if (kind !== "image" || isRelief) add("svgColors", p.svgColors, p.inputTab === "text" || defaultProps.svgColors);
  add("partStyles", p.partStyles[p.inputTab], {});
  if (p.mosaic) {
    const changed = Object.entries(p.mosaicSettings).filter(([key, value]) => defaultMosaic[key as keyof typeof defaultMosaic] !== value);
    add("mosaic", changed.length > 0 ? Object.fromEntries(changed) : true);
  }
  const changedFrom = <T extends object>(settings: T, defaults: T) =>
    Object.fromEntries(Object.entries(settings).filter(([key, value]) => defaults[key as keyof T] !== value));
  if (resolveShape(p.shape)) {
    // Text keeps its letters straight by default
    add("shape", changedFrom(p.shape, { ...defaultShape, keepParts: p.inputTab === "text" }));
  }
  if (resolveCopies(p.copies)) add("copies", changedFrom(p.copies, { ...defaultCopies, layout: "none" }));
  // Brush strokes are long: they get their own constant above the component
  if (p.paint[p.inputTab].length > 0) lines.push("  paint={paint}");
  add("toneMapping", p.toneMapping, defaultProps.toneMapping);
  // A gradient, pattern or picture is the background of an element around the scene
  if (!p.transparentBg && backdropKind(p.backdrop) === "color") add("background", p.bgColor);

  const m = p.materialSettings;
  const preset = materialPresets[m.preset];
  add("material", m.preset, defaultProps.material);
  add("metalness", round(m.metalness), preset.metalness);
  add("roughness", round(m.roughness), preset.roughness);
  add("opacity", round(m.opacity), preset.opacity);
  add("wireframe", m.wireframe, defaultProps.wireframe);
  if (p.finish !== "none") {
    add("finish", p.finish);
    add("finishScale", round(p.finishScale), 1);
    add("finishStrength", round(p.finishStrength), 0.6);
  }
  if (p.effect !== "none") {
    add("effect", p.effect);
    add("effectStrength", round(p.effectStrength), 0.5);
  }

  if (p.textureUrl) {
    const t = p.textureSettings;
    add("texture", isUpload(p.textureUrl) ? "/your-texture.png" : p.textureUrl);
    const repeat = [round(t.repeatX), round(t.repeatY)];
    add("textureRepeat", repeat[0] === repeat[1] ? repeat[0] : repeat, defaultProps.textureRepeat);
    add("textureRotation", round(t.rotation), defaultProps.textureRotation);
    add("textureOffset", [round(t.offsetX), round(t.offsetY)], defaultProps.textureOffset);
  }

  const animate = animationOf(p);
  if (animate !== "none") {
    add("animate", animate);
    add("animateSpeed", round(p.animateSpeed), 1);
    add("animateReverse", p.animateReverse, false);
  }

  add("zoom", p.zoom, defaultProps.zoom);
  add("cursorOrbit", p.cursorOrbit, defaultProps.cursorOrbit);
  if (p.cursorOrbit) add("orbitStrength", round(p.orbitStrength), defaultProps.orbitStrength);
  add("resetOnIdle", p.resetOnIdle, defaultProps.resetOnIdle);
  if (p.resetOnIdle) add("resetDelay", p.resetDelay, defaultProps.resetDelay);

  const l = p.lightSettings;
  add("lightPosition", [l.keyX, l.keyY, l.keyZ], defaultProps.lightPosition);
  add("lightIntensity", round(l.keyIntensity), defaultProps.lightIntensity);
  add("ambientIntensity", round(l.ambientIntensity), defaultProps.ambientIntensity);
  add("shadow", l.shadowEnabled, defaultProps.shadow);
  add("studio", p.studio, defaultProps.studio);
  if (p.inputTab === "build") add("explode", p.explode, defaultProps.explode);

  return lines.join("\n");
}

/** The package, with the libraries that it leaves to the project */
const INSTALL = `npm install https://github.com/benzoXdev809/utraxis-3d/releases/download/v${APP_VERSION}/utraxis3d-${APP_VERSION}.tgz three @react-three/fiber @react-three/drei`;

/** The whole code to copy: imports, constants and the component. */
export function generateSnippet(project: Project, activeSvg: string): string {
  const strokes = project.paint[project.inputTab];
  const importLine = strokes.length > 0 ? `import { Utraxis3D, type PaintOp } from "utraxis3d";` : `import { Utraxis3D } from "utraxis3d";`;
  const constants = strokes.length > 0 ? `\n\nconst paint: PaintOp[] = ${JSON.stringify(strokes)};` : "";
  const scene = `<Utraxis3D\n${generateProps(project)}\n/>`;
  const embedCode = !project.transparentBg && backdropKind(project.backdrop) !== "color"
    ? `<div style={${JSON.stringify({ ...backdropStyle(project.bgColor, project.backdrop, "/background.jpg"), width: "100%", height: 480 })}}>\n${scene.replace(/^/gm, "  ")}\n</div>`
    : scene;
  if (project.inputTab === "text" || project.inputTab === "build" || fileKindOf(project) !== "svg") return `${importLine}${constants}\n\n${embedCode}`;
  const escaped = activeSvg.replace(/[\\`]|\$(?=\{)/g, "\\$&");
  return `${importLine}${constants}\n\nconst mySvg = \`${escaped}\`;\n\n${embedCode}`;
}

function round(n: number, digits = 2): number {
  return Math.round(n * 10 ** digits) / 10 ** digits;
}

function formatCode(code: string) {
  return code.split("\n").map((line, i) => (
    <span key={i} className="block">
      <span className="inline-block w-7 text-right mr-4 text-white/20 select-none">{i + 1}</span>
      {line}
    </span>
  ));
}

function Step({ number, title, children }: { number: number; title: string; children: React.ReactNode }) {
  return (
    <div className="pb-4 min-w-0">
      <div className="flex items-center gap-2.5 mb-2">
        <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/5 text-[10px] font-medium text-foreground/70">{number}</span>
        <span className="text-sm text-foreground/80">{title}</span>
      </div>
      {children}
    </div>
  );
}

function CodeBlock({ code, label, onCopy, copied, lineNumbers = true }: { code: string; label: string; onCopy: () => void; copied: boolean; lineNumbers?: boolean }) {
  return (
    <div className="rounded-lg border border-white/[0.1] bg-black/70 overflow-hidden mt-2 min-w-0">
      {label && (
        <div className="flex items-center justify-between px-4 py-2 border-b border-white/[0.15]">
          <span className="text-[11px] text-white/40 font-mono">{label}</span>
          <Button
            variant="ghost"
            size="icon"
            className="h-6 w-6 text-white/40 hover:text-white/70 hover:bg-white/5"
            onClick={onCopy}
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
          </Button>
        </div>
      )}
      <pre className="p-4 text-[11px] leading-relaxed font-mono overflow-auto max-h-56 whitespace-pre w-0 min-w-full">
        {lineNumbers ? formatCode(code) : code}
      </pre>
    </div>
  );
}

export function EmbedDialog({ open, onOpenChange, project, activeSvg }: EmbedDialogProps) {
  const t = useT();
  const [copied, setCopied] = useState<string | null>(null);
  const isTextMode = project.inputTab === "text";
  const fileKind = fileKindOf(project);

  const fullSnippet = useMemo(
    () => (open ? generateSnippet(project, activeSvg) : ""),
    [open, project, activeSvg]
  );

  const needsUpload =
    fileKind !== "svg" || (!project.transparentBg && backdropKind(project.backdrop) === "image") ||
    (!!project.textureUrl && isUpload(project.textureUrl)) || (isTextMode && isUpload(project.font));

  const handleCopy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
    }
    setCopied(label);
    setTimeout(() => setCopied(null), 2000);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg bg-card/70 backdrop-blur-xl border-white/[0.06] shadow-[0_8px_32px_oklch(0_0_0/0.4)]">
        <DialogHeader>
          <DialogTitle className="text-base font-semibold">{t("Embed")}</DialogTitle>
          <DialogDescription className="sr-only">{t("The code that shows this scene on a website.")}</DialogDescription>
        </DialogHeader>

        <div className="mt-1">
          <Step number={1} title={t("Install the package")}>
            <CodeBlock
              code={INSTALL}
              label={t("Terminal")}
              onCopy={() => handleCopy(INSTALL, "npm")}
              copied={copied === "npm"}
              lineNumbers={false}
            />
            <p className="mt-2 text-[11px] text-muted-foreground">
              {t("Your project needs React 19.")}</p>
          </Step>

          <Step number={2} title={isTextMode ? t("Add the component to your project") : t("Copy and paste into your component")}>
            <CodeBlock
              code={fullSnippet}
              label={t("your-component.tsx")}
              onCopy={() => handleCopy(fullSnippet, "code")}
              copied={copied === "code"}
            />
            {needsUpload && (
              <p className="mt-2 text-[11px] text-muted-foreground">
                {t("Your uploaded files are not included. Add them to your public folder and check their paths.")}
                {backdropKind(project.backdrop) === "image" && project.backdrop.blur > 0 && t(" The background blur is not part of the code.")}
              </p>
            )}
          </Step>

        </div>
      </DialogContent>
    </Dialog>
  );
}
