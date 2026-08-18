const {
  dumpXml,
  log,
  runMappedAction,
  waitForStep,
  isStopRequested,
} = require("./flowRuntime");
const sharp = require("sharp");
const { adbBuffer } = require("../core/adb");
const { extractNodes } = require("../core/ui");

const NEXT_CLIP_ACTION = {
  type: "swipeRatio",
  x1: 0.5,
  y1: 0.78,
  x2: 0.5,
  y2: 0.24,
  ms: 450,
};

const SKIP_CHECK_INTERVAL_MS = 700;
const SCREENSHOT_AD_RED_RATIO = 0.18;
const SCREENSHOT_AD_LIGHT_CARD_RATIO = 0.28;

const LIVE_RESOURCE_ID_PARTS = [
  "tv_live_tips",
  "tv_live_title",
  "tv_live_nickname",
];

const LIVE_TEXT_PATTERNS = [
  /แตะเพื่อดู\s*live/i,
  /ร้านค้า\s*live/i,
];

const AD_RESOURCE_IDS = [
  "pc8",
  "ny3",
  "hz4",
];

const AD_TEXT_PATTERNS = [
  /^สนับสนุน$/i,
  /^เรียนรู้เพิ่มเติม$/i,
  /เลือกซื้อเลย/i,
  /สินค้าฟรี/i,
  /เปลี่ยนใจ/i,
  /^฿\s*\d/i,
];

function randomSeconds(min, max) {
  const low = Math.max(0, Number(min) || 0);
  const high = Math.max(low, Number(max) || low);
  return Math.floor(Math.random() * (high - low + 1)) + low;
}

function normalizeText(value = "") {
  return String(value || "")
    .normalize("NFKC")
    .replace(/\s+/g, " ")
    .trim();
}

function isReadableXml(xml = "") {
  return /<(?:hierarchy|node)\b/i.test(String(xml || ""));
}

