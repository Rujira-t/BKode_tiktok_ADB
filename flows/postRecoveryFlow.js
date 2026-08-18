const { adb } = require("../core/adb");
const { back, escape, home } = require("../core/device");
const { dumpXml, extractNodes } = require("../core/ui");
const { TIKTOK_PKG } = require("../config/constants");
const { dismissTikTokPermissionPopup } = require("./tiktokPopupFlow");
const { log, waitForStep, isStopRequested } = require("./flowRuntime");

function normalize(value = "") {
  return String(value || "").normalize("NFKC").trim();
}

function hasAny(xml = "", values = []) {
  const text = String(xml || "").toLowerCase();
  return values.some((value) => text.includes(String(value || "").toLowerCase()));
}

function hasNode(nodes = [], matcher) {
  return nodes.some((node) => matcher(node || {}));
}

function nodeText(node = {}) {
  return normalize(node.text || node.desc || "");
}

function resourceEndsWith(node = {}, id = "") {
  const resourceId = String(node.resourceId || "");
  return resourceId === id || resourceId.endsWith(`/${id}`);
}

function isCreateScreen(xml = "", nodes = []) {
  return hasNode(nodes, (node) =>
    resourceEndsWith(node, "upload_hot_area") ||
    resourceEndsWith(node, "o70") && node.desc === "สร้าง"
  ) || hasAny(xml, ["content-desc=\"Create\"", "content-desc=\"สร้าง\""]);
}

function isMediaPickerScreen(xml = "", nodes = []) {
  return hasNode(nodes, (node) =>
    resourceEndsWith(node, "p1s") ||
    resourceEndsWith(node, "djc") ||
    ["ล่าสุด", "ทั้งหมด", "วิดีโอ", "รูปภาพ", "Recent", "Videos", "Photos"].includes(nodeText(node))
  ) || hasAny(xml, ["ล่าสุด", "Recent", "Photos", "Videos", "เลือกหลายรายการ"]);
}

function isEditorScreen(xml = "", nodes = []) {
  return hasNode(nodes, (node) =>
    resourceEndsWith(node, "pje") ||
    ["ถัดไป", "Next", "เพิ่มเสียง", "Aa"].includes(nodeText(node))
  ) || hasAny(xml, ["Template", "Edit", "Next", "ถัดไป", "เพิ่มเสียง"]);
}

function isCaptionScreen(xml = "", nodes = []) {
  return hasNode(nodes, (node) =>
    resourceEndsWith(node, "h00") ||
    resourceEndsWith(node, "st6") ||
    resourceEndsWith(node, "st0") ||
    nodeText(node) === "เพิ่มคำอธิบาย..." ||
    nodeText(node) === "โพสต์"
  ) || hasAny(xml, ["Post", "โพสต์", "Add description", "เพิ่มคำอธิบาย"]);
}

function isFeedScreen(xml = "", nodes = []) {
  return hasNode(nodes, (node) =>
    resourceEndsWith(node, "o74") ||
    resourceEndsWith(node, "o76") ||
    ["หน้าแรก", "โปรไฟล์", "Home", "Profile"].includes(nodeText(node))
  ) || hasAny(xml, ["Home", "หน้าแรก", "Profile", "โปรไฟล์"]);
}

function isTikTokPackage(nodes = []) {
  return nodes.some((node) => String(node.packageName || "") === TIKTOK_PKG);
}

async function detectPostScreen(deviceId) {
  const xml = await dumpXml(deviceId).catch(() => "");
  const nodes = extractNodes(xml);

  if (!xml) return { screen: "unknown", xml, nodes };
  if (isCaptionScreen(xml, nodes)) return { screen: "caption", xml, nodes };
  if (isEditorScreen(xml, nodes)) return { screen: "editor", xml, nodes };
  if (isMediaPickerScreen(xml, nodes)) return { screen: "media-picker", xml, nodes };
  if (isCreateScreen(xml, nodes)) return { screen: "create", xml, nodes };
  if (isFeedScreen(xml, nodes)) return { screen: "feed", xml, nodes };
  if (isTikTokPackage(nodes)) return { screen: "tiktok", xml, nodes };

  return { screen: "unknown", xml, nodes };
}

function getRecoveryScreenText(screen = "unknown") {
  switch (screen) {
    case "caption":
      return "ค้างหน้าแคปชั่น";
    case "editor":
      return "ค้างหน้าแก้ไขไฟล์";
    case "media-picker":
      return "ค้างหน้าเลือกไฟล์";
    case "create":
      return "ค้างหน้าสร้างโพสต์";
    case "feed":
      return "อยู่หน้า TikTok แล้ว";
    case "tiktok":
      return "ค้างใน TikTok";
    default:
      return "ไม่ทราบหน้าที่ค้าง";
  }
}

async function logCurrentPostScreen(deviceId) {
  const info = await detectPostScreen(deviceId);
  log(deviceId, getRecoveryScreenText(info.screen));
  return info;
}

async function forceStopTikTok(deviceId) {
  await adb(deviceId, ["shell", "am", "force-stop", TIKTOK_PKG]);
  return true;
}

async function recoverPostFailure(cfg = {}, deviceId, reason = "") {
  if (isStopRequested(deviceId)) return false;

  log(deviceId, "กู้คืนหลังโพสต์พลาด");
  const firstInfo = await logCurrentPostScreen(deviceId);

  await dismissTikTokPermissionPopup(deviceId, cfg).catch(() => false);
  await escape(deviceId).catch(() => false);
  await waitForStep(deviceId, cfg.postRecoveryAfterEscapeDelayMs ?? 400);

  if (!isStopRequested(deviceId) && ["caption", "editor", "media-picker", "create"].includes(firstInfo.screen)) {
    await back(deviceId).catch(() => false);
    await waitForStep(deviceId, cfg.postRecoveryAfterBackDelayMs ?? 500);
    await dismissTikTokPermissionPopup(deviceId, cfg).catch(() => false);
  }

  if (reason) {
    log(deviceId, `สาเหตุ: ${reason}`);
  }

  log(deviceId, "กลับหน้าหลัก");
  await home(deviceId).catch(() => false);
  await waitForStep(deviceId, cfg.postRecoveryHomeDelayMs ?? 700);

  log(deviceId, "รีเซ็ต TikTok");
  await forceStopTikTok(deviceId).catch(() => false);
  await waitForStep(deviceId, cfg.postRecoveryForceStopDelayMs ?? 700);

  await home(deviceId).catch(() => false);
  log(deviceId, "พร้อมเริ่มรอบถัดไป");
  return true;
}

module.exports = {
  isCreateScreen,
  isMediaPickerScreen,
  isEditorScreen,
  isCaptionScreen,
  isFeedScreen,
  detectPostScreen,
  logCurrentPostScreen,
  recoverPostFailure,
};
