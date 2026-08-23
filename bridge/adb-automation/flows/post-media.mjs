// Selects the just-pushed video inside TikTok's native upload picker — port of
// BKode_tiktok_ADB's flows/postMediaFlow.js. Blue Viral's Results are always video (Flow
// only generates video), so only the video branch (two "ถัดไป"/Next taps) is ported — the
// reference's separate image-only tapAutoCut branch is not needed here.
import { sleep } from "../adb-exec.mjs";
import { dumpXml, extractNodes, xmlWaitAny } from "../ui-xml.mjs";
import { tap } from "../device-gestures.mjs";
import { runMappedAction } from "../action-runner.mjs";
import { TIKTOK_PKG } from "../constants.mjs";

// Class + text/content-desc lead every chain; resourceId + tapRatio (the reference's own
// values) are kept as the very last resort only.
const TAP_CREATE_ACTION = {
  type: "firstSuccess",
  actions: [
    { type: "ui2TapAny", selectors: [
      { description: "สร้าง", className: "android.widget.Button", clickable: true, enabled: true },
      { resourceId: `${TIKTOK_PKG}:id/o70`, clickable: true, enabled: true },
    ] },
    { type: "xmlTapAny", selectors: [
      { description: "สร้าง", className: "android.widget.Button", clickable: true, enabled: true },
      { resourceId: `${TIKTOK_PKG}:id/o70`, clickable: true, enabled: true },
    ] },
    { type: "tapRatio", x: 0.5, y: 0.9106 },
  ],
};
// Confirmed live via a screen scan: the Upload button on this screen (the record/create
// scene) carries NEITHER text nor content-desc at all — it's an icon-only FrameLayout
// (id/upload_hot_area, bounds [0,1400][160,1520] on this device). The descContains guess
// below deliberately stays first (harmless — it just won't match) in case a future TikTok
// build adds a label; resourceId is the only signal that actually exists today, so it's not
// truly a last resort here despite the usual ordering — it's load-bearing.
const TAP_UPLOAD_ACTION = {
  type: "firstSuccess",
  actions: [
    { type: "ui2TapAny", selectors: [
      { className: "android.widget.FrameLayout", descContains: "อัปโหลด", clickable: true, enabled: true },
      { resourceId: `${TIKTOK_PKG}:id/upload_hot_area`, clickable: true, enabled: true },
    ] },
    { type: "xmlTapAny", selectors: [
      { className: "android.widget.FrameLayout", descContains: "อัปโหลด", clickable: true, enabled: true },
      { resourceId: `${TIKTOK_PKG}:id/upload_hot_area`, clickable: true, enabled: true },
    ] },
    { type: "tapRatio", x: 0.1111, y: 0.9 },
  ],
};
const NEXT_ACTION = {
  type: "firstSuccess",
  actions: [
    { type: "ui2TapAny", selectors: [{ text: "ถัดไป", enabled: true }, { resourceId: `${TIKTOK_PKG}:id/pje`, enabled: true }] },
    { type: "xmlTapAny", selectors: [{ text: "ถัดไป", enabled: true }, { resourceId: `${TIKTOK_PKG}:id/pje`, enabled: true }] },
    { type: "tapRatio", x: 0.7361, y: 0.91 },
  ],
};

function findScreenBounds(nodes) {
  const root = nodes.find((node) => node.resourceId === "android:id/content" && node.boundsRect);
  if (root) return root.boundsRect;
  return nodes.reduce((acc, node) => {
    if (!node.boundsRect) return acc;
    const b = node.boundsRect;
    return {
      left: Math.min(acc.left, b.left), top: Math.min(acc.top, b.top),
      right: Math.max(acc.right, b.right), bottom: Math.max(acc.bottom, b.bottom),
    };
  }, { left: 0, top: 0, right: 0, bottom: 0 });
}

