/**
 * =============================================================================
 * Build Panel
 * =============================================================================
 *
 * The Shapes tool: add basic solids, dig holes, hollow them into tubes and
 * boxes, and set their place, size and angle in millimetres.
 */

"use client";

import { useMemo, useState } from "react";
import {
  Bolt, Box, CircleDashed, Cog, Cone, Copy, Cylinder, DoorOpen, Drill, Eye, EyeOff, Globe, Hexagon,
  Lock, LockOpen, Pencil, Pyramid, Sunrise, Torus, Trash2, TriangleRight, Type,
  type LucideIcon,
} from "lucide-react";
import { gearModule, MAX_SOLIDS, OPENINGS, SIDES, SOLID_SIZE, thickestWall } from "utraxis3d/solids";
import type { SolidShape } from "utraxis3d/types";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { addSolid, alignSolid, changeSolid, copySolid, digHole, linkSolids, nearestSolids, repeatedParts, repeatSolid, solidName, unlinkSolid, type AddKind } from "@/lib/solids";
import { useT } from "@/lib/i18n";

const KINDS: { kind: AddKind; label: string; icon: LucideIcon }[] = [
  { kind: "box", label: "Box", icon: Box },
  { kind: "cylinder", label: "Cylinder", icon: Cylinder },
  { kind: "tube", label: "Tube", icon: CircleDashed },
  { kind: "sphere", label: "Sphere", icon: Globe },
  { kind: "cone", label: "Cone", icon: Cone },
  { kind: "pyramid", label: "Pyramid", icon: Pyramid },
  { kind: "prism", label: "Prism", icon: Hexagon },
  { kind: "torus", label: "Ring", icon: Torus },
  { kind: "wedge", label: "Wedge", icon: TriangleRight },
  { kind: "gear", label: "Gear", icon: Cog },
  { kind: "arch", label: "Arch", icon: DoorOpen },
  { kind: "dome", label: "Dome", icon: Sunrise },
  { kind: "screw", label: "Screw", icon: Bolt },
];

const OPENING_NAMES = { closed: "Closed", top: "Open top", through: "Both ends" } as const;
/** What `sides` counts for each kind */
const COUNT_NAMES: Partial<Record<SolidShape["kind"], string>> = { gear: "Teeth", screw: "Turns" };
/** Kinds that have a rounding, and what it is called */
const ROUND_NAMES: Partial<Record<SolidShape["kind"], string>> = { box: "Rounded edges", cylinder: "Rounded edges", arch: "Pointed to round" };

/** Drawings from the other tools that can become a solid */
export interface ArtSource {
  label: string;
  name: string;
  svg: string;
  icon: "text" | "drawing";
}

interface BuildPanelProps {
  solids: SolidShape[];
  selected: number | null;
  onSelect: (id: number | null) => void;
  onChange: (solids: SolidShape[]) => void;
  /** Removes a solid with its color and paint */
  onRemove: (id: number) => void;
  /** Own color of a solid, when it has one */
  colorOf: (solid: SolidShape) => string;
  onColor: (id: number, color: string) => void;
  onShowModels: () => void;
  art: ArtSource[];
  /** Width, depth and height of the result */
  size: [number, number, number] | null;
  /** Distance between the solids in the exploded view */
  explode: number;
  onExplode: (explode: number) => void;
}

const round = (value: number) => Math.round(value * 100) / 100;

/** A number that can be typed freely: it applies as soon as it makes sense */
function NumberField({ label, name, value, min, max, step = 1, onChange }: {
  label: string;
  name: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <label className="flex min-w-0 items-center gap-1 rounded-md border border-input bg-background/40 px-1.5">
      <span aria-hidden="true" className="text-[10px] text-muted-foreground">{label}</span>
      <input
        aria-label={name}
        type="number"
        inputMode="decimal"
        value={typed ?? String(round(value))}
        min={min}
        max={max}
        step={step}
        onChange={(e) => {
          setTyped(e.target.value);
          const next = e.target.valueAsNumber;
          if (Number.isFinite(next) && next >= min && next <= max) onChange(next);
        }}
        onBlur={() => setTyped(null)}
        className="h-7 w-full min-w-0 bg-transparent text-right font-mono text-[11px] outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
      />
    </label>
  );
}

