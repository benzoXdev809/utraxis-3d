import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { beforeEach, describe, expect, it } from "vitest";
import { FRENCH } from "@/lib/french";
import { setLanguage, translate, translateName } from "@/lib/i18n";

const SRC = path.resolve(import.meta.dirname, "../src");

/** Words that are the same in French: formats, keys and code samples */
const SAME = new Set([
  "3MF", "ascii", "Ctrl + D", "Ctrl + S", "Ctrl + Shift + Z", "Ctrl + V", "Ctrl + Z", "emoji", "GIF", "GLB",
  "GLB · FBX · OBJ · STL · 3MF · STEP · IGES · DAE · 3DS · USDZ · PLY · VOX · ZIP", "mm", "MP4", "OBJ", "PLY",
  "PNG · JPG · WebP · AVIF · TIFF · TGA · ICO", "STL", "symbols", "Utraxis 3D", "WebM", "your-component.tsx",
]);

/** Every text the screen can show, read from the sources */
function texts(): string[] {
  const found = new Set<string>();
  const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? (entry.name === "api" ? [] : files(path.join(dir, entry.name))) : [path.join(dir, entry.name)]);
  const literals = (node: ts.Expression): void => {
    if (ts.isStringLiteralLike(node)) found.add(node.text);
    else if (ts.isConditionalExpression(node)) { literals(node.whenTrue); literals(node.whenFalse); }
    else if (ts.isBinaryExpression(node)) { literals(node.left); literals(node.right); }
  };
  for (const file of files(SRC).filter((name) => /\.tsx?$/.test(name) && !name.endsWith("french.ts"))) {
    const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node) && ["t", "translate", "setMessage", "setError"].includes(node.expression.getText()) && node.arguments[0]) {
        literals(node.arguments[0]);
      }
      if (ts.isNewExpression(node) && node.expression.getText() === "Error" && node.arguments?.[0]) literals(node.arguments[0]);
      // The names and explanations of lists, which are translated where they are shown
      if (ts.isPropertyAssignment(node) && ts.isStringLiteralLike(node.initializer)) {
        const listed = /\.tsx$|[\\/](sketch|templates|backdrop|path-presets|procedural-textures)\.ts$/.test(file);
        const named = ["label", "hint", "title", "name"].includes(node.name.getText());
        if (listed && (named || (file.endsWith(".tsx") && /^[A-Z][a-z]/.test(node.initializer.text)))) found.add(node.initializer.text);
      }
      // The same, written in pairs: ["top", "Open top"]
      if (file.endsWith(".tsx") && ts.isArrayLiteralExpression(node)) {
        node.elements.forEach((entry) => { if (ts.isStringLiteralLike(entry) && /^[A-Z][a-z]/.test(entry.text)) found.add(entry.text); });
      }
      if (ts.isVariableDeclaration(node) && /_NAMES$/.test(node.name.getText()) && node.initializer && ts.isObjectLiteralExpression(node.initializer)) {
        node.initializer.properties.forEach((entry) => { if (ts.isPropertyAssignment(entry)) literals(entry.initializer); });
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  // Fonts and single letters keep their name
  return [...found].filter((text) => /[A-Za-z]{2}/.test(text) && !/^<svg/.test(text) && !/^(DM Sans|English|Français)$/.test(text));
}

describe("French", () => {
  beforeEach(() => setLanguage("en"));

  it("has words for every text of the editor", () => {
    const missing = texts().filter((text) => !(text in FRENCH) && !SAME.has(text));
    expect(missing).toEqual([]);
  });

  it("keeps the same places in both sentences", () => {
    const places = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
    const broken = Object.entries(FRENCH).filter(([english, french]) => places(english).join() !== places(french).join());
    expect(broken).toEqual([]);
  });

  it("fills the places, in the language in use", () => {
    expect(translate("Show {name}", { name: "A" })).toBe("Show A");
    setLanguage("fr");
    expect(translate("Show {name}", { name: "A" })).toBe("Afficher A");
    expect(document.documentElement.lang).toBe("fr");
    expect(translate("Something never translated")).toBe("Something never translated");
  });

  it("translates the word of a numbered name, and leaves other names alone", () => {
    setLanguage("fr");
    expect(translateName("Stroke 3", translate)).toBe("Trait 3");
    expect(translateName("Plate", translate)).toBe("Plaque");
    expect(translateName("Wheel 3", translate)).toBe("Wheel 3");
  });
});
