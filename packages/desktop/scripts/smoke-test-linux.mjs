/**
 * =============================================================================
 * Linux Smoke Test
 * =============================================================================
 *
 * Drives the real app on a Linux desktop: opens it, builds text with emojis,
 * opens a structure of a thousand parts, exports it, and starts again. It
 * talks to WebKitWebDriver, the driver that comes with the system's web view.
 *
 *   sudo apt install webkit2gtk-driver
 *   node scripts/smoke-test-linux.mjs /usr/bin/utraxis-3d [folder for the files]
 *
 * It needs a graphical session. `xvfb-run` gives one to a server.
 */

import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const app = path.resolve(process.argv[2] ?? "/usr/bin/utraxis-3d");
const out = path.resolve(process.argv[3] ?? mkdtempSync(path.join(tmpdir(), "utraxis-3d-files-")));
const PORT = 4455;
// A throwaway profile: the user's own projects are never touched
const profile = mkdtempSync(path.join(tmpdir(), "utraxis-3d-test-"));
mkdirSync(out, { recursive: true });

const driver = spawn("WebKitWebDriver", [`--port=${PORT}`], {
  stdio: ["ignore", "ignore", "inherit"],
  env: {
    ...process.env,
    TAURI_AUTOMATION: "true",
    TAURI_WEBVIEW_AUTOMATION: "true",
    XDG_DATA_HOME: path.join(profile, "data"),
    XDG_CONFIG_HOME: path.join(profile, "config"),
    XDG_CACHE_HOME: path.join(profile, "cache"),
  },
});

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function ask(method, route, body) {
  const response = await fetch(`http://127.0.0.1:${PORT}${route}`, { method, body: body && JSON.stringify(body) });
  const { value } = await response.json();
  if (value?.error) throw new Error(`${value.error}: ${value.message}`);
  return value;
}

let session = "";
async function open() {
  for (let attempt = 0; ; attempt++) {
    try {
      const { sessionId } = await ask("POST", "/session", {
        capabilities: { alwaysMatch: { "webkitgtk:browserOptions": { binary: app, args: [] } } },
      });
      session = `/session/${sessionId}`;
      await ask("POST", `${session}/timeouts`, { script: 60_000 });
      return;
    } catch (error) {
      if (attempt >= 20) throw error;
      await pause(250);
    }
  }
}

/** Run a function in the page, and wait for what it returns. */
const run = (action, ...args) =>
  ask("POST", `${session}/execute/sync`, { script: `return (${action}).apply(null, arguments)`, args });

/** Wait until a function of the page returns something. */
async function until(action, args = [], timeout = 20_000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const found = await run(action, ...args);
    if (found) return found;
    await pause(150);
  }
  throw new Error(`Nothing after ${timeout / 1000} s: ${String(action).slice(0, 90)} ${args}`);
}

/** Click on the visible element with this name or text, once it is there. */
const click = (name) => until((wanted) => {
  const named = [...document.querySelectorAll("button, [role=button], label, label *")].filter((element) =>
    [element.getAttribute("aria-label"), element.textContent.trim()].includes(wanted) && element.getClientRects().length > 0 && !element.closest("[inert]") && !element.disabled);
  named.at(-1)?.click();
  return named.length > 0;
}, [name]);

const project = () => run(() => JSON.parse(localStorage.getItem("utraxis3d:project")));
const message = () => run(() => document.querySelector("[role=status]")?.innerText ?? "");

/** The opening is over: the picture is there, and as bright as it gets */
const lit = () => until(() => document.querySelector("canvas")?.style.opacity === "1", [], 30_000);

async function shoot(name) {
  writeFileSync(path.join(out, `${name}.png`), Buffer.from(await ask("GET", `${session}/screenshot`), "base64"));
}

let failed = 0;
async function check(name, action) {
  const start = performance.now();
  try {
    const detail = await action();
    console.log(`ok    ${name} (${Math.round(performance.now() - start)} ms)${detail ? ` ${detail}` : ""}`);
  } catch (error) {
    failed++;
    console.log(`FAIL  ${name}: ${error.message.split("\n").slice(0, 3).join(" ")}`);
    await shoot(`failed-${failed}`).catch(() => {});
  }
}

