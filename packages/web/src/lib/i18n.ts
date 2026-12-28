/**
 * =============================================================================
 * Languages
 * =============================================================================
 *
 * The editor in English and French. English is what the source says; the French
 * words are looked up by the English ones, and a missing one stays in English.
 */

"use client";

import { useSyncExternalStore } from "react";
import { FRENCH } from "@/lib/french";
import { STORAGE_KEYS } from "@/lib/storage";

export type Language = "en" | "fr";
export const LANGUAGES: { value: Language; label: string }[] = [
  { value: "en", label: "English" },
  { value: "fr", label: "Français" },
];

/** Values that go into the {places} of a sentence */
type Values = Record<string, string | number>;
export type Translate = (text: string, values?: Values) => string;

const fill = (text: string, values?: Values) =>
  values ? text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in values ? String(values[name]) : whole)) : text;

/** One function per language, so that what was computed with one is computed again with the other */
const TRANSLATORS: Record<Language, Translate> = {
  en: (text, values) => fill(text, values),
  fr: (text, values) => fill(FRENCH[text] ?? text, values),
};

const listeners = new Set<() => void>();
let current: Language | null = null;

export function language(): Language {
  if (current) return current;
  if (typeof window === "undefined") return "en";
  let saved: string | null = null;
  try {
    saved = window.localStorage.getItem(STORAGE_KEYS.language);
  } catch {
    // Storage can be closed to the page: English will do
  }
  current = saved === "fr" ? "fr" : "en";
  return current;
}

export function setLanguage(next: Language): void {
  current = next;
  try {
    window.localStorage.setItem(STORAGE_KEYS.language, next);
  } catch {
    // Kept for this visit only
  }
  document.documentElement.lang = next;
  listeners.forEach((listener) => listener());
}

/** Names made of a word and a number, like "Stroke 3", translate their word */
export function translateName(name: string, t: Translate): string {
  const match = name.match(/^(Stroke|Shape|Piece|Plate)( \d+)?$/);
  return match ? `${t(match[1])}${match[2] ?? ""}` : name;
}

/** Translate outside of a component: messages made when something happens */
export const translate: Translate = (text, values) => TRANSLATORS[language()](text, values);

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export const useLanguage = (): Language => useSyncExternalStore(subscribe, language, () => "en");

/** The translation function of the language in use */
export const useT = (): Translate => TRANSLATORS[useLanguage()];
