/**
 * =============================================================================
 * Feedback Dialog
 * =============================================================================
 *
 * A few words sent to the maker of the site. Only shown where a mail service
 * is set up: see NEXT_PUBLIC_FEEDBACK in docs/DEPLOY.md.
 */

"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/lib/i18n";

/** From delighted to unhappy, with the words that a screen reader says */
const FACES = { "😍": "Love it", "😊": "Good", "😐": "Average", "☹️": "Poor", "😡": "Bad" };

/** What helps to understand a problem, never where the person is */
const surroundings = () => ({
  browser: {
    userAgent: navigator.userAgent,
    language: navigator.language,
    platform: navigator.platform,
    viewport: { width: window.innerWidth, height: window.innerHeight },
  },
  context: { url: window.location.href, timestamp: new Date().toISOString(), referrer: document.referrer },
});

export function FeedbackDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useT();
  const [face, setFace] = useState("");
  const [words, setWords] = useState("");
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"writing" | "sending" | "failed" | "sent">("writing");

  const send = async () => {
    setState("sending");
    const response = await fetch("/api/feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: words, email: email || undefined, emoji: face, metadata: surroundings() }),
    }).catch(() => null);
    setState(response?.ok ? "sent" : "failed");
  };
  const change = (next: boolean) => {
    onOpenChange(next);
    // What was not sent stays for the next time
    if (!next && state === "sent") {
      setFace("");
      setWords("");
      setState("writing");
    }
  };

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent aria-describedby={undefined} className="sm:max-w-md bg-card/90 backdrop-blur-xl border-white/[0.06]">
        <DialogHeader>
          <DialogTitle className="text-base font-semibold">{t("What do you think of it?")}</DialogTitle>
        </DialogHeader>
        {state === "sent" ? (
          <p role="status" className="flex items-center gap-2 py-6 text-sm">
            <Check className="size-4 text-primary" /> {t("Thanks for your feedback!")}
          </p>
        ) : (
          <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void send(); }}>
            <div className="flex gap-1" role="group" aria-label={t("Your impression")}>
              {Object.entries(FACES).map(([emoji, name]) => (
                <Button
                  key={emoji} type="button" size="icon" variant={face === emoji ? "default" : "ghost"}
                  aria-label={t(name)} aria-pressed={face === emoji} onClick={() => setFace(emoji)}
                >
                  {emoji}
                </Button>
              ))}
            </div>
            <Textarea
              required maxLength={10_000} rows={4} value={words} onChange={(event) => setWords(event.target.value)}
              aria-label={t("Your message")} placeholder={t("An idea, a problem, what you made with it…")}
            />
            <div className="space-y-2">
              <Label htmlFor="feedback-email" className="text-xs text-muted-foreground">
                {t("If you want to hear back from us, leave your email")}
              </Label>
              <Input id="feedback-email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder={t("your@email.com")} />
            </div>
            {state === "failed" && <p role="alert" className="text-xs text-destructive">{t("Your message was not sent. Try again in a moment.")}</p>}
            <Button type="submit" className="w-full" disabled={!words.trim() || state === "sending"}>
              {state === "sending" ? t("Sending...") : t("Send Feedback")}
            </Button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