try {
  await check("opens with a 3D canvas", async () => {
    await open();
    await until(() => !!document.querySelector("canvas"));
    await lit();
    return run(() => {
      const gl = document.createElement("canvas").getContext("webgl2");
      const info = gl?.getExtension("WEBGL_debug_renderer_info");
      return `${navigator.userAgent.match(/Version\/\S+/)}, ${gl ? gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) : "no WebGL 2"}`;
    });
  });

  await check("greets a first visit, in the language chosen", async () => {
    await click("English");
    await until(() => document.querySelector("[role=dialog]")?.innerText.includes("Welcome to Utraxis 3D"));
    await shoot("welcome");
    await click("Skip");
    await until(() => !document.querySelector("[role=dialog]"));
  });

  await check("turns emojis and any language into 3D", async () => {
    await click("Text");
    await until(() => !!document.querySelector('textarea[placeholder="Type something..."]'));
    await run((text) => {
      const field = document.querySelector('textarea[placeholder="Type something..."]');
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(field, text);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    }, "Ça 🚀 日本");
    await until(() => document.querySelectorAll('[role=group][aria-label="Letters"] button').length === 5);
    await pause(1500);
    if (await message()) throw new Error(await message());
    await shoot("text");
  });

  await check("opens a structure of a thousand parts", async () => {
    await run(() => {
      if (document.querySelector('[inert] button[aria-label="Close settings"]') || !document.querySelector('button[aria-label="Close settings"]')) {
        document.querySelector('button[aria-label="Settings"]').click();
      }
    });
    await pause(600);
    await run(() => {
      const header = [...document.querySelectorAll("button[aria-expanded]")].find((element) => element.textContent.trim() === "Project");
      if (header?.getAttribute("aria-expanded") === "false") header.click();
    });
    await click("Tutorial and models");
    while (await run(() => [...document.querySelectorAll("[role=dialog] button")].some((element) => element.textContent.trim() === "Next"))) await click("Next");
    await until(() => {
      const card = [...document.querySelectorAll("[role=dialog] button")].find((element) => element.textContent.includes("Steam locomotive"));
      card?.click();
      return !!card;
    });
    await until(() => JSON.parse(localStorage.getItem("utraxis3d:project")).solids?.length > 1000, [], 30_000);
    await click("Close settings");
    await pause(4000);
    if (await message()) throw new Error(await message());
    await shoot("locomotive");
    return `${(await project()).solids.length} parts`;
  });

  // The system's save dialog can't be driven from here: catch what is sent to it
  await run(() => {
    const send = window.fetch;
    window.__saved = [];
    window.fetch = (url, options) => {
      if (!String(url).endsWith("/save_file")) return send(url, options);
      const reader = new FileReader();
      reader.onload = () => window.__saved.push(reader.result.split(",")[1]);
      reader.readAsDataURL(new Blob([options.body]));
      return Promise.resolve(new Response("true", { headers: { "content-type": "application/json", "tauri-response": "ok" } }));
    };
  });

  for (const [i, [format, start]] of [["3MF", "PK"], ["GLB", "glTF"]].entries()) {
    await check(`exports ${format}`, async () => {
      await click("Download 3D");
      await click(format);
      if (format === "3MF") await until(() => document.querySelector("[role=dialog]")?.innerText.includes("206.0 × 78.0 × 106.3 mm"), [], 60_000);
      await click(`Download .${format.toLowerCase()}`);
      await until((count) => window.__saved.length >= count, [i + 1], 90_000);
      const file = Buffer.from(await run(() => window.__saved.at(-1)), "base64");
      if (!file.toString("latin1").startsWith(start)) throw new Error(`Invalid file of ${file.length} bytes`);
      writeFileSync(path.join(out, `locomotive.${format.toLowerCase()}`), file);
      await run(() => document.querySelector("[role=dialog] button[aria-label=Close], [role=dialog] button:last-of-type")?.click());
      await pause(500);
      return `${Math.round(file.length / 1024)} KB`;
    });
  }

  await check("never asks the network for anything", async () => {
    const outside = await run(() => performance.getEntriesByType("resource").map(({ name }) => name).filter((name) => /^https?:/.test(name) && new URL(name).host !== location.host && !new URL(name).host.endsWith("localhost")));
    if (outside.length) throw new Error(outside.slice(0, 3).join(" "));
  });

  await check("finds the work again after a restart", async () => {
    await ask("DELETE", session);
    await pause(1500);
    await open();
    await until(() => !!document.querySelector("canvas"));
    const { solids } = await project();
    if (!(solids?.length > 1000)) throw new Error(`${solids?.length} parts`);
    await lit();
    await pause(2000);
    await shoot("restarted");
  });
} finally {
  await ask("DELETE", session).catch(() => {});
  driver.kill();
}

console.log(failed ? `\n${failed} failed` : `\nAll passed. Files and pictures: ${out}`);
process.exit(failed ? 1 : 0);
