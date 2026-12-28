/**
 * =============================================================================
 * Storage
 * =============================================================================
 *
 * The names under which the browser keeps the project and the display
 * preferences. What was saved under an earlier name moves to the new one the
 * first time it is read, so nobody loses their work in an update.
 */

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