function nodeExplicitlyHidden(node = {}) {
  const raw = String(node.raw || "").toLowerCase();
  return /\b(?:displayed|visible-to-user)=["']false["']/.test(raw);
}

function nodeLooksLikeLive(node = {}) {
  const resourceId = String(node.resourceId || "").toLowerCase();
  const text = normalizeText(node.text);

  if (LIVE_RESOURCE_ID_PARTS.some((part) => resourceId.includes(part))) {
    return true;
  }

  if (resourceId.endsWith("/i7f") && /live/i.test(text)) {
    return true;
  }

  return LIVE_TEXT_PATTERNS.some((pattern) => pattern.test(text));
}

function nodeLooksLikeAd(node = {}) {
  const resourceId = String(node.resourceId || "").toLowerCase();
  const text = normalizeText(node.text);

  if (AD_RESOURCE_IDS.some((id) => resourceId.endsWith(`/${id}`))) {
    return true;
  }

  return AD_TEXT_PATTERNS.some((pattern) => pattern.test(text));
}

function findWarmupSkipReason(xml = "") {
  const nodes = extractNodes(xml);
  let foundAd = false;

  for (const node of nodes) {
    if (node.packageName && node.packageName !== "com.ss.android.ugc.trill") continue;
    if (nodeExplicitlyHidden(node)) continue;
    if (nodeLooksLikeLive(node)) return "LIVE";
    if (nodeLooksLikeAd(node)) foundAd = true;
  }

  return foundAd ? "AD" : "";
}

function isLiveWarmupPage(xml = "") {
  return findWarmupSkipReason(xml) === "LIVE";
}

function isAdWarmupPage(xml = "") {
  return findWarmupSkipReason(xml) === "AD";
}

async function detectWarmupVisualSkipReasonFromPng(png) {
  if (!png || png.length < 1000) return "";
  const { data, info } = await sharp(png)
    .raw()
    .ensureAlpha()
    .toBuffer({ resolveWithObject: true })
    .catch(() => ({}));
  if (!data || !info?.width || !info?.height) return "";

  const width = info.width;
  const height = info.height;
  const channels = info.channels;

  function scanZone([rx1, ry1, rx2, ry2]) {
    const x1 = Math.floor(width * rx1);
    const x2 = Math.floor(width * rx2);
    const y1 = Math.floor(height * ry1);
    const y2 = Math.floor(height * ry2);
    let total = 0;
    let red = 0;
    let lightCard = 0;

    for (let y = y1; y < y2; y += 2) {
      for (let x = x1; x < x2; x += 2) {
        const offset = (y * width + x) * channels;
        const r = data[offset];
        const g = data[offset + 1];
        const b = data[offset + 2];
        total += 1;

        if (r >= 170 && g <= 100 && b <= 120) red += 1;
        if (r >= 175 && g >= 175 && b >= 175 && Math.max(r, g, b) - Math.min(r, g, b) <= 55) {
          lightCard += 1;
        }
      }
    }

    return {
      redRatio: total > 0 ? red / total : 0,
      lightCardRatio: total > 0 ? lightCard / total : 0,
    };
  }

  const cta = scanZone([0.03, 0.78, 0.82, 0.91]);
  if (cta.redRatio >= SCREENSHOT_AD_RED_RATIO) return "AD";

  const card = scanZone([0.03, 0.74, 0.96, 0.9]);
  if (card.lightCardRatio >= SCREENSHOT_AD_LIGHT_CARD_RATIO) return "AD";

  return "";
}

async function detectWarmupVisualSkipReason(deviceId) {
  const png = await adbBuffer(deviceId, ["exec-out", "screencap", "-p"], {
    timeoutMs: 2500,
    maxBuffer: 20 * 1024 * 1024,
  }).catch(() => null);

  return detectWarmupVisualSkipReasonFromPng(png);
}

async function skipBlockedWarmupPageIfNeeded(cfg = {}, deviceId, clip) {
  const xml = await dumpXml(deviceId).catch(() => "");
  if (!isReadableXml(xml)) {
    const visualReason = await detectWarmupVisualSkipReason(deviceId);
    if (!visualReason) return false;

    log(deviceId, `Warm feed: skip ${visualReason} card ${clip}`);
    await runMappedAction({
      cfg,
      deviceId,
      flowName: "warmup",
      stepKey: "nextClip",
      label: `Warm feed STEP 4: skip ${visualReason.toLowerCase()} card ${clip}`,
      fallback: NEXT_CLIP_ACTION,
      required: true,
    });
    return true;
  }

  const reason = findWarmupSkipReason(xml);
  if (!reason) return false;

  log(deviceId, `Warm feed: skip ${reason} ${clip}`);
  await runMappedAction({
    cfg,
    deviceId,
    flowName: "warmup",
    stepKey: "nextClip",
    label: `Warm feed STEP 4: skip ${reason.toLowerCase()} ${clip}`,
    fallback: NEXT_CLIP_ACTION,
    required: true,
  });

  return true;
}

async function waitForWatchOrBlockedPage(cfg = {}, deviceId, clip, watchMs) {
  const endAt = Date.now() + Math.max(0, Number(watchMs) || 0);

  while (Date.now() < endAt) {
    if (isStopRequested(deviceId)) return false;

    if (await skipBlockedWarmupPageIfNeeded(cfg, deviceId, clip)) {
      return "skipped";
    }

    const waitMs = Math.min(SKIP_CHECK_INTERVAL_MS, Math.max(0, endAt - Date.now()));
    if (waitMs > 0 && !(await waitForStep(deviceId, waitMs))) return false;
  }

  return true;
}

async function warmupFeed(cfg = {}, deviceId) {
  const minutes = Math.max(0, Number(cfg.warmupMinutes || cfg.flow2WarmupMinutes || 0));
  const minWatch = Number(cfg.minWatchSeconds || cfg.flow2MinWatchSeconds || 3);
  const maxWatch = Number(cfg.maxWatchSeconds || cfg.flow2MaxWatchSeconds || 7);
  const endAt = Date.now() + minutes * 60 * 1000;

  log(deviceId, `Warm feed: start (${minutes} minute(s))`);

  await runMappedAction({
    cfg,
    deviceId,
    flowName: "warmup",
    stepKey: "before",
    label: "Warm feed STEP 1: prepare feed page",
  });

  if (minutes <= 0) {
    log(deviceId, "Warm feed: skipped because warmupMinutes is 0");
    return true;
  }

  let clip = 0;
  while (Date.now() < endAt) {
    if (isStopRequested(deviceId)) return false;
    clip += 1;

    await runMappedAction({
      cfg,
      deviceId,
      flowName: "warmup",
      stepKey: "beforeWatch",
      label: `Warm feed STEP 2: before watch clip ${clip}`,
    });

    if (await skipBlockedWarmupPageIfNeeded(cfg, deviceId, clip)) {
      continue;
    }

    const watchMs = randomSeconds(minWatch, maxWatch) * 1000;
    log(deviceId, `Warm feed: watch clip ${clip} for ${Math.round(watchMs / 1000)}s`);
    const watchResult = await waitForWatchOrBlockedPage(cfg, deviceId, clip, watchMs);
    if (watchResult === false) return false;
    if (watchResult === "skipped") continue;

    await runMappedAction({
      cfg,
      deviceId,
      flowName: "warmup",
      stepKey: "afterWatch",
      label: `Warm feed STEP 3: after watch clip ${clip}`,
    });

    await runMappedAction({
      cfg,
      deviceId,
      flowName: "warmup",
      stepKey: "nextClip",
      label: `Warm feed STEP 4: next clip ${clip}`,
      fallback: NEXT_CLIP_ACTION,
    });
  }

  log(deviceId, "Warm feed: done");
  return true;
}

module.exports = {
  warmupFeed,
  isLiveWarmupPage,
  isAdWarmupPage,
  findWarmupSkipReason,
  isReadableXml,
  detectWarmupVisualSkipReason,
  detectWarmupVisualSkipReasonFromPng,
};
