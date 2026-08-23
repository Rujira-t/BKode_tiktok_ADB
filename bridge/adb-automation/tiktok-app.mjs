// Launch/foreground-check/force-stop TikTok via plain ADB — port of the launch logic inside
// BKode_tiktok_ADB's flows/setupFlow.js (openTikTok) and flows/cleanupFlow.js. TikTok is
// launched via a monkey LAUNCHER intent, not `am start -n <activity>` (the reference never
// hardcodes an activity name either — confirmed, no activity constants exist in its
// config/constants.js).

import { adb, sleep } from "./adb-exec.mjs";
import { TIKTOK_PKG } from "./constants.mjs";

async function isForeground(deviceId) {
  try {
    const { stdout } = await adb(deviceId, ["shell", "dumpsys", "window", "windows"]);
    return stdout.includes(TIKTOK_PKG);
  } catch {
    return false;
  }
}

export async function openTikTok(deviceId, { timeoutMs = 10_000 } = {}) {
  await adb(deviceId, ["shell", "monkey", "-p", TIKTOK_PKG, "-c", "android.intent.category.LAUNCHER", "1"]).catch(() => {});
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isForeground(deviceId)) return true;
    await sleep(400);
  }
  return isForeground(deviceId);
}

export async function forceStopTikTok(deviceId) {
  await adb(deviceId, ["shell", "am", "force-stop", TIKTOK_PKG]).catch(() => {});
}
