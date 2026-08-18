const { adb, sleepWithStop } = require("../core/adb");
const { tap, tapRatio, swipeRatio, back, home } = require("../core/device");
const { dumpXml, extractNodes } = require("../core/ui");
const { log } = require("../core/logger");
const ui2 = require("../core/ui2Automate");
const { dismissTikTokPermissionPopup } = require("./tiktokPopupFlow");

const DEFAULT_STEP_DELAY_MS = 300;

function ensureDeviceState(deviceId) {
  global.deviceState ??= {};
  global.deviceState[deviceId] ??= {};
  return global.deviceState[deviceId];
}

function isStopRequested(deviceId) {
  const state = global.deviceState?.[deviceId] || {};
  return state.stop === true || state.stopRequested === true;
}

function toMs(value, fallback = DEFAULT_STEP_DELAY_MS) {
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? num : fallback;
}

async function waitForStep(deviceId, ms) {
  if (isStopRequested(deviceId)) return false;
  const stopped = await sleepWithStop(deviceId, toMs(ms));
  return !stopped;
}

function actionStores(cfg = {}) {
  return [
    cfg.flowActions,
    cfg.stepActions,
    cfg.actions,
    cfg.ui2Actions,
  ].filter((store) => store && typeof store === "object");
}

function getAction(cfg = {}, keys = []) {
  const lookupKeys = Array.isArray(keys) ? keys : [keys];
  for (const store of actionStores(cfg)) {
    for (const key of lookupKeys) {
      if (Object.prototype.hasOwnProperty.call(store, key)) {
        return store[key];
      }
    }
  }
  return null;
}

function hasAction(cfg = {}, keys = []) {
  return getAction(cfg, keys) != null;
}

function showDevLogs() {
  return String(process.env.SHOW_DEV_LOGS || "0") === "1";
}

function normalizeText(value = "") {
  return String(value || "").normalize("NFKC").trim();
}

function resourceIdMatches(node = {}, selector = {}) {
  const actual = String(node.resourceId || "");
  const expected = String(selector.resourceId || "");

  if (!expected) return true;
  return actual === expected || actual.endsWith(`/${expected}`);
}

function nodeMatchesSelector(node = {}, selector = {}) {
  if (!node?.bounds) return false;
  if (!resourceIdMatches(node, selector)) return false;

  if (selector.className && node.className !== selector.className) return false;

  if (selector.text !== undefined && normalizeText(node.text) !== normalizeText(selector.text)) return false;
  if (selector.textContains !== undefined && !normalizeText(node.text).includes(normalizeText(selector.textContains))) return false;

  if (selector.desc !== undefined && normalizeText(node.desc) !== normalizeText(selector.desc)) return false;
  if (selector.descContains !== undefined && !normalizeText(node.desc).includes(normalizeText(selector.descContains))) return false;

  if (typeof selector.enabled === "boolean" && node.enabled !== selector.enabled) return false;
  if (typeof selector.clickable === "boolean" && node.clickable !== selector.clickable) return false;
  if (typeof selector.checked === "boolean" && node.checked !== selector.checked) return false;
  if (typeof selector.selected === "boolean" && node.selected !== selector.selected) return false;
  if (typeof selector.scrollable === "boolean" && node.scrollable !== selector.scrollable) return false;

  return true;
}

function findXmlNode(xml = "", selectors = []) {
  const list = Array.isArray(selectors) ? selectors : [selectors];
  const nodes = extractNodes(xml);

  for (const selector of list) {
    const found = nodes.find((node) => nodeMatchesSelector(node, selector || {}));
    if (found) return found;
  }

  return null;
}

async function xmlTapAny(deviceId, selectors = []) {
  const xml = await dumpXml(deviceId).catch(() => "");
  const node = findXmlNode(xml, selectors);
  if (!node?.bounds) return false;

  await tap(deviceId, node.bounds.cx, node.bounds.cy);
  return true;
}

async function xmlWaitAny(deviceId, selectors = [], options = {}) {
  const timeoutMs = toMs(options.timeoutMs, 3000);
  const intervalMs = toMs(options.intervalMs, 400);
  const startedAt = Date.now();

  do {
    const xml = await dumpXml(deviceId).catch(() => "");
    if (findXmlNode(xml, selectors)) return true;
    if (timeoutMs <= 0) break;
    if (!(await waitForStep(deviceId, intervalMs))) return false;
  } while (Date.now() - startedAt < timeoutMs);

  return false;
}

function shouldDismissTikTokPopup(flowName = "") {
  return /^(setup|loop|loop\.|flow2|post|postMedia|postCaption|postPublish)(\.|$)/i.test(String(flowName || ""));
}

