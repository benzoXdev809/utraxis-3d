/**
 * =============================================================================
 * Setting Rows
 * =============================================================================
 *
 * The rows that settings sections are made of: a named slider, a named list,
 * a color and a group that opens and closes.
 */

"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useT } from "@/lib/i18n";

export function Choice<T extends string>({ label, value, options, onChange }: {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}) {
  const t = useT();
  return (
    <div className="flex items-center justify-between gap-3">
      <Label className="text-xs">{label}</Label>
      <Select value={value} onValueChange={(v) => onChange(v as T)}>
        <SelectTrigger size="sm" className="w-32 text-xs" aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent position="popper" className="z-[80]">
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value} className="text-xs">{t(option.label)}</SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

export function Amount({ label, value, shown, min, max, step, onChange }: {
  label: string;
  value: number;
  shown: string;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
}) {
  return (
    <div className="space-y-2">
      <div className="flex justify-between">
        <Label className="text-xs font-medium text-muted-foreground">{label}</Label>
        <span className="text-xs text-muted-foreground font-mono">{shown}</span>
      </div>
      <Slider aria-label={label} value={[value]} onValueChange={([v]) => onChange(v)} min={min} max={max} step={step} />
    </div>
  );
}

export function Swatch({ label, value, onChange }: { label: string; value: string; onChange: (color: string) => void }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-xs">{label}</span>
      <span className="relative h-7 w-16 overflow-hidden rounded-md border border-white/30" style={{ backgroundColor: value }}>
        <input type="color" aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
      </span>
    </div>
  );
}

/** Keeps a long section short: `open` says how it starts */
export function Group({ title, open: initial = false, children }: { title: string; open?: boolean; children: React.ReactNode }) {
  const [open, setOpen] = useState(initial);
  return (
    <div className="space-y-3">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
      >
        <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? "" : "-rotate-90"}`} />
        {title}
      </button>
      {open && children}
    </div>
  );
}
