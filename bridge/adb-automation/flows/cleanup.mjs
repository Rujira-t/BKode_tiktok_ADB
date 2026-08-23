// Pre/post-run device cleanup — port of BKode_tiktok_ADB's flows/cleanupFlow.js.
import { home } from "../device-gestures.mjs";
import { forceStopTikTok } from "../tiktok-app.mjs";

export async function cleanupDevice(deviceId) {
  await home(deviceId).catch(() => {});
  await forceStopTikTok(deviceId);
  await home(deviceId).catch(() => {});
}