async function executeAction(deviceId, cfg = {}, action = null) {
  if (!action) return true;

  if (Array.isArray(action)) {
    for (const item of action) {
      const ok = await executeAction(deviceId, cfg, item);
      if (!ok) return false;
    }
    return true;
  }

  if (typeof action === "function") {
    return action(cfg, deviceId);
  }

  const type = String(action.type || action.kind || "").trim();
  if (!type || action.disabled === true) return true;

  if (type === "firstSuccess" || type === "tryAny") {
    const actions = Array.isArray(action.actions) ? action.actions : [];
    for (const item of actions) {
      try {
        const ok = await executeAction(deviceId, cfg, item);
        if (ok) return true;
      } catch (err) {
        if (action.logFailures === true) {
          log(deviceId, `Action failed: ${err?.message || err}`);
        }
      }
    }
    return false;
  }

  if (type === "note") {
    if (action.message) log(deviceId, action.message);
    return true;
  }

  if (type === "wait" || type === "delay") {
    return waitForStep(deviceId, action.ms);
  }

  if (type === "adb") {
    if (!Array.isArray(action.args)) throw new Error("adb action requires args");
    await adb(deviceId, action.args);
    return true;
  }

  if (type === "tap") {
    await tap(deviceId, Number(action.x), Number(action.y));
    return true;
  }

  if (type === "tapRatio") {
    await tapRatio(deviceId, Number(action.x ?? action.rx), Number(action.y ?? action.ry));
    return true;
  }

  if (type === "swipeRatio") {
    await swipeRatio(
      deviceId,
      Number(action.x1 ?? action.rx1),
      Number(action.y1 ?? action.ry1),
      Number(action.x2 ?? action.rx2),
      Number(action.y2 ?? action.ry2),
      Number(action.ms || 500)
    );
    return true;
  }

  if (type === "back") {
    await back(deviceId);
    return true;
  }

  if (type === "home") {
    await home(deviceId);
    return true;
  }

  if (type === "dumpXml") {
    await dumpXml(deviceId);
    return true;
  }

  if (type === "xmlTapAny" || type === "tapXmlAny") {
    if (!Array.isArray(action.selectors)) throw new Error("xmlTapAny action requires selectors");
    return xmlTapAny(deviceId, action.selectors, action.options || {});
  }

  if (type === "xmlWaitAny" || type === "waitXmlAny") {
    if (!Array.isArray(action.selectors)) throw new Error("xmlWaitAny action requires selectors");
    return xmlWaitAny(deviceId, action.selectors, action.options || {});
  }

  if (type === "ui2Tap") {
    if (!action.selector) throw new Error("ui2Tap action requires selector");
    return ui2.ui2Tap(deviceId, action.selector, action.options || {});
  }

  if (type === "ui2TapAny") {
    if (!Array.isArray(action.selectors)) throw new Error("ui2TapAny action requires selectors");
    return ui2.ui2TapAny(deviceId, action.selectors, action.options || {});
  }

  if (type === "ui2Wait") {
    if (!Array.isArray(action.selectors)) throw new Error("ui2Wait action requires selectors");
    return !!(await ui2.ui2WaitForAny(deviceId, action.selectors, action.options || {}));
  }

  throw new Error(`Unknown flow action type: ${type}`);
}

async function runMappedAction({
  cfg = {},
  deviceId,
  flowName,
  stepKey,
  label,
  fallback = null,
  required = false,
}) {
  if (isStopRequested(deviceId)) return false;

  if (cfg.autoDismissTikTokPopups !== false && shouldDismissTikTokPopup(flowName)) {
    await dismissTikTokPermissionPopup(deviceId, cfg).catch(() => false);
  }

  const keys = [`${flowName}.${stepKey}`, stepKey].filter(Boolean);
  const action = getAction(cfg, keys);

  if (action) {
    log(deviceId, label || keys[0] || "flow step");
    return executeAction(deviceId, cfg, action);
  }

  if (fallback) {
    log(deviceId, label || keys[0] || "flow step");
    return executeAction(deviceId, cfg, fallback);
  }

  if (showDevLogs()) {
    log(deviceId, `No mapped action: ${keys[0] || stepKey}`);
  }

  return !required;
}

async function runStepSequence({ cfg = {}, deviceId, flowName, steps = [] }) {
  ensureDeviceState(deviceId);

  for (const step of steps) {
    const ok = await runMappedAction({
      cfg,
      deviceId,
      flowName,
      stepKey: step.key,
      label: step.label,
      fallback: step.fallback,
      required: step.required === true,
    });

    if (!ok || isStopRequested(deviceId)) return false;

    const delayMs = step.delayMs ?? cfg.stepDelayMs ?? DEFAULT_STEP_DELAY_MS;
    if (!(await waitForStep(deviceId, delayMs))) return false;
  }

  return true;
}

module.exports = {
  adb,
  dumpXml,
  ensureDeviceState,
  executeAction,
  getAction,
  hasAction,
  isStopRequested,
  log,
  runMappedAction,
  runStepSequence,
  waitForStep,
};
