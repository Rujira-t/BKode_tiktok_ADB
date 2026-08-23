import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "blue-viral-api-keys-"));
const storePath = path.join(temporaryRoot, "api-keys.json");
process.env.BLUE_VIRAL_API_KEYS_FILE = storePath;

const secrets = await import("../bridge/os-secret-store.mjs");
secrets.setSecretProtectorForTests({
  protect: async (value) => Buffer.from(`protected:${value}`, "utf8").toString("base64"),
  unprotect: async (value) => Buffer.from(value, "base64").toString("utf8").replace(/^protected:/, ""),
});
const store = await import("../bridge/api-key-store.mjs");

test.after(() => {
  secrets.setSecretProtectorForTests(null);
  const resolved = path.resolve(temporaryRoot);
  if (!resolved.startsWith(`${path.resolve(os.tmpdir())}${path.sep}`)) throw new Error("unsafe temporary path");
  fs.rmSync(resolved, { recursive: true, force: true });
  delete process.env.BLUE_VIRAL_API_KEYS_FILE;
});

test("API keys are encrypted at rest and status never exposes plaintext", async () => {
  const openai = "sk-test-openai-1234567890abcd";
  const gemini = "AIza-test-gemini-1234567890";
  const status = await store.saveApiKeys({ openai, gemini, ignored: "not-allowed" });
  assert.equal(status.providers.openai.configured, true);
  assert.equal(status.providers.openrouter.configured, false);
  assert.equal(status.providers.gemini.masked, `••••••••${gemini.slice(-4)}`);
  const serialized = fs.readFileSync(storePath, "utf8");
  assert.doesNotMatch(serialized, new RegExp(openai));
  assert.doesNotMatch(serialized, new RegExp(gemini));
});

test("every provider has a non-generating Test API request", async () => {
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), headers: init.headers || {} });
    if (String(url).includes("api.kie.ai")) return new Response(JSON.stringify({ code: 200, msg: "success", data: 25 }), { status: 200 });
    return new Response(JSON.stringify({ data: [], models: [] }), { status: 200 });
  };
  try {
    const candidate = "test-provider-key-1234567890";
    for (const provider of ["openai", "openrouter", "gemini", "kie"]) {
      const result = await store.testApiKey(provider, candidate);
      assert.equal(result.ok, true);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.deepEqual(calls.map((call) => new URL(call.url).hostname), [
    "api.openai.com", "openrouter.ai", "generativelanguage.googleapis.com", "api.kie.ai",
  ]);
  assert.equal(calls.some((call) => call.url.includes("test-provider-key")), false);
});

test("stored keys can be deleted without affecting other providers", async () => {
  await store.deleteApiKey("openai");
  const status = await store.getApiKeyStatus();
  assert.equal(status.providers.openai.configured, false);
  assert.equal(status.providers.gemini.configured, true);
  await assert.rejects(() => store.testApiKey("openai"), /ยังไม่ได้บันทึก/);
});

test("Settings page and Bridge expose Save, Test and Delete contracts for all providers", async () => {
  const [server, client] = await Promise.all([
    fs.promises.readFile(new URL("../bridge/server.mjs", import.meta.url), "utf8"),
    fs.promises.readFile(new URL("../app/settings/settings-client.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(server, /\/api\/settings\/api-keys\/test/);
  assert.match(server, /\/api\/settings\/api-keys\/delete/);
  for (const provider of ["openai", "openrouter", "gemini", "kie"]) assert.match(client, new RegExp(`key: "${provider}"`));
  assert.match(client, /Test API/);
  assert.match(client, /type=\{visible\[provider\.key\] \? "text" : "password"\}/);
});

