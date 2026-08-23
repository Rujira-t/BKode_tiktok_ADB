import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const SCHEMA_VERSION = 1;
const MAX_SETTINGS_BYTES = 64 * 1024;
const ALLOWED_PAGES = new Set(["tiktok-web", "create-project", "characters"]);
const SECRET_KEY = /(?:cookie|token|secret|password|authorization|captcha|session|credential|signed.?url)/i;

export const pageSettingsFile = path.resolve(process.env.BLUE_VIRAL_PAGE_SETTINGS_FILE
  || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "Blue Viral", "page-settings.json"));

function requiredPage(value) {
  const page = String(value || "").trim();
  if (!ALLOWED_PAGES.has(page)) throw new Error("page settings key is not allowed");
  return page;
}

function readStore() {
  try {
    const parsed = JSON.parse(fs.readFileSync(pageSettingsFile, "utf8"));
    if (parsed?.schemaVersion !== SCHEMA_VERSION || !parsed.pages || typeof parsed.pages !== "object") throw new Error("invalid schema");
    return parsed;
  } catch {
    return { schemaVersion: SCHEMA_VERSION, updatedAt: null, pages: {} };
  }
}

function validateSettings(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("page settings must be an object");
  const visit = (current) => {
    if (!current || typeof current !== "object") return;
    if (Array.isArray(current)) return current.forEach(visit);
    for (const [key, child] of Object.entries(current)) {
      if (SECRET_KEY.test(key)) throw new Error("page settings contain a protected field");
      visit(child);
    }
  };
  visit(value);
  const serialized = JSON.stringify(value);
  if (Buffer.byteLength(serialized, "utf8") > MAX_SETTINGS_BYTES) throw new Error("page settings are too large");
  return JSON.parse(serialized);
}

function atomicWrite(store) {
  fs.mkdirSync(path.dirname(pageSettingsFile), { recursive: true });
  const temporary = `${pageSettingsFile}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(store, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  fs.renameSync(temporary, pageSettingsFile);
}

export function getPageSettings(pageKey) {
  const page = requiredPage(pageKey);
  const row = readStore().pages[page];
  return {
    page,
    settings: row?.settings && typeof row.settings === "object" ? row.settings : {},
    updatedAt: row?.updatedAt || null,
    schemaVersion: SCHEMA_VERSION,
  };
}

export function overwritePageSettings(pageKey, input) {
  const page = requiredPage(pageKey);
  const settings = validateSettings(input);
  const now = new Date().toISOString();
  const store = readStore();
  store.schemaVersion = SCHEMA_VERSION;
  store.updatedAt = now;
  store.pages[page] = { updatedAt: now, settings };
  atomicWrite(store);
  return { page, settings, updatedAt: now, schemaVersion: SCHEMA_VERSION };
}

