// F1's inner follow/comment loop — port of BKode_tiktok_ADB's flows/loopFlow.js's doLoop,
// step for step, with the reference's real resource IDs.
import { sleep, sleepWithStop, isStopRequested } from "../adb-exec.mjs";
import { back, swipeRatio, tap } from "../device-gestures.mjs";
import { runMappedAction } from "../action-runner.mjs";
import { inputTextByAppiumUnicodeIme } from "../text-input.mjs";
import { ui2Exists, ui2ExistsAny, ui2Find } from "../ui2.mjs";
import { dumpXml, extractNodes, findBestNode } from "../ui-xml.mjs";
import { TIKTOK_PKG } from "../constants.mjs";

// Class + text/content-desc lead every chain (stable across devices — Profile tab's
// clickable node has an empty text and only a content-desc, confirmed live). resourceId +
// tapRatio are kept as the very last resort only.
const OPEN_PROFILE_ACTION = {
  type: "firstSuccess",
  actions: [
    { type: "ui2TapAny", selectors: [
      { descContains: "โปรไฟล์", className: "android.widget.ImageView", clickable: true, enabled: true },
      { resourceId: `${TIKTOK_PKG}:id/user_avatar`, clickable: true, enabled: true },
    ] },
    { type: "xmlTapAny", selectors: [
      { descContains: "โปรไฟล์", className: "android.widget.ImageView", clickable: true, enabled: true },
      { resourceId: `${TIKTOK_PKG}:id/user_avatar`, clickable: true, enabled: true },
    ] },
    { type: "tapRatio", x: 0.9167, y: 0.4063 },
  ],
};

const NEXT_CLIP_ACTION = { type: "swipeRatio", x1: 0.5, y1: 0.78, x2: 0.5, y2: 0.24, ms: 450 };

const PROFILE_FOLLOW_TEXT_SELECTOR = { text: "ติดตาม", className: "android.widget.TextView", enabled: true };
const PROFILE_NO_FOLLOW_TEXTS = ["ข้อความ", "กำลังติดตาม", "เพื่อน"];

const TAP_PROFILE_FOLLOW_ACTION = {
  type: "firstSuccess",
  actions: [
    { type: "ui2TapAny", selectors: [PROFILE_FOLLOW_TEXT_SELECTOR, { resourceId: `${TIKTOK_PKG}:id/ff8`, enabled: true }] },
    { type: "xmlTapAny", selectors: [PROFILE_FOLLOW_TEXT_SELECTOR, { resourceId: `${TIKTOK_PKG}:id/ff8`, enabled: true }] },
    { type: "tapRatio", x: 0.2278, y: 0.2875 },
  ],
};

const COMMENT_INPUT_ACTION = {
  type: "firstSuccess",
  actions: [
    { type: "ui2TapAny", selectors: [
      { className: "android.widget.EditText", clickable: true, enabled: true },
      { resourceId: `${TIKTOK_PKG}:id/eea`, enabled: true },
    ] },
    { type: "xmlTapAny", selectors: [
      { className: "android.widget.EditText", clickable: true, enabled: true },
      { resourceId: `${TIKTOK_PKG}:id/eea`, enabled: true },
    ] },
    { type: "tapRatio", x: 0.5111, y: 0.9038 },
  ],
};

// Confirmed live via a screen scan: the Send button's content-desc is an UNRESOLVED string
// reference ("@2131823344", not real text) on this device/TikTok build — descContains: "ส่ง"
// never matches. Its resourceId also isn't "cxl" (the reference's old value) on this build —
// it's "czo" here. Both are kept as fallback candidates (TikTok's ids vary by build), but
// since resourceId drift is exactly the kind of thing that breaks "on some devices but not
// others" (matches the user's report), findSendButtonByPosition below is the real fix: no
// resource-id, no fixed coordinate, just live position on whatever screen it's running on.
const SEND_COMMENT_ACTION = {
  type: "firstSuccess",
  actions: [
    { type: "ui2TapAny", selectors: [
      { className: "android.widget.Button", descContains: "ส่ง", clickable: true, enabled: true },
      { resourceId: `${TIKTOK_PKG}:id/czo`, className: "android.widget.Button", clickable: true, enabled: true },
      { resourceId: `${TIKTOK_PKG}:id/cxl`, className: "android.widget.Button", clickable: true, enabled: true },
    ] },
    { type: "xmlTapAny", selectors: [
      { className: "android.widget.Button", descContains: "ส่ง", clickable: true, enabled: true },
      { resourceId: `${TIKTOK_PKG}:id/czo`, className: "android.widget.Button", clickable: true, enabled: true },
      { resourceId: `${TIKTOK_PKG}:id/cxl`, className: "android.widget.Button", clickable: true, enabled: true },
    ] },
    { type: "tapRatio", x: 0.8944, y: 0.5925 },
  ],
};

// Backup (global, no resource-id/fixed coordinate): confirmed live that the comment toolbar
// row (gallery/sticker/mention/send icons) sits directly below the comment EditText, and the
// Send button is the rightmost clickable node in that row — a stable layout convention (send
// controls sit at the trailing edge) rather than a value recorded from one device. Finds the
// EditText live, looks at TikTok-package clickable nodes whose top is at/below the EditText's
// bottom, and picks whichever has the largest right-bound.
function findSendButtonByPosition(nodes) {
  const editText = nodes.find((n) => n.className === "android.widget.EditText" && n.boundsRect);
  if (!editText) return null;
  const belowY = editText.boundsRect.bottom - 10;
  const candidates = nodes.filter((n) => (
    n !== editText && n.packageName === TIKTOK_PKG && n.clickable && n.enabled && n.boundsRect
    && n.boundsRect.top >= belowY
  ));
  if (!candidates.length) return null;
  return candidates.reduce((best, n) => (n.boundsRect.right > best.boundsRect.right ? n : best));
}

