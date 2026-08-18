const {
  log,
  runMappedAction,
  runStepSequence,
  waitForStep,
} = require("./flowRuntime");
const { detectPostScreen } = require("./postRecoveryFlow");
const { escape, home } = require("../core/device");
const { dumpXml, extractNodes } = require("../core/ui");

const UI2_TAP_OPTIONS = {
  force: true,
  timeoutMs: 3000,
  mustBeDisplayed: true,
};

const TAP_POST_ACTION = {
  type: "firstSuccess",
  actions: [
    {
      type: "xmlTapAny",
      selectors: [
        {
          resourceId: "com.ss.android.ugc.trill:id/st6",
          text: "โพสต์",
          className: "android.widget.Button",
          clickable: true,
          enabled: true,
        },
        {
          resourceId: "com.ss.android.ugc.trill:id/st6",
          clickable: true,
          enabled: true,
        },
        {
          text: "โพสต์",
          className: "android.widget.Button",
          clickable: true,
          enabled: true,
        },
      ],
      options: UI2_TAP_OPTIONS,
    },
    { type: "tap", x: 532, y: 1434 },
    { type: "tapRatio", x: 0.7389, y: 0.8963 },
  ],
};

function findPostButtonFromXml() {
  return null;
}

async function findPostButtonByDumpXml() {
  return null;
}

function normalizeText(value = "") {
  return String(value || "").normalize("NFKC").trim();
}

function resourceEndsWith(node = {}, id = "") {
  const resourceId = String(node.resourceId || "");
  return resourceId === id || resourceId.endsWith(`/${id}`);
}

function hasPostButtonNode(nodes = []) {
  return nodes.some((node) => (
    node.bounds &&
    node.enabled === true &&
    (
      resourceEndsWith(node, "st6") ||
      (
        node.className === "android.widget.Button" &&
        normalizeText(node.text || node.desc) === "โพสต์"
      )
    )
  ));
}

function hasCaptionBoxNode(nodes = []) {
  return nodes.some((node) => (
    node.bounds &&
    resourceEndsWith(node, "h00") &&
    node.className === "android.widget.EditText"
  ));
}

function isPublishingState(nodes = []) {
  const text = nodes.map((node) => normalizeText(`${node.text || ""} ${node.desc || ""}`)).join(" ");
  return /กำลังโพสต์|กำลังอัปโหลด|Uploading|Posting|Processing|กำลังประมวลผล/i.test(text);
}

function hasPublishSuccessSignal(nodes = []) {
  const text = nodes.map((node) => normalizeText(`${node.text || ""} ${node.desc || ""}`)).join(" ");
  return /โพสต์แล้ว|โพสต์สำเร็จ|Posted|Your video is being uploaded|กำลังอัปโหลดวิดีโอ/i.test(text);
}

async function tapPostButton(cfg = {}, deviceId) {
  await escape(deviceId).catch(() => false);
  await waitForStep(deviceId, cfg.postPublishBeforeTapDelayMs ?? 500);

  return runMappedAction({
    cfg,
    deviceId,
    flowName: "postPublish",
    stepKey: "tapPost",
    label: "Post publish STEP 1: tap post button",
    fallback: TAP_POST_ACTION,
    required: true,
  });
}

async function isStillOnCaptionScreen(deviceId) {
  const xml = await dumpXml(deviceId).catch(() => "");
  const nodes = extractNodes(xml);

  const hasCaptionBox = hasCaptionBoxNode(nodes);
  const hasPostButton = hasPostButtonNode(nodes);

  return hasCaptionBox || hasPostButton;
}

async function readPublishState(deviceId) {
  const xml = await dumpXml(deviceId).catch(() => "");
  const nodes = extractNodes(xml);
  const info = await detectPostScreen(deviceId).catch(() => ({ screen: "unknown", xml, nodes }));
  const currentNodes = Array.isArray(info.nodes) && info.nodes.length ? info.nodes : nodes;

  return {
    screen: info.screen || "unknown",
    hasCaptionBox: hasCaptionBoxNode(currentNodes),
    hasPostButton: hasPostButtonNode(currentNodes),
    isPublishing: isPublishingState(currentNodes),
    hasSuccessSignal: hasPublishSuccessSignal(currentNodes),
  };
}

async function retapPostIfStillAvailable(cfg = {}, deviceId, retapCount = 0) {
  const maxRetaps = Math.max(0, Number(cfg.postPublishMaxRetaps ?? 2));
  if (retapCount >= maxRetaps) return false;

  log(deviceId, "กดโพสต์อีกครั้ง");
  const ok = await runMappedAction({
    cfg,
    deviceId,
    flowName: "postPublish",
    stepKey: "tapPost",
    label: "Post publish STEP 1: tap post button",
    fallback: TAP_POST_ACTION,
    required: true,
  });

  if (!ok) return false;
  await waitForStep(deviceId, cfg.postPublishRetryAfterMs ?? 20000);
  return true;
}

async function waitForPostComplete(cfg = {}, deviceId) {
  const waitMs = Math.max(
    0,
    Number(cfg.postPublishWaitAfterTapMs ?? cfg.postPublishFixedWaitMs ?? 10000)
  );

  await runMappedAction({
    cfg,
    deviceId,
    flowName: "postPublish",
    stepKey: "waitComplete",
    label: "Post publish: custom wait complete",
  });

  log(deviceId, "รอหลังโพสต์");
  if (!(await waitForStep(deviceId, waitMs))) return false;

  log(deviceId, "ส่งโพสต์แล้ว");
  return true;
}

async function postPublishFlow(cfg = {}, deviceId) {
  await escape(deviceId).catch(() => false);
  await waitForStep(deviceId, cfg.postPublishBeforeTapDelayMs ?? 500);

  const ok = await runStepSequence({
    cfg,
    deviceId,
    flowName: "postPublish",
    steps: [
      { key: "beforePost", label: "Post publish STEP 0: before post" },
      { key: "tapPost", label: "Post publish STEP 1: tap post button", fallback: TAP_POST_ACTION, required: true },
    ],
  });

  if (!ok) return false;
  const done = await waitForPostComplete(cfg, deviceId);
  if (done && cfg.postPublishHomeAfterComplete !== false) {
    await home(deviceId).catch(() => false);
  }
  return done;
}

module.exports = {
  postPublishFlow,
  tapPostButton,
  waitForPostComplete,
  findPostButtonFromXml,
  findPostButtonByDumpXml,
  readPublishState,
  isStillOnCaptionScreen,
};
