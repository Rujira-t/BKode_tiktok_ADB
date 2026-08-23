// One Appium server process per device (dynamic port slots), spawned from the machine's
// globally-installed `appium` CLI (confirmed present: `appium@3.4.2` + the `uiautomator2`
// driver, both already installed on this dev machine — see docs/ note in the plan this was
// built from). Port of BKode_tiktok_ADB's services/appiumManager.js, simplified: no
// Electron packaging concerns, no node_modules-vendored-appium fallback chain — this bridge
// always runs as a plain dev-machine Node process, same assumption the rest of
// bridge/adb-bridge.mjs already makes. Packaging Appium into the portable build is
// explicitly out of scope for this pass.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

const HOST = "127.0.0.1";
const BASE_PATH = "/";
const BASE_APPIUM_PORT = 4723;
const BASE_SYSTEM_PORT = 8200;
const BASE_MJPEG_PORT = 7810;
const START_TIMEOUT_MS = 60_000;
const APPIUM_COMMAND = process.env.BLUE_VIRAL_APPIUM_COMMAND || (process.platform === "win32" ? "appium.cmd" : "appium");

const stateDir = path.resolve(process.env.BLUE_VIRAL_STATE_DIR
  || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "Blue Viral"));
const portMapFile = path.join(stateDir, "adb-automation-appium-ports.json");

function readPortMap() {
  try { return JSON.parse(fs.readFileSync(portMapFile, "utf8")); } catch { return {}; }
}
function writePortMap(map) {
  fs.mkdirSync(path.dirname(portMapFile), { recursive: true });
  fs.writeFileSync(portMapFile, JSON.stringify(map, null, 2));
}

function makeSlot(slot, udid) {
  return {
    udid,
    slot,
    host: HOST,
    path: BASE_PATH,
    appiumPort: BASE_APPIUM_PORT + slot,
    systemPort: BASE_SYSTEM_PORT + slot,
    mjpegPort: BASE_MJPEG_PORT + slot,
    updatedAt: new Date().toISOString(),
  };
}

function findAvailableSlot(udid) {
  const map = readPortMap();
  if (map[udid]) return map[udid];
  const usedSlots = new Set(Object.values(map).map((entry) => entry.slot));
  let slot = 0;
  while (usedSlots.has(slot)) slot += 1;
  const created = makeSlot(slot, udid);
  map[udid] = created;
  writePortMap(map);
  return created;
}

async function isPortOpen(host, port, pathname) {
  try {
    const res = await fetch(`http://${host}:${port}${pathname}status`.replace("//status", "/status"), { signal: AbortSignal.timeout(2_000) });
    return res.ok;
  } catch {
    return false;
  }
}

const childByUdid = new Map();
const startingByUdid = new Map();

async function spawnAppiumServer(info) {
  const args = [
    "--address", info.host,
    "--port", String(info.appiumPort),
    "--base-path", info.path,
    "--log-no-colors",
  ];
  if (String(process.env.BLUE_VIRAL_APPIUM_RELAXED_SECURITY || "1") === "1") args.push("--relaxed-security");
  const child = spawn(APPIUM_COMMAND, args, {
    windowsHide: true,
    shell: process.platform === "win32",
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout?.on("data", () => {}); // swallow — surfaced via server status polling instead
  child.stderr?.on("data", (chunk) => {
    const text = chunk.toString("utf8");
    if (/error/i.test(text)) console.error(`[appium:${info.udid}] ${text.trim()}`);
  });
  childByUdid.set(info.udid, child);
  child.on("exit", () => { if (childByUdid.get(info.udid) === child) childByUdid.delete(info.udid); });
  const deadline = Date.now() + START_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (await isPortOpen(info.host, info.appiumPort, info.path)) return info;
    if (child.exitCode !== null) throw new Error(`Appium server for ${info.udid} exited early (code ${child.exitCode})`);
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Appium server for ${info.udid} did not become ready within ${START_TIMEOUT_MS}ms`);
}

export async function ensureAppiumForDevice(udid) {
  const info = findAvailableSlot(udid);
  if (await isPortOpen(info.host, info.appiumPort, info.path)) return info;
  if (startingByUdid.has(udid)) return startingByUdid.get(udid);
  const startPromise = spawnAppiumServer(info).finally(() => startingByUdid.delete(udid));
  startingByUdid.set(udid, startPromise);
  return startPromise;
}

export function stopAppiumForDevice(udid) {
  const child = childByUdid.get(udid);
  if (child && child.exitCode === null) child.kill();
  childByUdid.delete(udid);
}

export function stopAllAppiumServers() {
  for (const udid of [...childByUdid.keys()]) stopAppiumForDevice(udid);
}
