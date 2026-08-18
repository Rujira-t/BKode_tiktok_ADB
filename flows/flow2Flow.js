const { cleanup } = require("./cleanupFlow");
const { tap } = require("../core/device");
const { dumpXml, extractNodes, inferScreenFromNodes } = require("../core/ui");
const ui2 = require("../core/ui2Automate");
const {
  log,
  runMappedAction,
  runStepSequence,
  waitForStep,
  isStopRequested,
} = require("./flowRuntime");
const { openTikTok } = require("./setupFlow");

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

const OPEN_PROFILE_TAB_ACTION = tapWithFallback(
  [
    {
      resourceId: "com.ss.android.ugc.trill:id/o76",
      desc: "โปรไฟล์",
      className: "android.widget.FrameLayout",
      clickable: true,
      enabled: true,
    },
    {
      resourceId: "com.ss.android.ugc.trill:id/o76",
      clickable: true,
      enabled: true,
    },
    {
      desc: "โปรไฟล์",
      className: "android.widget.FrameLayout",
      clickable: true,
      enabled: true,
    },
  ],
  648,
  1457,
  { x: 0.9, y: 0.9106 }
);

const OPEN_FOLLOWING_TAB_ACTION = tapWithFallback(
  [
    {
      resourceId: "com.ss.android.ugc.trill:id/shq",
      text: "กำลังติดตาม",
      className: "android.widget.TextView",
      enabled: true,
    },
    {
      text: "กำลังติดตาม",
      className: "android.widget.TextView",
      enabled: true,
    },
  ],
  86,
  379,
  { x: 0.1194, y: 0.2369 }
);

const OPEN_PICKED_FOLLOWING_LIST_ACTION = OPEN_FOLLOWING_TAB_ACTION;

const TAP_FOLLOW_IN_LIST_ACTION = tapWithFallback(
  [
    {
      resourceId: "com.ss.android.ugc.trill:id/thb",
      text: "ติดตาม",
      className: "android.widget.Button",
      clickable: true,
      enabled: true,
    },
    {
      resourceId: "com.ss.android.ugc.trill:id/thb",
      className: "android.widget.Button",
      clickable: true,
      enabled: true,
    },
    {
      text: "ติดตาม",
      className: "android.widget.Button",
      clickable: true,
      enabled: true,
    },
  ],
  600,
  453,
  { x: 0.8333, y: 0.2831 }
);

const SCROLL_FOLLOWING_LIST_ACTION = {
  type: "swipeRatio",
  x1: 0.5,
  y1: 0.78,
  x2: 0.5,
  y2: 0.35,
  ms: 450,
};

const PICK_FOLLOWING_ROW_POINTS = [
  { x: 293, y: 505 },
  { x: 180, y: 505 },
  { x: 293, y: 649 },
  { x: 180, y: 649 },
];

function chooseVisibleIndex(length = 0, cfg = {}) {
  if (length <= 0) return -1;

  const index = Number(cfg.flow2PickFollowingRowIndex);
  if (Number.isInteger(index) && index >= 0) {
    return Math.min(index, length - 1);
  }

  return Math.floor(Math.random() * length);
}

function chooseFallbackPoint(points = [], cfg = {}) {
  if (!points.length) return null;

  const rowIndex = chooseVisibleIndex(Math.ceil(points.length / 2), cfg);
  return points[Math.min(rowIndex * 2, points.length - 1)] || points[0];
}

function pickFollowingRow(rows = [], cfg = {}) {
  if (!rows.length) return null;

  const visibleLimit = Math.max(1, Number(cfg.flow2PickVisibleRows || 4));
  const visibleRows = rows.slice(0, visibleLimit);
  return visibleRows[chooseVisibleIndex(visibleRows.length, cfg)] || visibleRows[0];
}

function getFollowingRowCandidates(xml = "") {
  const nodes = extractNodes(xml);
  const screen = inferScreenFromNodes(nodes, { width: 720, height: 1600 });
  const minWidth = Math.max(560, screen.width * 0.75);

  const rows = nodes
    .filter((node) => {
      const b = node.bounds;
      if (!b) return false;
      if (node.className !== "android.widget.LinearLayout") return false;
      if (!node.clickable || !node.enabled) return false;
      if (b.width < minWidth) return false;
      if (b.height < 90 || b.height > 190) return false;
      if (b.y1 < 380 || b.y2 > screen.height - 80) return false;
      return true;
    })
    .sort((a, b) => a.bounds.y1 - b.bounds.y1);

  const deduped = [];
  for (const row of rows) {
    const exists = deduped.some((item) => Math.abs(item.bounds.y1 - row.bounds.y1) < 12);
    if (!exists) deduped.push(row);
  }

  return deduped;
}

