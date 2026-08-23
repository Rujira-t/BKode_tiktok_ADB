// Pure ADB input-simulation gestures (no Appium) — port of BKode_tiktok_ADB's core/device.js.
// Every flow's coordinate-fallback action (used when the Appium/UI2 selector path fails)
// goes through here.

import { adb, sleep } from "./adb-exec.mjs";

const screenSizeCache = new Map();

export async function getScreenSize(deviceId) {
  if (screenSizeCache.has(deviceId)) return screenSizeCache.get(deviceId);
  const { stdout } = await adb(deviceId, ["shell", "wm", "size"]);
  const match = /(\d+)x(\d+)/.exec(stdout);
  const size = match ? { width: Number(match[1]), height: Number(match[2]) } : { width: 1080, height: 2400 };
  screenSizeCache.set(deviceId, size);
  return size;
}

export async function tap(deviceId, x, y) {
  await adb(deviceId, ["shell", "input", "tap", String(Math.round(x)), String(Math.round(y))]);
}

export async function tapRatio(deviceId, xRatio, yRatio) {
  const { width, height } = await getScreenSize(deviceId);
  await tap(deviceId, width * xRatio, height * yRatio);
}

export async function swipe(deviceId, x1, y1, x2, y2, durationMs = 300) {
  await adb(deviceId, ["shell", "input", "swipe", String(Math.round(x1)), String(Math.round(y1)), String(Math.round(x2)), String(Math.round(y2)), String(durationMs)]);
}

export async function swipeRatio(deviceId, x1Ratio, y1Ratio, x2Ratio, y2Ratio, durationMs = 300) {
  const { width, height } = await getScreenSize(deviceId);
  await swipe(deviceId, width * x1Ratio, height * y1Ratio, width * x2Ratio, height * y2Ratio, durationMs);
}

export async function longPress(deviceId, x, y, durationMs = 800) {
  await swipe(deviceId, x, y, x, y, durationMs);
}

export async function back(deviceId) {
  await adb(deviceId, ["shell", "input", "keyevent", "4"]);
}
export async function home(deviceId) {
  await adb(deviceId, ["shell", "input", "keyevent", "3"]);
}
export async function recent(deviceId) {
  await adb(deviceId, ["shell", "input", "keyevent", "187"]);
}
export async function enter(deviceId) {
  await adb(deviceId, ["shell", "input", "keyevent", "66"]);
}
export async function escape(deviceId) {
  await back(deviceId);
}

// Plain ASCII-only text (no Thai/emoji — use text-input.mjs's UnicodeIME path for that).
export async function inputText(deviceId, text) {
  const escaped = String(text).replace(/([\\ ()&|<>"'`])/g, "\\$1");
  await adb(deviceId, ["shell", "input", "text", escaped]);
}

export async function deleteText(deviceId, count = 40) {
  const events = Array.from({ length: count }, () => "67");
  for (let i = 0; i < events.length; i += 20) {
    await adb(deviceId, ["shell", "input", "keyevent", ...events.slice(i, i + 20)]);
    await sleep(30);
  }
}
