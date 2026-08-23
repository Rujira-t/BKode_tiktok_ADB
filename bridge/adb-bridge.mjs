// Local ADB Bridge — standalone companion process for the /tiktok-adb page.
//
// Cloudflare Workers (what the web app itself runs on) has no filesystem,
// process, or USB access, so it cannot talk to `adb` — or read an arbitrary
// local folder — directly. This script is a small local Node HTTP server
// that does the things the web page cannot: shell out to `adb`, and list/
// serve video files from folders on this machine, over localhost. It is
// deliberately independent from bridge/server.mjs (the Extension bridge) —
// different concern, different process, so a bug here can't take down
// TikTok Web / Character Flow / anything else.
//
// Run with: npm run dev:adb-bridge
// (start-blue-viral.bat / scripts/start-dev.ps1 also launch this automatically)

import http from "node:http";
import fs from "node:fs";
import fsPromises from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  readSchedules, getScheduleForDevice, setScheduleForDevice, deleteScheduleForDevice,
  getUsedMediaForDevice, getUsedMediaMap, readHistory,
} from "./adb-post-store.mjs";
import { startDeviceRun, requestDeviceStop, isDeviceRunning } from "./adb-automation/run-service.mjs";
import { buildAutomationConfig } from "./adb-automation/config-map.mjs";

const execFileAsync = promisify(execFile);

const HOST = "127.0.0.1";
const DEFAULT_PORT = 23480;
const PORT = Number(process.env.BLUE_VIRAL_ADB_BRIDGE_PORT || DEFAULT_PORT);
const ADB_TIMEOUT_MS = 8000;

// The dev server's port isn't fixed (vinext picks the next free one when 3000
// is taken — e.g. by the Electron desktop build already running), so this
// only needs to confirm the request came from *some* localhost origin rather
// than pin one exact port. That's an acceptable trade-off for a bridge that
// only ever listens on 127.0.0.1 and only ever runs on the developer's own machine.
const LOCAL_ORIGIN_PATTERN = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

function withCors(req, res) {
  const origin = req.headers.origin;
  if (origin && LOCAL_ORIGIN_PATTERN.test(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
  }
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
}

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Content-Length": Buffer.byteLength(payload) });
  res.end(payload);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 2_000_000) req.destroy(new Error("Request body too large"));
    });
    req.on("end", () => {
      if (!raw.trim()) return resolve({});
      try { resolve(JSON.parse(raw)); } catch { reject(new Error("Invalid JSON body")); }
    });
    req.on("error", reject);
  });
}

// "1234567890ABCDEF    device usb:1-1 product:sunfish model:Pixel_4a device:sunfish transport_id:1"
// "R58N90ABCDE          unauthorized usb:1-2 transport_id:2"
// "emulator-5554        offline"
function parseAdbDevicesOutput(stdout) {
  const lines = stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const devices = [];
  for (const line of lines) {
    if (line.startsWith("List of devices attached")) continue;
    if (line.startsWith("*")) continue; // adb server startup chatter
    const parts = line.split(/\s+/);
    if (parts.length < 2) continue;
    const [serial, state, ...rest] = parts;
    const props = {};
    for (const token of rest) {
      const sep = token.indexOf(":");
      if (sep === -1) continue;
      props[token.slice(0, sep)] = token.slice(sep + 1);
    }
    devices.push({
      serial,
      state, // "device" | "unauthorized" | "offline"
      model: props.model?.replace(/_/g, " ") || null,
      product: props.product || null,
      transportId: props.transport_id || null,
    });
  }
  return devices;
}

async function checkAdbAvailable() {
  try {
    const { stdout } = await execFileAsync("adb", ["version"], { timeout: ADB_TIMEOUT_MS });
    const versionLine = stdout.split(/\r?\n/)[0] || "";
    return { available: true, version: versionLine };
  } catch (error) {
    return { available: false, error: error.code === "ENOENT" ? "adb not found on PATH" : String(error.message || error) };
  }
}

async function listDevices() {
  const { stdout } = await execFileAsync("adb", ["devices", "-l"], { timeout: ADB_TIMEOUT_MS });
  return parseAdbDevicesOutput(stdout);
}

