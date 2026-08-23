// Types Thai/emoji text into a focused Android field via Appium Settings' UnicodeIME — port
// of BKode_tiktok_ADB's core/textInput.js's inputTextByAppiumUnicodeIme, the method the
// reference's actual caption flow uses (not plain `adb shell input text`, which can't
// represent non-ASCII text at all). Installs the `io.appium.settings` helper APK if needed
// (the exact same APK Appium's own uiautomator2 driver ships and manages — reused directly
// from the globally-installed driver's node_modules rather than vendoring a second copy),
// switches the device's active IME to it, sends the UTF-7-encoded string, then restores
// whatever IME was active before.

import fs from "node:fs";
import { adb } from "./adb-exec.mjs";
import { imapEncode } from "./utf7.mjs";

const UNICODE_IME_PKG = "io.appium.settings";
const UNICODE_IME = "io.appium.settings/.UnicodeIME";

const DEFAULT_APK_CANDIDATES = [
  process.env.BLUE_VIRAL_UNICODE_IME_APK,
  "C:/Users/Blue/.appium/node_modules/appium-uiautomator2-driver/node_modules/io.appium.settings/apks/settings_apk-debug.apk",
].filter(Boolean);

function findApkPath() {
  for (const candidate of DEFAULT_APK_CANDIDATES) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

async function isPackageInstalled(deviceId, pkg) {
  const { stdout } = await adb(deviceId, ["shell", "pm", "list", "packages", pkg]);
  return stdout.includes(pkg);
}

// The app being installed does not mean its IME is enabled — Appium's own uiautomator2
// session can install io.appium.settings itself (for unrelated purposes) without ever
// enabling the UnicodeIME component, which left the old "skip everything if the package is
// already installed" check short-circuiting past the enable step entirely (confirmed live:
// `ime set` failed with "Unknown input method ... cannot be selected" even though the app was
// present). `ime enable` is idempotent, so just always run it regardless of whether install
// was needed this time.
async function ensureAppiumUnicodeIme(deviceId) {
  if (!(await isPackageInstalled(deviceId, UNICODE_IME_PKG))) {
    const apkPath = findApkPath();
    if (!apkPath) {
      throw new Error(
        "Appium Settings UnicodeIME APK not found — set BLUE_VIRAL_UNICODE_IME_APK to its path "
        + "(ships with the globally-installed uiautomator2 Appium driver under node_modules/io.appium.settings/apks/settings_apk-debug.apk)",
      );
    }
    await adb(deviceId, ["install", "-r", "-g", apkPath], { timeoutMs: 60_000 });
  }
  await adb(deviceId, ["shell", "ime", "enable", UNICODE_IME]);
}

async function getCurrentIme(deviceId) {
  const { stdout } = await adb(deviceId, ["shell", "settings", "get", "secure", "default_input_method"]);
  return stdout.trim();
}

async function setInputMethod(deviceId, ime) {
  await adb(deviceId, ["shell", "ime", "set", ime]);
}

async function restoreInputMethod(deviceId, ime) {
  if (!ime || ime === "null") return;
  try { await setInputMethod(deviceId, ime); } catch { /* best-effort */ }
}

function normalizeInputText(value) {
  return String(value ?? "").replace(/\r\n/g, "\n");
}

// `adb shell` still runs the given text through a shell ON THE DEVICE — execFile not
// involving a local shell only protects the client side. The UTF-7/imap-encoded string can
// legitimately contain shell metacharacters (confirmed live: a leading "&" broke the remote
// command entirely), so it needs the same escaping the reference applies before sending.
function escapeAppiumUnicodeImeInputText(value) {
  return String(value ?? "")
    .replace(/[()<>|;&*\\~^"'$`]/g, "\\$&")
    .replace(/ /g, "%s");
}

export async function inputTextByAppiumUnicodeIme(deviceId, value, options = {}) {
  const text = normalizeInputText(value);
  if (!text) return true;
  await ensureAppiumUnicodeIme(deviceId);
  const originalIme = await getCurrentIme(deviceId).catch(() => "");
  await setInputMethod(deviceId, UNICODE_IME);
  try {
    const encoded = escapeAppiumUnicodeImeInputText(imapEncode(text));
    // `adb shell` runs this on the device's own shell — wrap in '' (reference does the same)
    // so a leading shell-metacharacter in the encoded text can't be parsed as the start of a
    // new command, on top of the backslash-escaping above.
    await adb(deviceId, ["shell", "input", "text", `''${encoded}''`], { timeoutMs: options.timeoutMs || 15_000 });
    if (options.afterInputDelayMs) await new Promise((resolve) => setTimeout(resolve, options.afterInputDelayMs));
    return true;
  } finally {
    if (options.restoreIme !== false) await restoreInputMethod(deviceId, originalIme);
  }
}
