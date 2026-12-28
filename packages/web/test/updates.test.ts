import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/version.json/route";
import { FRENCH } from "@/lib/french";
import { STORAGE_KEYS } from "@/lib/storage";
import { APP_VERSION, RELEASES, isNewer, lookForUpdate, looksByItself, readNotes, setLooksByItself, wasUpdated } from "@/lib/updates";

const ROOT = path.resolve(import.meta.dirname, "../../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

describe("versions", () => {
  it("orders them by number, not by letter", () => {
    expect(isNewer("1.10.0", "1.9.9")).toBe(true);
    expect(isNewer("v2.0.0", "1.9.9")).toBe(true);
    expect(isNewer("1.0.0", "1.0.0")).toBe(false);
    expect(isNewer("0.9.9", "1.0.0")).toBe(false);
  });

  it("never takes something else for a version", () => {
    for (const odd of [undefined, null, "", "next", "1.0", "<html>", 2]) expect(isNewer(odd, "1.0.0")).toBe(false);
  });

  it("is the same everywhere", () => {
    for (const name of ["engine", "web", "desktop"]) expect(JSON.parse(read(`packages/${name}/package.json`)).version, name).toBe(APP_VERSION);
    expect(read("packages/desktop/src-tauri/Cargo.toml")).toContain(`version = "${APP_VERSION}"`);
  });
});

describe("the list of what is new", () => {
  it("goes from the newest to the oldest", () => {
    RELEASES.slice(1).forEach((release, i) => expect(isNewer(RELEASES[i].version, release.version)).toBe(true));
    for (const { date, points } of RELEASES) {
      expect(new Date(date).toISOString().slice(0, 10)).toBe(date);
      expect(points.length).toBeGreaterThan(0);
    }
  });

  it("is written in French too", () => {
    const missing = RELEASES.flatMap(({ title, points }) => [title, ...points]).filter((text) => !(text in FRENCH));
    expect(missing).toEqual([]);
  });

  it("is what the changelog says", () => {
    const changelog = read("CHANGELOG.md");
    for (const { version, points } of RELEASES) {
      expect(changelog).toContain(`## ${version} · `);
      points.forEach((point) => expect(changelog).toContain(`- ${point}`));
    }
  });

  it("reads the notes of a release", () => {
    expect(readNotes("## 2.0.0\n\n- One thing.\n* Another.\n\nMore text")).toEqual(["One thing.", "Another."]);
    expect(readNotes("")).toEqual([]);
  });
});

describe("looking for a new version on the website", () => {
  const answer = (body: string, status = 200) => vi.stubGlobal("fetch", vi.fn(async () => new Response(body, { status })));
  afterEach(() => vi.unstubAllGlobals());

  it("finds the one that is online", async () => {
    answer('{"version":"99.0.0"}');
    expect(await lookForUpdate()).toEqual({ version: "99.0.0", notes: [] });
  });

  it("finds nothing when it is the same, older or unreadable", async () => {
    vi.stubGlobal("fetch", async () => GET());
    expect(await lookForUpdate()).toBeNull();
    answer('{"version":"0.0.1"}');
    expect(await lookForUpdate()).toBeNull();
    answer("{}");
    expect(await lookForUpdate()).toBeNull();
  });

  it("says so when nothing answers", async () => {
    answer("not found", 404);
    await expect(lookForUpdate()).rejects.toThrow("The list of versions could not be read.");
  });
});

describe("after an update", () => {
  beforeEach(() => {
    const kept = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
      removeItem: (key: string) => void kept.delete(key),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it("tells it once, and not to somebody new", () => {
    expect(wasUpdated()).toBe(false);
    localStorage.setItem(STORAGE_KEYS.version, "0.7.0");
    expect(wasUpdated()).toBe(true);
    expect(wasUpdated()).toBe(false);
  });

  it("knows those who came before versions were kept", () => {
    localStorage.setItem(STORAGE_KEYS.welcomed, "1");
    expect(wasUpdated()).toBe(true);
  });

  it("stops looking when told to", () => {
    expect(looksByItself()).toBe(true);
    setLooksByItself(false);
    expect(looksByItself()).toBe(false);
    setLooksByItself(true);
    expect(looksByItself()).toBe(true);
  });
});
