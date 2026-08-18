const { adb } = require("../core/adb");
const { enter } = require("../core/device");
const { TIKTOK_PKG } = require("../config/constants");
const { pickKeywordForDevice } = require("../state/searchKeywordState");
const {
  inputTextLikeCaption,
  normalizeInputText,
  setFocusedEditText,
} = require("../core/textInput");
const {
  dumpXml,
  executeAction,
  log,
  runMappedAction,
  runStepSequence,
  waitForStep,
  isStopRequested,
} = require("./flowRuntime");

async function waitForPackage(deviceId, pkg, timeout = 10000) {
  const startedAt = Date.now();

  while (Date.now() - startedAt < timeout) {
    if (isStopRequested(deviceId)) return false;
    const out = await adb(deviceId, ["shell", "dumpsys", "window", "windows"]).catch(() => "");
    if (String(out || "").includes(pkg)) return true;
    if (!(await waitForStep(deviceId, 500))) return false;
  }

  return false;
}

function normalizeKeywordList(raw = "") {
  return String(raw || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function getSearchKeyword(cfg = {}, deviceId) {
  const picked = pickKeywordForDevice(deviceId, cfg.searchRaw);
  if (picked) return picked;
  return normalizeKeywordList(cfg.searchRaw)[0] || "";
}

const SETUP_OPEN_SEARCH_ACTION = {
  type: "firstSuccess",
  actions: [
    {
      type: "ui2TapAny",
      selectors: [
        {
          resourceId: "com.ss.android.ugc.trill:id/jro",
          desc: "ค้นหา",
          className: "android.widget.ImageView",
          clickable: true,
          enabled: true,
        },
        {
          resourceId: "com.ss.android.ugc.trill:id/jro",
          clickable: true,
          enabled: true,
        },
        {
          desc: "ค้นหา",
          className: "android.widget.ImageView",
          clickable: true,
          enabled: true,
        },
      ],
      options: {
        force: true,
        timeoutMs: 3000,
        mustBeDisplayed: true,
      },
    },
    { type: "tap", x: 664, y: 126 },
    { type: "tapRatio", x: 0.9222, y: 0.0788 },
  ],
};

const UI2_TAP_OPTIONS = {
  force: true,
  timeoutMs: 3000,
  mustBeDisplayed: true,
};

function tapWithFallback(selectors, x, y, ratio = null) {
  const actions = [
    {
      type: "ui2TapAny",
      selectors,
      options: UI2_TAP_OPTIONS,
    },
    { type: "tap", x, y },
  ];

  if (ratio) {
    actions.push({ type: "tapRatio", x: ratio.x, y: ratio.y });
  }

  return {
    type: "firstSuccess",
    actions,
  };
}

const SETUP_OPEN_MORE_ACTION = tapWithFallback(
  [
    {
      resourceId: "com.ss.android.ugc.trill:id/ugv",
      desc: "เพิ่มเติม",
      className: "android.widget.ImageView",
      clickable: true,
      enabled: true,
    },
    {
      resourceId: "com.ss.android.ugc.trill:id/ugv",
      clickable: true,
      enabled: true,
    },
    {
      desc: "เพิ่มเติม",
      className: "android.widget.ImageView",
      clickable: true,
      enabled: true,
    },
  ],
  664,
  120,
  { x: 0.9222, y: 0.075 }
);

const SETUP_OPEN_FILTER_ACTION = tapWithFallback(
  [
    {
      resourceId: "com.ss.android.ugc.trill:id/dlx",
      descContains: "ฟิลเตอร์",
      className: "android.widget.Button",
      clickable: true,
      enabled: true,
    },
    {
      resourceId: "com.ss.android.ugc.trill:id/dlx",
      clickable: true,
      enabled: true,
    },
    {
      descContains: "ฟิลเตอร์",
      className: "android.widget.Button",
      clickable: true,
      enabled: true,
    },
  ],
  360,
  1241,
  { x: 0.5, y: 0.7756 }
);

const SETUP_CHOOSE_THIS_WEEK_ACTION = tapWithFallback(
  [
    {
      resourceId: "com.ss.android.ugc.trill:id/euj",
      text: "สัปดาห์นี้",
      className: "android.widget.Button",
      clickable: true,
      enabled: true,
    },
    {
      text: "สัปดาห์นี้",
      className: "android.widget.Button",
      clickable: true,
      enabled: true,
    },
  ],
  582,
  1373,
  { x: 0.8083, y: 0.8581 }
);

const SETUP_APPLY_FILTER_ACTION = tapWithFallback(
  [
    {
      text: "นำไปใช้",
      desc: "นำไปใช้",
      className: "android.widget.Button",
      clickable: true,
      enabled: true,
    },
    {
      text: "นำไปใช้",
      className: "android.widget.Button",
      clickable: true,
      enabled: true,
    },
    {
      desc: "นำไปใช้",
      className: "android.widget.Button",
      clickable: true,
      enabled: true,
    },
  ],
  631,
  684,
  { x: 0.8764, y: 0.4275 }
);

const SETUP_RESULT_CLIP_ACTIONS = [
  tapWithFallback(
    [
      {
        resourceId: "com.ss.android.ugc.trill:id/uhi",
        className: "android.widget.FrameLayout",
        clickable: true,
        enabled: true,
        instance: 0,
      },
    ],
    182,
    713,
    { x: 0.2528, y: 0.4456 }
  ),
  tapWithFallback(
    [
      {
        resourceId: "com.ss.android.ugc.trill:id/uhi",
        className: "android.widget.FrameLayout",
        clickable: true,
        enabled: true,
        instance: 1,
      },
    ],
    538,
    713,
    { x: 0.7472, y: 0.4456 }
  ),
  tapWithFallback(
    [
      {
        resourceId: "com.ss.android.ugc.trill:id/uhi",
        className: "android.widget.FrameLayout",
        clickable: true,
        enabled: true,
        instance: 2,
      },
    ],
    182,
    1296,
    { x: 0.2528, y: 0.81 }
  ),
  tapWithFallback(
    [
      {
        resourceId: "com.ss.android.ugc.trill:id/ueu",
        descContains: "วิดีโอ",
        className: "android.widget.Button",
        clickable: true,
        enabled: true,
      },
      {
        resourceId: "com.ss.android.ugc.trill:id/uhi",
        className: "android.widget.FrameLayout",
        clickable: true,
        enabled: true,
        instance: 3,
      },
    ],
    538,
    1296,
    { x: 0.7472, y: 0.81 }
  ),
];

function orderedResultClipActions(cfg = {}) {
  const rawIndex = Number(cfg.setupResultClipIndex ?? cfg.openResultClipIndex);
  const fixedIndex = Number.isInteger(rawIndex) && rawIndex >= 0 && rawIndex < SETUP_RESULT_CLIP_ACTIONS.length
    ? rawIndex
    : null;

  if (fixedIndex != null) {
    return [
      SETUP_RESULT_CLIP_ACTIONS[fixedIndex],
      ...SETUP_RESULT_CLIP_ACTIONS.filter((_, index) => index !== fixedIndex),
    ];
  }

  return [...SETUP_RESULT_CLIP_ACTIONS].sort(() => Math.random() - 0.5);
}

async function openResultClipFallback(cfg = {}, deviceId) {
  for (const action of orderedResultClipActions(cfg)) {
    if (await executeAction(deviceId, cfg, action)) return true;
  }

  return false;
}

async function pasteSearchKeyword(cfg = {}, deviceId) {
  const keyword = normalizeInputText(cfg.currentSearchKeyword || getSearchKeyword(cfg, deviceId));
  if (!keyword) {
    log(deviceId, "Setup: empty search keyword");
    return true;
  }

  log(deviceId, "วางคำค้นหา");

  try {
    const ok = await setFocusedEditText(deviceId, keyword, {
      force: true,
      clear: true,
      attempts: 2,
      verify: false,
      allowUnreadableText: true,
    });
    if (ok) return true;
  } catch (err) {
    log(deviceId, `Setup: Appium text input fallback (${err?.message || err})`);
  }

  await inputTextLikeCaption(deviceId, keyword);
  return true;
}

async function pressSearchEnter(cfg = {}, deviceId) {
  await runMappedAction({
    cfg,
    deviceId,
    flowName: "setup",
    stepKey: "beforeSubmitSearch",
    label: "Setup STEP 4: before submit search",
  });

  log(deviceId, "กด Enter");
  await enter(deviceId);
  return true;
}

async function openTikTok(cfg = {}, deviceId) {
  log(deviceId, "Open TikTok");

  await runMappedAction({
    cfg,
    deviceId,
    flowName: "common",
    stepKey: "beforeOpenTikTok",
    label: "Open TikTok: before",
  });

  if (isStopRequested(deviceId)) return false;

  await adb(deviceId, [
    "shell",
    "monkey",
    "-p",
    TIKTOK_PKG,
    "-c",
    "android.intent.category.LAUNCHER",
    "1",
  ]);

  const opened = await waitForPackage(deviceId, TIKTOK_PKG, cfg.openTikTokTimeout || 10000);
  if (!opened) throw new Error("TikTok did not open");

  return waitForStep(deviceId, cfg.delayLong ?? 1300);
}

async function openRandomClipFromTop4(deviceId, cfg = {}) {
  return runMappedAction({
    cfg,
    deviceId,
    flowName: "setup",
    stepKey: "openResultClip",
    label: "Setup: open one result clip",
    fallback: openResultClipFallback,
    required: true,
  });
}

async function doSetup(cfg = {}, deviceId, skipOpenApp = false) {
  log(deviceId, "Setup: start");

  if (!skipOpenApp) {
    const opened = await openTikTok(cfg, deviceId);
    if (!opened) return { skipRemainingF1: true, reason: "open-tiktok-stopped" };
  }

  const keyword = getSearchKeyword(cfg, deviceId);
  if (keyword) log(deviceId, `Setup: keyword = ${keyword}`);
  const runCfg = {
    ...cfg,
    currentSearchKeyword: keyword,
  };

  const ok = await runStepSequence({
    cfg: runCfg,
    deviceId,
    flowName: "setup",
    steps: [
      { key: "openSearch", label: "Setup STEP 1: open search page", fallback: SETUP_OPEN_SEARCH_ACTION },
      { key: "focusSearch", label: "Setup STEP 2: search input ready", fallback: { type: "wait", ms: 300 } },
      { key: "typeSearch", label: "Setup STEP 3: paste search keyword", fallback: pasteSearchKeyword, required: true },
      { key: "submitSearch", label: "Setup STEP 4: press enter", fallback: pressSearchEnter, required: true, delayMs: runCfg.searchResultsDelayMs ?? 1500 },
      { key: "openMore", label: "Setup STEP 5: open more menu", fallback: SETUP_OPEN_MORE_ACTION, required: true },
      { key: "openFilter", label: "Setup STEP 6: open filter", fallback: SETUP_OPEN_FILTER_ACTION, required: true },
      { key: "chooseThisWeek", label: "Setup STEP 7: choose this week", fallback: SETUP_CHOOSE_THIS_WEEK_ACTION, required: true },
      { key: "applyFilter", label: "Setup STEP 8: apply filter", fallback: SETUP_APPLY_FILTER_ACTION, required: true, delayMs: runCfg.searchResultsDelayMs ?? 1500 },
      { key: "openResultClip", label: "Setup STEP 9: open result clip", fallback: openResultClipFallback, required: true },
    ],
  });

  if (!ok) return { skipRemainingF1: true, reason: "setup-stopped" };

  await runMappedAction({
    cfg: runCfg,
    deviceId,
    flowName: "setup",
    stepKey: "verifyReady",
    label: "Setup STEP 10: verify ready page",
  });

  log(deviceId, "Setup: ready");
  return { ok: true };
}

module.exports = {
  doSetup,
  openTikTok,
  waitForPackage,
  openRandomClipFromTop4,
  openResultClipFallback,
  pasteSearchKeyword,
  pressSearchEnter,
  dumpXml,
};
