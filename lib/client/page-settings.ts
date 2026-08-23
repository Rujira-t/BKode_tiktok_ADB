import { localBridgeFetch } from "./local-bridge";

export type PageSettingsKey = "tiktok-web" | "create-project" | "characters";

const CACHE_PREFIX = "blue-viral.page-settings.v1.";
const writeChains = new Map<PageSettingsKey, Promise<void>>();

function objectValue(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function readCache(page: PageSettingsKey) {
  try { return objectValue(JSON.parse(localStorage.getItem(`${CACHE_PREFIX}${page}`) || "{}")); }
  catch { return {}; }
}

function writeCache(page: PageSettingsKey, settings: Record<string, unknown>) {
  localStorage.setItem(`${CACHE_PREFIX}${page}`, JSON.stringify(settings));
}

export async function loadPageSettings(page: PageSettingsKey) {
  const cached = readCache(page);
  try {
    const response = await localBridgeFetch(`/api/page-settings?page=${encodeURIComponent(page)}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(3_000),
    });
    const payload = await response.json() as { ok?: boolean; data?: { settings?: unknown } };
    if (!response.ok || payload.ok !== true) return cached;
    const settings = objectValue(payload.data?.settings);
    if (Object.keys(settings).length > 0) writeCache(page, settings);
    return Object.keys(settings).length > 0 ? settings : cached;
  } catch {
    return cached;
  }
}

export function overwritePageSettings(page: PageSettingsKey, settings: Record<string, unknown>) {
  const snapshot = JSON.parse(JSON.stringify(settings)) as Record<string, unknown>;
  writeCache(page, snapshot);
  const previous = writeChains.get(page) || Promise.resolve();
  const next = previous.catch(() => undefined).then(async () => {
    const response = await localBridgeFetch(`/api/page-settings?page=${encodeURIComponent(page)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ settings: snapshot }),
      signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) throw new Error(`page settings write failed (${response.status})`);
  });
  writeChains.set(page, next);
  void next.catch(() => undefined);
}

