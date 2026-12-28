/**
 * =============================================================================
 * View Settings
 * =============================================================================
 *
 * How the editor looks to the person using it: the frame counter, the
 * separation lines, the axes and the sharpness. Kept apart from projects, which
 * it never changes.
 */

"use client";

import { useCallback, useEffect, useState } from "react";
import { STORAGE_KEYS, readStored, startsOver } from "@/lib/storage";

/** Separations are drawn while painting, all the time, or not at all */
export type Lines = "painting" | "always" | "hidden";

export interface ViewSettings {
  counter: boolean;
  lines: Lines;
  /** Floor and X, Y, Z axes. Null: shown while building with solids only */
  axes: boolean | null;
  /** Draw with four times the pixels on ordinary screens. Lowered by itself if the device can't keep up */
  sharp: boolean;
}

export const defaultView: ViewSettings = { counter: false, lines: "painting", axes: null, sharp: false };
export const NEXT_LINES: Record<Lines, Lines> = { painting: "always", always: "hidden", hidden: "painting" };

export function parseView(text: string | null): ViewSettings {
  try {
    const { counter, lines, axes, sharp } = JSON.parse(text ?? "") as Partial<ViewSettings>;
    return {
      counter: typeof counter === "boolean" ? counter : defaultView.counter,
      lines: lines && lines in NEXT_LINES ? lines : defaultView.lines,
      axes: typeof axes === "boolean" ? axes : defaultView.axes,
      sharp: typeof sharp === "boolean" ? sharp : defaultView.sharp,
    };
  } catch {
    return defaultView;
  }
}

export function useViewSettings() {
  const [view, setView] = useState(defaultView);
  // Read after mount, so server and client HTML match
  useEffect(() => {
    if (startsOver()) return;
    try { setView(parseView(readStored(STORAGE_KEYS.view))); } catch { /* storage blocked */ }
  }, []);
  const change = useCallback((patch: Partial<ViewSettings> | ((view: ViewSettings) => Partial<ViewSettings>)) => {
    setView((current) => {
      const next = { ...current, ...(typeof patch === "function" ? patch(current) : patch) };
      try { localStorage.setItem(STORAGE_KEYS.view, JSON.stringify(next)); } catch { /* storage blocked */ }
      return next;
    });
  }, []);
  return [view, change] as const;
}
