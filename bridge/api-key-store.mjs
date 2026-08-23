import crypto from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { hardenSecretFile, protectSecret, unprotectSecret } from "./os-secret-store.mjs";

const SCHEMA_VERSION = 1;
const PROVIDERS = new Set(["openai", "openrouter", "gemini", "kie"]);
const PROVIDER_LABELS = { openai: "OpenAI", openrouter: "OpenRouter", gemini: "Gemini", kie: "KIE.ai" };
const REQUEST_TIMEOUT_MS = 12_000;
const PROMPT_PROVIDER_PRIORITY = ["openai", "openrouter", "gemini"];

export const apiKeysFile = path.resolve(process.env.BLUE_VIRAL_API_KEYS_FILE
  || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "Blue Viral", "api-keys.json"));

function providerName(value) {
  const provider = String(value || "").trim().toLowerCase();
  if (!PROVIDERS.has(provider)) throw new Error("API provider is not allowed");
  return provider;
}

function validKey(value) {
  const key = typeof value === "string" ? value.trim() : "";
  if (key.length < 20 || key.length > 8_192 || /[\r\n\u0000]/.test(key)) {
    throw new Error("API key ไม่ถูกต้อง กรุณาตรวจสอบแล้ววางใหม่");
  }
  return key;
}

async function readDocument() {
  try {
    const parsed = JSON.parse(await readFile(apiKeysFile, "utf8"));
    if (parsed?.schemaVersion !== SCHEMA_VERSION || !parsed.providers || typeof parsed.providers !== "object") {
      throw new Error("invalid API key store");
    }
    return parsed;
  } catch {
    return { schemaVersion: SCHEMA_VERSION, updatedAt: null, providers: {} };
  }
}

async function writeDocument(document) {
  const temporary = `${apiKeysFile}.${process.pid}.${crypto.randomUUID()}.tmp`;
  await mkdir(path.dirname(apiKeysFile), { recursive: true });
  await writeFile(temporary, `${JSON.stringify(document, null, 2)}\n`, { mode: 0o600 });
  await rename(temporary, apiKeysFile);
  await hardenSecretFile(apiKeysFile);
}

function safeProviderStatus(provider, row) {
  const configured = Boolean(row?.keyProtected);
  return {
    provider,
    configured,
    masked: configured ? `••••••••${String(row.last4 || "")}` : null,
    updatedAt: configured ? row.updatedAt || null : null,
  };
}

export async function getApiKeyStatus() {
  const document = await readDocument();
  return {
    providers: Object.fromEntries([...PROVIDERS].map((provider) => [provider, safeProviderStatus(provider, document.providers[provider])])),
    updatedAt: document.updatedAt || null,
  };
}

export async function saveApiKeys(input = {}) {
  const entries = Object.entries(input)
    .filter(([provider, value]) => PROVIDERS.has(provider) && typeof value === "string" && value.trim())
    .map(([provider, value]) => [providerName(provider), validKey(value)]);
  if (!entries.length) throw new Error("กรุณากรอก API key อย่างน้อยหนึ่งช่อง");

  const document = await readDocument();
  const now = new Date().toISOString();
  for (const [provider, key] of entries) {
    document.providers[provider] = {
      keyProtected: await protectSecret(key),
      last4: key.slice(-4),
      updatedAt: now,
    };
  }
  document.schemaVersion = SCHEMA_VERSION;
  document.updatedAt = now;
  await writeDocument(document);
  return getApiKeyStatus();
}

export async function deleteApiKey(value) {
  const provider = providerName(value);
  const document = await readDocument();
  if (document.providers[provider]) {
    delete document.providers[provider];
    document.updatedAt = new Date().toISOString();
    await writeDocument(document);
  }
  return getApiKeyStatus();
}

