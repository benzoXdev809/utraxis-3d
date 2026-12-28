/**
 * =============================================================================
 * Storage
 * =============================================================================
 *
 * The names under which the browser keeps the project and the display
 * preferences. What was saved under an earlier name moves to the new one the
 * first time it is read, so nobody loses their work in an update.
 *
 * The website starts over each time it is loaded, the desktop app goes on with
 * the last project.
 */

import { isDesktop } from "@/lib/save-file";

export const STORAGE_KEYS = {
  project: "utraxis3d:project",
  view: "utraxis3d:view",
  language: "utraxis3d:language",
  /** Set once the welcome screen was closed */
  welcomed: "utraxis3d:welcomed",
  /** The version that was used last, to tell what is new after an update */
  version: "utraxis3d:version",
  /** "off" when the editor must not look for new versions by itself */
  updates: "utraxis3d:updates",
} as const;

export const FORMER_STORAGE_KEYS: Record<string, string> = {
  [STORAGE_KEYS.project]: "3dsvg:project",
  [STORAGE_KEYS.view]: "3dsvg:view",
};

/** Set for one loading of the page: a new version of the website takes the place of this one */
const GO_ON = "utraxis3d:go-on";

/** Whether the editor opens with a blank project and view, not with the last ones. */
export function startsOver(): boolean {
  if (isDesktop) return false;
  try {
    return sessionStorage.getItem(GO_ON) === null;
  } catch {
    return true;
  }
}

/** Say whether the next loading of this tab goes on with the project. */
export function goOnNextTime(goOn: boolean): void {
  try {
    if (goOn) sessionStorage.setItem(GO_ON, "1");
    else sessionStorage.removeItem(GO_ON);
  } catch {
    // Storage blocked: nothing was kept either
  }
}

/** A saved value, or null. Throws when the browser blocks storage. */
export function readStored(key: string): string | null {
  const value = localStorage.getItem(key);
  if (value !== null) return value;
  const former = FORMER_STORAGE_KEYS[key];
  const old = former ? localStorage.getItem(former) : null;
  if (old === null) return null;
  // Removed first: a large project may not fit twice
  localStorage.removeItem(former);
  try {
    localStorage.setItem(key, old);
  } catch {
    localStorage.setItem(former, old);
  }
  return old;
}
