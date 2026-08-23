// Scrolls the For You feed for N minutes, watching each clip for a random duration between
// min/max watch seconds — port of BKode_tiktok_ADB's flows/warmupFlow.js (simplified: the
// reference's LIVE/AD-page pixel-heuristic skip logic isn't ported — a missed swipe past a
// LIVE stream just means one longer "watch" this pass, not a functional break).
import { isStopRequested, sleepWithStop } from "../adb-exec.mjs";
import { swipeRatio } from "../device-gestures.mjs";

function randomSeconds(min, max) {
  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  return lo + Math.random() * (hi - lo);
}

export async function warmupFeed(deviceId, { minutes, minWatchSeconds = 3, maxWatchSeconds = 7, log = () => {} } = {}) {
  if (!minutes || minutes <= 0) return;
  log(`Warmup: เริ่มเลื่อนฟีด ${minutes} นาที`);
  const deadline = Date.now() + minutes * 60_000;
  while (Date.now() < deadline) {
    if (isStopRequested(deviceId)) return;
    // Clamp to whatever's left of the budget — drawing a long watch (e.g. max=30s) right
    // before the deadline used to let the whole warmup overshoot by nearly that much every
    // time (confirmed live: a requested 1-minute warmup actually ran ~2 minutes with
    // min/max watch set to 15-30s), since the deadline was only checked BEFORE each cycle
    // committed to a full-length watch.
    const remainingMs = deadline - Date.now();
    const watchMs = Math.min(randomSeconds(minWatchSeconds, maxWatchSeconds) * 1_000, remainingMs);
    const kept = await sleepWithStop(deviceId, watchMs);
    if (!kept) return;
    await swipeRatio(deviceId, 0.5, 0.78, 0.5, 0.24, 300).catch(() => {});
  }
  log("Warmup: จบรอบ");
}