async function storedApiKey(provider) {
  const document = await readDocument();
  const protectedValue = document.providers[provider]?.keyProtected;
  if (!protectedValue) throw new Error(`ยังไม่ได้บันทึก API key ของ ${PROVIDER_LABELS[provider]}`);
  return validKey(await unprotectSecret(protectedValue));
}

export async function getPromptApiKeyCandidates() {
  const document = await readDocument();
  const candidates = [];
  for (const provider of PROMPT_PROVIDER_PRIORITY) {
    const protectedValue = document.providers[provider]?.keyProtected;
    if (!protectedValue) continue;
    candidates.push({ provider, key: validKey(await unprotectSecret(protectedValue)) });
  }
  return candidates;
}

export async function assertPromptApiKeyConfigured() {
  const document = await readDocument();
  const configured = PROMPT_PROVIDER_PRIORITY.filter((provider) => Boolean(document.providers[provider]?.keyProtected));
  if (!configured.length) {
    const error = new Error("กรุณาตั้งค่า OpenAI, OpenRouter หรือ Gemini API Key ในหน้า Setting API ก่อนเริ่มสร้างวิดีโอ");
    error.code = "PROMPT_API_KEY_REQUIRED";
    error.action = "open_api_settings";
    throw error;
  }
  return { ready: true, providers: configured };
}

async function responsePayload(response) {
  const text = (await response.text()).slice(0, 64 * 1024);
  try { return text ? JSON.parse(text) : {}; } catch { return {}; }
}

function providerError(provider, response, payload) {
  const label = PROVIDER_LABELS[provider];
  if (response.status === 401 || response.status === 403) return `API key ของ ${label} ไม่ถูกต้องหรือไม่มีสิทธิ์ใช้งาน`;
  if (response.status === 429) return `${label} จำกัดจำนวนคำขอชั่วคราว กรุณาลองใหม่ภายหลัง`;
  if (provider === "kie" && Number(payload?.code) !== 200) return `${label} ปฏิเสธ API key หรือไม่สามารถอ่านเครดิตได้`;
  return `ทดสอบ ${label} ไม่สำเร็จ (HTTP ${response.status})`;
}

async function providerRequest(provider, key) {
  const signal = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  if (provider === "openai") {
    return fetch("https://api.openai.com/v1/models/gpt-4o-mini", {
      headers: { Authorization: `Bearer ${key}` }, signal,
    });
  }
  if (provider === "openrouter") {
    return fetch("https://openrouter.ai/api/v1/key", {
      headers: { Authorization: `Bearer ${key}` }, signal,
    });
  }
  if (provider === "gemini") {
    return fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1", {
      headers: { "x-goog-api-key": key }, signal,
    });
  }
  return fetch("https://api.kie.ai/api/v1/chat/credit", {
    headers: { Authorization: `Bearer ${key}` }, signal,
  });
}

export async function testApiKey(value, candidateKey = "") {
  const provider = providerName(value);
  const key = candidateKey ? validKey(candidateKey) : await storedApiKey(provider);
  let response;
  try {
    response = await providerRequest(provider, key);
  } catch (error) {
    const label = PROVIDER_LABELS[provider];
    if (error?.name === "TimeoutError") throw new Error(`ทดสอบ ${label} หมดเวลา กรุณาตรวจสอบอินเทอร์เน็ต`);
    throw new Error(`เชื่อมต่อ ${label} ไม่สำเร็จ กรุณาตรวจสอบอินเทอร์เน็ต`);
  }
  const payload = await responsePayload(response);
  if (!response.ok || (provider === "kie" && Number(payload?.code) !== 200)) {
    throw new Error(providerError(provider, response, payload));
  }
  const detail = provider === "kie" && Number.isFinite(Number(payload?.data))
    ? ` เครดิตคงเหลือ ${Number(payload.data).toLocaleString("th-TH")}`
    : "";
  return { provider, ok: true, message: `เชื่อมต่อ ${PROVIDER_LABELS[provider]} สำเร็จ${detail}` };
}
