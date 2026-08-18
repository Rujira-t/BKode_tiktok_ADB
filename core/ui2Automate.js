const { tap } = require("./device");
const { ensureAppiumForDevice } = require("../services/appiumManager");

let remoteFn = null;
function getRemote() {
  if (remoteFn) return remoteFn;
  // lazy require: ถ้าเครื่องยังไม่ได้ลง dependency/appium จะไม่ทำให้แอปพังตอนเปิด
  const wdio = require("webdriverio");
  remoteFn = wdio.remote;
  return remoteFn;
}

const DEFAULT_HOST = process.env.UI2A_HOST || "127.0.0.1";
const DEFAULT_PATH = process.env.UI2A_PATH || "/";
const CONNECT_TIMEOUT_MS = Number(process.env.UI2A_CONNECT_TIMEOUT_MS || 8000);
const DISABLE_AFTER_FAIL_MS = Number(process.env.UI2A_DISABLE_AFTER_FAIL_MS || 60000);

const sessions = new Map();
const creatingByDevice = new Map();
const disabledUntilByDevice = new Map();
const lastErrorByDevice = new Map();

function isUi2Enabled(options = {}) {
  if (options && options.force === true) return true;
  const raw = String(process.env.UI2A_ENABLED ?? "0").trim().toLowerCase();
  return !["0", "false", "off", "no"].includes(raw);
}

function markUi2Failed(deviceId, err) {
  const msg = err?.message || String(err || "UI2Automate connection failed");
  lastErrorByDevice.set(deviceId, msg);
  disabledUntilByDevice.set(deviceId, Date.now() + DISABLE_AFTER_FAIL_MS);
}

function getLastUi2Error(deviceId) {
  if (deviceId) return lastErrorByDevice.get(deviceId) || "";
  return [...lastErrorByDevice.values()].slice(-1)[0] || "";
}

function jsString(value = "") {
  return JSON.stringify(String(value));
}

function buildUiSelector(selector = {}) {
  const parts = ["new UiSelector()"];

  if (selector.resourceId) parts.push(`resourceId(${jsString(selector.resourceId)})`);
  if (selector.resourceIdMatches) parts.push(`resourceIdMatches(${jsString(selector.resourceIdMatches)})`);

  if (selector.text) parts.push(`text(${jsString(selector.text)})`);
  if (selector.textContains) parts.push(`textContains(${jsString(selector.textContains)})`);
  if (selector.textMatches) parts.push(`textMatches(${jsString(selector.textMatches)})`);

  if (selector.desc) parts.push(`description(${jsString(selector.desc)})`);
  if (selector.descContains) parts.push(`descriptionContains(${jsString(selector.descContains)})`);
  if (selector.descMatches) parts.push(`descriptionMatches(${jsString(selector.descMatches)})`);

  if (selector.className) parts.push(`className(${jsString(selector.className)})`);
  if (typeof selector.enabled === "boolean") parts.push(`enabled(${selector.enabled ? "true" : "false"})`);
  if (typeof selector.clickable === "boolean") parts.push(`clickable(${selector.clickable ? "true" : "false"})`);
  if (typeof selector.checked === "boolean") parts.push(`checked(${selector.checked ? "true" : "false"})`);
  if (typeof selector.selected === "boolean") parts.push(`selected(${selector.selected ? "true" : "false"})`);
  if (typeof selector.scrollable === "boolean") parts.push(`scrollable(${selector.scrollable ? "true" : "false"})`);
  if (Number.isInteger(selector.index) && selector.index >= 0) parts.push(`index(${selector.index})`);
  if (Number.isInteger(selector.instance) && selector.instance >= 0) parts.push(`instance(${selector.instance})`);

  return `android=${parts.join(".")}`;
}

function expandSelector(selector = {}) {
  const selectors = [];

  if (Array.isArray(selector.resourceIdIn)) {
    for (const resourceId of selector.resourceIdIn) selectors.push({ ...selector, resourceId, resourceIdIn: undefined });
  }

  if (Array.isArray(selector.textIn)) {
    for (const text of selector.textIn) selectors.push({ ...selector, text, textIn: undefined });
  }

  if (Array.isArray(selector.textContainsAny)) {
    for (const textContains of selector.textContainsAny) selectors.push({ ...selector, textContains, textContainsAny: undefined });
  }

  if (Array.isArray(selector.descIn)) {
    for (const desc of selector.descIn) selectors.push({ ...selector, desc, descIn: undefined });
  }

  if (Array.isArray(selector.descContainsAny)) {
    for (const descContains of selector.descContainsAny) selectors.push({ ...selector, descContains, descContainsAny: undefined });
  }

  if (selectors.length) return selectors;
  return [selector];
}

