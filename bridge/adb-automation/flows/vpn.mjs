// VPN IP-rotation between rounds — port of BKode_tiktok_ADB's flows/vpnFlow.js. Unlike the
// reference (which assumes com.windscribe.vpn is always installed), this skips gracefully —
// not a hard failure — when the app isn't present on the device, since Blue Viral's setup
// doesn't require VPN rotation to exist.
import { adb, sleep } from "../adb-exec.mjs";
import { VPN_PKG } from "../constants.mjs";
import { home } from "../device-gestures.mjs";
import { runMappedAction } from "../action-runner.mjs";

async function isVpnInstalled(deviceId) {
  try {
    const { stdout } = await adb(deviceId, ["shell", "pm", "list", "packages", VPN_PKG]);
    return stdout.includes(VPN_PKG);
  } catch {
    return false;
  }
}

export async function rotateVpn(deviceId, { log = () => {} } = {}) {
  if (!(await isVpnInstalled(deviceId))) {
    log(`VPN: ${VPN_PKG} ไม่ได้ติดตั้งบนเครื่องนี้ — ข้าม`);
    return false;
  }
  await adb(deviceId, ["shell", "monkey", "-p", VPN_PKG, "-c", "android.intent.category.LAUNCHER", "1"]).catch(() => {});
  await sleep(2_000);
  // Dismiss a possible battery-optimization popup, then toggle the connect button off/on.
  await runMappedAction(deviceId, {
    type: "firstSuccess",
    actions: [{ type: "xmlTapAny", selectors: [{ textContains: "ไม่ใช่ตอนนี้" }, { textContains: "Not now" }] }],
  }, { autoDismissPopup: false }).catch(() => {});
  await runMappedAction(deviceId, {
    type: "firstSuccess",
    actions: [{ type: "xmlTapAny", selectors: [{ textContains: "Connect" }, { descContains: "Connect" }, { resourceId: "home_connect_button" }] }],
  }, { autoDismissPopup: false }).catch(() => {});
  await sleep(4_000);
  await home(deviceId).catch(() => {});
  log("VPN: หมุน IP แล้ว");
  return true;
}
