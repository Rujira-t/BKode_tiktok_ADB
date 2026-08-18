const { tap } = require("../core/device");
const { dumpXml, extractNodes, inferScreenFromNodes } = require("../core/ui");
const {
  executeAction,
  log,
  runMappedAction,
  runStepSequence,
  waitForStep,
} = require("./flowRuntime");

const UI2_TAP_OPTIONS = {
  force: true,
  timeoutMs: 3000,
  mustBeDisplayed: true,
};

function tapWithFallback(selectors, x, y, ratio = null) {
  const actions = [
    {
      type: "xmlTapAny",
      selectors,
    },
  ];

  if (ratio) {
    actions.push({ type: "tapRatio", x: ratio.x, y: ratio.y });
  } else {
    actions.push({ type: "tap", x, y });
  }

  return {
    type: "firstSuccess",
    actions,
  };
}

const TAP_CREATE_ACTION = tapWithFallback(
  [
    {
      resourceId: "com.ss.android.ugc.trill:id/o70",
      desc: "สร้าง",
      className: "android.widget.Button",
      clickable: true,
      enabled: true,
    },
    {
      resourceId: "com.ss.android.ugc.trill:id/o70",
      clickable: true,
      enabled: true,
    },
    {
      desc: "สร้าง",
      className: "android.widget.Button",
      clickable: true,
      enabled: true,
    },
  ],
  360,
  1457,
  { x: 0.5, y: 0.9106 }
);

const WAIT_UPLOAD_SCREEN_ACTION = {
  type: "xmlWaitAny",
  selectors: [
    {
      resourceId: "com.ss.android.ugc.trill:id/upload_hot_area",
      className: "android.widget.FrameLayout",
      enabled: true,
    },
  ],
  options: UI2_TAP_OPTIONS,
};

const TAP_UPLOAD_ACTION = tapWithFallback(
  [
    {
      resourceId: "com.ss.android.ugc.trill:id/upload_hot_area",
      className: "android.widget.FrameLayout",
      clickable: true,
      enabled: true,
    },
    {
      resourceId: "com.ss.android.ugc.trill:id/upload_hot_area",
      clickable: true,
      enabled: true,
    },
  ],
  80,
  1440,
  { x: 0.1111, y: 0.9 }
);

const WAIT_MEDIA_PICKER_ACTION = {
  type: "xmlWaitAny",
  selectors: [
    {
      resourceId: "com.ss.android.ugc.trill:id/p1s",
      className: "android.widget.RelativeLayout",
      enabled: true,
    },
    {
      resourceId: "com.ss.android.ugc.trill:id/jc5",
      className: "android.widget.GridView",
      enabled: true,
    },
  ],
  options: UI2_TAP_OPTIONS,
};

const TAP_MULTI_SELECT_ACTION = tapWithFallback(
  [
    {
      resourceId: "com.ss.android.ugc.trill:id/p1s",
      className: "android.widget.RelativeLayout",
      clickable: true,
      enabled: true,
    },
    {
      text: "เลือกหลายรายการ",
      enabled: true,
    },
  ],
  168,
  1430,
  { x: 0.2333, y: 0.8938 }
);

const TAP_NEXT_ACTION = tapWithFallback(
  [
    {
      resourceId: "com.ss.android.ugc.trill:id/pje",
      className: "android.widget.LinearLayout",
      clickable: true,
      enabled: true,
    },
    {
      resourceId: "com.ss.android.ugc.trill:id/pje",
      clickable: true,
      enabled: true,
    },
    {
      text: "ถัดไป",
      enabled: true,
    },
  ],
  530,
  1456,
  { x: 0.7361, y: 0.91 }
);

const WAIT_CAPTION_SCREEN_ACTION = {
  type: "xmlWaitAny",
  selectors: [
    {
      resourceId: "com.ss.android.ugc.trill:id/h00",
      className: "android.widget.EditText",
      enabled: true,
    },
  ],
  options: {
    ...UI2_TAP_OPTIONS,
    timeoutMs: 8000,
  },
};

function normalizeMediaType(value = "image") {
  const type = String(value || "image").trim().toLowerCase();
  return ["auto", "image", "video"].includes(type) ? type : "image";
}

function resourceIdMatches(node = {}, resourceId = "") {
  const actual = String(node.resourceId || "");
  const expected = String(resourceId || "");
  return actual === expected || actual.endsWith(`/${expected}`);
}

