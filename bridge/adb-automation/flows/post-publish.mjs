// Taps the final Post button and waits — port of BKode_tiktok_ADB's flows/postPublishFlow.js.
// Success confirmation is a fixed wait after the tap (matching the reference exactly — it
// does NOT watch for a success toast either, just sleeps postPublishWaitAfterTapMs then
// assumes done).
import { escape } from "../device-gestures.mjs";
import { sleep, isStopRequested } from "../adb-exec.mjs";
import { runMappedAction } from "../action-runner.mjs";
import { TIKTOK_PKG } from "../constants.mjs";

// Class + text lead; resourceId + tapRatio (the reference's own values) are kept as the very
// last resort only.
const TAP_POST_ACTION = {
  type: "firstSuccess",
  actions: [
    { type: "ui2TapAny", selectors: [
      { text: "โพสต์", className: "android.widget.Button", clickable: true, enabled: true },
      { resourceId: `${TIKTOK_PKG}:id/st6`, clickable: true, enabled: true },
    ] },
    { type: "xmlTapAny", selectors: [
      { text: "โพสต์", className: "android.widget.Button", clickable: true, enabled: true },
      { resourceId: `${TIKTOK_PKG}:id/st6`, clickable: true, enabled: true },
    ] },
    { type: "tapRatio", x: 0.7389, y: 0.8963 },
  ],
};

export async function postPublishFlow(deviceId, { waitAfterTapMs = 10_000, log = () => {} } = {}) {
  await escape(deviceId).catch(() => {});
  await sleep(500);
  log("Post: กดโพสต์");
  if (!(await runMappedAction(deviceId, TAP_POST_ACTION))) throw new Error("post-publish: could not find the Post button");
  const deadline = Date.now() + waitAfterTapMs;
  while (Date.now() < deadline) {
    if (isStopRequested(deviceId)) return false;
    await sleep(500);
  }
  log("Post: ส่งโพสต์แล้ว");
  return true;
}