async function getUi2FollowingRows(deviceId, cfg = {}) {
  const driver = await ui2.getUi2Driver(deviceId, UI2_TAP_OPTIONS).catch(() => null);
  if (!driver) return [];

  const screen = await driver.getWindowSize().catch(() => ({ width: 720, height: 1600 }));
  const elements = await ui2.findUi2Elements(
    deviceId,
    {
      className: "android.widget.LinearLayout",
      clickable: true,
      enabled: true,
    },
    UI2_TAP_OPTIONS
  );

  const minWidth = Math.max(280, Number(screen.width || 720) * 0.65);
  const topLimit = Number(screen.height || 1600) * 0.23;
  const bottomLimit = Number(screen.height || 1600) * 0.96;
  const rows = [];

  for (const element of elements) {
    const rect = await element.getRect().catch(() => null);
    if (!rect) continue;

    const width = Number(rect.width || 0);
    const height = Number(rect.height || 0);
    const y = Number(rect.y || 0);
    const bottom = y + height;

    if (width < minWidth) continue;
    if (height < 70 || height > 220) continue;
    if (y < topLimit || bottom > bottomLimit) continue;

    rows.push({ element, rect });
  }

  rows.sort((a, b) => Number(a.rect.y || 0) - Number(b.rect.y || 0));

  const deduped = [];
  for (const row of rows) {
    const exists = deduped.some((item) => Math.abs(Number(item.rect.y || 0) - Number(row.rect.y || 0)) < 12);
    if (!exists) deduped.push(row);
  }

  const visibleLimit = Math.max(1, Number(cfg.flow2PickVisibleRows || 4));
  return deduped.slice(0, visibleLimit);
}

async function pickFollowingAccountWithUi2(cfg = {}, deviceId) {
  try {
    const rows = await getUi2FollowingRows(deviceId, cfg);
    if (!rows.length) return false;

    const row = rows[chooseVisibleIndex(rows.length, cfg)] || rows[0];
    if (!row?.rect) return false;

    const x = Math.round(Number(row.rect.x || 0) + Number(row.rect.width || 0) * 0.4);
    const y = Math.round(Number(row.rect.y || 0) + Number(row.rect.height || 0) / 2);

    await tap(deviceId, x, y);
    return true;
  } catch (err) {
    return false;
  }
}

async function pickFollowingAccountFallback(cfg = {}, deviceId) {
  if (await pickFollowingAccountWithUi2(cfg, deviceId)) {
    return true;
  }

  const xml = await dumpXml(deviceId).catch(() => "");
  const rows = getFollowingRowCandidates(xml);
  const row = pickFollowingRow(rows, cfg);

  if (row?.bounds) {
    const x = Math.round(row.bounds.x1 + row.bounds.width * 0.4);
    return tap(deviceId, x, row.bounds.cy).then(() => true).catch(() => false);
  }

  const point = chooseFallbackPoint(PICK_FOLLOWING_ROW_POINTS, cfg);
  if (!point) return false;
  return tap(deviceId, point.x, point.y).then(() => true).catch(() => false);
}

async function stepOpenTikTok(cfg = {}, deviceId) {
  return openTikTok(cfg, deviceId);
}

async function openBottomProfileTab(deviceId, cfg = {}) {
  return runMappedAction({
    cfg,
    deviceId,
    flowName: "flow2",
    stepKey: "openProfileTab",
    label: "F2 STEP 2: open profile tab",
    fallback: OPEN_PROFILE_TAB_ACTION,
    required: true,
  });
}

async function tapFollowingTab(deviceId, cfg = {}) {
  return runMappedAction({
    cfg,
    deviceId,
    flowName: "flow2",
    stepKey: "openFollowingTab",
    label: "F2 STEP 3: open following tab",
    fallback: OPEN_FOLLOWING_TAB_ACTION,
    required: true,
  });
}

async function tapRandomFollowingRow(deviceId, cfg = {}) {
  return runMappedAction({
    cfg,
    deviceId,
    flowName: "flow2",
    stepKey: "pickFollowingAccount",
    label: "F2 STEP 4: pick following account",
    fallback: pickFollowingAccountFallback,
    required: true,
  });
}

async function waitRandomAccountProfile(deviceId, cfg = {}) {
  return runMappedAction({
    cfg,
    deviceId,
    flowName: "flow2",
    stepKey: "verifyPickedProfile",
    label: "F2 STEP 5: verify picked profile",
  });
}