function isValidSerial(serial) {
  // adb serials are alphanumeric plus . : - _  (covers USB serials, emulator-XXXX, ip:port)
  return typeof serial === "string" && serial.length > 0 && serial.length <= 128 && /^[\w.:-]+$/.test(serial);
}

async function checkDevice(serial) {
  const { stdout } = await execFileAsync("adb", ["-s", serial, "shell", "getprop", "ro.product.model"], { timeout: ADB_TIMEOUT_MS });
  return { reachable: true, model: stdout.trim() || null };
}

const VIDEO_EXTENSIONS = new Set([".mp4", ".mov", ".webm", ".mkv", ".m4v"]);
const IMAGE_EXTENSIONS = new Set([".jpg", ".jpeg", ".png", ".webp"]);
const CONTENT_TYPE_BY_EXT = {
  ".mp4": "video/mp4", ".mov": "video/quicktime", ".webm": "video/webm", ".mkv": "video/x-matroska", ".m4v": "video/x-m4v",
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp",
};

async function listFolderMedia(folderPath, { includeImages = false } = {}) {
  const resolved = path.resolve(folderPath);
  const stat = await fsPromises.stat(resolved).catch(() => null);
  if (!stat) throw new Error("ไม่พบโฟลเดอร์นี้");
  if (!stat.isDirectory()) throw new Error("path ที่ให้มาไม่ใช่โฟลเดอร์");
  const entries = await fsPromises.readdir(resolved, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const ext = path.extname(entry.name).toLowerCase();
    const isVideo = VIDEO_EXTENSIONS.has(ext);
    const isImage = includeImages && IMAGE_EXTENSIONS.has(ext);
    if (!isVideo && !isImage) continue;
    const fullPath = path.join(resolved, entry.name);
    const fileStat = await fsPromises.stat(fullPath).catch(() => null);
    files.push({ name: entry.name, path: fullPath, sizeBytes: fileStat?.size ?? 0, type: isVideo ? "video" : "image" });
  }
  return { folder: resolved, files };
}

// Non-persisted per-device run state (mirrors the reference app's actual in-memory
// postDeviceService — it doesn't survive a restart there either). `running` is derived live
// from run-service.mjs's isDeviceRunning(), not tracked separately, so it can never drift
// from what's actually executing.
const deviceStartedAt = new Map();

function getDeviceRunState(deviceId) {
  return { running: isDeviceRunning(deviceId), startedAt: deviceStartedAt.get(deviceId) || null };
}

// Small per-device ring buffer so the page's Log panel can show live automation progress —
// polled the same way the app's own Logs modal already polls (see app/logs-modal.tsx).
const MAX_LOG_LINES = 300;
const deviceLogs = new Map();
function pushDeviceLog(deviceId, message) {
  const lines = deviceLogs.get(deviceId) || [];
  lines.push({ at: new Date().toISOString(), message: String(message) });
  if (lines.length > MAX_LOG_LINES) lines.splice(0, lines.length - MAX_LOG_LINES);
  deviceLogs.set(deviceId, lines);
}