function getVisibleText(node = {}) {
  return `${node.text || ""} ${node.desc || ""}`.normalize("NFKC").trim();
}

function nodeTextIncludes(node = {}, value = "") {
  return getVisibleText(node).includes(String(value || "").normalize("NFKC"));
}

function isInsideBounds(inner = null, outer = null) {
  if (!inner || !outer) return true;
  return (
    inner.x1 >= outer.x1 &&
    inner.y1 >= outer.y1 &&
    inner.x2 <= outer.x2 &&
    inner.y2 <= outer.y2
  );
}

function findNextButtonNode(nodes = []) {
  return nodes.find((node) => (
    node.bounds &&
    node.enabled === true &&
    (
      resourceIdMatches(node, "com.ss.android.ugc.trill:id/pje") ||
      nodeTextIncludes(node, "ถัดไป")
    )
  )) || null;
}

async function getCreateUi2Driver() {
  return null;
}

async function tapCreateButton(cfg = {}, deviceId) {
  return runMappedAction({
    cfg,
    deviceId,
    flowName: "postMedia",
    stepKey: "tapCreate",
    label: "Post media STEP 1: tap create",
    fallback: TAP_CREATE_ACTION,
    required: true,
  });
}

async function tapCreateButtonNoId(cfg = {}, deviceId) {
  return tapCreateButton(cfg, deviceId);
}

async function waitForUploadScreen(cfg = {}, deviceId) {
  return runMappedAction({
    cfg,
    deviceId,
    flowName: "postMedia",
    stepKey: "waitUploadScreen",
    label: "Post media STEP 2: wait upload screen",
    fallback: WAIT_UPLOAD_SCREEN_ACTION,
    required: true,
  });
}

async function tapUploadArea(cfg = {}, deviceId) {
  return runMappedAction({
    cfg,
    deviceId,
    flowName: "postMedia",
    stepKey: "tapUpload",
    label: "Post media STEP 3: tap upload",
    fallback: TAP_UPLOAD_ACTION,
    required: true,
  });
}

async function waitForMediaPicker(cfg = {}, deviceId) {
  return runMappedAction({
    cfg,
    deviceId,
    flowName: "postMedia",
    stepKey: "waitMediaPicker",
    label: "Post media STEP 4: wait media picker",
    fallback: WAIT_MEDIA_PICKER_ACTION,
    required: true,
  });
}

async function isMultiSelectEnabled(deviceId) {
  const xml = await dumpXml(deviceId).catch(() => "");
  const nodes = extractNodes(xml);
  return isMultiSelectEnabledFromNodes(nodes);
}

function isMultiSelectEnabledFromNodes(nodes = []) {
  return nodes.some((node) => (
    node.enabled === true &&
    (
      (
        resourceIdMatches(node, "com.ss.android.ugc.trill:id/p1h") &&
        node.className === "android.widget.CheckBox" &&
        node.checked === true
      ) ||
      (
        resourceIdMatches(node, "com.ss.android.ugc.trill:id/p1s") &&
        (node.checked === true || node.selected === true)
      ) ||
      (
        nodeTextIncludes(node, "เลือกหลายรายการ") &&
        (node.checked === true || node.selected === true)
      )
    )
  ));
}

async function isNextButtonReady(deviceId) {
  const xml = await dumpXml(deviceId).catch(() => "");
  return !!findNextButtonNode(extractNodes(xml));
}

async function ensureMultiSelectEnabled(cfg = {}, deviceId) {
  if (await isMultiSelectEnabled(deviceId)) return true;
  const tapped = await executeAction(deviceId, cfg, TAP_MULTI_SELECT_ACTION);
  if (!tapped) return false;
  await waitForStep(deviceId, cfg.postMultiSelectAfterTapDelay ?? 300);
  if (await isMultiSelectEnabled(deviceId)) return true;
  return true;
}

async function tapMultiSelect(cfg = {}, deviceId) {
  if (await isMultiSelectEnabled(deviceId)) return true;

  return runMappedAction({
    cfg,
    deviceId,
    flowName: "postMedia",
    stepKey: "tapMultiSelect",
    label: "Post media STEP 5: tap multi select",
    fallback: ensureMultiSelectEnabled,
    required: true,
  });
}

