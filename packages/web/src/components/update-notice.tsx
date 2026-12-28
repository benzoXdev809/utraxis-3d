/**
 * =============================================================================
 * Update Notice
 * =============================================================================
 *
 * Tells that a new version is there and installs it when asked to, then shows
 * what it brought. Looking for versions is silent: without a network, nothing
 * is shown.
 */

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useLanguage, useT } from "@/lib/i18n";
import { isDesktop } from "@/lib/save-file";
import {
  APP_VERSION, LOOK_EVERY, RELEASES, installUpdate, lookForUpdate, looksByItself, wasUpdated, type Update,
} from "@/lib/updates";

/** The first look waits until the editor has settled */
const FIRST_LOOK = 5_000;

export type UpdateState =
  | { step: "idle" }
  /** This version has just been installed */
  | { step: "updated" }
  | { step: "found"; update: Update }
  | { step: "installing"; percent: number };

interface UpdatesOptions {
  ready: boolean;
  /** Keep the project before the app closes. False when that failed */
  saveNow: () => boolean;
  onMessage: (message: string) => void;
}

export function useUpdates({ ready, saveNow, onMessage }: UpdatesOptions) {
  const [state, setState] = useState<UpdateState>({ step: "idle" });
  /** A version that was put off is not shown again until the next start */
  const putOff = useRef("");
  const lastLook = useRef(0);

  const show = useCallback((update: Update) => setState((now) => (now.step === "installing" ? now : { step: "found", update })), []);

  useEffect(() => {
    if (!ready) return;
    if (wasUpdated()) setState({ step: "updated" });
    const look = () => {
      if (document.hidden || !looksByItself() || Date.now() - lastLook.current < LOOK_EVERY) return;
      lastLook.current = Date.now();
      lookForUpdate().then((update) => { if (update && update.version !== putOff.current) show(update); }, () => { /* offline: next time */ });
    };
    const timer = setTimeout(look, FIRST_LOOK);
    document.addEventListener("visibilitychange", look);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", look);
    };
  }, [ready, show]);

  /** Asked for by hand: always answers */
  const look = useCallback(() => {
    onMessage("Looking for a new version…");
    lookForUpdate().then(
      (update) => {
        if (update) { onMessage(""); show(update); }
        else onMessage("You have the latest version.");
      },
      (error: unknown) => onMessage(error instanceof Error ? error.message : String(error))
    );
  }, [onMessage, show]);

  const install = useCallback(() => {
    if (!saveNow()) return onMessage("Save the project in a file first: the browser cannot keep it during the update.");
    setState({ step: "installing", percent: 0 });
    installUpdate((percent) => setState({ step: "installing", percent })).catch((error: unknown) => {
      setState({ step: "idle" });
      onMessage(error instanceof Error ? error.message : String(error));
    });
  }, [saveNow, onMessage]);

  const close = useCallback(() => setState((now) => {
    if (now.step === "found") putOff.current = now.update.version;
    return { step: "idle" };
  }), []);

  return { state, look, install, close };
}

interface UpdateNoticeProps {
  state: UpdateState;
  onInstall: () => void;
  onClose: () => void;
  onShowNews: () => void;
}

export function UpdateNotice({ state, onInstall, onClose, onShowNews }: UpdateNoticeProps) {
  const t = useT();
  if (state.step === "idle") return null;
  return (
    <section
      role="status"
      aria-label={t("Update")}
      className="fixed bottom-20 left-5 z-[65] w-80 rounded-2xl border border-white/[0.1] bg-card/90 p-4 text-sm shadow-2xl backdrop-blur-xl max-md:bottom-40 max-md:left-3 max-md:w-[calc(100vw-1.5rem)]"
    >
      <div className="flex items-start gap-3">
        <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
        <div className="min-w-0 flex-1 space-y-3">
          {state.step === "updated" && (
            <>
              <p className="font-medium">{t("You now have version {version}", { version: APP_VERSION })}</p>
              <Button size="sm" className="text-xs" onClick={() => { onClose(); onShowNews(); }}>{t("What's new")}</Button>
            </>
          )}
          {state.step === "found" && (
            <>
              <p className="font-medium">{t("Version {version} is available", { version: state.update.version })}</p>
              {state.update.notes.length > 0 && (
                <ul className="max-h-36 list-disc space-y-1 overflow-y-auto pl-4 text-xs text-muted-foreground">
                  {state.update.notes.map((note) => <li key={note}>{t(note)}</li>)}
                </ul>
              )}
              <p className="text-xs text-muted-foreground">{t("Your project is saved first and comes back as it is.")}</p>
              <div className="flex gap-2">
                <Button size="sm" className="text-xs" onClick={onInstall}>{isDesktop ? t("Install and restart") : t("Reload")}</Button>
                <Button size="sm" variant="ghost" className="text-xs" onClick={onClose}>{t("Later")}</Button>
              </div>
            </>
          )}
          {state.step === "installing" && (
            <>
              <p className="font-medium">{t("Installing the new version…")}</p>
              <div
                role="progressbar" aria-label={t("Installing the new version…")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={state.percent}
                className="h-1.5 overflow-hidden rounded-full bg-white/10"
              >
                <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${state.percent}%` }} />
              </div>
            </>
          )}
        </div>
        {state.step === "updated" && (
          <button type="button" onClick={onClose} aria-label={t("Close")} className="cursor-pointer text-muted-foreground hover:text-foreground">
            <X className="h-4 w-4" />
          </button>
        )}
      </div>
    </section>
  );
}

export function NewsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useT();
  const language = useLanguage();
  const day = new Intl.DateTimeFormat(language, { dateStyle: "long", timeZone: "UTC" });
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85svh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("What's new")}</DialogTitle>
          <DialogDescription>{t("You have version {version}.", { version: APP_VERSION })}</DialogDescription>
        </DialogHeader>
        <ol className="space-y-6">
          {RELEASES.map(({ version, date, title, points }) => (
            <li key={version} className="space-y-2">
              <h3 className="text-sm font-semibold">{version} · {t(title)}</h3>
              <p className="text-xs text-muted-foreground"><time dateTime={date}>{day.format(new Date(date))}</time></p>
              <ul className="list-disc space-y-1 pl-4 text-sm text-foreground/80">
                {points.map((point) => <li key={point}>{t(point)}</li>)}
              </ul>
            </li>
          ))}
        </ol>
      </DialogContent>
    </Dialog>
  );
}