function pickLine(pool) {
  const lines = String(pool || "").split("\n").map((line) => line.trim()).filter(Boolean);
  return lines.length ? lines[Math.floor(Math.random() * lines.length)] : "";
}

// can-follow | skip (already connected) | unknown — port of getProfileFollowState: UI2 check
// first, XML-dump fallback second, matching the reference's own two-layer approach.
async function getProfileFollowState(deviceId) {
  if (await ui2Exists(deviceId, PROFILE_FOLLOW_TEXT_SELECTOR, { timeoutMs: 1_200 })) return "can-follow";
  const noFollowSelectors = PROFILE_NO_FOLLOW_TEXTS.map((text) => ({ text, className: "android.widget.TextView", enabled: true }));
  if (await ui2ExistsAny(deviceId, noFollowSelectors, { timeoutMs: 800 })) return "skip";

  const nodes = extractNodes(await dumpXml(deviceId).catch(() => ""));
  if (findBestNode(nodes, PROFILE_FOLLOW_TEXT_SELECTOR)) return "can-follow";
  if (noFollowSelectors.some((selector) => findBestNode(nodes, selector))) return "skip";
  return "unknown";
}

async function openProfileFromVideo(deviceId) {
  return runMappedAction(deviceId, OPEN_PROFILE_ACTION);
}

async function returnToVideoFromProfile(deviceId) {
  return runMappedAction(deviceId, { type: "back" });
}

async function goNextClip(deviceId) {
  return runMappedAction(deviceId, NEXT_CLIP_ACTION);
}

async function tapFollowFromProfile(deviceId, log) {
  const state = await getProfileFollowState(deviceId);
  if (state === "skip") { log("F1: ข้ามการ follow — บัญชีนี้ติดตาม/รู้จักอยู่แล้ว"); return false; }
  if (state !== "can-follow") { log("F1: ข้ามการ follow — หาปุ่ม follow ไม่เจอ"); return false; }
  const ok = await runMappedAction(deviceId, TAP_PROFILE_FOLLOW_ACTION);
  if (ok) log("F1: กด follow แล้ว");
  return ok;
}

// Reference checks whether the Send button is still visible after sending — if so the
// composer didn't actually close, so back out of it instead of leaving it open.
async function closeCommentComposerIfOpen(deviceId) {
  const stillVisible = await ui2Exists(deviceId, { className: "android.widget.EditText", clickable: true, enabled: true }, { timeoutMs: 700 });
  if (!stillVisible) return true;
  return runMappedAction(deviceId, { type: "back" });
}

// Same method as pasteSearchKeyword (setup.mjs): find the comment box by class only
// (android.widget.EditText), click it, set the value directly through Appium's
// element.setValue() — simpler and more robust than the UnicodeIME route, no IME-switching
// or shell-escaping edge cases. Falls back to UnicodeIME only if the EditText isn't found.
async function typeCommentText(deviceId, text) {
  const input = await ui2Find(deviceId, { className: "android.widget.EditText" }, { timeoutMs: 15_000 });
  if (input) {
    try {
      await input.click();
      await sleep(500);
      await input.setValue(text);
      await sleep(500);
      return true;
    } catch { /* fall through to UnicodeIME */ }
  }
  await inputTextByAppiumUnicodeIme(deviceId, text, { restoreIme: true });
  return true;
}

async function commentOnVideo(deviceId, commentPool, log) {
  const text = pickLine(commentPool);
  if (!text) return true;
  log(`F1: คอมเมนต์ — "${text}"`);
  if (!(await runMappedAction(deviceId, COMMENT_INPUT_ACTION))) return false;
  await sleep(500);
  await typeCommentText(deviceId, text);
  if (!(await runMappedAction(deviceId, SEND_COMMENT_ACTION))) {
    const backupBtn = findSendButtonByPosition(extractNodes(await dumpXml(deviceId).catch(() => "")));
    if (!backupBtn) return false;
    const b = backupBtn.boundsRect;
    await tap(deviceId, (b.left + b.right) / 2, (b.top + b.bottom) / 2);
  }
  await sleep(700);
  return closeCommentComposerIfOpen(deviceId);
}

// Runs once before the real loop starts — opens the first clip's profile then immediately
// backs out and swipes on, matching the reference's warmupFirstClipProfileSwipe.
async function warmupFirstClipProfileSwipe(deviceId) {
  if (!(await openProfileFromVideo(deviceId))) return false;
  if (!(await returnToVideoFromProfile(deviceId))) return false;
  return goNextClip(deviceId);
}

export async function doLoop(deviceId, cfg = {}, { log = () => {} } = {}) {
  const totalChecks = Math.max(1, Number(cfg.loops) || 1);
  let checked = 0;
  let followSuccess = 0;

  log(`F1 loop: start (${totalChecks} round(s))`);
  await warmupFirstClipProfileSwipe(deviceId).catch(() => {});

  while (checked < totalChecks) {
    if (isStopRequested(deviceId)) break;
    checked += 1;
    log(`F1 loop: round ${checked}/${totalChecks}`);

    if (!(await openProfileFromVideo(deviceId))) break;

    const followed = await tapFollowFromProfile(deviceId, log);
    if (followed) followSuccess += 1;
    if (!(await sleepWithStop(deviceId, cfg.followAfterTapDelayMs ?? 500))) break;
    if (!(await returnToVideoFromProfile(deviceId))) break;

    await commentOnVideo(deviceId, cfg.f1CommentPool, log).catch(() => {});
    await goNextClip(deviceId);
    await sleep(cfg.delayMed ?? 800);
  }

  log(`F1 loop: done (${followSuccess}/${totalChecks})`);
  return { checked, followSuccess };
}