function serveLocalFile(req, res, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = CONTENT_TYPE_BY_EXT[ext];
  if (!contentType) {
    sendJson(res, 400, { ok: false, error: "ไม่รองรับไฟล์ประเภทนี้" });
    return;
  }
  fs.stat(filePath, (statErr, stat) => {
    if (statErr || !stat.isFile()) {
      sendJson(res, 404, { ok: false, error: "ไม่พบไฟล์นี้" });
      return;
    }
    const range = req.headers.range;
    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      const start = match && match[1] ? Number(match[1]) : 0;
      const end = match && match[2] ? Number(match[2]) : stat.size - 1;
      if (Number.isNaN(start) || Number.isNaN(end) || start > end || end >= stat.size) {
        res.writeHead(416, { "Content-Range": `bytes */${stat.size}` });
        res.end();
        return;
      }
      res.writeHead(206, {
        "Content-Range": `bytes ${start}-${end}/${stat.size}`,
        "Accept-Ranges": "bytes",
        "Content-Length": end - start + 1,
        "Content-Type": contentType,
      });
      fs.createReadStream(filePath, { start, end }).pipe(res);
      return;
    }
    res.writeHead(200, { "Content-Length": stat.size, "Content-Type": contentType, "Accept-Ranges": "bytes" });
    fs.createReadStream(filePath).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  withCors(req, res);
  if (req.method === "OPTIONS") {
    res.writeHead(204);
    res.end();
    return;
  }

  const url = new URL(req.url, `http://${req.headers.host}`);

  try {
    if (req.method === "GET" && url.pathname === "/health") {
      const adb = await checkAdbAvailable();
      sendJson(res, 200, { ok: true, host: HOST, port: PORT, adb });
      return;
    }

    if (req.method === "GET" && url.pathname === "/devices") {
      const adb = await checkAdbAvailable();
      if (!adb.available) {
        sendJson(res, 200, { ok: false, error: adb.error, devices: [] });
        return;
      }
      const devices = await listDevices();
      sendJson(res, 200, { ok: true, devices });
      return;
    }

    const checkMatch = url.pathname.match(/^\/devices\/([^/]+)\/check$/);
    if (req.method === "POST" && checkMatch) {
      const serial = decodeURIComponent(checkMatch[1]);
      if (!isValidSerial(serial)) {
        sendJson(res, 400, { ok: false, error: "invalid serial" });
        return;
      }
      try {
        const result = await checkDevice(serial);
        sendJson(res, 200, { ok: true, ...result });
      } catch (error) {
        sendJson(res, 200, { ok: false, reachable: false, error: String(error.message || error) });
      }
      return;
    }

    // Opens a real native Windows folder-picker (Explorer-style dialog) so the user never has
    // to type a path by hand. The page itself is plain Chrome in app mode (see electron.bat),
    // not a real Electron app with IPC/dialog access — this bridge is the only process on the
    // machine with a desktop session, so it's what shows the dialog, same as it shells out to
    // `adb`/lists folders for everything else here.
    if (req.method === "GET" && url.pathname === "/pick-folder") {
      try {
        // ShowDialog() with no owner never reliably comes to the foreground — this PowerShell
        // process has no window of its own, so Windows' foreground-lock protection can leave
        // the dialog opening behind the Chrome app window with no visible cue it opened at all
        // (confirmed live: the page just sat on "กำลังเปิดตัวเลือกโฟลเดอร์..." forever). The
        // standard fix is a hidden TopMost owner Form — ShowDialog(owner) then inherits real
        // topmost placement instead of relying on foreground-window rules.
        const script = [
          "Add-Type -AssemblyName System.Windows.Forms",
          "$owner = New-Object System.Windows.Forms.Form",
          "$owner.TopMost = $true",
          "$owner.ShowInTaskbar = $false",
          "$owner.StartPosition = 'CenterScreen'",
          "$owner.Size = New-Object System.Drawing.Size(0,0)",
          "$owner.Show()",
          "$owner.Activate()",
          "$dialog = New-Object System.Windows.Forms.FolderBrowserDialog",
          "$dialog.Description = 'เลือกโฟลเดอร์วิดีโอ'",
          "$result = $dialog.ShowDialog($owner)",
          "$owner.Dispose()",
          "if ($result -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $dialog.SelectedPath }",
        ].join("; ");
        const { stdout } = await execFileAsync(
          "powershell.exe",
          ["-NoProfile", "-NoLogo", "-STA", "-Command", script],
          { timeout: 5 * 60 * 1000 },
        );
        const selected = stdout.trim();
        sendJson(res, 200, selected ? { ok: true, path: selected } : { ok: false, error: "cancelled" });
      } catch (error) {
        sendJson(res, 200, { ok: false, error: String(error.message || error) });
      }
      return;
    }

    if (req.method === "GET" && url.pathname === "/browse-folder") {
      const folderPath = url.searchParams.get("path");
      if (!folderPath) {
        sendJson(res, 400, { ok: false, error: "ต้องระบุ path" });
        return;
      }
      try {
        const { folder, files } = await listFolderMedia(folderPath, { includeImages: false });
        sendJson(res, 200, { ok: true, folder, files });
      } catch (error) {
        sendJson(res, 200, { ok: false, error: String(error.message || error) });
      }
      return;
    }

    // "Post assets" = the reference app's media library (images + videos, not just clips).
    // Same folder-scan shape as /browse-folder, just widened to include images since post
    // assets can be either.
    if (req.method === "GET" && url.pathname === "/post-assets") {
      const folderPath = url.searchParams.get("path");
      if (!folderPath) {
        sendJson(res, 400, { ok: false, error: "ต้องระบุ path" });
        return;
      }
      try {
        const { folder, files } = await listFolderMedia(folderPath, { includeImages: true });
        sendJson(res, 200, { ok: true, folder, files });
      } catch (error) {
        sendJson(res, 200, { ok: false, error: String(error.message || error) });
      }
      return;
    }

    if (req.method === "GET" && url.pathname === "/media") {
      const filePath = url.searchParams.get("path");
      if (!filePath) {
        sendJson(res, 400, { ok: false, error: "ต้องระบุ path" });
        return;
      }
      serveLocalFile(req, res, path.resolve(filePath));
      return;
    }

    if (req.method === "GET" && url.pathname === "/post-schedules") {
      sendJson(res, 200, { ok: true, ...readSchedules() });
      return;
    }

    const scheduleMatch = url.pathname.match(/^\/post-schedules\/([^/]+)$/);
    if (req.method === "GET" && scheduleMatch) {
      const deviceId = decodeURIComponent(scheduleMatch[1]);
      sendJson(res, 200, { ok: true, schedule: getScheduleForDevice(deviceId) });
      return;
    }
    if (req.method === "DELETE" && scheduleMatch) {
      const deviceId = decodeURIComponent(scheduleMatch[1]);
      sendJson(res, 200, { ok: true, ...deleteScheduleForDevice(deviceId) });
      return;
    }

    if (req.method === "POST" && url.pathname === "/post-schedules") {
      try {
        const body = await readJsonBody(req);
        const deviceId = String(body.deviceId || "").trim();
        if (!isValidSerial(deviceId)) {
          sendJson(res, 400, { ok: false, error: "invalid deviceId" });
          return;
        }
        const schedule = setScheduleForDevice(deviceId, body);
        sendJson(res, 200, { ok: true, schedule });
      } catch (error) {
        sendJson(res, 400, { ok: false, error: String(error.message || error) });
      }
      return;
    }

    if (req.method === "GET" && url.pathname === "/post-history/used-media") {
      sendJson(res, 200, { ok: true, usedMedia: getUsedMediaMap() });
      return;
    }
    const usedMediaMatch = url.pathname.match(/^\/post-history\/used-media\/([^/]+)$/);
    if (req.method === "GET" && usedMediaMatch) {
      const deviceId = decodeURIComponent(usedMediaMatch[1]);
      sendJson(res, 200, { ok: true, ...getUsedMediaForDevice(deviceId) });
      return;
    }

    // Flattens readHistory()'s rounds (keyed by roundId -> devices -> one record) into a flat
    // list of individual post events for the History page's unified timeline. Each round can
    // hold at most one record per device (appendPostHistory overwrites same-round/same-device
    // entries), so this is exactly one row per real post attempt.
    if (req.method === "GET" && url.pathname === "/post-history") {
      const { rounds } = readHistory();
      const events = [];
      for (const [roundId, round] of Object.entries(rounds)) {
        for (const [deviceId, record] of Object.entries(round.devices || {})) {
          events.push({ id: `${roundId}:${deviceId}`, roundId, deviceId, ...record });
        }
      }
      events.sort((a, b) => String(b.postedAt || "").localeCompare(String(a.postedAt || "")));
      sendJson(res, 200, { ok: true, events });
      return;
    }

    // Run-state endpoints — /run actually starts the ported automation engine (see
    // adb-automation/run-service.mjs); the frontend sends this device's current
    // settings/text-pools/selected-media in the body since this bridge process has no
    // access to the browser's localStorage where device-settings-store.ts keeps them.
    if (req.method === "POST" && url.pathname === "/run") {
      const body = await readJsonBody(req).catch(() => ({}));
      const deviceId = String(body.deviceId || "").trim();
      if (!isValidSerial(deviceId)) {
        sendJson(res, 400, { ok: false, error: "invalid deviceId" });
        return;
      }
      if (isDeviceRunning(deviceId)) {
        sendJson(res, 409, { ok: false, error: "Device is already running" });
        return;
      }
      try {
        const schedule = getScheduleForDevice(deviceId);
        const cfg = buildAutomationConfig({
          settings: body.settings || {},
          captionPoolText: body.captionPoolText || "",
          searchPoolText: body.searchPoolText || "",
          commentPoolText: body.commentPoolText || "",
          schedule,
        });
        const appBaseUrl = String(body.appBaseUrl || "").replace(/\/$/, "");
        if (!appBaseUrl) throw new Error("appBaseUrl is required so the bridge can fetch Results");
        pushDeviceLog(deviceId, `เริ่มงาน — Post:${cfg.postEnabled ? "เปิด" : "ปิด"} F1:${cfg.runF1 ? "เปิด" : "ปิด"} F2:${cfg.runF2 ? "เปิด" : "ปิด"}`);
        pushDeviceLog(deviceId, `ตั้งค่า Warmup — F1:${cfg.f1WarmupMinutes} นาที (${cfg.f1MinWatchSeconds}-${cfg.f1MaxWatchSeconds} วิ/คลิป) F2:${cfg.flow2WarmupMinutes} นาที (${cfg.flow2MinWatchSeconds}-${cfg.flow2MaxWatchSeconds} วิ/คลิป)`);
        const { startedAt } = startDeviceRun(deviceId, cfg, {
          selectedMediaOrder: schedule?.selectedMediaOrder || [],
          appBaseUrl,
          onLog: (message) => pushDeviceLog(deviceId, message),
        });
        deviceStartedAt.set(deviceId, startedAt);
        sendJson(res, 200, { ok: true, deviceId, ...getDeviceRunState(deviceId) });
      } catch (error) {
        sendJson(res, 400, { ok: false, error: String(error.message || error) });
      }
      return;
    }
    if (req.method === "POST" && url.pathname === "/stop") {
      const body = await readJsonBody(req).catch(() => ({}));
      const deviceId = String(body.deviceId || "").trim();
      if (!isValidSerial(deviceId)) {
        sendJson(res, 400, { ok: false, error: "invalid deviceId" });
        return;
      }
      requestDeviceStop(deviceId);
      pushDeviceLog(deviceId, "ได้รับคำสั่งหยุด — กำลังหยุดที่ขั้นตอนปัจจุบัน");
      sendJson(res, 200, { ok: true, deviceId, ...getDeviceRunState(deviceId) });
      return;
    }
    if (req.method === "POST" && url.pathname === "/stop-all") {
      const body = await readJsonBody(req).catch(() => ({}));
      const deviceIds = Array.isArray(body.deviceIds) ? body.deviceIds.filter(isValidSerial) : [];
      for (const deviceId of deviceIds) {
        requestDeviceStop(deviceId);
        pushDeviceLog(deviceId, "ได้รับคำสั่งหยุด — กำลังหยุดที่ขั้นตอนปัจจุบัน");
      }
      sendJson(res, 200, { ok: true, deviceIds });
      return;
    }
    const statusMatch = url.pathname.match(/^\/status\/([^/]+)$/);
    if (req.method === "GET" && statusMatch) {
      const deviceId = decodeURIComponent(statusMatch[1]);
      sendJson(res, 200, { ok: true, deviceId, ...getDeviceRunState(deviceId) });
      return;
    }
    const logsMatch = url.pathname.match(/^\/logs\/([^/]+)$/);
    if (req.method === "GET" && logsMatch) {
      const deviceId = decodeURIComponent(logsMatch[1]);
      sendJson(res, 200, { ok: true, deviceId, logs: deviceLogs.get(deviceId) || [] });
      return;
    }

    sendJson(res, 404, { ok: false, error: "not found" });
  } catch (error) {
    sendJson(res, 500, { ok: false, error: String(error?.message || error) });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`[adb-bridge] listening on http://${HOST}:${PORT}`);
});
