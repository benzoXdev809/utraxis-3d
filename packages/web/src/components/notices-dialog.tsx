/**
 * =============================================================================
 * Notices Dialog
 * =============================================================================
 *
 * The licenses of the work that the app contains. Read from a file of the app,
 * so it also shows in the desktop app, without a network.
 */

"use client";

import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { translate, useT } from "@/lib/i18n";

export function NoticesDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useT();
  const [text, setText] = useState("");
  useEffect(() => {
    if (!open || text) return;
    fetch("/licenses.txt")
      .then((response) => (response.ok ? response.text() : Promise.reject(new Error(String(response.status)))))
      .then(setText, () => setText(translate("The notices could not be read. They are in the file licenses.txt of the app.")));
  }, [open, text]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent aria-describedby={undefined} className="sm:max-w-2xl bg-card/90 backdrop-blur-xl border-white/[0.06]">
        <DialogHeader>
          <DialogTitle className="text-base font-semibold">{t("Open source notices")}</DialogTitle>
        </DialogHeader>
        <pre className="max-h-[60svh] overflow-auto whitespace-pre-wrap break-words font-mono text-[11px] text-muted-foreground" tabIndex={0}>
          {text || t("Reading…")}
        </pre>
      </DialogContent>
    </Dialog>
  );
}
