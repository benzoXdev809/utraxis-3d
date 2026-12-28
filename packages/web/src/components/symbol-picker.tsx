/**
 * =============================================================================
 * Symbol Picker
 * =============================================================================
 *
 * Emoji, symbols and ASCII art to add to a text. Any other character works too:
 * this is only a shortcut to the popular ones.
 */

"use client";

import { useState } from "react";
import { Smile } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useT } from "@/lib/i18n";

const split = (text: string) => text.trim().split(/\s+/);

const EMOJI = split(`
😀 😂 😍 😎 🤩 🥳 😇 🤖 👻 👽 💀 😈 👍 👋 🙌 💪 🙏 👀 🧠 👑
❤️ 💜 💛 💚 💙 🖤 💖 🔥 ⭐ ✨ ⚡ 💥 💎 🌈 ☀️ 🌙 ❄️ 🌊 🌍 🌸
🚀 ✈️ 🚗 🏆 🥇 🎮 🎧 🎸 🎨 🎬 📷 💡 💻 📱 🔒 🔔 🎁 🎉 🎂 🎃
🐱 🐶 🦊 🐼 🦁 🐸 🦄 🐉 🦋 🍕 🍔 🍩 🍎 🍓 🍉 ☕ ⚽ 🏀 💯 ✅
`);

const SYMBOLS = split(`
★ ☆ ✦ ✪ ♥ ♦ ♣ ♠ ● ■ ▲ ▼ ◆ ⬢ ☺ ☯ ☮ ☠ ☢ ⚓
→ ← ↑ ↓ ↔ ↗ ➜ ⟳ ✓ ✗ ✚ ✱ ∞ ≈ ≠ ≤ ≥ ± √ π
© ® ™ ° § ¶ † • … € £ ¥ ₿ ¢ ½ ¼ ¾ ² ³ µ
♪ ♫ ♛ ♞ ⚙ ⚔ ☎ ✉ ✂ ✎ Ω Σ Δ λ ß æ ñ ç ø å
`);

const ASCII_ART = [
  " /\\_/\\\n( o.o )\n > ^ <",
  "  __\n<(o )___\n ( ._> /\n  `---'",
  "(\\_/)\n(o.o)\n(> <)",
  "   /\\\n  /  \\\n /____\\\n |    |\n |_[]_|",
  "¯\\_(ツ)_/¯",
  "[=======>   ]",
  "+-------+\n|UTRAXIS|\n|  3 D  |\n+-------+",
  "  .-.\n (o o)\n | O |\n '~~~'",
];

type Tab = "emoji" | "symbols" | "ascii";

interface SymbolPickerProps {
  /** Add characters where the cursor is */
  onInsert: (text: string) => void;
  /** Replace the text by a drawing that needs a monospace font */
  onAsciiArt: (art: string) => void;
}

export function SymbolPicker({ onInsert, onAsciiArt }: SymbolPickerProps) {
  const t = useT();
  const [tab, setTab] = useState<Tab>("emoji");
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="h-8 w-8 p-0" title={t("Emoji, symbols and ASCII art")} aria-label={t("Emoji, symbols and ASCII art")}>
          <Smile className="h-3.5 w-3.5" />
        </Button>
      </PopoverTrigger>
      {/* The text panel closes on outside clicks: this popover is part of it */}
      <PopoverContent data-panel-popover align="start" className="z-[80] w-72 space-y-2 p-2">
        <div className="grid grid-cols-3 gap-1" role="group" aria-label={t("Kind of characters")}>
          {([["emoji", "Emoji"], ["symbols", "Symbols"], ["ascii", "ASCII art"]] as const).map(([value, label]) => (
            <Button key={value} variant={tab === value ? "default" : "outline"} size="sm" aria-pressed={tab === value} className="h-7 text-xs" onClick={() => setTab(value)}>
              {t(label)}
            </Button>
          ))}
        </div>
        <div className="max-h-56 overflow-y-auto scrollbar-none">
          {tab === "ascii" ? (
            <div className="grid grid-cols-2 gap-1">
              {ASCII_ART.map((art) => (
                <button
                  key={art}
                  aria-label={t("Use this ASCII art")}
                  onClick={() => onAsciiArt(art)}
                  className="flex items-center justify-center overflow-hidden rounded-md border border-white/[0.08] p-2 hover:bg-accent"
                >
                  <pre className="text-left font-mono text-[10px] leading-tight">{art}</pre>
                </button>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-8 gap-0.5">
              {(tab === "emoji" ? EMOJI : SYMBOLS).map((character) => (
                <button
                  key={character}
                  aria-label={t("Insert {character}", { character })}
                  onClick={() => onInsert(character)}
                  className="flex h-8 items-center justify-center rounded-md text-lg hover:bg-accent"
                >
                  {character}
                </button>
              ))}
            </div>
          )}
        </div>
        <p className="text-[10px] text-muted-foreground">{t("You can also type or paste any character, in any language.")}</p>
      </PopoverContent>
    </Popover>
  );
}
