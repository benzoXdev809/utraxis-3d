/**
 * =============================================================================
 * Earlier Notice
 * =============================================================================
 *
 * The website starts over each time it is loaded. This offers the project of
 * the last visit, so that a page reloaded by mistake loses nothing.
 */

"use client";

import { History, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n";

interface EarlierNoticeProps {
  onBringBack: () => void;
  onClose: () => void;
}

export function EarlierNotice({ onBringBack, onClose }: EarlierNoticeProps) {
  const t = useT();
  return (
    <section
      role="status"
      aria-label={t("Last project")}
      className="fixed bottom-20 left-5 z-[9] flex items-center gap-2 rounded-full border border-white/[0.1] bg-card/90 py-1.5 pl-3 pr-2 shadow-xl backdrop-blur-xl max-md:bottom-40 max-md:left-3"
    >
      <History className="h-3.5 w-3.5 shrink-0 text-primary" />
      <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" onClick={onBringBack}>{t("Bring back my last project")}</Button>
      <button type="button" onClick={onClose} aria-label={t("Close")} className="cursor-pointer p-1 text-muted-foreground hover:text-foreground">
        <X className="h-3.5 w-3.5" />
      </button>
    </section>
  );
}
