// Local JSON store for the /tiktok-adb page's post schedules + used-media history.
//
// Mirrors the reference app's (BKode_tiktok_ADB) data shapes 1:1 — same field names —
// so the distribute/schedule logic ported into the web UI reads naturally against this
// store. Follows the same on-disk convention as bridge/tiktok-post-store.mjs (atomic
// readJson/writeJson under %LOCALAPPDATA%\Blue Viral\, env-var overridable paths).

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const baseDir = path.resolve(process.env.BLUE_VIRAL_STATE_DIR
  || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "Blue Viral"));
const schedulesFile = path.resolve(process.env.BLUE_VIRAL_ADB_POST_SCHEDULES_FILE
  || path.join(baseDir, "adb-post-schedules.json"));
const historyFile = path.resolve(process.env.BLUE_VIRAL_ADB_POST_HISTORY_FILE
  || path.join(baseDir, "adb-post-history.json"));

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return fallback;
  }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 });
  fs.renameSync(temporary, file);
}

function safeText(value, length = 200) {
  return String(value ?? "").trim().slice(0, length);
}

// ---- post schedules: { devices: { [deviceId]: schedule } } ----

const SELECTION_MODES = new Set(["manual_order", "shuffle_per_cycle", "sequential"]);
const MEDIA_TYPES = new Set(["auto", "image", "video"]);

function normalizeSchedule(value = {}) {
  const selectedMediaOrder = Array.isArray(value.selectedMediaOrder)
    ? value.selectedMediaOrder.map((entry) => safeText(entry, 300)).filter(Boolean)
    : [];
  const times = Array.isArray(value.times)
    ? value.times.map((entry) => safeText(entry, 40)).filter(Boolean)
    : [];
  const manualOrderLimit = Number(value.manualOrderLimit);
  const postReturnWaitMs = Number(value.postReturnWaitMs);
  return {
    enabled: Boolean(value.enabled),
    times,
    mediaType: MEDIA_TYPES.has(value.mediaType) ? value.mediaType : "auto",
    captionText: safeText(value.captionText, 2_000),
    selectionMode: SELECTION_MODES.has(value.selectionMode) ? value.selectionMode : "shuffle_per_cycle",
    selectedMediaOrder,
    manualOrderLimit: Number.isFinite(manualOrderLimit) ? Math.max(0, Math.trunc(manualOrderLimit)) : selectedMediaOrder.length,
    stopWhenManualOrderDone: Boolean(value.stopWhenManualOrderDone),
    postReturnToNormalLoop: value.postReturnToNormalLoop !== false,
    postReturnWaitMs: Number.isFinite(postReturnWaitMs) ? Math.max(0, Math.trunc(postReturnWaitMs)) : 0,
    updatedAt: new Date().toISOString(),
  };
}

export function readSchedules() {
  const data = readJson(schedulesFile, null);
  return data && typeof data === "object" && data.devices && typeof data.devices === "object"
    ? data
    : { devices: {} };
}

export function getScheduleForDevice(deviceId) {
  const id = safeText(deviceId, 128);
  if (!id) return null;
  return readSchedules().devices[id] || null;
}

// Merges over the previously-saved schedule (like the reference app's POST /post-schedules
// handler) rather than replacing it wholesale — callers routinely save just one slice
// (e.g. only selectedMediaOrder from the media-library auto-save) and must not wipe out
// fields (times, captionText, ...) that a different part of the UI already saved.
export function setScheduleForDevice(deviceId, value = {}) {
  const id = safeText(deviceId, 128);
  if (!id) throw new Error("deviceId is required");
  const data = readSchedules();
  const next = normalizeSchedule({ ...(data.devices[id] || {}), ...value });
  data.devices[id] = next;
  writeJson(schedulesFile, data);
  return { deviceId: id, ...next };
}

export function deleteScheduleForDevice(deviceId) {
  const id = safeText(deviceId, 128);
  const data = readSchedules();
  const existed = Boolean(data.devices[id]);
  delete data.devices[id];
  writeJson(schedulesFile, data);
  return { removed: existed, deviceId: id };
}

// ---- post history: { rounds, mediaQueues, deviceMediaHistory } ----

function emptyHistory() {
  return { rounds: {}, mediaQueues: {}, deviceMediaHistory: {} };
}

export function readHistory() {
  const data = readJson(historyFile, null);
  if (!data || typeof data !== "object") return emptyHistory();
  return {
    rounds: data.rounds && typeof data.rounds === "object" ? data.rounds : {},
    mediaQueues: data.mediaQueues && typeof data.mediaQueues === "object" ? data.mediaQueues : {},
    deviceMediaHistory: data.deviceMediaHistory && typeof data.deviceMediaHistory === "object" ? data.deviceMediaHistory : {},
  };
}

export function getUsedMediaForDevice(deviceId) {
  const data = readHistory();
  const entry = data.deviceMediaHistory[safeText(deviceId, 128)];
  const posted = Array.isArray(entry?.posted) ? entry.posted : [];
  return {
    received: Array.isArray(entry?.received) ? entry.received : [],
    posted,
    used: posted,
    updatedAt: entry?.updatedAt || null,
  };
}

export function getUsedMediaMap() {
  const data = readHistory();
  const map = {};
  for (const deviceId of Object.keys(data.deviceMediaHistory)) map[deviceId] = getUsedMediaForDevice(deviceId);
  return map;
}

// Records one post attempt for a device/file — the seam the on-device automation engine
// calls into once it exists. Nothing in this pass calls this yet (no automation runs),
// but "กระจายงาน" already reads getUsedMediaMap()/getUsedMediaForDevice() so history
// naturally starts excluding files the moment real posting starts appending here.
export function appendPostHistory({ roundId, deviceId, fileName, status = "success", meta = {} }) {
  const id = safeText(deviceId, 128);
  const file = safeText(fileName, 300);
  if (!id || !file) throw new Error("deviceId and fileName are required");
  const round = safeText(roundId, 40) || new Date().toISOString().slice(0, 16).replace("T", "_");
  const data = readHistory();
  data.rounds[round] = data.rounds[round] || { devices: {}, usedMedia: [] };
  data.rounds[round].devices[id] = { fileName: file, status, postedAt: new Date().toISOString(), ...meta };
  if (!data.rounds[round].usedMedia.includes(file)) data.rounds[round].usedMedia.push(file);
  const historyEntry = data.deviceMediaHistory[id] || { received: [], posted: [], updatedAt: null };
  if (!historyEntry.received.includes(file)) historyEntry.received.push(file);
  if (status === "success" && !historyEntry.posted.includes(file)) historyEntry.posted.push(file);
  historyEntry.updatedAt = new Date().toISOString();
  data.deviceMediaHistory[id] = historyEntry;
  writeJson(historyFile, data);
  return data.rounds[round];
}
