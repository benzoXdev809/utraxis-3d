/**
 * =============================================================================
 * Shortcuts Dialog
 * =============================================================================
 *
 * Every keyboard and pointer shortcut of the editor, opened with "?".
 */

"use client";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useT } from "@/lib/i18n";

const GROUPS: [string, [string, string][]][] = [
  ["Everywhere", [
    ["Ctrl + Z", "Undo"],
    ["Ctrl + Shift + Z", "Redo"],
    ["Ctrl + S", "Save the project"],
    ["Ctrl + V", "Paste an image or SVG"],
    ["Space", "Pause the animation"],
    ["R", "Reset the view"],
    ["F", "Show or hide the frame counter"],
    ["H", "Divider lines: while painting, always, never"],
    ["?", "This list"],
  ]],
  ["Painting", [
    ["P", "Start or stop painting"],
    ["B  G  D", "Brush, fill, divider"],
    ["E  I", "Eraser, color picker"],
    ["M", "Mirror painting"],
    ["[  ]", "Smaller or larger brush"],
    ["Right drag", "Turn the shape"],
  ]],
  ["Selected part", [
    ["Drag", "Move it"],
    ["Arrows", "Move it (Shift: further)"],
    ["[  ]", "Turn it"],
    ["Delete", "Hide a part, delete a solid"],
    ["Esc", "Deselect"],
  ]],
  ["Handles and building", [
    ["G  R  S", "Move, turn or stretch the selection"],
    ["Ctrl + drag", "Whole millimetres, 15°, 10%"],
    ["PgUp  PgDn", "Raise or lower a solid"],
    ["Ctrl + D", "Duplicate a solid"],
    ["X", "Show or hide the floor and axes"],
  ]],
  ["Drawing pad", [
    ["Shift + drag", "Squares, circles and straight angles"],
    ["Esc", "Close the large pad"],
  ]],
];

export function ShortcutsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useT();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85svh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("Keyboard shortcuts")}</DialogTitle>
          <DialogDescription>{t("On a Mac, use Cmd instead of Ctrl.")}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-5 sm:grid-cols-2">
          {GROUPS.map(([title, rows]) => (
            <section key={title}>
              <h3 className="mb-1.5 text-xs font-medium text-muted-foreground">{t(title)}</h3>
              <dl className="space-y-1 text-xs">
                {rows.map(([keys, action]) => (
                  <div key={keys} className="flex items-baseline justify-between gap-3">
                    <dt><kbd className="whitespace-pre rounded border border-white/15 bg-white/5 px-1.5 py-0.5 font-mono text-[10px]">{t(keys)}</kbd></dt>
                    <dd className="text-right">{t(action)}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
