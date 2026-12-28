/**
 * =============================================================================
 * Updates
 * =============================================================================
 *
 * What is new, and how a new version reaches everybody. The website compares
 * itself with what is online; the desktop app asks for the list of releases and
 * installs the new one. Nothing about the person or their work is sent.
 */

import releases from "@/lib/releases.json";
import { isDesktop } from "@/lib/save-file";
import { STORAGE_KEYS } from "@/lib/storage";

export interface Release {
  version: string;
  date: string;
  title: string;
  points: string[];
}

/** Newest first */
export const RELEASES: Release[] = releases;
export const APP_VERSION = RELEASES[0].version;

/** A version that can replace this one */
export interface Update {
  version: string;
  /** What the author wrote about it, one line each. Empty on the website */
  notes: string[];
}

const HOUR = 3_600_000;
/** A page stays open for days: it looks again when it is shown, this often at most */
export const LOOK_EVERY = isDesktop ? 12 * HOUR : HOUR;

/** Numbers of a version, or null for anything else. */
function numbers(version: unknown): number[] | null {
  const match = typeof version === "string" ? version.match(/^v?(\d+)\.(\d+)\.(\d+)$/) : null;
  return match && match.slice(1).map(Number);
}

export function isNewer(version: unknown, than: string): boolean {
  const [a, b] = [numbers(version), numbers(than)];
  if (!a || !b) return false;
  const at = a.findIndex((number, i) => number !== b[i]);
  return at >= 0 && a[at] > b[at];
}

/** The sentences of the notes of a release, without their Markdown. */
export const readNotes = (notes: string): string[] =>
  notes.split("\n").flatMap((line) => line.match(/^\s*[-*]\s+(.+)$/)?.[1].trim() ?? []);

/** The version that is newer than this one, or null. Rejects when nothing answers. */
export async function lookForUpdate(): Promise<Update | null> {
  if (isDesktop) {
    const { invoke } = await import("@tauri-apps/api/core");
    const found = await invoke<{ version: string; notes: string } | null>("look_for_update");
    return found && { version: found.version, notes: readNotes(found.notes) };
  }
  const response = await fetch("/version.json", { cache: "no-store" });
  if (!response.ok) throw new Error("The list of versions could not be read. Is the computer online?");
  const { version } = (await response.json()) as { version?: string };
  return isNewer(version, APP_VERSION) ? { version: version!, notes: [] } : null;
}

/** Replace this version. The page or the app starts again; only comes back by failing. */
export async function installUpdate(onProgress: (percent: number) => void): Promise<void> {
  if (!isDesktop) return window.location.reload();
  const { Channel, invoke } = await import("@tauri-apps/api/core");
  const progress = new Channel<number>();
  progress.onmessage = onProgress;
  await invoke("install_update", { progress });
}

/** Whether the editor looks for new versions by itself. On until it is turned off. */
export function looksByItself(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEYS.updates) !== "off";
  } catch {
    return true;
  }
}

export function setLooksByItself(on: boolean): void {
  try {
    if (on) localStorage.removeItem(STORAGE_KEYS.updates);
    else localStorage.setItem(STORAGE_KEYS.updates, "off");
  } catch {
    // Kept for this visit only
  }
}

/** True once after an update, and never for somebody who has just arrived. */
export function wasUpdated(): boolean {
  try {
    const seen = localStorage.getItem(STORAGE_KEYS.version);
    if (seen === APP_VERSION) return false;
    localStorage.setItem(STORAGE_KEYS.version, APP_VERSION);
    // Before 1.0.0 no version was kept, but the tutorial was marked as seen
    return isNewer(APP_VERSION, seen ?? "0.0.0") && (seen !== null || localStorage.getItem(STORAGE_KEYS.welcomed) !== null);
  } catch {
    return false;
  }
}
