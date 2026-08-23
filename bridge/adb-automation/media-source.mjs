// Resolves a selectedMediaOrder entry (a project title, per the existing "กระจายงาน"/Settings
// modal media library — see app/tiktok-adb/settings-modal.tsx) to a real downloadable file
// by matching it against Blue Viral's own /api/results, then downloads it to a local temp
// file. The reference reads local files from a fixed folder; Blue Viral's media lives
// remotely (Flow-generated output URLs), so this is genuinely new — everything downstream
// (ADB push, TikTok picker, caption, publish) is otherwise unchanged from the reference.

import fs from "node:fs";
import fsPromises from "node:fs/promises";
import os from "node:os";
import path from "node:path";

async function fetchResults(appBaseUrl) {
  const res = await fetch(`${appBaseUrl}/api/results`, { signal: AbortSignal.timeout(10_000) });
  const payload = await res.json();
  if (!res.ok || !payload.ok) throw new Error("Could not load Results from the app");
  return payload.data?.results || [];
}

const tempDir = path.join(os.tmpdir(), "blue-viral-adb-media");

async function downloadToTemp(url, suggestedName) {
  const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`Download failed (${res.status}): ${url}`);
  await fsPromises.mkdir(tempDir, { recursive: true });
  const ext = path.extname(new URL(url).pathname) || ".mp4";
  const filePath = path.join(tempDir, `${suggestedName.replace(/[^\w.-]+/g, "_")}_${Date.now()}${ext}`);
  const buffer = Buffer.from(await res.arrayBuffer());
  await fsPromises.writeFile(filePath, buffer);
  return filePath;
}

// Returns [{ title, localFilePath }] for every selectedMediaOrder entry that resolved to a
// completed result; entries that no longer match anything are silently skipped (a project
// may have been deleted since it was selected) and logged by the caller.
//
// Matched by result id, NOT project title — project titles collide routinely (multiple Auto
// Play runs reusing the same career/story-type combo produce the exact same title), which
// used to resolve to an arbitrary one of several matching rows, sometimes a stale/deleted
// one. id is the real unique key the app's own results table already provides.
export async function resolveAndDownloadMedia(selectedMediaOrder, appBaseUrl) {
  if (!Array.isArray(selectedMediaOrder) || !selectedMediaOrder.length) return [];
  const results = await fetchResults(appBaseUrl);
  const byId = new Map(
    results.filter((row) => row.status === "completed" && row.outputUrl).map((row) => [row.id, row]),
  );
  const resolved = [];
  for (const id of selectedMediaOrder) {
    const row = byId.get(id);
    if (!row) continue;
    const title = row.projectTitle || id;
    const localFilePath = await downloadToTemp(row.outputUrl, title);
    resolved.push({ id, title, localFilePath });
  }
  return resolved;
}

export async function cleanupLocalTempFile(localFilePath) {
  if (!localFilePath) return;
  await fsPromises.unlink(localFilePath).catch(() => {});
}

export function tempDirForCleanupSweep() {
  return fs.existsSync(tempDir) ? tempDir : null;
}
