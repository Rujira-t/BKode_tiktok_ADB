// Raw `adb` process execution + a per-device "stop requested" registry, shared by every
// other module in bridge/adb-automation/. Port of BKode_tiktok_ADB's core/adb.js, adapted
// from CommonJS to this project's ESM convention and simplified to what Blue Viral actually
// needs (no Electron-packaged-userData env patching — this bridge always runs as a plain
// Node process on the developer's own machine, same assumption bridge/adb-bridge.mjs makes).

import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const ADB_EXEC_TIMEOUT_MS = 20_000;

const stopRequested = new Set();

export function requestStop(deviceId) {
  stopRequested.add(deviceId);
}
export function clearStop(deviceId) {
  stopRequested.delete(deviceId);
}
export function isStopRequested(deviceId) {
  return stopRequested.has(deviceId);
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Chunked delay that returns early (resolves false) if a stop was requested mid-wait —
// every flow step awaits this instead of a plain sleep so Stop is responsive.
export async function sleepWithStop(deviceId, ms) {
  const step = 100;
  let waited = 0;
  while (waited < ms) {
    if (isStopRequested(deviceId)) return false;
    await sleep(Math.min(step, ms - waited));
    waited += step;
  }
  return !isStopRequested(deviceId);
}

export function isValidSerial(serial) {
  return typeof serial === "string" && serial.length > 0 && serial.length <= 128 && /^[\w.:-]+$/.test(serial);
}

// `adb -s <deviceId> <...args>`. Throws on non-zero exit or on a stop request.
export async function adb(deviceId, args, options = {}) {
  if (!isValidSerial(deviceId)) throw new Error("invalid device id");
  if (isStopRequested(deviceId)) throw new Error("Queue runner stopped");
  const { stdout, stderr } = await execFileAsync("adb", ["-s", deviceId, ...args], {
    timeout: options.timeoutMs || ADB_EXEC_TIMEOUT_MS,
    maxBuffer: options.maxBuffer || 10 * 1024 * 1024,
    encoding: options.encoding || "utf8",
  });
  return { stdout, stderr };
}

// Like adb() but returns a raw Buffer (for exec-out / screenshots / binary dumps).
export async function adbBuffer(deviceId, args, options = {}) {
  if (!isValidSerial(deviceId)) throw new Error("invalid device id");
  const { stdout } = await execFileAsync("adb", ["-s", deviceId, ...args], {
    timeout: options.timeoutMs || ADB_EXEC_TIMEOUT_MS,
    maxBuffer: options.maxBuffer || 20 * 1024 * 1024,
    encoding: "buffer",
  });
  return stdout;
}

// `adb <...args>` without device targeting (e.g. `devices -l`).
export async function adbRaw(args, options = {}) {
  const { stdout } = await execFileAsync("adb", args, {
    timeout: options.timeoutMs || ADB_EXEC_TIMEOUT_MS,
    maxBuffer: options.maxBuffer || 10 * 1024 * 1024,
    encoding: "utf8",
  });
  return stdout;
}
