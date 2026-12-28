/**
 * =============================================================================
 * Error Page
 * =============================================================================
 *
 * Shown when the editor stops working. Nothing is thrown away: the project can
 * be saved to a file, and starting over keeps a copy of it.
 */

"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { saveFile } from "@/lib/save-file";
import { STORAGE_KEYS, goOnNextTime, readStored } from "@/lib/storage";
import { useT } from "@/lib/i18n";

export default function EditorError({ error, reset }: { error: Error; reset: () => void }) {
  const t = useT();
  useEffect(() => { console.error(error); }, [error]);

  const read = () => {
    try { return readStored(STORAGE_KEYS.project); } catch { return null; }
  };
  const startOver = () => {
    try {
      const saved = readStored(STORAGE_KEYS.project);
      if (saved) localStorage.setItem(`${STORAGE_KEYS.project}.backup`, saved);
      localStorage.removeItem(STORAGE_KEYS.project);
    } catch {
      // Storage blocked: there is nothing saved to clear
    }
    location.reload();
  };

  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="text-lg font-medium">{t("Something went wrong")}</h1>
      <p className="max-w-md text-sm text-muted-foreground">
        {t("Your project is still saved on this device. Try again first. If the same screen comes back, save a copy, then start over.")}</p>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button onClick={() => { goOnNextTime(true); reset(); }}>{t("Try again")}</Button>
        <Button
          variant="outline"
          onClick={() => {
            const saved = read();
            if (saved) void saveFile(new Blob([saved], { type: "application/json" }), "recovered.utraxis3d.json");
          }}
        >
          {t("Save a copy")}</Button>
        <Button variant="outline" onClick={startOver}>{t("Start over")}</Button>
      </div>
      <p className="max-w-md break-words font-mono text-[11px] text-muted-foreground">{error.message}</p>
    </main>
  );
}
