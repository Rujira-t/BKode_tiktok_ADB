// XML-dump (`uiautomator dump`) + coordinate-tap fallback layer — port of
// BKode_tiktok_ADB's core/ui.js. Every flow action tries the Appium/UI2 path (ui2.mjs)
// first and falls back to this when Appium is slow/unavailable, matching the reference.

import { adb } from "./adb-exec.mjs";
import { tap } from "./device-gestures.mjs";
import { peekUi2Driver } from "./ui2.mjs";

// Matches both XML shapes: raw `uiautomator dump`'s generic `<node class="...">` tags, and
// Appium's own getPageSource(), which uses the class name AS the tag itself
// (`<android.widget.Button class="android.widget.Button" ...>`) — both carry the same `class`
// attribute either way, so one regex covers both once it isn't hardcoded to the tag "node".
const NODE_RE = /<([\w.]+)\b([^>]*?)\/?>/g;
const ATTR_RE = /(\w[\w-]*)="([^"]*)"/g;
const BOUNDS_RE = /\[(\d+),(\d+)\]\[(\d+),(\d+)\]/;

// Android only lets one process hold the UiAutomation connection at a time. Once a ui2
// (Appium) session is live for this device, a separate raw `uiautomator dump` invocation gets
// silently killed (confirmed live: an 8-byte "Killed" result instead of real XML) — so if the
// raw dump looks broken, fall back to asking the ALREADY-live ui2 session for its own page
// source instead of fighting it for the connection. Never creates a new ui2 session here
// (peekUi2Driver only returns one if a flow's own ui2Tap call already made one).
export async function dumpXml(deviceId) {
  // exec-out avoids the extra `adb pull` round-trip the reference also avoids.
  const { stdout } = await adb(deviceId, ["exec-out", "uiautomator", "dump", "/dev/tty"], { encoding: "utf8", timeoutMs: 15_000 });
  if (stdout.includes("<hierarchy")) return stdout;
  const driver = peekUi2Driver(deviceId);
  if (!driver) return stdout;
  try {
    // driver.getPageSource() is a plain HTTP call to Appium with no client-side timeout of
    // its own — if Appium/UiAutomator2's response ever stalls (confirmed live: F1 sat stuck
    // for ~9.5 minutes between two ordinary steps, with no other candidate in the whole
    // call chain that isn't already time-bounded), this call had nothing capping it. Every
    // mapped action dumps XML at least once (dismissTikTokPopupIfPresent runs before each
    // one), and a ui2 session is active for nearly all of F1/F2, so this fallback path runs
    // constantly — bounding it turns a rare unbounded stall into, at worst, an 8s delay
    // before falling back to the (already broken/empty) raw dump output.
    return await Promise.race([
      driver.getPageSource(),
      new Promise((_, reject) => setTimeout(() => reject(new Error("getPageSource timed out")), 8_000)),
    ]);
  } catch {
    return stdout;
  }
}

export function extractNodes(xml) {
  const nodes = [];
  let match;
  NODE_RE.lastIndex = 0;
  while ((match = NODE_RE.exec(xml))) {
    if (match[1] === "hierarchy") continue;
    const attrsText = match[2];
    const node = {};
    let attrMatch;
    ATTR_RE.lastIndex = 0;
    while ((attrMatch = ATTR_RE.exec(attrsText))) {
      const [, key, value] = attrMatch;
      node[key] = value;
    }
    const boundsMatch = BOUNDS_RE.exec(node.bounds || "");
    node.boundsRect = boundsMatch
      ? { left: Number(boundsMatch[1]), top: Number(boundsMatch[2]), right: Number(boundsMatch[3]), bottom: Number(boundsMatch[4]) }
      : null;
    node.resourceId = node["resource-id"] || "";
    node.className = node.class || "";
    node.packageName = node.package || "";
    node.clickable = node.clickable === "true";
    node.enabled = node.enabled === "true";
    nodes.push(node);
  }
  return nodes;
}

function matchNode(node, selector = {}) {
  if (selector.resourceId && !node.resourceId.includes(selector.resourceId)) return false;
  if (selector.text && node.text !== selector.text) return false;
  if (selector.textContains && !(node.text || "").includes(selector.textContains)) return false;
  if (selector.description && node["content-desc"] !== selector.description) return false;
  if (selector.descContains && !(node["content-desc"] || "").includes(selector.descContains)) return false;
  if (selector.className && node.className !== selector.className) return false;
  if (selector.clickable !== undefined && node.clickable !== Boolean(selector.clickable)) return false;
  if (selector.enabled !== undefined && node.enabled !== Boolean(selector.enabled)) return false;
  if (!node.boundsRect) return false;
  return true;
}