async function openSelectedProfileFollowingList(deviceId, cfg = {}) {
  return runMappedAction({
    cfg,
    deviceId,
    flowName: "flow2",
    stepKey: "openPickedFollowingList",
    label: "F2 STEP 6: open picked account following list",
    fallback: OPEN_PICKED_FOLLOWING_LIST_ACTION,
    required: true,
  });
}

async function tapFollow(deviceId, cfg = {}) {
  return runMappedAction({
    cfg,
    deviceId,
    flowName: "flow2",
    stepKey: "tapFollow",
    label: "F2 STEP 7: tap follow",
  });
}

async function tapOnlyFollowButtonsInList(deviceId, cfg = {}) {
  const targetCount = Math.max(0, Number(cfg.flow2AddCount || 0));
  const total = targetCount || 1;
  const scrollEvery = Math.max(
    0,
    Number(cfg.flow2ScrollEvery || cfg.flow2VisibleFollowClicksBeforeScroll || 5)
  );

  for (let index = 1; index <= total; index += 1) {
    if (isStopRequested(deviceId)) return false;

    const ok = await runMappedAction({
      cfg,
      deviceId,
      flowName: "flow2",
      stepKey: "tapFollowInList",
      label: `F2 STEP 7: tap follow in list ${index}/${total}`,
      fallback: TAP_FOLLOW_IN_LIST_ACTION,
      required: true,
    });

    if (!ok) return false;
    if (!(await waitForStep(deviceId, cfg.flow2FollowDelayMs ?? cfg.delayMed ?? 800))) return false;

    if (scrollEvery > 0 && index < total && index % scrollEvery === 0) {
      await runMappedAction({
        cfg,
        deviceId,
        flowName: "flow2",
        stepKey: "scrollFollowingList",
        label: "F2 STEP 8: scroll following list",
        fallback: SCROLL_FOLLOWING_LIST_ACTION,
      });
      if (!(await waitForStep(deviceId, cfg.flow2ScrollDelayMs ?? cfg.delayMed ?? 800))) return false;
    }
  }

  return true;
}

async function doFlow2(cfg = {}, deviceId) {
  const roundIndex = Number(cfg.flow2RoundIndex || 1);
  const roundTotal = Number(cfg.flow2RoundTotal || 1);
  const maxRetry = Math.max(0, Number(cfg.flow2MaxRetry || 0));

  log(deviceId, `F2: start round ${roundIndex}/${roundTotal}`);

  for (let retry = 0; retry <= maxRetry; retry += 1) {
    if (isStopRequested(deviceId)) return false;
    if (retry > 0) log(deviceId, `F2: retry ${retry}/${maxRetry}`);

    const opened = await stepOpenTikTok(cfg, deviceId);
    if (!opened) return false;

    const picked = await runStepSequence({
      cfg,
      deviceId,
      flowName: "flow2",
      steps: [
        { key: "openProfileTab", label: "F2 STEP 2: open profile tab", fallback: OPEN_PROFILE_TAB_ACTION, required: true },
        { key: "openFollowingTab", label: "F2 STEP 3: open following tab", fallback: OPEN_FOLLOWING_TAB_ACTION, required: true },
        { key: "pickFollowingAccount", label: "F2 STEP 4: pick following account", fallback: pickFollowingAccountFallback, required: true, delayMs: cfg.flow2AfterPickDelayMs ?? 1500 },
      ],
    });

    if (!picked) {
      if (retry < maxRetry) {
        log(deviceId, "F2: cleanup before retry");
        await cleanup(cfg, deviceId);
        continue;
      }
      break;
    }

    const ok = await runStepSequence({
      cfg,
      deviceId,
      flowName: "flow2",
      steps: [
        { key: "verifyPickedProfile", label: "F2 STEP 5: verify picked profile" },
        { key: "openPickedFollowingList", label: "F2 STEP 6: open picked account following list", fallback: OPEN_PICKED_FOLLOWING_LIST_ACTION, required: true },
      ],
    });

    if (ok && (await tapOnlyFollowButtonsInList(deviceId, cfg))) {
      log(deviceId, `F2: done round ${roundIndex}/${roundTotal}`);
      return true;
    }

    if (retry < maxRetry) {
      log(deviceId, "F2: cleanup before retry");
      await cleanup(cfg, deviceId);
    }
  }

  log(deviceId, `F2: failed round ${roundIndex}/${roundTotal}`);
  return false;
}

module.exports = {
  doFlow2,
  openBottomProfileTab,
  tapFollowingTab,
  tapRandomFollowingRow,
  getFollowingRowCandidates,
  pickFollowingAccountFallback,
  waitRandomAccountProfile,
  openSelectedProfileFollowingList,
  tapFollow,
  tapOnlyFollowButtonsInList,
};
