import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "blue-viral-page-settings-"));
const settingsPath = path.join(temporaryRoot, "page-settings.json");
process.env.BLUE_VIRAL_PAGE_SETTINGS_FILE = settingsPath;

const { getPageSettings, overwritePageSettings, pageSettingsFile } = await import("../bridge/page-settings-store.mjs");

test.after(() => {
  const resolved = path.resolve(temporaryRoot);
  const tempBase = `${path.resolve(os.tmpdir())}${path.sep}`;
  if (!resolved.startsWith(tempBase)) throw new Error("refusing to remove a directory outside the OS temp folder");
  fs.rmSync(resolved, { recursive: true, force: true });
  delete process.env.BLUE_VIRAL_PAGE_SETTINGS_FILE;
});

test("page settings use one versioned JSON file and preserve other pages on overwrite", () => {
  assert.equal(pageSettingsFile, path.resolve(settingsPath));
  assert.deepEqual(getPageSettings("tiktok-web").settings, {});

  overwritePageSettings("tiktok-web", { mode: "prepare", captionMode: "random" });
  overwritePageSettings("create-project", { form: { provider: "grok", sceneInputs: ["scene one"] } });
  overwritePageSettings("tiktok-web", { mode: "schedule", captionMode: "ai" });

  const persisted = JSON.parse(fs.readFileSync(settingsPath, "utf8"));
  assert.equal(persisted.schemaVersion, 1);
  assert.deepEqual(persisted.pages["tiktok-web"].settings, { mode: "schedule", captionMode: "ai" });
  assert.deepEqual(persisted.pages["create-project"].settings.form.sceneInputs, ["scene one"]);
  assert.match(persisted.pages["tiktok-web"].updatedAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.deepEqual(fs.readdirSync(temporaryRoot), ["page-settings.json"]);
});

test("page settings reject unknown pages, secrets, arrays, and oversized values", () => {
  assert.throws(() => getPageSettings("unknown"), /not allowed/);
  assert.throws(() => overwritePageSettings("characters", []), /must be an object/);
  assert.throws(() => overwritePageSettings("characters", { accessToken: "do-not-store" }), /protected field/);
  assert.throws(() => overwritePageSettings("characters", { form: { sessionCookie: "do-not-store" } }), /protected field/);
  assert.throws(() => overwritePageSettings("characters", { draft: "x".repeat(70 * 1024) }), /too large/);
});

test("Bridge and page clients expose durable per-page settings without persisting media blobs", async () => {
  const [server, client, tiktok, project, characters] = await Promise.all([
    fs.promises.readFile(new URL("../bridge/server.mjs", import.meta.url), "utf8"),
    fs.promises.readFile(new URL("../lib/client/page-settings.ts", import.meta.url), "utf8"),
    fs.promises.readFile(new URL("../app/tiktok-web/tiktok-web-client.tsx", import.meta.url), "utf8"),
    fs.promises.readFile(new URL("../app/create-project/create-project-client.tsx", import.meta.url), "utf8"),
    fs.promises.readFile(new URL("../app/characters/characters-client.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(server, /request\.method === "GET" && url\.pathname === "\/api\/page-settings"/);
  assert.match(server, /request\.method === "PUT" && url\.pathname === "\/api\/page-settings"/);
  assert.match(client, /const writeChains = new Map/);
  assert.match(client, /localStorage\.setItem/);
  assert.match(tiktok, /overwritePageSettings\("tiktok-web"/);
  assert.match(project, /overwritePageSettings\("create-project"/);
  assert.match(characters, /overwritePageSettings\("characters"/);
  assert.match(characters, /referenceAssetUrl: null/);
  assert.match(characters, /mediaId: null/);
});