function Row({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between">
        <span className="text-[10px] font-medium text-muted-foreground">{title}</span>
        {hint && <span className="text-[10px] text-muted-foreground">{hint}</span>}
      </div>
      <div className="grid grid-cols-3 gap-1">{children}</div>
    </div>
  );
}

const AXES = [["X", "text-[#ff4d5e]"], ["Y", "text-[#5ccf3f]"], ["Z", "text-[#3d8bff]"]] as const;

function AssemblyTools({ solid, solids, onReplace }: {
  solid: SolidShape;
  solids: SolidShape[];
  onReplace: (solids: SolidShape[]) => void;
}) {
  const t = useT();
  const [referenceId, setReferenceId] = useState("");
  // Made when another part is chosen, not at each step of a drag
  const choices = useMemo(
    () => nearestSolids(solids, solid.id).map((entry) => ({ id: entry.id, name: solidName(entry, solids.indexOf(entry), t) })),
    [solid.id, solid.assembly, solids.length, t], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const reference = choices.find((entry) => String(entry.id) === referenceId) ?? choices[0];
  const count = solid.assembly === undefined ? 0 : solids.filter((entry) => entry.assembly === solid.assembly).length;
  if (!reference && count < 2) return null;

  return (
    <fieldset className="grid gap-2 rounded-lg border border-border px-2 pb-2">
      <legend className="px-1 text-xs font-medium">{t("Assembly")}</legend>
      {count > 1 && (
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] text-muted-foreground">{t("{count} linked parts", { count })}</span>
          <Button variant="ghost" size="sm" className="h-7" onClick={() => onReplace(unlinkSolid(solids, solid.id))}>
            {t("Unlink")}
          </Button>
        </div>
      )}
      {reference && (
        <>
          <label className="grid gap-1 text-[11px] text-muted-foreground">
            {t("Reference part")}
            <select className="h-8 w-full rounded-md border border-input bg-card px-2 text-foreground"
              value={String(reference.id)} onChange={(event) => setReferenceId(event.target.value)}>
              {choices.map((entry) => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
            </select>
          </label>
          <div className="grid grid-cols-3 gap-1">
            <Button variant="outline" size="sm" className="h-8 px-1 text-[11px]" onClick={() => onReplace(alignSolid(solids, solid.id, reference.id, false))}>
              {t("Center XY")}
            </Button>
            <Button variant="outline" size="sm" className="h-8 px-1 text-[11px]" onClick={() => onReplace(alignSolid(solids, solid.id, reference.id, true))}>
              {t("Stack")}
            </Button>
            <Button variant="outline" size="sm" className="h-8 px-1 text-[11px]" onClick={() => onReplace(linkSolids(solids, solid.id, reference.id))}>
              {t("Link")}
            </Button>
          </div>
        </>
      )}
    </fieldset>
  );
}

/** The most copies made at once */
const MOST_COPIES = 72;

function RepeatTools({ solid, solids, onReplace }: {
  solid: SolidShape;
  solids: SolidShape[];
  onReplace: (solids: SolidShape[]) => void;
}) {
  const t = useT();
  const [layout, setLayout] = useState<"line" | "circle">("line");
  const [count, setCount] = useState(6);
  const [step, setStep] = useState<[number, number, number]>([round(solid.size[0] + 5), 0, 0]);
  const [center, setCenter] = useState<[number, number]>([0, 0]);
  const added = repeatedParts(solids, solid.id, count);
  const tooMany = solids.length + added > MAX_SOLIDS;
  const apply = () => {
    const result = repeatSolid(solids, solid.id, layout === "line" ? { layout, count, step } : { layout, count, center });
    if (result) onReplace(result.solids);
  };
  return (
    <fieldset className="grid gap-2 rounded-lg border border-border px-2 pb-2">
      <legend className="px-1 text-xs font-medium">{t("Repeat")}</legend>
      <div className="grid grid-cols-2 gap-1" role="group" aria-label={t("Layout of the copies")}>
        {([["line", "In a line"], ["circle", "In a circle"]] as const).map(([value, label]) => (
          <Button key={value} variant={layout === value ? "default" : "outline"} size="sm" className="h-7 text-[11px]" aria-pressed={layout === value} onClick={() => setLayout(value)}>
            {t(label)}
          </Button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-1">
        <NumberField name={t("How many")} label="×" value={count} min={2} max={MOST_COPIES} onChange={(value) => setCount(Math.round(value))} />
        {layout === "circle" && <span className="self-center text-[10px] text-muted-foreground">{t("Around this point:")}</span>}
      </div>
      <div className={`grid gap-1 ${layout === "line" ? "grid-cols-3" : "grid-cols-2"}`}>
        {layout === "line"
          ? AXES.map(([axis], i) => (
            <NumberField key={axis} name={t("Step {axis}", { axis })} label={axis} value={step[i]} min={-SOLID_SIZE.max} max={SOLID_SIZE.max}
              onChange={(value) => setStep(step.map((v, k) => (k === i ? value : v)) as [number, number, number])} />
          ))
          : AXES.slice(0, 2).map(([axis], i) => (
            <NumberField key={axis} name={t("Middle {axis}", { axis })} label={axis} value={center[i]} min={-SOLID_SIZE.max} max={SOLID_SIZE.max}
              onChange={(value) => setCenter(center.map((v, k) => (k === i ? value : v)) as [number, number])} />
          ))}
      </div>
      <Button variant="outline" size="sm" className="h-7 text-xs" disabled={tooMany} onClick={apply}>
        {tooMany ? t("Too many parts") : t("Add {count} parts", { count: added })}
      </Button>
    </fieldset>
  );
}

function SolidSettings({ solid, index, color, onChange, onColor, onSelect, onReplace, onRemove, solids }: {
  solid: SolidShape;
  index: number;
  color: string;
  solids: SolidShape[];
  onChange: (change: Partial<SolidShape>) => void;
  onColor: (color: string) => void;
  onSelect: (id: number | null) => void;
  onReplace: (solids: SolidShape[]) => void;
  onRemove: () => void;
}) {
  const t = useT();
  const [locked, setLocked] = useState(false);
  const name = solidName(solid, index, t);
  const setAt = (axis: number, value: number) => onChange({ at: solid.at.map((v, i) => (i === axis ? value : v)) as SolidShape["at"] });
  const setTurn = (axis: number, value: number) => onChange({
    turn: (solid.turn ?? [0, 0, 0]).map((v, i) => (i === axis ? value : v)) as SolidShape["at"],
  });
  const setSize = (axis: number, value: number) => {
    const factor = value / solid.size[axis];
    onChange({
      size: solid.size.map((v, i) => (i === axis ? value
        : locked ? round(Math.min(SOLID_SIZE.max, Math.max(SOLID_SIZE.min, v * factor))) : v)) as SolidShape["size"],
    });
  };
  const open = (result: { solids: SolidShape[]; id: number } | null) => {
    if (!result) return;
    onReplace(result.solids);
    onSelect(result.id);
  };
  const thickest = round(thickestWall(solid));
  const hollow = !!solid.wall;
  const openings = OPENINGS[solid.kind];
  const counted = SIDES[solid.kind];
  const countName = COUNT_NAMES[solid.kind] ?? "Sides";
  const rounding = ROUND_NAMES[solid.kind];

  return (
    <div className="space-y-2 border-t border-white/[0.08] pt-2">
      <div className="flex items-center gap-1">
        <span className="min-w-0 flex-1 truncate text-xs font-medium" title={name}>{name}</span>
        {!solid.hole && (
          <span className="relative h-7 w-7 shrink-0 overflow-hidden rounded-md border border-white/20" style={{ backgroundColor: color }}>
            <input type="color" aria-label={t("Color of {name}", { name })} value={color} onChange={(e) => onColor(e.target.value)} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
          </span>
        )}
        <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={t("Duplicate")} title={t("Duplicate (Ctrl + D)")} onClick={() => open(copySolid(solids, solid.id))}>
          <Copy className="h-3.5 w-3.5" />
        </Button>
        <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={solid.hidden ? t("Show") : t("Hide")} onClick={() => onChange({ hidden: solid.hidden ? undefined : true })}>
          {solid.hidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
        </Button>
        <Button variant="ghost" size="icon" className="h-7 w-7" aria-label={t("Delete")} title={t("Delete (Del)")} onClick={onRemove}>
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-1" role="group" aria-label={t("Solid or hole")}>
        {[false, true].map((hole) => (
          <Button
            key={String(hole)}
            variant={!!solid.hole === hole ? "default" : "outline"}
            size="sm"
            className="h-7 text-xs"
            aria-pressed={!!solid.hole === hole}
            title={hole ? t("Digs into the solids it touches") : t("Adds material")}
            onClick={() => onChange({ hole: hole || undefined })}
          >
            {hole ? t("Hole") : t("Solid")}
          </Button>
        ))}
      </div>

      <Row title={t("Position (mm)")}>
        {AXES.map(([axis, tint], i) => (
          <NumberField key={axis} name={t("Position {axis}", { axis })} label={axis} value={solid.at[i]} min={-SOLID_SIZE.max} max={SOLID_SIZE.max} onChange={(v) => setAt(i, v)} />
        ))}
      </Row>

      <AssemblyTools solid={solid} solids={solids} onReplace={onReplace} />

      <div className="space-y-1">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-medium text-muted-foreground">{t("Size (mm)")}</span>
          <button
            type="button"
            aria-pressed={locked}
            onClick={() => setLocked(!locked)}
            className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground"
          >
            {locked ? <Lock className="h-3 w-3" /> : <LockOpen className="h-3 w-3" />}
            {t("Keep proportions")}
          </button>
        </div>
        <div className="grid grid-cols-3 gap-1">
          {(["Width", "Depth", "Height"] as const).map((label, i) => (
            <NumberField key={label} name={t(label)} label={AXES[i][0]} value={solid.size[i]} min={SOLID_SIZE.min} max={SOLID_SIZE.max} onChange={(v) => setSize(i, v)} />
          ))}
        </div>
      </div>

      <Row title={t("Rotation (°)")}>
        {AXES.map(([axis], i) => (
          <NumberField key={axis} name={t("Rotation {axis}", { axis })} label={axis} value={solid.turn?.[i] ?? 0} min={-360} max={360} step={15} onChange={(v) => setTurn(i, v)} />
        ))}
      </Row>

      {solid.kind !== "art" && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="solid-hollow" className="cursor-pointer text-xs">{t("Hollow")}</Label>
            <Switch id="solid-hollow" checked={hollow} onCheckedChange={(on) => onChange({ wall: on ? round(Math.min(3, thickest / 2)) : undefined })} />
          </div>
          {hollow && (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] text-muted-foreground">{t("Wall (mm)")}</span>
                <div className="w-20">
                  <NumberField name={t("Wall thickness")} label="" value={solid.wall!} min={0.4} max={Math.max(0.4, thickest)} step={0.5} onChange={(wall) => onChange({ wall })} />
                </div>
              </div>
              {openings && (
                <div className="grid auto-cols-fr grid-flow-col gap-1" role="group" aria-label={t("Opening")}>
                  {openings.map((value) => (
                    <Button
                      key={value}
                      variant={(solid.open ?? "closed") === value ? "default" : "outline"}
                      size="sm"
                      className="h-7 px-1 text-[11px]"
                      aria-pressed={(solid.open ?? "closed") === value}
                      onClick={() => onChange({ open: value })}
                    >
                      {t(value === "through" && openings.length === 2 ? "Open" : OPENING_NAMES[value])}
                    </Button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {rounding && (
        <div className="space-y-1">
          <div className="flex justify-between">
            <span className="text-[10px] text-muted-foreground">{t(rounding)}</span>
            <span className="font-mono text-[10px] text-muted-foreground">{Math.round((solid.round ?? 0) * 100)}%</span>
          </div>
          <Slider aria-label={t(rounding)} value={[solid.round ?? 0]} onValueChange={([v]) => onChange({ round: v || undefined })} min={0} max={1} step={0.05} />
        </div>
      )}

      {counted && (
        <div className="space-y-1">
          <div className="flex justify-between">
            <span className="text-[10px] text-muted-foreground">{t(countName)}</span>
            <span className="font-mono text-[10px] text-muted-foreground">{solid.sides ?? counted.usual}</span>
          </div>
          <Slider aria-label={t(countName)} value={[solid.sides ?? counted.usual]} onValueChange={([sides]) => onChange({ sides })} min={counted.min} max={counted.max} step={1} />
          {solid.kind === "gear" && (
            <p className="text-[10px] text-muted-foreground">
              {t("Module {value}: gears of the same module fit together.", { value: gearModule(solid).toFixed(2) })}
            </p>
          )}
        </div>
      )}

      <RepeatTools solid={solid} solids={solids} onReplace={onReplace} />

      {!solid.hole && (
        <Button variant="outline" size="sm" className="h-7 w-full gap-1.5 text-xs" onClick={() => open(digHole(solids, solid.id))}>
          <Drill className="h-3.5 w-3.5" />
          {t("Dig a hole through it")}</Button>
      )}
    </div>
  );
}

/** Past this many, the list is searched instead of read */
const LISTED = 40;

function SolidList({ solids, selected, onSelect, colorOf }: Pick<BuildPanelProps, "solids" | "selected" | "onSelect" | "colorOf">) {
  const t = useT();
  const [search, setSearch] = useState("");
  const named = solids.map((solid, i) => ({ solid, name: solidName(solid, i, t) }));
  const wanted = search.trim().toLowerCase();
  const found = wanted ? named.filter(({ name }) => name.toLowerCase().includes(wanted)) : named;
  const shown = found.filter(({ solid }, i) => i < LISTED || solid.id === selected);
  return (
    <div className="space-y-1">
      {solids.length > LISTED && (
        <input
          type="search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          aria-label={t("Search the parts")}
          placeholder={t("Search {count} parts", { count: solids.length })}
          className="h-7 w-full rounded-md border border-input bg-background/40 px-2 text-[11px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      )}
      <div className="flex max-h-20 flex-wrap gap-1 overflow-y-auto" role="group" aria-label={t("Solids")}>
        {shown.map(({ solid, name }) => (
          <button
            key={solid.id}
            type="button"
            aria-pressed={solid.id === selected}
            onClick={() => onSelect(solid.id === selected ? null : solid.id)}
            className={`flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] transition-colors ${
              solid.id === selected ? "border-primary bg-primary/20 text-foreground" : "border-white/10 text-muted-foreground hover:text-foreground"
            } ${solid.hole ? "border-dashed" : ""} ${solid.hidden ? "line-through opacity-60" : ""}`}
          >
            <span aria-hidden="true" className="h-2 w-2 rounded-full border border-white/20" style={{ backgroundColor: solid.hole ? "#ff4d5e" : colorOf(solid) }} />
            {name}
            {solid.hole && <span className="sr-only">{t(", hole")}</span>}
          </button>
        ))}
        {found.length > shown.length && (
          <span className="self-center text-[10px] text-muted-foreground">{t("and {count} more", { count: found.length - shown.length })}</span>
        )}
        {found.length === 0 && <span className="text-[10px] text-muted-foreground">{t("No part has this name.")}</span>}
      </div>
    </div>
  );
}

export function BuildPanel({ solids, selected, onSelect, onChange, onRemove, colorOf, onColor, art, size, onShowModels, explode, onExplode,
}: BuildPanelProps) {
  const t = useT();
  const add = (kind: AddKind, source?: ArtSource) => {
    const result = addSolid(solids, kind, source);
    if (!result) return;
    onChange(result.solids);
    onSelect(result.id);
  };
  const index = solids.findIndex((solid) => solid.id === selected);

  return (
    // On a phone it stops halfway, to leave the object and its handles in view
    <div className="max-h-[calc(100svh-11rem)] space-y-2 overflow-y-auto scrollbar-none max-sm:max-h-[42svh]">
      <Button variant="outline" size="sm" className="h-8 w-full" onClick={onShowModels}>
        {t("Try a demo")}
      </Button>
      <div className="grid grid-cols-5 gap-1" role="group" aria-label={t("Add a solid")}>
        {KINDS.map(({ kind, label, icon: Icon }) => (
          <Button key={kind} variant="outline" size="sm" className="h-11 flex-col gap-0.5 px-0 text-[10px] tracking-tight max-sm:text-[9px]" aria-label={t("Add {name}", { name: t(label).toLowerCase() })} onClick={() => add(kind)}>
            <Icon className="h-4 w-4" />
            {t(label)}
          </Button>
        ))}
        {art.map((source) => (
          <Button key={source.label} variant="outline" size="sm" className="h-11 flex-col gap-0.5 px-0 text-[10px] tracking-tight max-sm:text-[9px]" aria-label={t("Add {name}", { name: t(source.label).toLowerCase() })} disabled={!source.svg} onClick={() => add("art", source)}>
            {source.icon === "text" ? <Type className="h-4 w-4" /> : <Pencil className="h-4 w-4" />}
            {t(source.label)}
          </Button>
        ))}
      </div>

      {solids.length > 0 ? (
        <>
          <SolidList solids={solids} selected={selected} onSelect={onSelect} colorOf={colorOf} />
          {(solids.length > 1 || explode > 0) && (
            <div className="space-y-1">
              <div className="flex justify-between">
                <span className="text-[10px] text-muted-foreground">{t("Exploded view")}</span>
                <span className="font-mono text-[10px] text-muted-foreground">{Math.round(explode * 100)}%</span>
              </div>
              <Slider aria-label={t("Exploded view")} value={[explode]} onValueChange={([value]) => onExplode(value)} min={0} max={2} step={0.05} />
              {explode > 0 && <p className="text-[10px] text-muted-foreground">{t("Bring it back to 0 to move the parts. 3D files always hold the assembled object.")}</p>}
            </div>
          )}
        </>
      ) : (
        <p className="text-[11px] text-muted-foreground">{t("Add a solid to start building.")}</p>
      )}

      {index >= 0 ? (
        <SolidSettings
          key={solids[index].id}
          solid={solids[index]}
          index={index}
          solids={solids}
          color={colorOf(solids[index])}
          onChange={(change) => onChange(changeSolid(solids, solids[index].id, change))}
          onColor={(color) => onColor(solids[index].id, color)}
          onSelect={onSelect}
          onReplace={onChange}
          onRemove={() => onRemove(solids[index].id)}
        />
      ) : solids.length > 0 && (
        <p className="text-[11px] text-muted-foreground">{t("Click a solid to move it with the arrows, resize it or hollow it.")}</p>
      )}

      {size && size.some((v) => v > 0) && (
        <p className="border-t border-white/[0.08] pt-1.5 text-right font-mono text-[10px] text-muted-foreground">
          {size.map((v) => round(v)).join(" × ")} mm
        </p>
      )}
    </div>
  );
}
