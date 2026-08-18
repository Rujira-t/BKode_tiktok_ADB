const { execFile } = require("child_process");
const fs = require("fs");
const path = require("path");
const { adb, getAdbEnv, sleepWithStop } = require("./adb");
const { buildUiSelector, getUi2Driver } = require("./ui2Automate");
const { ADB_PATH } = require("../config/constants");
const { imap } = require("appium-uiautomator2-driver/node_modules/io.appium.settings/build/lib/commands/utf7");

const APPIUM_UNICODE_IME = "io.appium.settings/.UnicodeIME";
const APPIUM_SETTINGS_APK = path.join(
  __dirname,
  "..",
  "node_modules",
  "appium-uiautomator2-driver",
  "node_modules",
  "io.appium.settings",
  "apks",
  "settings_apk-debug.apk"
);

function normalizeInputText(value = "") {
  return String(value ?? "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/^\s+|\s+$/g, "");
}

function normalizeComparableText(value = "") {
  return normalizeInputText(value)
    .replace(/\u00A0/g, " ")
    .replace(/[ \t]+/g, " ")
    .trim();
}

function isShortAscii(value = "", maxLength = 80) {
  const text = String(value ?? "");
  return text.length > 0 && text.length <= maxLength && /^[\x20-\x7E]+$/.test(text);
}

function escapeAdbInputText(value = "") {
  return String(value ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/ /g, "%s")
    .replace(/"/g, '\\"')
    .replace(/'/g, "\\'");
}

function escapeAppiumUnicodeImeInputText(value = "") {
  return String(value ?? "")
    .replace(/[()<>|;&*\\~^"'$`]/g, "\\$&")
    .replace(/ /g, "%s");
}

function getElementId(el) {
  return el?.elementId || el?.ELEMENT || el?.["element-6066-11e4-a52e-4f735466cecf"] || null;
}

async function getTextFromElement(el) {
  try {
    if (typeof el.getText === "function") return await el.getText();
  } catch (_) {}

  try {
    if (typeof el.getAttribute === "function") {
      return (await el.getAttribute("text")) || (await el.getAttribute("value")) || "";
    }
  } catch (_) {}

  return "";
}

function textLooksSet(current, expected) {
  const got = normalizeComparableText(current);
  const want = normalizeComparableText(expected);
  if (!want) return true;
  if (!got) return false;
  return got === want || got.includes(want) || want.includes(got);
}

async function setTextToElement(el, value, options = {}) {
  const text = normalizeInputText(value);
  const attempts = Math.max(1, Number(options.attempts || 2));
  let lastText = "";

  for (let attempt = 1; attempt <= attempts; attempt++) {
    await el.click().catch(() => {});

    const elementId = getElementId(el);
    const driver = options.driver || el?.parent || el?.driver || null;

    if (driver && elementId && typeof driver.execute === "function") {
      await driver.execute("mobile: replaceElementValue", { elementId, text });
    } else {
      if (options.clear !== false) {
        await el.clearValue().catch(() => {});
      }

      await el.setValue(text);
    }

    if (options.verify === false) return true;

    await sleepWithStop(options.deviceId, Number(options.verifyDelayMs || 250));
    lastText = await getTextFromElement(el);
    if (textLooksSet(lastText, text)) return true;
  }

  if (options.allowUnreadableText !== false && !normalizeComparableText(lastText)) {
    return true;
  }

  return false;
}

async function getActiveElement(driver) {
  if (!driver) return null;

  try {
    if (typeof driver.getActiveElement === "function") {
      const el = await driver.getActiveElement();
      if (el) return el;
    }
  } catch (_) {}

  try {
    const result = await driver.execute("return document.activeElement");
    if (result) return result;
  } catch (_) {}

  return null;
}

async function deleteFocusedTextWithKeyevents(deviceId, count = 80) {
  const repeat = Math.max(0, Math.min(300, Number(count || 0)));
  for (let i = 0; i < repeat; i++) {
    await adb(deviceId, ["shell", "input", "keyevent", "67"]);
  }
}

async function getCurrentIme(deviceId) {
  const output = await adbQuick(deviceId, ["shell", "settings", "get", "secure", "default_input_method"], 5000);
  return String(output || "").trim();
}

async function setInputMethod(deviceId, ime) {
  await adbQuick(deviceId, ["shell", "ime", "enable", ime], 8000).catch(() => "");
  await adbQuick(deviceId, ["shell", "ime", "set", ime], 8000);
  await sleepWithStop(deviceId, 500);
}

async function isInputMethodAvailable(deviceId, ime) {
  const output = await adbQuick(deviceId, ["shell", "ime", "list", "-a"], 8000).catch(() => "");
  return String(output || "").includes(`${ime}:`) || String(output || "").includes(ime);
}

async function ensureAppiumUnicodeIme(deviceId) {
  if (await isInputMethodAvailable(deviceId, APPIUM_UNICODE_IME)) return true;
  if (!fs.existsSync(APPIUM_SETTINGS_APK)) {
    throw new Error("Appium Settings APK not found");
  }

  await adbQuick(deviceId, ["install", "-r", APPIUM_SETTINGS_APK], 60000).catch(async (err) => {
    if (await isInputMethodAvailable(deviceId, APPIUM_UNICODE_IME)) return "";
    throw err;
  });

  if (!(await isInputMethodAvailable(deviceId, APPIUM_UNICODE_IME))) {
    throw new Error("Appium UnicodeIME is not available after install");
  }

  return true;
}

async function restoreInputMethod(deviceId, originalIme) {
  const ime = String(originalIme || "").trim();
  if (!ime || ime === APPIUM_UNICODE_IME || ime === "null") return;
  await adbQuick(deviceId, ["shell", "ime", "set", ime], 8000).catch(() => "");
  await sleepWithStop(deviceId, 300);
}

function adbQuick(deviceId, args, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const finalArgs = deviceId ? ["-s", deviceId, ...args] : args;

    execFile(ADB_PATH, finalArgs, {
      timeout: Math.max(1000, Number(timeoutMs || 5000)),
      env: getAdbEnv(),
      windowsHide: true,
      encoding: "utf8",
    }, (err, stdout, stderr) => {
      if (err) return reject(err);
      resolve(String(stdout || stderr || ""));
    });
  });
}

async function pasteTextToFocusedField(deviceId, value, options = {}) {
  const text = normalizeInputText(value);
  if (!text) return true;

  if (options.clear === true) {
    await deleteFocusedTextWithKeyevents(deviceId, options.deleteKeyCount || Math.max(80, text.length + 20));
  }

  const timeoutMs = options.timeoutMs || 5000;
  let lastErr = null;

  try {
    await adbQuick(deviceId, ["shell", "cmd", "clipboard", "set", text], timeoutMs);
  } catch (err) {
    lastErr = err;
    try {
      await adbQuick(deviceId, ["shell", "am", "broadcast", "-a", "clipper.set", "-e", "text", text], timeoutMs);
      lastErr = null;
    } catch (fallbackErr) {
      lastErr = fallbackErr;
    }
  }

  if (lastErr) throw lastErr;

  await sleepWithStop(deviceId, Number(options.beforePasteDelayMs || 250));
  await adbQuick(deviceId, ["shell", "input", "keyevent", "279"], timeoutMs);
  await sleepWithStop(deviceId, Number(options.afterPasteDelayMs || 250));
  return true;
}

async function inputTextByAppiumUnicodeIme(deviceId, value, options = {}) {
  const text = normalizeInputText(value);
  if (!text) return true;

  await ensureAppiumUnicodeIme(deviceId);

  if (options.clear === true) {
    await deleteFocusedTextWithKeyevents(deviceId, options.deleteKeyCount || Math.max(80, text.length + 20));
    await sleepWithStop(deviceId, Number(options.afterClearDelayMs || 250));
  }

  const originalIme = await getCurrentIme(deviceId).catch(() => "");
  await setInputMethod(deviceId, APPIUM_UNICODE_IME);

  try {
    const encoded = escapeAppiumUnicodeImeInputText(imap.encode(text));
    await adbQuick(deviceId, ["shell", "input", "text", `''${encoded}''`], options.timeoutMs || 15000);
    await sleepWithStop(deviceId, Number(options.afterInputDelayMs || 1200));
    return true;
  } finally {
    if (options.restoreIme !== false) {
      await restoreInputMethod(deviceId, originalIme);
    }
  }
}

async function pasteTextByAppiumClipboard(deviceId, value, options = {}) {
  const text = normalizeInputText(value);
  if (!text) return true;

  if (options.clear === true) {
    await deleteFocusedTextWithKeyevents(deviceId, options.deleteKeyCount || Math.max(80, text.length + 20));
  }

  let driver = options.driver || null;
  if (!driver && typeof options.driverProvider === "function") {
    driver = await options.driverProvider(deviceId).catch(() => null);
  }
  if (!driver) {
    driver = await getUi2Driver(deviceId, options);
  }
  if (!driver) throw new Error("Appium driver not available");

  const content = Buffer.from(text, "utf8").toString("base64");
  const contentType = options.contentType || "plaintext";
  const label = options.clipboardLabel || "FlowBlue";

  if (typeof driver.setClipboard === "function") {
    await driver.setClipboard(content, contentType, label);
  } else if (typeof driver.execute === "function") {
    await driver.execute("mobile: setClipboard", { content, contentType, label });
  } else {
    throw new Error("Appium clipboard not available");
  }

  await sleepWithStop(deviceId, Number(options.beforePasteDelayMs || 250));

  if (typeof driver.pressKeyCode === "function") {
    await driver.pressKeyCode(279);
  } else if (typeof driver.execute === "function") {
    await driver.execute("mobile: pressKey", { keycode: 279 });
  } else {
    await adb(deviceId, ["shell", "input", "keyevent", "279"]);
  }

  await sleepWithStop(deviceId, Number(options.afterPasteDelayMs || 1000));
  return true;
}

async function getDriverForTextInput(deviceId, options = {}) {
  let driver = options.driver || null;
  if (!driver && typeof options.driverProvider === "function") {
    driver = await options.driverProvider(deviceId).catch(() => null);
  }
  if (!driver) {
    driver = await getUi2Driver(deviceId, options);
  }
  if (!driver) throw new Error("Appium driver not available");
  return driver;
}

async function setAppiumClipboard(driver, text, options = {}) {
  const content = Buffer.from(text, "utf8").toString("base64");
  const contentType = options.contentType || "plaintext";
  const label = options.clipboardLabel || "FlowBlue";

  if (typeof driver.setClipboard === "function") {
    await driver.setClipboard(content, contentType, label);
  } else if (typeof driver.execute === "function") {
    await driver.execute("mobile: setClipboard", { content, contentType, label });
  } else {
    throw new Error("Appium clipboard not available");
  }
}

async function findFirstExistingElement(driver, selectors = [], options = {}) {
  for (const selector of selectors) {
    try {
      const element = await driver.$(selector);
      const exists = await element.isExisting().catch(() => false);
      if (!exists) continue;

      if (options.mustBeDisplayed !== false) {
        const displayed = await element.isDisplayed().catch(() => true);
        if (!displayed) continue;
      }

      return element;
    } catch (_) {}
  }

  return null;
}

async function findPasteTargetElement(driver, options = {}) {
  const selectors = [];
  const resourceId = String(options.resourceId || "").trim();

  if (resourceId) {
    selectors.push(buildUiSelector({ resourceId, className: "android.widget.EditText" }));
    selectors.push(buildUiSelector({ resourceId }));
  }

  selectors.push(
    buildUiSelector({ className: "android.widget.EditText", enabled: true }),
    'android=new UiSelector().focused(true)'
  );

  return findFirstExistingElement(driver, selectors, options);
}

async function longPressElement(deviceId, driver, element, durationMs = 900) {
  await element.click().catch(() => {});
  await sleepWithStop(deviceId, 200);

  try {
    if (typeof element.longPress === "function") {
      await element.longPress({ duration: durationMs });
      return true;
    }
  } catch (_) {}

  try {
    const rect = await element.getRect();
    const x = Math.round(rect.x + rect.width / 2);
    const y = Math.round(rect.y + Math.min(rect.height / 2, 48));
    await adb(deviceId, ["shell", "input", "swipe", String(x), String(y), String(x), String(y), String(durationMs)]);
    return true;
  } catch (_) {}

  if (driver && typeof driver.touchAction === "function") {
    await driver.touchAction({ action: "longPress", element });
    return true;
  }

  return false;
}

async function tapPasteMenuItem(driver, options = {}) {
  const pasteTexts = options.pasteTexts || ["วาง", "Paste", "PASTE", "paste"];
  const selectors = [];

  for (const text of pasteTexts) {
    selectors.push(buildUiSelector({ text, enabled: true }));
    selectors.push(buildUiSelector({ desc: text, enabled: true }));
  }

  selectors.push(
    buildUiSelector({ textContains: "วาง", enabled: true }),
    buildUiSelector({ descContains: "วาง", enabled: true }),
    buildUiSelector({ textContains: "Paste", enabled: true }),
    buildUiSelector({ descContains: "Paste", enabled: true })
  );

  const paste = await findFirstExistingElement(driver, selectors, { mustBeDisplayed: false });
  if (!paste) return false;
  await paste.click();
  return true;
}

async function pasteTextByAppiumContextMenu(deviceId, value, options = {}) {
  const text = normalizeInputText(value);
  if (!text) return true;

  const driver = await getDriverForTextInput(deviceId, options);
  await setAppiumClipboard(driver, text, options);

  const target = await findPasteTargetElement(driver, {
    ...options,
    mustBeDisplayed: true,
  });
  if (!target) throw new Error("caption input target not found");

  const longPressed = await longPressElement(deviceId, driver, target, Number(options.longPressMs || 900));
  if (!longPressed) throw new Error("caption input long press failed");

  await sleepWithStop(deviceId, Number(options.afterLongPressDelayMs || 500));
  const pasted = await tapPasteMenuItem(driver, options);
  if (!pasted) throw new Error("paste menu item not found");

  await sleepWithStop(deviceId, Number(options.afterPasteDelayMs || 1000));
  return true;
}

async function typeToFocusedField(driver, deviceId, value, options = {}) {
  if (!driver || typeof driver.execute !== "function") return false;

  const text = normalizeInputText(value);
  if (!text) return true;
  if (!isShortAscii(text, options.adbMaxLength || 80)) return false;

  if (options.clear !== false) {
    await deleteFocusedTextWithKeyevents(deviceId, options.deleteKeyCount || Math.max(80, text.length + 20));
  }

  await driver.execute("mobile: type", { text });
  return true;
}

async function findEditableElements(driver, selector) {
  const elements = await driver.$$(selector).catch(() => []);
  const found = [];

  for (const el of elements) {
    const exists = await el.isExisting().catch(() => false);
    if (!exists) continue;

    const displayed = await el.isDisplayed().catch(() => true);
    if (!displayed) continue;

    found.push(el);
  }

  return found;
}

async function setFocusedEditText(deviceId, value, options = {}) {
  const text = normalizeInputText(value);
  if (!text) return true;

  let driver = options.driver || null;
  if (!driver && typeof options.driverProvider === "function") {
    driver = await options.driverProvider(deviceId).catch(() => null);
  }
  if (!driver) {
    driver = await getUi2Driver(deviceId, options);
  }
  const selectors = [
    'android=new UiSelector().className("android.widget.EditText").focused(true)',
    'android=new UiSelector().focused(true)',
    'android=new UiSelector().className("android.widget.EditText")',
  ];

  let lastErr = null;

  if (driver) {
    for (const selector of selectors) {
      try {
        const elements = await findEditableElements(driver, selector);

        for (const el of elements) {
          const ok = await setTextToElement(el, text, {
            ...options,
            deviceId,
            driver,
          });
          if (ok) return true;
        }
      } catch (err) {
        lastErr = err;
      }
    }

    try {
      const active = await getActiveElement(driver);
      if (active) {
        const ok = await setTextToElement(active, text, {
          ...options,
          deviceId,
          driver,
        });
        if (ok) return true;
      }
    } catch (err) {
      lastErr = err;
    }

    try {
      const ok = await typeToFocusedField(driver, deviceId, text, options);
      if (ok) return true;
    } catch (err) {
      lastErr = err;
    }
  }

  if (options.allowAdbInputTextFallback && isShortAscii(text, options.adbMaxLength || 80)) {
    await adb(deviceId, ["shell", "input", "text", escapeAdbInputText(text)]);
    return true;
  }

  throw lastErr || new Error("EditText input target not found");
}

function runPythonUiautomatorInput(deviceId, text, options = {}) {
  const encodedText = Buffer.from(normalizeInputText(text), "utf8").toString("base64");
  const resourceId = String(options.resourceId || "").trim();
  const script = `
import base64
import sys
import time
import uiautomator2 as u2

device_id = sys.argv[1].strip()
text = base64.b64decode(sys.argv[2]).decode("utf-8")
resource_id = sys.argv[3].strip() if len(sys.argv) > 3 else ""
d = u2.connect(device_id) if device_id else u2.connect()

def clear_target(target):
    try:
        target.clear_text()
    except Exception:
        try:
            d.clear_text()
        except Exception:
            pass

# 1) ถ้ามี resource-id ให้จับช่องนั้นก่อน กันไปโดน EditText อื่นบนหน้าจอ
if resource_id:
    target = d(resourceId=resource_id)
    if target.exists:
        target.click()
        time.sleep(0.3)
        clear_target(target)
        target.set_text(text)
        print("OK resourceId.set_text")
        sys.exit(0)

# 2) ใช้ช่องที่ focus อยู่ก่อน เหมือนตอนวางแคปชั่น/แฮชแท็ก
focused = d(focused=True)
if focused.exists:
    clear_target(focused)
    focused.set_text(text)
    print("OK focused.set_text")
    sys.exit(0)

# 3) ถ้า focus ยังไม่มา ค่อยหา EditText ที่พร้อมใช้งาน
edit = d(className="android.widget.EditText")
if not edit.exists:
    raise RuntimeError("android.widget.EditText not found")

edit.click()
time.sleep(0.3)

focused = d(focused=True)
if focused.exists:
    clear_target(focused)
    focused.set_text(text)
else:
    clear_target(edit)
    edit.set_text(text)

print("OK clear_text + set_text")
`;

  return new Promise((resolve, reject) => {
    execFile("python", ["-c", script, String(deviceId || ""), encodedText, resourceId], {
      timeout: Math.max(3000, Number(options.timeoutMs || 10000)),
      env: getAdbEnv(),
      windowsHide: true,
      encoding: "utf8",
    }, (err, stdout, stderr) => {
      if (err) {
        const detail = [stderr, stdout, err.message].filter(Boolean).join("\n").trim();
        reject(new Error(detail || "uiautomator2 input failed"));
        return;
      }

      resolve((stdout || "").trim());
    });
  });
}

async function inputTextLikeCaption(deviceId, value, options = {}) {
  const text = normalizeInputText(value);
  if (!text) return true;
  await runPythonUiautomatorInput(deviceId, text, options);
  return true;
}

module.exports = {
  normalizeInputText,
  getTextFromElement,
  setTextToElement,
  setFocusedEditText,
  inputTextLikeCaption,
  inputTextByAppiumUnicodeIme,
  pasteTextByAppiumClipboard,
  pasteTextByAppiumContextMenu,
  pasteTextToFocusedField,
  typeToFocusedField,
  isShortAscii,
};
