/**
 * =============================================================================
 * Update Manifest
 * =============================================================================
 *
 * Gathers the installers of every system in one folder, with names that suit an
 * address, and writes `latest.json`: the list that installed apps read to find
 * and check a new version.
 *
 *   node update-manifest.mjs <built files> <folder to make> <address of the files> [version]
 *
 * The version is the newest one of releases.json, unless another is given.
 */

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const [from, to, address, tried] = process.argv.slice(2);
if (!address) throw new Error("Usage: update-manifest.mjs <built files> <folder to make> <address of the files>");

const releases = JSON.parse(readFileSync(new URL("../../web/src/lib/releases.json", import.meta.url), "utf8"));
const [{ version: newest, date, title, points }] = releases;
const version = tried ?? newest;

/** Which computers a file is for. The first word is the installer it came with */
const SYSTEMS = [
  [/_x64-setup\.exe$/, "windows-x86_64"],
  [/_amd64\.AppImage$/, "linux-x86_64-appimage"],
  [/_amd64\.deb$/, "linux-x86_64-deb"],
  [/\.app\.tar\.gz$/, "darwin-aarch64"],
];
const plain = (name) => name.replaceAll(" ", "-").replace(/\.app\.tar\.gz$/, `_${version}_aarch64.app.tar.gz`);

const files = readdirSync(from, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() && /\.(exe|AppImage|deb|dmg|app\.tar\.gz)$/.test(entry.name))
  .map((entry) => path.join(entry.parentPath, entry.name));

mkdirSync(to, { recursive: true });
const platforms = {};
for (const file of files) {
  const name = plain(path.basename(file));
  if (!name.includes(version)) throw new Error(`${path.basename(file)} is not version ${version}`);
  copyFileSync(file, path.join(to, name));
  const system = SYSTEMS.find(([pattern]) => pattern.test(name))?.[1];
  if (!system) continue;
  if (!existsSync(`${file}.sig`)) {
    console.warn(`${name} is not signed: people can download it, but it will not reach those who have the app`);
    continue;
  }
  platforms[system] = { signature: readFileSync(`${file}.sig`, "utf8").trim(), url: `${address.replace(/\/$/, "")}/${name}` };
}
if (Object.keys(platforms).length === 0) throw new Error(`No signed installer in ${path.resolve(from)}`);

const notes = `## ${title}\n\n${points.map((point) => `- ${point}`).join("\n")}\n`;
writeFileSync(path.join(to, "latest.json"), `${JSON.stringify({ version, notes, pub_date: `${date}T00:00:00Z`, platforms }, null, 2)}\n`);

/** The page people download from: the news, then which file is theirs */
const DOWNLOADS = [
  [/_x64-setup\.exe$/, "Windows 10 or 11"],
  [/_amd64\.deb$/, "Debian, Ubuntu, Mint"],
  [/_amd64\.AppImage$/, "Another Linux, 64-bit Intel or AMD"],
  [/\.dmg$/, "macOS"],
];
const names = files.map((file) => plain(path.basename(file)));
const rows = DOWNLOADS.flatMap(([pattern, computer]) => names.filter((name) => pattern.test(name)).map((name) => `| ${computer} | \`${name}\` |`));
writeFileSync(path.join(to, "notes.md"), `${notes}
## Which file

| Your computer | File |
| --- | --- |
${rows.join("\n")}

Windows shows a warning, because the installer has no paid certificate: *More info*, then *Run anyway*. On Linux, make the AppImage executable first. The checksums are in \`SHA256SUMS.txt\`.
`);
console.log(`${path.basename(fileURLToPath(import.meta.url))}: ${version} for ${Object.keys(platforms).join(", ")}`);
