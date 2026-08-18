const { adb } = require("./adb");
const { tap, getScreenSize } = require("./device");
const { ui2Tap, ui2TapAny, ui2WaitForAny, ui2PageSource } = require("./ui2Automate");

function normalizeXml(xml) {
  return String(xml || "")
    .replace(/\r/g, "")
    .replace(/&#10;/g, "\n")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .trim();
}

async function dumpXml(deviceId) {
  const isXml = (value) => /<(?:hierarchy|node)\b/i.test(String(value || ""));

  const out = await adb(deviceId, ["exec-out", "uiautomator", "dump", "/dev/tty"], { timeoutMs: 1800 }).catch(() => "");
  const xml = normalizeXml(out);
  if (isXml(xml)) return xml;

  await adb(deviceId, ["shell", "uiautomator", "dump", "/data/local/tmp/window.xml"], { timeoutMs: 1200 }).catch(() => "");
  const fileXml = normalizeXml(await adb(deviceId, ["shell", "cat", "/data/local/tmp/window.xml"], { timeoutMs: 800 }).catch(() => ""));
  if (isXml(fileXml)) return fileXml;

  const ui2Xml = normalizeXml(await ui2PageSource(deviceId).catch(() => ""));
  if (isXml(ui2Xml)) return ui2Xml;

  return xml || fileXml || ui2Xml;
}

function canUseUi2Selector(selector = {}) {
  return !!(
    selector.resourceId ||
    selector.resourceIdMatches ||
    (Array.isArray(selector.resourceIdIn) && selector.resourceIdIn.length) ||
    selector.text ||
    selector.textContains ||
    selector.textMatches ||
    (Array.isArray(selector.textIn) && selector.textIn.length) ||
    (Array.isArray(selector.textContainsAny) && selector.textContainsAny.length) ||
    selector.desc ||
    selector.descContains ||
    selector.descMatches ||
    (Array.isArray(selector.descIn) && selector.descIn.length) ||
    (Array.isArray(selector.descContainsAny) && selector.descContainsAny.length) ||
    selector.className
  );
}

function stripUi2UnsafeSelector(selector = {}) {
  const allowed = [
    "resourceId", "resourceIdMatches", "resourceIdIn",
    "text", "textContains", "textMatches", "textIn", "textContainsAny",
    "desc", "descContains", "descMatches", "descIn", "descContainsAny",
    "className", "enabled", "clickable", "checked", "selected", "scrollable"
  ];
  const out = {};
  for (const key of allowed) {
    if (selector[key] !== undefined) out[key] = selector[key];
  }
  return out;
}


function parseBounds(boundsText) {
  const m = String(boundsText || "").match(/\[(\d+),(\d+)\]\[(\d+),(\d+)\]/);
  if (!m) return null;

  const x1 = Number(m[1]);
  const y1 = Number(m[2]);
  const x2 = Number(m[3]);
  const y2 = Number(m[4]);

  return {
    x1,
    y1,
    x2,
    y2,
    cx: Math.round((x1 + x2) / 2),
    cy: Math.round((y1 + y2) / 2),
    width: x2 - x1,
    height: y2 - y1,
  };
}

function extractNodes(xml) {
  const nodes = [];
  const src = normalizeXml(xml);
  const nodeRegex = /<([A-Za-z0-9_.]+)\b([^>]*?)>/g;
  let match;

  while ((match = nodeRegex.exec(src))) {
    const tagName = match[1] || "";
    const rawAttrs = match[2] || "";
    if (!rawAttrs || tagName.startsWith("?") || tagName.startsWith("/")) continue;

    const getAttr = (name) => {
      const re = new RegExp(`${name}="([^"]*)"`);
      const m = rawAttrs.match(re);
      return m ? m[1] : "";
    };

    const boundsText = getAttr("bounds");
    const bounds = parseBounds(boundsText);

    nodes.push({
      text: getAttr("text"),
      resourceId: getAttr("resource-id"),
      desc: getAttr("content-desc"),
      className: getAttr("class") || (tagName === "node" ? "" : tagName),
      packageName: getAttr("package"),
      clickable: getAttr("clickable") === "true",
      enabled: getAttr("enabled") === "true",
      focused: getAttr("focused") === "true",
      selected: getAttr("selected") === "true",
      checkable: getAttr("checkable") === "true",
      checked: getAttr("checked") === "true",
      scrollable: getAttr("scrollable") === "true",
      longClickable: getAttr("long-clickable") === "true",
      password: getAttr("password") === "true",
      visibleToUser: getAttr("visible-to-user") === "true" || getAttr("displayed") === "true",
      boundsText,
      bounds,
      raw: rawAttrs,
    });
  }

  return nodes;
}


function inferScreenFromNodes(nodes = [], fallback = { width: 1080, height: 1920 }) {
  let maxX = 0;
  let maxY = 0;

  for (const node of nodes || []) {
    if (!node?.bounds) continue;
    if (node.bounds.x2 > maxX) maxX = node.bounds.x2;
    if (node.bounds.y2 > maxY) maxY = node.bounds.y2;
  }

  return {
    width: maxX > 0 ? maxX : fallback.width,
    height: maxY > 0 ? maxY : fallback.height,
  };
}

function inferScreenFromXml(xml, fallback = { width: 1080, height: 1920 }) {
  return inferScreenFromNodes(extractNodes(xml), fallback);
}

function normalizeText(value) {
  return String(value || "")
    .normalize("NFKC")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/[\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function textMatches(value, expected) {
  return normalizeText(value) === normalizeText(expected);
}

function textContains(value, expected) {
  return normalizeText(value).includes(normalizeText(expected));
}

function textInAny(value, arr = []) {
  return arr.some((v) => textMatches(value, v));
}

function textContainsAny(value, arr = []) {
  return arr.some((v) => textContains(value, v));
}

function textRegex(value, pattern) {
  if (!pattern) return true;
  const re = pattern instanceof RegExp ? pattern : new RegExp(pattern, "i");
  return re.test(String(value || ""));
}

function getNodeRatios(node, screen = { width: 1080, height: 1920 }) {
  if (!node?.bounds) {
    return { rx: null, ry: null, rw: null, rh: null };
  }

  return {
    rx: screen.width ? node.bounds.cx / screen.width : null,
    ry: screen.height ? node.bounds.cy / screen.height : null,
    rw: screen.width ? node.bounds.width / screen.width : null,
    rh: screen.height ? node.bounds.height / screen.height : null,
  };
}

function matchNode(node, selector = {}, screen = { width: 1080, height: 1920 }) {
  if (!node) return false;

  if (selector.text && !textMatches(node.text, selector.text)) return false;
  if (selector.textContains && !textContains(node.text, selector.textContains)) return false;
  if (selector.textRegex && !textRegex(node.text, selector.textRegex)) return false;
  if (selector.textIn && Array.isArray(selector.textIn) && !textInAny(node.text, selector.textIn)) return false;
  if (selector.textContainsAny && Array.isArray(selector.textContainsAny) && !textContainsAny(node.text, selector.textContainsAny)) return false;

  if (selector.resourceId && !textMatches(node.resourceId, selector.resourceId)) return false;
  if (selector.resourceIdContains && !textContains(node.resourceId, selector.resourceIdContains)) return false;
  if (selector.resourceIdIn && Array.isArray(selector.resourceIdIn) && !textInAny(node.resourceId, selector.resourceIdIn)) return false;

  if (selector.desc && !textMatches(node.desc, selector.desc)) return false;
  if (selector.descContains && !textContains(node.desc, selector.descContains)) return false;
  if (selector.descRegex && !textRegex(node.desc, selector.descRegex)) return false;
  if (selector.descIn && Array.isArray(selector.descIn) && !textInAny(node.desc, selector.descIn)) return false;
  if (selector.descContainsAny && Array.isArray(selector.descContainsAny) && !textContainsAny(node.desc, selector.descContainsAny)) return false;

  if (selector.className && !textMatches(node.className, selector.className)) return false;
  if (selector.classNameIn && Array.isArray(selector.classNameIn) && !textInAny(node.className, selector.classNameIn)) return false;

  if (selector.packageName && !textMatches(node.packageName, selector.packageName)) return false;
  if (selector.packageNameContains && !textContains(node.packageName, selector.packageNameContains)) return false;

  if (typeof selector.clickable === "boolean" && node.clickable !== selector.clickable) return false;
  if (typeof selector.enabled === "boolean" && node.enabled !== selector.enabled) return false;
  if (typeof selector.visibleToUser === "boolean" && node.visibleToUser !== selector.visibleToUser) return false;
  if (typeof selector.focused === "boolean" && node.focused !== selector.focused) return false;
  if (typeof selector.selected === "boolean" && node.selected !== selector.selected) return false;
  if (typeof selector.scrollable === "boolean" && node.scrollable !== selector.scrollable) return false;
  if (typeof selector.longClickable === "boolean" && node.longClickable !== selector.longClickable) return false;

  if (selector.hasText && !String(node.text || "").trim()) return false;
  if (selector.hasDesc && !String(node.desc || "").trim()) return false;
  if (selector.hasResourceId && !String(node.resourceId || "").trim()) return false;
  if (selector.hasBounds && !node.bounds) return false;

  const { rx, ry, rw, rh } = getNodeRatios(node, screen);

  if (selector.rightSideOnly && (rx == null || rx < 0.7)) return false;
  if (selector.leftSideOnly && (rx == null || rx > 0.3)) return false;
  if (selector.topHalfOnly && (ry == null || ry > 0.5)) return false;
  if (selector.bottomHalfOnly && (ry == null || ry < 0.5)) return false;

  if (selector.minX != null && (!node.bounds || node.bounds.cx < selector.minX)) return false;
  if (selector.maxX != null && (!node.bounds || node.bounds.cx > selector.maxX)) return false;
  if (selector.minY != null && (!node.bounds || node.bounds.cy < selector.minY)) return false;
  if (selector.maxY != null && (!node.bounds || node.bounds.cy > selector.maxY)) return false;

  if (selector.minRx != null && (rx == null || rx < selector.minRx)) return false;
  if (selector.maxRx != null && (rx == null || rx > selector.maxRx)) return false;
  if (selector.minRy != null && (ry == null || ry < selector.minRy)) return false;
  if (selector.maxRy != null && (ry == null || ry > selector.maxRy)) return false;

  if (selector.minWidth != null && (!node.bounds || node.bounds.width < selector.minWidth)) return false;
  if (selector.maxWidth != null && (!node.bounds || node.bounds.width > selector.maxWidth)) return false;
  if (selector.minHeight != null && (!node.bounds || node.bounds.height < selector.minHeight)) return false;
  if (selector.maxHeight != null && (!node.bounds || node.bounds.height > selector.maxHeight)) return false;

  if (selector.minRw != null && (rw == null || rw < selector.minRw)) return false;
  if (selector.maxRw != null && (rw == null || rw > selector.maxRw)) return false;
  if (selector.minRh != null && (rh == null || rh < selector.minRh)) return false;
  if (selector.maxRh != null && (rh == null || rh > selector.maxRh)) return false;

  return true;
}

function buildDefaultScore(node, screen = { width: 1080, height: 1920 }, selector = {}) {
  let score = 0;
  const { rx, ry, rw, rh } = getNodeRatios(node, screen);

  if (node.clickable) score += 20;
  if (node.enabled) score += 10;
  if (node.visibleToUser) score += 8;
  if (node.bounds) score += 5;

  if (selector.preferText && node.text) score += 10;
  if (selector.preferDesc && node.desc) score += 10;
  if (selector.preferResourceId && node.resourceId) score += 4;

  if (selector.rightSideOnly && rx != null) score += rx * 10;
  if (selector.leftSideOnly && rx != null) score += (1 - rx) * 10;
  if (selector.topHalfOnly && ry != null) score += (1 - ry) * 10;
  if (selector.bottomHalfOnly && ry != null) score += ry * 10;

  if (rw != null && rh != null) {
    const area = rw * rh;
    if (area > 0.0005 && area < 0.08) score += 8;
    if (area >= 0.08) score -= 10;
  }

  if (node.className === "android.widget.ImageView") score += 2;
  if (node.className === "android.widget.Button") score += 3;
  if (node.className === "android.widget.TextView") score += 1;

  return score;
}

function findAllNodes(xml, selector = {}, options = {}) {
  const nodes = extractNodes(xml);
  const screen = options.screen || inferScreenFromNodes(nodes);
  return nodes.filter((node) => matchNode(node, selector, screen));
}

function findFirstNode(xml, selector = {}, options = {}) {
  const nodes = findAllNodes(xml, selector, options);
  return nodes.length ? nodes[0] : null;
}

function findBestNode(xml, selector = {}, scorer, options = {}) {
  const nodes = findAllNodes(xml, selector, options);
  if (!nodes.length) return null;

  const screen = options.screen || inferScreenFromXml(xml);
  const scoreFn =
    typeof scorer === "function"
      ? (node) => scorer(node, screen)
      : (node) => buildDefaultScore(node, screen, selector);

  let best = nodes[0];
  let bestScore = scoreFn(nodes[0]);

  for (let i = 1; i < nodes.length; i++) {
    const score = scoreFn(nodes[i]);
    if (score > bestScore) {
      best = nodes[i];
      bestScore = score;
    }
  }

  return best;
}

async function tapNode(deviceId, node) {
  if (!node) return false;
  if (node._ui2Selector) {
    return ui2Tap(deviceId, node._ui2Selector);
  }
  if (!node.bounds) return false;
  await tap(deviceId, node.bounds.cx, node.bounds.cy);
  return true;
}

async function tapFirst(deviceId, xml, selector = {}, options = {}) {
  const screen = options.screen || await getScreenSize(deviceId);
  const node = findFirstNode(xml, selector, { screen });
  if (!node) return false;
  return tapNode(deviceId, node);
}

async function tapBest(deviceId, xml, selector = {}, scorer, options = {}) {
  const screen = options.screen || await getScreenSize(deviceId);
  const node = findBestNode(xml, selector, scorer, { screen });
  if (!node) return false;
  return tapNode(deviceId, node);
}

async function waitForSelector(deviceId, selector = {}, options = {}) {
  const timeoutMs = options.timeoutMs ?? 5000;
  const intervalMs = options.intervalMs ?? 400;
  const useBest = options.useBest ?? false;
  const scorer = options.scorer;

  if (canUseUi2Selector(selector)) {
    const ui2Selector = stripUi2UnsafeSelector(selector);
    const foundByUi2 = await ui2WaitForAny(deviceId, [ui2Selector], { timeoutMs, intervalMs });
    if (foundByUi2) {
      return { _ui2Selector: ui2Selector, text: selector.text || selector.textContains || "", bounds: null };
    }
  }

  const start = Date.now();

  while (Date.now() - start < timeoutMs) {
    const xml = await dumpXml(deviceId);
    const screen = await getScreenSize(deviceId);

    const node = useBest
      ? findBestNode(xml, selector, scorer, { screen })
      : findFirstNode(xml, selector, { screen });

    if (node) return node;

    await new Promise((r) => setTimeout(r, intervalMs));
  }

  return null;
}

async function tapByText(deviceId, text, options = {}) {
  const ui2Selector = stripUi2UnsafeSelector({ text, clickable: options.clickable, enabled: options.enabled, ...options.selector });
  if (canUseUi2Selector(ui2Selector) && await ui2Tap(deviceId, ui2Selector)) return true;

  const xml = await dumpXml(deviceId);
  const screen = await getScreenSize(deviceId);

  const selector = {
    text,
    clickable: options.clickable,
    enabled: options.enabled,
    visibleToUser: options.visibleToUser,
    hasBounds: true,
    ...options.selector,
  };

  const node = findBestNode(xml, selector, options.scorer, { screen });
  if (!node) return false;
  return tapNode(deviceId, node);
}

async function tapByTextContains(deviceId, value, options = {}) {
  const ui2Selector = stripUi2UnsafeSelector({ textContains: value, clickable: options.clickable, enabled: options.enabled, ...options.selector });
  if (canUseUi2Selector(ui2Selector) && await ui2Tap(deviceId, ui2Selector)) return true;

  const xml = await dumpXml(deviceId);
  const screen = await getScreenSize(deviceId);

  const selector = {
    textContains: value,
    clickable: options.clickable,
    enabled: options.enabled,
    visibleToUser: options.visibleToUser,
    hasBounds: true,
    ...options.selector,
  };

  const node = findBestNode(xml, selector, options.scorer, { screen });
  if (!node) return false;
  return tapNode(deviceId, node);
}

async function tapById(deviceId, resourceId, options = {}) {
  const ui2Selector = stripUi2UnsafeSelector({ resourceId, clickable: options.clickable, enabled: options.enabled, ...options.selector });
  if (canUseUi2Selector(ui2Selector) && await ui2Tap(deviceId, ui2Selector)) return true;

  const xml = await dumpXml(deviceId);
  const screen = await getScreenSize(deviceId);

  const selector = {
    resourceId,
    clickable: options.clickable,
    enabled: options.enabled,
    visibleToUser: options.visibleToUser,
    hasBounds: true,
    ...options.selector,
  };

  const node = findBestNode(xml, selector, options.scorer, { screen });
  if (!node) return false;
  return tapNode(deviceId, node);
}

async function tapByDesc(deviceId, desc, options = {}) {
  const ui2Selector = stripUi2UnsafeSelector({ desc, clickable: options.clickable, enabled: options.enabled, ...options.selector });
  if (canUseUi2Selector(ui2Selector) && await ui2Tap(deviceId, ui2Selector)) return true;

  const xml = await dumpXml(deviceId);
  const screen = await getScreenSize(deviceId);

  const selector = {
    desc,
    clickable: options.clickable,
    enabled: options.enabled,
    visibleToUser: options.visibleToUser,
    hasBounds: true,
    ...options.selector,
  };

  const node = findBestNode(xml, selector, options.scorer, { screen });
  if (!node) return false;
  return tapNode(deviceId, node);
}

async function tapByDescContains(deviceId, value, options = {}) {
  const ui2Selector = stripUi2UnsafeSelector({ descContains: value, clickable: options.clickable, enabled: options.enabled, ...options.selector });
  if (canUseUi2Selector(ui2Selector) && await ui2Tap(deviceId, ui2Selector)) return true;

  const xml = await dumpXml(deviceId);
  const screen = await getScreenSize(deviceId);

  const selector = {
    descContains: value,
    clickable: options.clickable,
    enabled: options.enabled,
    visibleToUser: options.visibleToUser,
    hasBounds: true,
    ...options.selector,
  };

  const node = findBestNode(xml, selector, options.scorer, { screen });
  if (!node) return false;
  return tapNode(deviceId, node);
}

// ---- ใหม่: เน้น text/desc แล้ว tap bounds center โดยไม่บังคับ clickable ----
async function tapTextBounds(deviceId, text, options = {}) {
  const ui2Selector = stripUi2UnsafeSelector({ text, ...options.selector });
  if (canUseUi2Selector(ui2Selector) && await ui2Tap(deviceId, ui2Selector, { mustBeDisplayed: false })) return true;

  const xml = await dumpXml(deviceId);
  const screen = await getScreenSize(deviceId);

  const node = findBestNode(
    xml,
    {
      text,
      hasBounds: true,
      preferText: true,
      ...options.selector,
    },
    options.scorer,
    { screen }
  );

  if (!node || !node.bounds) return false;
  await tap(deviceId, node.bounds.cx, node.bounds.cy);
  return true;
}

async function tapTextContainsBounds(deviceId, value, options = {}) {
  const ui2Selector = stripUi2UnsafeSelector({ textContains: value, ...options.selector });
  if (canUseUi2Selector(ui2Selector) && await ui2Tap(deviceId, ui2Selector, { mustBeDisplayed: false })) return true;

  const xml = await dumpXml(deviceId);
  const screen = await getScreenSize(deviceId);

  const node = findBestNode(
    xml,
    {
      textContains: value,
      hasBounds: true,
      preferText: true,
      ...options.selector,
    },
    options.scorer,
    { screen }
  );

  if (!node || !node.bounds) return false;
  await tap(deviceId, node.bounds.cx, node.bounds.cy);
  return true;
}

async function tapDescBounds(deviceId, desc, options = {}) {
  const ui2Selector = stripUi2UnsafeSelector({ desc, ...options.selector });
  if (canUseUi2Selector(ui2Selector) && await ui2Tap(deviceId, ui2Selector, { mustBeDisplayed: false })) return true;

  const xml = await dumpXml(deviceId);
  const screen = await getScreenSize(deviceId);

  const node = findBestNode(
    xml,
    {
      desc,
      hasBounds: true,
      preferDesc: true,
      ...options.selector,
    },
    options.scorer,
    { screen }
  );

  if (!node || !node.bounds) return false;
  await tap(deviceId, node.bounds.cx, node.bounds.cy);
  return true;
}

async function tapDescContainsBounds(deviceId, value, options = {}) {
  const ui2Selector = stripUi2UnsafeSelector({ descContains: value, ...options.selector });
  if (canUseUi2Selector(ui2Selector) && await ui2Tap(deviceId, ui2Selector, { mustBeDisplayed: false })) return true;

  const xml = await dumpXml(deviceId);
  const screen = await getScreenSize(deviceId);

  const node = findBestNode(
    xml,
    {
      descContains: value,
      hasBounds: true,
      preferDesc: true,
      ...options.selector,
    },
    options.scorer,
    { screen }
  );

  if (!node || !node.bounds) return false;
  await tap(deviceId, node.bounds.cx, node.bounds.cy);
  return true;
}

async function waitForText(deviceId, text, timeoutMs = 5000) {
  return waitForSelector(deviceId, { text }, { timeoutMs });
}

async function waitAndTapAnyText(deviceId, texts = [], timeoutMs = 5000, extraSelector = {}) {
  const node = await waitForSelector(
    deviceId,
    {
      textIn: texts,
      hasBounds: true,
      ...extraSelector,
    },
    {
      timeoutMs,
      useBest: true,
    }
  );

  if (!node) return false;
  return tapNode(deviceId, node);
}

async function tapButtonByText(deviceId, text, options = {}) {
  const ui2Selector = stripUi2UnsafeSelector({ text, clickable: true, enabled: true, ...options.selector });
  if (canUseUi2Selector(ui2Selector) && await ui2Tap(deviceId, ui2Selector)) return true;

  const xml = await dumpXml(deviceId);
  const screen = await getScreenSize(deviceId);

  const node = findBestNode(
    xml,
    {
      text,
      clickable: true,
      enabled: true,
      visibleToUser: true,
      hasBounds: true,
      minRw: options.minRw ?? 0.05,
      maxRw: options.maxRw ?? 0.8,
      minRh: options.minRh ?? 0.02,
      maxRh: options.maxRh ?? 0.18,
      ...options.selector,
    },
    options.scorer,
    { screen }
  );

  if (!node) return false;
  return tapNode(deviceId, node);
}

function makeSideActionSelector(extra = {}) {
  return {
    clickable: true,
    enabled: true,
    visibleToUser: true,
    hasBounds: true,
    rightSideOnly: true,
    minRx: 0.75,
    maxRx: 0.98,
    minRy: 0.18,
    maxRy: 0.92,
    minRw: 0.03,
    maxRw: 0.22,
    minRh: 0.02,
    maxRh: 0.16,
    ...extra,
  };
}

async function tapSmart(deviceId, target) {
  const ui2Selectors = [];

  for (const t of target.text || []) ui2Selectors.push({ text: t, enabled: true });
  for (const t of target.textContains || []) ui2Selectors.push({ textContains: t, enabled: true });
  for (const t of target.desc || []) ui2Selectors.push({ desc: t, enabled: true });
  for (const t of target.descContains || []) ui2Selectors.push({ descContains: t, enabled: true });
  for (const id of target.ids || []) ui2Selectors.push({ resourceId: id, enabled: true });

  if (ui2Selectors.length && await ui2TapAny(deviceId, ui2Selectors, { mustBeDisplayed: false })) {
    return true;
  }

  const xml = await dumpXml(deviceId);
  const screen = await getScreenSize(deviceId);

  const area = target.area || {};

  const baseSelector = {
    hasBounds: true,
    ...area,
  };

  const tryFind = (selector, prefer = {}) =>
    findBestNode(
      xml,
      {
        ...baseSelector,
        ...selector,
        ...prefer,
      },
      null,
      { screen }
    );

  const tryTap = async (node) => {
    if (!node?.bounds) return false;
    await tap(deviceId, node.bounds.cx, node.bounds.cy);
    return true;
  };

  // -------------------------
  // 1) TEXT EXACT
  // -------------------------
  for (const t of target.text || []) {
    const node = tryFind({ text: t }, { preferText: true });
    if (await tryTap(node)) return true;
  }

  // -------------------------
  // 2) TEXT CONTAINS
  // -------------------------
  for (const t of target.textContains || []) {
    const node = tryFind({ textContains: t }, { preferText: true });
    if (await tryTap(node)) return true;
  }

  // -------------------------
  // 3) DESC EXACT
  // -------------------------
  for (const t of target.desc || []) {
    const node = tryFind({ desc: t }, { preferDesc: true });
    if (await tryTap(node)) return true;
  }

  // -------------------------
  // 4) DESC CONTAINS
  // -------------------------
  for (const t of target.descContains || []) {
    const node = tryFind({ descContains: t }, { preferDesc: true });
    if (await tryTap(node)) return true;
  }

  // -------------------------
  // 5) ID
  // -------------------------
  for (const id of target.ids || []) {
    const node = tryFind({ resourceId: id, clickable: true });
    if (await tryTap(node)) return true;
  }

  // -------------------------
  // 6) RATIO FALLBACK
  // -------------------------
  for (const r of target.ratioFallbacks || []) {
    await tap(deviceId, r.x * screen.width, r.y * screen.height);
    return true;
  }

  return false;
}

function debugCandidates(xml, selector = {}, options = {}) {
  const screen = options.screen || inferScreenFromXml(xml);
  const nodes = findAllNodes(xml, selector, { screen });

  return nodes.map((n) => {
    const ratios = getNodeRatios(n, screen);
    return {
      text: n.text,
      desc: n.desc,
      resourceId: n.resourceId,
      className: n.className,
      clickable: n.clickable,
      enabled: n.enabled,
      visibleToUser: n.visibleToUser,
      bounds: n.bounds,
      ratios,
    };
  });
}

module.exports = {
  dumpXml,
  normalizeXml,
  parseBounds,
  extractNodes,
  inferScreenFromNodes,
  inferScreenFromXml,
  getNodeRatios,
  matchNode,
  findAllNodes,
  findFirstNode,
  findBestNode,
  tapNode,
  tapFirst,
  tapBest,
  waitForSelector,
  tapByText,
  tapByTextContains,
  tapById,
  tapByDesc,
  tapByDescContains,
  tapTextBounds,
  tapTextContainsBounds,
  tapDescBounds,
  tapDescContainsBounds,
  waitForText,
  waitAndTapAnyText,
  tapButtonByText,
  makeSideActionSelector,
  debugCandidates,
  tapSmart,
  canUseUi2Selector,
  stripUi2UnsafeSelector,
};
