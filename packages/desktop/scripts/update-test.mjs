/**
 * =============================================================================
 * Update Test
 * =============================================================================
 *
 * Follows somebody who has an older version: installs it, makes something, is
 * told about the new version, refuses a forged one, accepts the real one, and
 * finds the project again. Windows only, with two installers signed by a key
 * made for the test: see "Trying an update" in docs/DEPLOY.md.
 *
 *   node scripts/update-test.mjs <older setup.exe> <folder of the new one> <version of the new one>
 *
 * It installs and removes Utraxis 3D on this computer: remove yours before.
 */

import { execFileSync, spawn } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const here = path.dirname(fileURLToPath(import.meta.url));
const [older, newer, version] = process.argv.slice(2);
if (!version) throw new Error("Usage: update-test.mjs <older setup.exe> <folder of the new one> <version of the new one>");

/** The address that release-config.mjs was given */
const ADDRESS = "http://127.0.0.1:3199";
const DEBUG_PORT = 9334;
const work = mkdtempSync(path.join(tmpdir(), "utraxis-3d-update-"));
const [installed, profile, dist] = ["app", "profile", "dist"].map((name) => path.join(work, name));
const app = path.join(installed, "utraxis-3d.exe");
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const powershell = (command) => execFileSync("powershell", ["-NoProfile", "-Command", command], { encoding: "utf8" }).trim();
const fileVersion = () => powershell(`(Get-Item -LiteralPath '${app}').VersionInfo.ProductVersion`);
const running = () => powershell(`(Get-Process utraxis-3d -ErrorAction SilentlyContinue | Where-Object Path -eq '${app}').Id -join ' '`);
async function until(what, test, seconds = 40) {
  for (let i = 0; i < seconds * 4; i++) {
    if (await test()) return;
    await pause(250);
  }
  throw new Error(`Waited ${seconds} s in vain: ${what}`);
}

let failed = 0;
async function check(name, action) {
  if (failed) return console.log(`skip  ${name}`);
  try {
    const detail = await action();
    console.log(`ok    ${name}${detail ? ` (${detail})` : ""}`);
  } catch (error) {
    failed++;
    console.log(`FAIL  ${name}: ${error.message.split("\n")[0]}`);
  }
}

let forged = true;
const asked = [];
const server = createServer((request, response) => {
  const name = decodeURIComponent(request.url.slice(1));
  asked.push(name);
  const file = path.join(dist, path.basename(name));
  if (!existsSync(file)) return response.writeHead(404).end();
  const content = readFileSync(file);
  if (forged && name.endsWith(".exe")) content[content.length >> 1] ^= 1;
  response.writeHead(200, { "content-length": content.length }).end(content);
});

async function open() {
  spawn(app, [], {
    detached: true, stdio: "ignore",
    env: { ...process.env, WEBVIEW2_USER_DATA_FOLDER: profile, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${DEBUG_PORT}` },
  }).unref();
  let page;
  let browser;
  await until("the window", async () => {
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${DEBUG_PORT}`).catch(() => null);
    page = browser?.contexts()[0]?.pages()[0];
    return !!page;
  });
  page.setDefaultTimeout(15_000);
  return { page, browser };
}
const stop = () => powershell(`Get-Process utraxis-3d -ErrorAction SilentlyContinue | Where-Object Path -eq '${app}' | Stop-Process -Force`);
const words = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("utraxis3d:project") ?? "{}").text);
const shownVersion = (page) => page.evaluate(() => window.__TAURI_INTERNALS__.invoke("plugin:app|version"));
const WORDS = "Kept by the update";

try {
  execFileSync(process.execPath, [path.join(here, "update-manifest.mjs"), newer, dist, ADDRESS, version], { stdio: "inherit" });
  await new Promise((resolve) => server.listen(Number(new URL(ADDRESS).port), "127.0.0.1", resolve));
  let session;

  await check("installs the older version", async () => {
    execFileSync(older, ["/S", `/D=${installed}`], { windowsVerbatimArguments: true });
    await until("the program", () => existsSync(app));
    return fileVersion();
  });
  await check("tells that there is a new one", async () => {
    session = await open();
    const { page } = session;
    await page.waitForSelector("canvas");
    await page.evaluate(() => localStorage.setItem("utraxis3d:welcomed", "1"));
    await page.reload();
    await page.waitForSelector("canvas");
    await page.getByRole("button", { name: "Text", exact: true }).first().click();
    await page.locator("textarea").first().fill(WORDS);
    await page.getByText(`Version ${version} is available`).waitFor();
    return shownVersion(page);
  });
  await check("refuses a file that the author did not sign", async () => {
    const { page } = session;
    await page.getByRole("button", { name: "Install and restart" }).click();
    await page.getByText("The update was refused").waitFor({ timeout: 40_000 });
    if (fileVersion().startsWith(version)) throw new Error("The forged version was installed");
  });
  await check("installs the signed one and starts again", async () => {
    forged = false;
    const { page } = session;
    // Written less than a moment before: it has to be saved all the same
    await page.reload();
    await page.waitForSelector("canvas");
    await page.getByText(`Version ${version} is available`).waitFor();
    const before = running();
    await page.getByRole("button", { name: "Install and restart" }).click();
    await until("the new version", () => fileVersion().startsWith(version), 90);
    await until("the window of the new version", () => running() && running() !== before);
    return fileVersion();
  });
  await check("finds the project again", async () => {
    stop();
    await pause(1500);
    session = await open();
    await session.page.waitForSelector("canvas");
    const [text, now] = [await words(session.page), await shownVersion(session.page)];
    if (text !== WORDS || now !== version) throw new Error(`"${text}" in version ${now}`);
    return now;
  });
  await check("has nothing more to install", async () => {
    const before = asked.length;
    await until("a look at the list", () => asked.slice(before).includes("latest.json"));
    await pause(1000);
    if (await session.page.getByText("is available").count()) throw new Error("It offers the version it has");
  });
} finally {
  if (existsSync(app)) {
    stop();
    await pause(1000);
    execFileSync(path.join(installed, "uninstall.exe"), ["/S"]);
    await until("the removal", () => !existsSync(app)).catch(() => console.log(`Remove ${installed} by hand`));
  }
  server.closeAllConnections();
  server.close();
  await pause(1000);
  rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
}
process.exit(failed ? 1 : 0);
