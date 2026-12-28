/**
 * =============================================================================
 * Text Input
 * =============================================================================
 *
 * Text-to-SVG input. Uses the engine's own font loader and text layout, so the
 * editor preview always matches the embedded component.
 */

"use client";

import "@/lib/offline";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { AlignCenter, AlignLeft, AlignRight, Upload } from "lucide-react";
import { fonts, loadFont, useFont, useTextSvg } from "utraxis3d/use-font";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Textarea } from "@/components/ui/textarea";
import { SymbolPicker } from "@/components/symbol-picker";
import { movePaint, moveStyles, readAsDataUrl, visibleText, type Project, type TextAlign } from "@/lib/project";
import { useT } from "@/lib/i18n";

// Preload the default font so it's ready before the user opens the text tab
if (typeof window !== "undefined") {
  loadFont("Rubik Mono One").catch(() => {});
}

const ALIGNMENTS: { value: TextAlign; icon: typeof AlignLeft; label: string }[] = [
  { value: "left", icon: AlignLeft, label: "Align left" },
  { value: "center", icon: AlignCenter, label: "Align center" },
  { value: "right", icon: AlignRight, label: "Align right" },
];

interface TextInputProps {
  project: Project;
  onChange: (patch: Partial<Project>) => void;
  onSvgChange: (svg: string) => void;
  active?: boolean;
  /** Shown under the text */
  children?: ReactNode;
}

/** ASCII art only lines up when every character has the same width */
const ASCII_FONT = "JetBrains Mono";

export function TextInput({ project, onChange, onSvgChange, active, children }: TextInputProps) {
  const t = useT();
  const { text, font: fontName, fontLabel, textAlign, letterSpacing, lineHeight } = project;
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const font = useFont(fontName, () => setError("This font could not be loaded."));
  const isCustomFont = !fonts.some((f) => f.name === fontName);

  const styles = project.partStyles.text;
  const svg = useTextSvg(visibleText(text), font, { align: textAlign, letterSpacing, lineHeight, styles });

  useEffect(() => {
    if (svg || !text.trim()) onSvgChange(text.trim() ? svg : "");
  }, [svg, text, onSvgChange]);

  // Colors, places and paint stay on their letters
  const setText = (next: string, patch: Partial<Project> = {}) =>
    onChange({
      text: next,
      partStyles: { ...project.partStyles, text: moveStyles(text, next, styles) },
      ...(project.paint.text.length > 0 && { paint: { ...project.paint, text: movePaint(text, next, project.paint.text) } }),
      ...patch,
    });

  const insert = (characters: string) => {
    const input = inputRef.current;
    const from = input?.selectionStart ?? text.length;
    const to = input?.selectionEnd ?? text.length;
    setText(text.slice(0, from) + characters + text.slice(to));
    // Typing goes on after the new characters
    requestAnimationFrame(() => input?.setSelectionRange(from + characters.length, from + characters.length));
  };

  useEffect(() => {
    const input = inputRef.current;
    if (!active || !input) return;
    input.focus();
    // Browsers put the caret at the start
    input.setSelectionRange(input.value.length, input.value.length);
  }, [active]);

  const handleFontUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError(null);
    try {
      const url = await readAsDataUrl(file);
      await loadFont(url);
      onChange({ font: url, fontLabel: file.name });
    } catch {
      setError("This file is not a readable .ttf, .otf or .woff font.");
    }
  };

  return (
    <div className="space-y-3">
      <Textarea
        ref={inputRef}
        placeholder={t("Type something...")}
        value={text}
        rows={2}
        spellCheck={false}
        onChange={(e) => setText(e.target.value)}
        className={`min-h-14 max-h-40 resize-none text-xs ${fontName === ASCII_FONT ? "font-mono whitespace-pre" : ""}`}
      />
      {children}
      <div className="flex gap-1.5">
        <select
          aria-label={t("Font")}
          value={fontName}
          onChange={(e) => { setError(null); onChange({ font: e.target.value, fontLabel: "" }); }}
          className="min-w-0 flex-1 h-8 rounded-md border border-input bg-background/50 px-3 text-xs ring-offset-background focus:outline-none focus:ring-1 focus:ring-ring"
        >
          {isCustomFont && <option value={fontName}>{fontLabel || t("Custom font")}</option>}
          {fonts.map((f) => (
            <option key={f.name} value={f.name}>{f.name}</option>
          ))}
        </select>
        <SymbolPicker
          onInsert={insert}
          onAsciiArt={(art) => setText(art, {
            font: ASCII_FONT,
            fontLabel: "",
            textAlign: "left",
            letterSpacing: 0,
            partStyles: { ...project.partStyles, text: {} },
          })}
        />
        <Button variant="outline" size="sm" className="h-8 w-8 p-0" title={t("Upload a font")} onClick={() => fileRef.current?.click()}>
          <Upload className="h-3.5 w-3.5" />
        </Button>
        <input ref={fileRef} type="file" accept=".ttf,.otf,.woff" className="hidden" onChange={handleFontUpload} />
      </div>
      <div className="flex items-center gap-3">
        <div className="flex gap-1">
          {ALIGNMENTS.map(({ value, icon: Icon, label }) => (
            <Button
              key={value}
              variant={textAlign === value ? "default" : "outline"}
              size="sm"
              className="h-7 w-7 p-0"
              title={t(label)}
              onClick={() => onChange({ textAlign: value })}
            >
              <Icon className="h-3.5 w-3.5" />
            </Button>
          ))}
        </div>
        <div className="flex-1 space-y-1.5">
          <div className="flex justify-between">
            <Label className="text-[10px] text-muted-foreground">{t("Spacing")}</Label>
            <span className="text-[10px] text-muted-foreground font-mono">{letterSpacing.toFixed(2)}</span>
          </div>
          <Slider aria-label={t("Spacing")} value={[letterSpacing]} onValueChange={([v]) => onChange({ letterSpacing: v })} min={-0.1} max={0.5} step={0.01} />
        </div>
      </div>
      {text.trim().includes("\n") && (
        <div className="space-y-1.5">
          <div className="flex justify-between">
            <Label className="text-[10px] text-muted-foreground">{t("Line height")}</Label>
            <span className="text-[10px] text-muted-foreground font-mono">{lineHeight.toFixed(2)}</span>
          </div>
          <Slider aria-label={t("Line height")} value={[lineHeight]} onValueChange={([v]) => onChange({ lineHeight: v })} min={0.6} max={2} step={0.05} />
        </div>
      )}
      {error && <p className="text-[10px] text-destructive">{t(error)}</p>}
      {!font && !error && (
        <p className="text-[10px] text-muted-foreground animate-pulse">{t("Loading font...")}</p>
      )}
    </div>
  );
}