// selector.instance mirrors Android's UiSelector.instance(n): find every node matching the
// rest of the criteria, then pick the Nth (0-based) in document order — not "the Nth node
// overall", so `instance` must be resolved against the same filtered set every time.
export function findBestNode(nodes, selector = {}) {
  if (Number.isInteger(selector.instance) && selector.instance >= 0) {
    let count = 0;
    for (const node of nodes) {
      if (!matchNode(node, selector)) continue;
      if (count === selector.instance) return node;
      count += 1;
    }
    return null;
  }
  for (const node of nodes) {
    if (matchNode(node, selector)) return node;
  }
  return null;
}

export function centerOf(node) {
  const b = node.boundsRect;
  return { x: (b.left + b.right) / 2, y: (b.top + b.bottom) / 2 };
}

export async function findNode(deviceId, selector) {
  const xml = await dumpXml(deviceId);
  const nodes = extractNodes(xml);
  return findBestNode(nodes, selector);
}

export async function xmlTap(deviceId, selector) {
  const node = await findNode(deviceId, selector);
  if (!node) return false;
  const { x, y } = centerOf(node);
  await tap(deviceId, x, y);
  return true;
}

// Tries each selector in `selectors` in order against ONE xml dump (cheaper than re-dumping
// per candidate) — mirrors the reference's xmlTapAny action type.
export async function xmlTapAny(deviceId, selectors = []) {
  const xml = await dumpXml(deviceId);
  const nodes = extractNodes(xml);
  for (const selector of selectors) {
    const node = findBestNode(nodes, selector);
    if (node) {
      const { x, y } = centerOf(node);
      await tap(deviceId, x, y);
      return true;
    }
  }
  return false;
}

// Finds the nearest CLICKABLE ancestor of a matched node when the node itself isn't
// clickable (a common Android pattern: a label TextView sits inside a clickable but
// text/desc-less container, e.g. TikTok's own Following/Followers tab). extractNodes emits
// nodes in document order (pre-order tree walk), so a node's ancestors always appear BEFORE
// it in the array — walk backward and take the first clickable node whose bounds fully
// contain the target's bounds. Falls back to the node's own center if none is found (tapping
// there still often lands on the right place; Android routes touches by coordinate, not by
// which node matched).
export function findClickableAncestor(nodes, targetIndex) {
  const target = nodes[targetIndex];
  if (!target?.boundsRect) return target;
  const tb = target.boundsRect;
  for (let i = targetIndex - 1; i >= 0; i -= 1) {
    const candidate = nodes[i];
    if (!candidate.clickable || !candidate.enabled || !candidate.boundsRect) continue;
    const cb = candidate.boundsRect;
    if (cb.left <= tb.left && cb.top <= tb.top && cb.right >= tb.right && cb.bottom >= tb.bottom) {
      return candidate;
    }
  }
  return target;
}

// Like xmlTapAny, but when the matched node itself isn't clickable, taps its nearest
// clickable ancestor's center instead of the matched node's own (still works either way
// since Android dispatches touches by coordinate, but this is the more correct target).
export async function xmlTapAncestorOfAny(deviceId, selectors = []) {
  const xml = await dumpXml(deviceId);
  const nodes = extractNodes(xml);
  for (const selector of selectors) {
    const index = nodes.findIndex((node) => matchNode(node, selector));
    if (index === -1) continue;
    const target = nodes[index].clickable ? nodes[index] : findClickableAncestor(nodes, index);
    const { x, y } = centerOf(target);
    await tap(deviceId, x, y);
    return true;
  }
  return false;
}

export async function xmlWaitAny(deviceId, selectors = [], { timeoutMs = 6_000, intervalMs = 400 } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const xml = await dumpXml(deviceId);
    const nodes = extractNodes(xml);
    for (const selector of selectors) {
      if (findBestNode(nodes, selector)) return true;
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
  return false;
}

export async function getNodeText(deviceId, selector) {
  const node = await findNode(deviceId, selector);
  return node ? (node.text || "") : null;
}
