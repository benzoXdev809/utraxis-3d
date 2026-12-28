/**
 * =============================================================================
 * Release
 * =============================================================================
 *
 * What is new is written once, at the top of `releases.json`. This puts its
 * version in every file that has one, and writes the changelog.
 *
 *   npm run release                  update the files
 *   npm run release -- --check       fail if a file is behind
 *   npm run release -- --check v1.0.0   the same, for the tag being released
 */

import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const releases = JSON.parse(readFileSync(path.join(root, "packages/web/src/lib/releases.json"), "utf8"));
const { version } = releases[0];
const [check, tag] = process.argv[2] === "--check" ? [true, process.argv[3]] : [false];

if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`"${version}" is not a version such as 1.2.0`);
if (tag && tag !== `v${version}`) throw new Error(`The tag is ${tag}, but the newest version in releases.json is ${version}`);

const changelog = `# Changelog

Written by \`npm run release\` from [releases.json](packages/web/src/lib/releases.json), which the app shows under "What's new".
${releases.map(({ version, date, title, points }) => `
## ${version} · ${title}

${date}

${points.map((point) => `- ${point}`).join("\n")}
`).join("")}`;

/** Put the version where `pattern` ends, exactly once */
const after = (pattern) => (text, file) => {
  const found = text.match(new RegExp(pattern.source, "g"))?.length ?? 0;
  if (found !== 1) throw new Error(`${file}: expected one version, found ${found}`);
  return text.replace(new RegExp(`(${pattern.source})\\d+\\.\\d+\\.\\d+`), `$1${version}`);
};
const packages = ["engine", "web", "desktop"];
const steps = [
  ...packages.map((name) => [`packages/${name}/package.json`, after(/\n {2}"version": "/)]),
  ...packages.map((name) => ["package-lock.json", after(new RegExp(`"packages/${name}": \\{\\n(?: {6}"name": .+\\n)? {6}"version": "`))]),
  ["packages/desktop/src-tauri/Cargo.toml", after(/name = "utraxis-3d"\nversion = "/)],
  ["packages/desktop/src-tauri/Cargo.lock", after(/name = "utraxis-3d"\nversion = "/)],
  ...["packages/engine/README.md", "packages/engine/llms.txt", "llms.txt"].flatMap((file) => [[file, after(/releases\/download\/v/)], [file, after(/utraxis3d-/)]]),
  ["CHANGELOG.md", () => changelog],
];

const behind = new Set();
for (const [file, change] of steps) {
  const full = path.join(root, file);
  let text = "";
  try { text = readFileSync(full, "utf8"); } catch { if (file !== "CHANGELOG.md") throw new Error(`${file} is missing`); }
  // Git may have checked the file out with Windows line endings
  const plain = text.replaceAll("\r\n", "\n");
  const next = change(plain, file);
  if (next === plain) continue;
  behind.add(file);
  if (!check) writeFileSync(full, text.includes("\r\n") ? next.replaceAll("\n", "\r\n") : next);
}

if (check && behind.size > 0) {
  console.error(`Not at version ${version}: ${[...behind].join(", ")}. Run "npm run release".`);
  process.exit(1);
}
console.log(behind.size > 0 ? `Version ${version} written in ${[...behind].join(", ")}` : `Everything is at version ${version}`);