async function getUi2Driver(deviceId, options = {}) {
  if (!isUi2Enabled(options)) return null;
  // ถ้า force=true ใช้เฉพาะขั้นตอนสำคัญ เช่น แคปชั่น ให้ข้ามช่วง disabled ชั่วคราว
  // ไม่งั้นถ้าเคย fail ครั้งเดียว แคปชั่นจะไม่เปิด driver และจะไม่แตะ textbox
  if (options?.force !== true && Date.now() < (disabledUntilByDevice.get(deviceId) || 0)) return null;

  if (sessions.has(deviceId)) {
    const cached = sessions.get(deviceId);
    try {
      // getSession() บางครั้งยังผ่านแม้ instrumentation ดับแล้ว
      // ใช้ getWindowSize() เพื่อเช็กว่า UiAutomator2 ยังตอบจริง
      if (typeof cached.getWindowSize === "function") {
        await cached.getWindowSize();
      } else {
        await cached.getSession();
      }
      return cached;
    } catch (err) {
      sessions.delete(deviceId);
      try {
        if (typeof cached.deleteSession === "function") {
          await cached.deleteSession();
        }
      } catch (_) {}
    }
  }

  // กันการสร้าง UiAutomator2 session ซ้อนในเครื่องเดียวกัน
  // ถ้า flow หลายจุดเรียกพร้อมกัน ให้รอ promise เดิมแทนการเปิด session ใหม่
  if (creatingByDevice.has(deviceId)) {
    return creatingByDevice.get(deviceId);
  }

  const task = (async () => {
    try {
      const appiumInfo = await ensureAppiumForDevice(deviceId);
      const remote = getRemote();
      const driver = await remote({
        hostname: appiumInfo.host || DEFAULT_HOST,
        port: Number(appiumInfo.appiumPort),
        path: appiumInfo.path || DEFAULT_PATH,
        logLevel: process.env.UI2A_LOG_LEVEL || "error",
        connectionRetryTimeout: CONNECT_TIMEOUT_MS,
        connectionRetryCount: 0,
        capabilities: {
          platformName: "Android",
          "appium:automationName": "UiAutomator2",
          "appium:udid": deviceId,
          "appium:deviceName": deviceId,
          "appium:noReset": true,
          "appium:fullReset": false,
          "appium:dontStopAppOnReset": true,
          "appium:newCommandTimeout": 900,
          "appium:systemPort": Number(appiumInfo.systemPort),
          "appium:mjpegServerPort": Number(appiumInfo.mjpegPort),
          "appium:ignoreHiddenApiPolicyError": true,
          "appium:adbExecTimeout": 180000,
          "appium:uiautomator2ServerInstallTimeout": 180000,
          "appium:uiautomator2ServerLaunchTimeout": 180000,
          "appium:uiautomator2ServerReadTimeout": 180000,
        },
      });

      sessions.set(deviceId, driver);
      return driver;
    } catch (err) {
      markUi2Failed(deviceId, err);
      return null;
    } finally {
      creatingByDevice.delete(deviceId);
    }
  })();

  creatingByDevice.set(deviceId, task);
  return task;
}

async function closeUi2Driver(deviceId) {
  const driver = sessions.get(deviceId);
  sessions.delete(deviceId);
  if (!driver) return false;
  try {
    await driver.deleteSession();
    return true;
  } catch (err) {
    return false;
  }
}

async function findUi2Element(deviceId, selector = {}, options = {}) {
  const driver = await getUi2Driver(deviceId, options);
  if (!driver) return null;

  for (const expanded of expandSelector(selector)) {
    try {
      const element = await driver.$(buildUiSelector(expanded));
      const exists = await element.isExisting();
      if (!exists) continue;
      if (options.mustBeDisplayed !== false) {
        const displayed = await element.isDisplayed().catch(() => true);
        if (!displayed) continue;
      }
      return element;
    } catch (err) {
      // ลอง selector ถัดไป
    }
  }

  return null;
}

async function findUi2Elements(deviceId, selector = {}, options = {}) {
  const driver = await getUi2Driver(deviceId, options);
  if (!driver) return [];

  const results = [];

  for (const expanded of expandSelector(selector)) {
    try {
      const elements = await driver.$$(buildUiSelector(expanded));

      for (const element of elements) {
        try {
          if (options.mustBeDisplayed !== false) {
            const displayed = await element.isDisplayed().catch(() => true);
            if (!displayed) continue;
          }
          results.push(element);
        } catch (err) {
          // Skip stale elements from a moving screen.
        }
      }
    } catch (err) {
      // Try the next expanded selector.
    }
  }

  return results;
}

async function ui2Exists(deviceId, selector = {}, options = {}) {
  return !!(await findUi2Element(deviceId, selector, options));
}

async function ui2ExistsAny(deviceId, selectors = [], options = {}) {
  for (const selector of selectors) {
    if (await ui2Exists(deviceId, selector, options)) return true;
  }
  return false;
}

async function tapElement(deviceId, element) {
  if (!element) return false;

  try {
    await element.click();
    return true;
  } catch (err) {
    try {
      const rect = await element.getRect();
      if (!rect) return false;
      const x = Math.round(rect.x + rect.width / 2);
      const y = Math.round(rect.y + rect.height / 2);
      await tap(deviceId, x, y);
      return true;
    } catch (fallbackErr) {
      return false;
    }
  }
}

async function ui2Tap(deviceId, selector = {}, options = {}) {
  const element = await findUi2Element(deviceId, selector, options);
  return tapElement(deviceId, element);
}

async function ui2TapAny(deviceId, selectors = [], options = {}) {
  for (const selector of selectors) {
    const ok = await ui2Tap(deviceId, selector, options);
    if (ok) return true;
  }
  return false;
}

async function ui2WaitForAny(deviceId, selectors = [], options = {}) {
  const timeoutMs = options.timeoutMs ?? 5000;
  const intervalMs = options.intervalMs ?? 400;
  const started = Date.now();

  while (Date.now() - started < timeoutMs) {
    if (global.deviceState?.[deviceId]?.stop) return false;
    if (await ui2ExistsAny(deviceId, selectors, options)) return true;
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }

  return false;
}

async function ui2PageSource(deviceId, options = {}) {
  const driver = await getUi2Driver(deviceId, options);
  if (!driver || typeof driver.getPageSource !== "function") return "";
  return driver.getPageSource();
}

module.exports = {
  isUi2Enabled,
  getLastUi2Error,
  getUi2Driver,
  closeUi2Driver,
  buildUiSelector,
  findUi2Element,
  findUi2Elements,
  tapElement,
  ui2Exists,
  ui2ExistsAny,
  ui2Tap,
  ui2TapAny,
  ui2PageSource,
  ui2WaitForAny,
};