// Backup for TAP_UPLOAD_ACTION when neither desc nor resourceId match (e.g. a future TikTok
// build renames upload_hot_area) — confirmed live via a screen scan that the Upload button is
// the sole TikTok-package clickable node sitting in the bottom-left icon strip (x-ratio < 0.3,
// y-ratio > 0.85) of the create screen. Position-based against the live screen's own bounds
// (android:id/content, the standard Android root content view) — no resourceId/text/desc, so
// it works across screen sizes the same way tapRatio does but adapts to this screen's own
// live layout instead of a value recorded from one device.
function findUploadButtonByPosition(nodes) {
  const screen = findScreenBounds(nodes);
  const width = screen.right - screen.left || 1;
  const height = screen.bottom - screen.top || 1;
  return nodes.find((node) => {
    if (node.packageName !== TIKTOK_PKG || !node.clickable || !node.enabled || !node.boundsRect) return false;
    const b = node.boundsRect;
    const cx = (b.left + b.right) / 2 - screen.left;
    const cy = (b.top + b.bottom) / 2 - screen.top;
    return cx / width < 0.3 && cy / height > 0.85;
  }) || null;
}

function findFirstMediaTile(nodes) {
  // Class alone identifies the grid (there's exactly one GridView on this screen); prefer a
  // node whose resourceId contains the reference's own value ("jc5") if present, since that
  // rules out any other GridView more precisely, but don't require it.
  const grid = nodes.find((node) => node.className === "android.widget.GridView" && node.boundsRect && node.resourceId.includes("jc5"))
    || nodes.find((node) => node.className === "android.widget.GridView" && node.boundsRect);
  if (!grid) return null;
  const inGrid = (node) => {
    const b = node.boundsRect;
    const g = grid.boundsRect;
    return b && b.left >= g.left && b.right <= g.right && b.top >= g.top && b.bottom <= g.bottom;
  };
  const strict = nodes.find((node) => (
    node.packageName === TIKTOK_PKG && node.className === "android.widget.FrameLayout"
    && node.clickable && node.enabled && inGrid(node)
  ));
  if (strict) return strict;
  return nodes.find((node) => (
    node.packageName === TIKTOK_PKG && ["android.widget.ImageView", "android.view.View"].includes(node.className)
    && node.clickable && node.enabled && inGrid(node)
  )) || null;
}

export async function postMediaFlow(deviceId, { log = () => {} } = {}) {
  log("Post: กด Create");
  if (!(await runMappedAction(deviceId, TAP_CREATE_ACTION))) throw new Error("post-media: tapCreate failed");
  await sleep(2_000);
  // Reference has this as its own explicit step (waitUploadScreen) between tapCreate and
  // tapUpload — verifies the tap actually navigated before trying to tap Upload. The
  // descContains guess never matches live (see TAP_UPLOAD_ACTION's comment) but resourceId
  // does, so this still resolves correctly.
  if (!(await xmlWaitAny(deviceId, [
    { className: "android.widget.FrameLayout", descContains: "อัปโหลด", enabled: true },
    { resourceId: `${TIKTOK_PKG}:id/upload_hot_area`, enabled: true },
  ], { timeoutMs: 6_000 }))) {
    throw new Error("post-media: upload screen did not appear after tapCreate");
  }
  log("Post: กด Upload");
  if (!(await runMappedAction(deviceId, TAP_UPLOAD_ACTION))) {
    const backupBtn = findUploadButtonByPosition(extractNodes(await dumpXml(deviceId)));
    if (!backupBtn) throw new Error("post-media: tapUpload failed");
    const b = backupBtn.boundsRect;
    await tap(deviceId, (b.left + b.right) / 2, (b.top + b.bottom) / 2);
  }
  await sleep(2_000);
  log("Post: เลือกไฟล์ล่าสุดในคลัง");
  const xml = await dumpXml(deviceId);
  const nodes = extractNodes(xml);
  const tile = findFirstMediaTile(nodes);
  if (!tile) throw new Error("post-media: could not find any media tile in TikTok's picker");
  const { boundsRect } = tile;
  await tap(deviceId, (boundsRect.left + boundsRect.right) / 2, (boundsRect.top + boundsRect.bottom) / 2);
  await sleep(1_500);
  log("Post: ถัดไป (1/2)");
  if (!(await runMappedAction(deviceId, NEXT_ACTION))) throw new Error("post-media: first Next tap failed");
  await sleep(1_500);
  log("Post: ถัดไป (2/2)");
  if (!(await runMappedAction(deviceId, NEXT_ACTION))) throw new Error("post-media: second Next tap failed");
  await sleep(1_500);
}
