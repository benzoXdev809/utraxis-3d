/**
 * =============================================================================
 * Handle Bar
 * =============================================================================
 *
 * Which handles are out (move, turn or stretch), the floor and axes switch,
 * and the straight views used to line things up.
 */

"use client";

import { Axis3d, Move3d, Rotate3d, Scaling } from "lucide-react";
import { motion } from "framer-motion";
import type { GizmoMode } from "utraxis3d/types";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n";

export interface Handles {
  mode: GizmoMode | null;
  onMode: (mode: GizmoMode | null) => void;
  axes: boolean;
  onAxes: (axes: boolean) => void;
}

const MODES = [
  { mode: "move", label: "Move", key: "G", icon: Move3d },
  { mode: "turn", label: "Turn", key: "R", icon: Rotate3d },
  { mode: "scale", label: "Stretch", key: "S", icon: Scaling },
] as const;

export type ViewName = "3d" | "front" | "top" | "right";

/** Angles of the straight views: a tilt toward the viewer, then a turn */
export const VIEWS: Record<ViewName, { label: string; x: number; y: number }> = {
  "3d": { label: "3D", x: 0.5, y: -0.55 },
  front: { label: "Front", x: 0, y: 0 },
  top: { label: "Top", x: Math.PI / 2, y: 0 },
  right: { label: "Right", x: 0, y: -Math.PI / 2 },
};

export function HandleButtons({ mode, onMode, axes, onAxes, vertical }: Handles & { vertical?: boolean }) {
  const t = useT();
  return (
    <div className={`flex gap-0.5 ${vertical ? "items-center sm:flex-col" : ""}`} role="group" aria-label={t("Handles")}>
      {MODES.map((entry) => (
        <Button
          key={entry.mode}
          variant={mode === entry.mode ? "default" : "ghost"}
          size="icon"
          className="h-7 w-7"
          aria-label={t("{name} handles", { name: t(entry.label) })}
          aria-pressed={mode === entry.mode}
          title={t("{name} with the mouse ({key}). Hold Ctrl for whole steps.", { name: t(entry.label), key: entry.key })}
          onClick={() => onMode(mode === entry.mode ? null : entry.mode)}
        >
          <entry.icon className="h-3.5 w-3.5" />
        </Button>
      ))}
      <Button
        variant={axes ? "default" : "ghost"}
        size="icon"
        className="h-7 w-7"
        aria-label={t("Floor and axes")}
        aria-pressed={axes}
        title={t("Floor, X (red), Y (green) and Z (blue) axes (X)")}
        onClick={() => onAxes(!axes)}
      >
        <Axis3d className="h-3.5 w-3.5" />
      </Button>
    </div>
  );
}

/** Shown while building with solids: on the right, clear of the panels on the left. On a phone, under the object. */
export function BuildBar({ view, onView, ...handles }: Handles & { view: ViewName; onView: (view: ViewName) => void }) {
  const t = useT();
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      role="toolbar"
      aria-label={t("Building")}
      className="fixed right-5 top-20 z-[7] flex flex-col items-stretch gap-1.5 rounded-xl border border-white/[0.06] bg-card/80 p-1.5 shadow-[0_8px_32px_oklch(0_0_0/0.4)] backdrop-blur-xl max-sm:inset-x-0 max-sm:bottom-40 max-sm:top-auto max-sm:mx-auto max-sm:w-fit max-sm:flex-row"
    >
      <HandleButtons {...handles} vertical />
      <span aria-hidden="true" className="h-px bg-white/15 max-sm:h-auto max-sm:w-px" />
      <div className="flex flex-col gap-0.5 max-sm:flex-row" role="group" aria-label={t("View")}>
        {(Object.keys(VIEWS) as ViewName[]).map((name) => (
          <Button
            key={name}
            variant={view === name ? "default" : "ghost"}
            size="sm"
            className="h-7 px-1.5 text-[10px]"
            aria-pressed={view === name}
            onClick={() => onView(name)}
          >
            {t(VIEWS[name].label)}
          </Button>
        ))}
      </div>
    </motion.div>
  );
}
