// Dismisses TikTok's single-button system permission popup ("Deny"/"ไม่อนุญาต") — port of
// BKode_tiktok_ADB's flows/tiktokPopupFlow.js. This is the only popup type the reference
// itself handles automatically (no "not now"/update-nag handling) — matched exactly, not
// extended, to stay in parity with the reference's own risk surface.

import { TIKTOK_PKG } from "./constants.mjs";
import { dumpXml, extractNodes } from "./ui-xml.mjs";
import { tap } from "./device-gestures.mjs";

const DENY_TEXTS = new Set(["ไม่อนุญาต", "Deny", "Don't allow", "Don’t allow"]);

export async function dismissTikTokPopupIfPresent(deviceId) {
  let nodes;
  try {
    nodes = extractNodes(await dumpXml(deviceId));
  } catch {
    return false;
  }
  const denyButton = nodes.find((node) => (
    node.packageName === TIKTOK_PKG
    && node.className === "android.widget.Button"
    && DENY_TEXTS.has(node.text || "")
    && node.boundsRect
  ));
  if (!denyButton) return false;
  const { boundsRect } = denyButton;
  await tap(deviceId, (boundsRect.left + boundsRect.right) / 2, (boundsRect.top + boundsRect.bottom) / 2);
  return true;
}
