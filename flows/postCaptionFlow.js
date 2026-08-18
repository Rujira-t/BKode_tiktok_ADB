const {
  inputTextByAppiumUnicodeIme,
  normalizeInputText,
} = require("../core/textInput");
const {
  log,
  runMappedAction,
  runStepSequence,
  waitForStep,
} = require("./flowRuntime");
const { dumpXml, extractNodes } = require("../core/ui");

const UI2_TAP_OPTIONS = {
  force: true,
  timeoutMs: 3000,
  mustBeDisplayed: true,
};

const TAP_CAPTION_INPUT_ACTION = {
  type: "firstSuccess",
  actions: [
    {
      type: "xmlTapAny",
      selectors: [
        {
          resourceId: "com.ss.android.ugc.trill:id/h00",
          className: "android.widget.EditText",
          clickable: true,
          enabled: true,
        },
        {
          resourceId: "com.ss.android.ugc.trill:id/h00",
          className: "android.widget.EditText",
          enabled: true,
        },
      ],
      options: UI2_TAP_OPTIONS,
    },
    { type: "tap", x: 221, y: 328 },
    { type: "tapRatio", x: 0.3069, y: 0.205 },
  ],
};

async function tapCaptionInput(cfg = {}, deviceId) {
  return runMappedAction({
    cfg,
    deviceId,
    flowName: "postCaption",
    stepKey: "tapInput",
    label: "Post caption STEP 1: tap caption input",
    fallback: TAP_CAPTION_INPUT_ACTION,
    required: true,
  });
}

async function withCaptionTimeout(factory, timeoutMs, label) {
  const ms = Math.max(1000, Number(timeoutMs || 10000));
  let timer = null;

  try {
    return await Promise.race([
      Promise.resolve().then(factory),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timeout`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function clearAndSendCaptionText(deviceId, value, cfg = {}) {
  const text = normalizeInputText(value);
  if (!text) return true;

  log(deviceId, "วางแคปชั่น");

  try {
    await withCaptionTimeout(() => inputTextByAppiumUnicodeIme(deviceId, text, {
      force: true,
      clear: true,
      restoreIme: true,
      timeoutMs: cfg.postCaptionUnicodeImeTimeoutMs || 15000,
      afterInputDelayMs: cfg.postCaptionAfterInputDelayMs || 1500,
    }), cfg.postCaptionUnicodeImeStepTimeoutMs || 22000, "caption unicode ime");
    if (await verifyCaptionFilled(deviceId, text, cfg)) return true;
    throw new Error("caption is still empty after unicode ime input");
  } catch (err) {
    log(deviceId, `ใส่แคปชั่นไม่สำเร็จ (${err?.message || err})`);
  }

  throw new Error("caption verification failed");
}

async function pasteTextByAdbClipboard(deviceId, value) {
  return clearAndSendCaptionText(deviceId, value);
}

async function sendCaptionLikeMainPy(deviceId, value) {
  return clearAndSendCaptionText(deviceId, value);
}

async function typeCaption(deviceId, caption, cfg = {}) {
  const text = normalizeInputText(caption);
  if (!text) return true;

  await tapCaptionInput(cfg, deviceId);
  if (!(await waitForStep(deviceId, cfg.postCaptionAfterTapDelay ?? 600))) return false;

  await runMappedAction({
    cfg,
    deviceId,
    flowName: "postCaption",
    stepKey: "beforeType",
    label: "Post caption STEP 2: before type caption",
  });

  log(deviceId, `Post caption: type text (${text.length} chars)`);
  await clearAndSendCaptionText(deviceId, text, cfg);
  return true;
}

async function pressSpaceAfterCaption(cfg = {}, deviceId) {
  return runMappedAction({
    cfg,
    deviceId,
    flowName: "postCaption",
    stepKey: "afterType",
    label: "Post caption STEP 3: after type caption",
  });
}

function normalizeVerifyText(value = "") {
  return String(value || "")
    .normalize("NFKC")
    .replace(/\u00A0/g, " ")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function getCaptionNeedle(text = "") {
  const lines = normalizeInputText(text)
    .split(/\n+/)
    .map((line) => normalizeVerifyText(line))
    .filter(Boolean);
  return lines[0] || normalizeVerifyText(text).slice(0, 12);
}

async function verifyCaptionFilled(deviceId, expectedText = "", cfg = {}) {
  const expected = normalizeInputText(expectedText);
  if (!expected) return true;

  const timeoutMs = Number(cfg.postCaptionVerifyTimeoutMs || 5000);
  const intervalMs = Number(cfg.postCaptionVerifyIntervalMs || 500);
  const startedAt = Date.now();
  const needle = getCaptionNeedle(expected);

  do {
    const xml = await dumpXml(deviceId).catch(() => "");
    const nodes = extractNodes(xml);
    const captionNode = nodes.find((node) =>
      String(node.resourceId || "").endsWith("/h00") &&
      node.className === "android.widget.EditText"
    );

    const current = normalizeVerifyText(captionNode?.text || "");
    if (
      current &&
      current !== "เพิ่มคำอธิบาย..." &&
      (!needle || current.includes(needle) || normalizeVerifyText(expected).includes(current))
    ) {
      return true;
    }

    if (!(await waitForStep(deviceId, intervalMs))) return false;
  } while (Date.now() - startedAt < timeoutMs);

  return false;
}

async function postCaptionFlow(cfg = {}, deviceId, captionText = "") {
  const caption = normalizeInputText(captionText);

  if (!caption) {
    log(deviceId, "Post caption: skipped empty caption");
    return true;
  }

  const ok = await runStepSequence({
    cfg,
    deviceId,
    flowName: "postCaption",
    steps: [
      { key: "tapInput", label: "Post caption STEP 1: tap caption input", fallback: TAP_CAPTION_INPUT_ACTION, required: true },
      { key: "beforeType", label: "Post caption STEP 2: before type caption" },
    ],
  });

  if (!ok) return false;
  await clearAndSendCaptionText(deviceId, caption, cfg);
  await pressSpaceAfterCaption(cfg, deviceId);
  log(deviceId, "Post caption: done");
  return true;
}

module.exports = {
  postCaptionFlow,
  tapCaptionInput,
  typeCaption,
  pasteTextByAdbClipboard,
  clearAndSendCaptionText,
  sendCaptionLikeMainPy,
  verifyCaptionFilled,
  pressSpaceAfterCaption,
};