function findFirstMediaNode(xml = "") {
  const nodes = extractNodes(xml);
  const screen = inferScreenFromNodes(nodes, { width: 720, height: 1600 });
  const grid = nodes.find((node) => (
    resourceIdMatches(node, "com.ss.android.ugc.trill:id/jc5") &&
    node.className === "android.widget.GridView" &&
    node.bounds
  ));
  const gridBounds = grid?.bounds || null;
  const topLimit = gridBounds?.y1 ?? Math.max(160, screen.height * 0.16);
  const bottomLimit = gridBounds?.y2 ?? Math.round(screen.height * 0.82);
  const maxTileWidth = screen.width * 0.45;
  const minTileWidth = Math.max(70, screen.width * 0.12);

  const isMediaCandidate = (node, strict = true) => {
    const b = node.bounds;
    if (!b) return false;
    if (node.packageName !== "com.ss.android.ugc.trill") return false;
    if (strict && node.className !== "android.widget.FrameLayout") return false;
    if (strict && (!node.clickable || !node.enabled)) return false;
    if (!isInsideBounds(b, gridBounds)) return false;
    if (b.y1 < topLimit || b.y2 > bottomLimit) return false;
    if (b.width < minTileWidth || b.height < minTileWidth) return false;
    if (b.width > maxTileWidth || b.height > maxTileWidth) return false;
    if (!strict && ![
      "android.widget.FrameLayout",
      "android.widget.ImageView",
      "android.view.View",
    ].includes(node.className)) return false;
    return true;
  };

  const sortTopLeft = (a, b) => (
    (a.bounds.y1 - b.bounds.y1) ||
    (a.bounds.x1 - b.bounds.x1) ||
    (b.bounds.width * b.bounds.height - a.bounds.width * a.bounds.height)
  );

  const candidates = nodes
    .filter((node) => {
      return isMediaCandidate(node, true);
    })
    .sort(sortTopLeft);

  if (candidates[0]) return candidates[0];

  const fallbackCandidates = nodes
    .filter((node) => isMediaCandidate(node, false))
    .sort(sortTopLeft);

  return fallbackCandidates[0] || null;
}

async function selectFirstMediaFallback(cfg = {}, deviceId) {
  const xml = await dumpXml(deviceId).catch(() => "");
  const node = findFirstMediaNode(xml);
  if (node?.bounds) {
    await tap(deviceId, node.bounds.cx, node.bounds.cy);
    await waitForStep(deviceId, cfg.postSelectMediaAfterTapDelay ?? 500);
    return true;
  }

  log(deviceId, "Post media: first media not found");
  return false;
}

async function selectFirstMedia(cfg = {}, deviceId) {
  return runMappedAction({
    cfg,
    deviceId,
    flowName: "postMedia",
    stepKey: "selectMedia",
    label: "Post media STEP 6: select media",
    fallback: selectFirstMediaFallback,
    required: true,
  });
}

async function tapAutoCut(cfg = {}, deviceId) {
  return runMappedAction({
    cfg,
    deviceId,
    flowName: "postMedia",
    stepKey: "tapAutoCut",
    label: "Post media STEP 7: tap AutoCut",
  });
}

async function tapNext(cfg = {}, deviceId) {
  if (cfg.postRequireNextReady !== false && !(await isNextButtonReady(deviceId))) {
    await waitForStep(deviceId, cfg.postNextReadyDelay ?? 700);
  }

  return runMappedAction({
    cfg,
    deviceId,
    flowName: "postMedia",
    stepKey: "tapNext",
    label: "Post media STEP 8: tap next",
    fallback: TAP_NEXT_ACTION,
    required: true,
  });
}

async function waitForCaptionScreen(cfg = {}, deviceId) {
  return runMappedAction({
    cfg,
    deviceId,
    flowName: "postMedia",
    stepKey: "waitCaptionScreen",
    label: "Post media STEP 9: wait caption screen",
    fallback: WAIT_CAPTION_SCREEN_ACTION,
    required: true,
  });
}

async function waitForNextButton(cfg = {}, deviceId, label = "next") {
  log(deviceId, `Post media: wait for ${label}`);
  return runMappedAction({
    cfg,
    deviceId,
    flowName: "postMedia",
    stepKey: "waitNext",
    label: "Post media: wait next button",
  });
}

