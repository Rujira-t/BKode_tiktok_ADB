const { tap } = require("../core/device");
const { dumpXml, extractNodes } = require("../core/ui");
const { TIKTOK_PKG } = require("../config/constants");
const { log } = require("../core/logger");

const DENY_TEXTS = [
  "ไม่อนุญาต",
  "Deny",
  "Don’t allow",
  "Don't allow",
];

function isDenyText(value = "") {
  const normalized = String(value || "").normalize("NFKC").trim().toLowerCase();
  return DENY_TEXTS.some((text) => normalized === String(text).normalize("NFKC").trim().toLowerCase());
}

function findDenyNode(xml = "") {
  const nodes = extractNodes(xml);
  return nodes.find((node) => (
    node.packageName === TIKTOK_PKG &&
    node.className === "android.widget.Button" &&
    node.enabled === true &&
    node.bounds &&
    isDenyText(node.text)
  ));
}

async function dismissTikTokPermissionPopup(deviceId, cfg = {}) {
  if (cfg.dismissTikTokPermissionPopup === false) return false;

  const xml = await dumpXml(deviceId).catch(() => "");
  const node = findDenyNode(xml);
  if (!node?.bounds) return false;

  await tap(deviceId, node.bounds.cx, node.bounds.cy);
  log(deviceId, "TikTok popup: deny");
  return true;
}

module.exports = {
  dismissTikTokPermissionPopup,
};
