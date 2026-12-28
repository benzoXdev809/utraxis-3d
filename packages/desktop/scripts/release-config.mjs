/**
 * =============================================================================
 * Release Configuration
 * =============================================================================
 *
 * Writes `src-tauri/release.conf.json`, which is added to `tauri.conf.json` for
 * the copies that are given to people: where they look for new versions, and
 * the public key that tells the real ones. Use it with `--config`.
 *
 *   UPDATER_PUBKEY=… node release-config.mjs https://…/latest.json
 */

import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const [address] = process.argv.slice(2);
const pubkey = process.env.UPDATER_PUBKEY?.trim();
if (!pubkey) throw new Error("UPDATER_PUBKEY is empty: see \"Updates for everybody\" in docs/DEPLOY.md");
const local = /^http:\/\/(127\.0\.0\.1|localhost):\d+\//.test(address ?? "");
if (!local && !/^https:\/\//.test(address ?? "")) throw new Error("Give the https address of latest.json");

const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src-tauri/release.conf.json");
writeFileSync(file, `${JSON.stringify({
  bundle: { createUpdaterArtifacts: true },
  // Without encryption on this computer only, to try an update before a release
  plugins: { updater: { pubkey, endpoints: [address], ...(local && { dangerousInsecureTransportProtocol: true }) } },
}, null, 2)}\n`);
console.log(`${path.relative(process.cwd(), file)}: new versions come from ${address}`);