async function tapNextUntilCaptionScreen(cfg = {}, deviceId, maxTapCount = 1) {
  const count = Math.max(1, Number(maxTapCount || 1));
  for (let index = 0; index < count; index += 1) {
    const ok = await tapNext(cfg, deviceId);
    if (!ok) return false;
    if (!(await waitForStep(deviceId, cfg.postNextDelay ?? 800))) return false;
  }
  return waitForCaptionScreen(cfg, deviceId);
}

function hasVideoEditorSecondNext() {
  return false;
}

async function waitForVideoEditorSecondNext(cfg = {}, deviceId) {
  return runMappedAction({
    cfg,
    deviceId,
    flowName: "postMedia",
    stepKey: "waitVideoSecondNext",
    label: "Post media: wait video second next",
  });
}

async function tapVideoNextTwiceToCaptionScreen(cfg = {}, deviceId) {
  await runMappedAction({
    cfg,
    deviceId,
    flowName: "postMedia",
    stepKey: "tapVideoNext",
    label: "Post media STEP 7: tap video next",
    fallback: TAP_NEXT_ACTION,
    required: true,
  });
  await waitForVideoEditorSecondNext(cfg, deviceId);
  await runMappedAction({
    cfg,
    deviceId,
    flowName: "postMedia",
    stepKey: "tapVideoSecondNext",
    label: "Post media STEP 8: tap video second next",
    fallback: TAP_NEXT_ACTION,
    required: true,
  });
  return waitForCaptionScreen(cfg, deviceId);
}

async function postMediaFlow(cfg = {}, deviceId) {
  const mediaType = normalizeMediaType(cfg.mediaType);
  log(deviceId, `Post media: start (${mediaType})`);

  const steps = [
    { key: "tapCreate", label: "Post media STEP 1: tap create", fallback: TAP_CREATE_ACTION, required: true },
    { key: "waitUploadScreen", label: "Post media STEP 2: wait upload screen", fallback: WAIT_UPLOAD_SCREEN_ACTION, required: true },
    { key: "tapUpload", label: "Post media STEP 3: tap upload", fallback: TAP_UPLOAD_ACTION, required: true },
    { key: "waitMediaPicker", label: "Post media STEP 4: wait media picker", fallback: WAIT_MEDIA_PICKER_ACTION, required: true },
    { key: "tapMultiSelect", label: "Post media STEP 5: tap multi select", fallback: ensureMultiSelectEnabled, required: true },
    { key: "selectMedia", label: "Post media STEP 6: select media", fallback: selectFirstMediaFallback, required: true },
  ];

  if (mediaType === "image" || mediaType === "auto") {
    steps.push({ key: "tapAutoCut", label: "Post media STEP 7: tap AutoCut" });
    steps.push({ key: "tapNext", label: "Post media STEP 8: tap next", fallback: TAP_NEXT_ACTION, required: true });
  } else {
    steps.push({ key: "tapVideoNext", label: "Post media STEP 7: tap video next", fallback: TAP_NEXT_ACTION, required: true });
    steps.push({ key: "tapVideoSecondNext", label: "Post media STEP 8: tap video second next", fallback: TAP_NEXT_ACTION, required: true });
  }

  steps.push({ key: "waitCaptionScreen", label: "Post media STEP 9: wait caption screen", fallback: WAIT_CAPTION_SCREEN_ACTION, required: true });

  const ok = await runStepSequence({
    cfg,
    deviceId,
    flowName: "postMedia",
    steps,
  });

  if (ok) log(deviceId, "Post media: done");
  return ok;
}

module.exports = {
  postMediaFlow,
  tapCreateButton,
  tapCreateButtonNoId,
  getCreateUi2Driver,
  waitForUploadScreen,
  tapUploadArea,
  waitForMediaPicker,
  ensureMultiSelectEnabled,
  isMultiSelectEnabled,
  tapMultiSelect,
  selectFirstMedia,
  findFirstMediaNode,
  tapAutoCut,
  tapNext,
  isNextButtonReady,
  waitForCaptionScreen,
  normalizeMediaType,
  waitForNextButton,
  tapNextUntilCaptionScreen,
  hasVideoEditorSecondNext,
  waitForVideoEditorSecondNext,
  tapVideoNextTwiceToCaptionScreen,
};
