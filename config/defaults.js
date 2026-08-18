const { getPostAssetsDir } = require("../appPaths");

const MINUTE = 60 * 1000;

const DEFAULT_TAP_POINTS = {
  // เก็บเป็น ratio แทน pixel เพื่อให้ fallback ปรับตามจอจริงได้
  searchBtn: { rx: 0.92, ry: 0.08 },
  followBackTopic: { rx: 0.33, ry: 0.14 },
  moreBtn: { rx: 0.92, ry: 0.08 },
  filterBtn: { rx: 0.20, ry: 0.82 },
  thisWeekBtn: { rx: 0.81, ry: 0.91 },
  applyBtn: { rx: 0.88, ry: 0.39 },
  firstCard: { rx: 0.25, ry: 0.35 },
  followBtn: { rx: 0.27, ry: 0.37 },
};

const DEFAULT_SWIPE_POINTS = {
  left: { rx1: 0.99, ry1: 0.53, rx2: 0.01, ry2: 0.53, ms: 800 },
  up: { rx1: 0.50, ry1: 0.79, rx2: 0.50, ry2: 0.23, ms: 350 },
};

const DEFAULTS = {
  // Main loop
  loops: 3,
  rounds: 2,
  waitAfterLoop: 20000,
  waitBeforeSwitch: 0,
  accountsRaw: "",

  // Flow mode
  runF1: true,
  runF2: false,
  flowOrderMode: "sequence",

  // Warmup
  warmupMinutes: 0,
  minWatchSeconds: 10,
  maxWatchSeconds: 30,

  // Delay
  delayShort: 500,
  delayMed: 800,
  delayLong: 1300,

  // Text inputs
  commentRaw: "",
  searchRaw: "เพื่อนช่วยเพื่อน\nติดตามมาติดตามกลับ",

  // Flow 2
  flow2AddCount: 10,
  flow2Rounds: 1,
  flow2WaitNextRoundMs: 10 * MINUTE,
  waitAfterF1ToF2Ms: 3 * MINUTE,

  // Post media
  timezone: "Asia/Bangkok",
  postMediaDir: getPostAssetsDir(),
  postRemoteDir: "/sdcard/DCIM/Camera",
  postGalleryPickStrategy: "latest-first",

  // Post delay / timeout
  postCreateDelay: 1200,
  postUploadDelay: 1400,
  postPickDelay: 1200,
  postNextDelay: 1800,
  postEditorReadyTimeout: 35000,
  postAutoCutTimeout: 60000,
  postCaptionDelay: 1000,
  postPublishTimeout: 180000,
  postPublishWaitAfterTapMs: 15000,
  postPublishFlowTimeoutMs: 60000,
  postProcessingPollMs: 1500,
  postUploadScreenTimeout: 12000,
  postMediaPickerTimeout: 15000,
  startAllDeviceDelayMs: 3500,
  postPublishRetryAfterMs: 20000,
  postPublishMaxRetaps: 2,

  // Post behavior
  postReturnToNormalLoop: true,
  postReturnWaitMs: 0,

  // Coordinates
  tap: DEFAULT_TAP_POINTS,
  swipe: DEFAULT_SWIPE_POINTS,
};

function toNumber(value, fallback) {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function mergeCfg(body = {}) {
  const hasBodyField = (field) => Object.prototype.hasOwnProperty.call(body, field);

  return {
    ...DEFAULTS,
    ...body,

    commentRaw: hasBodyField("commentRaw") ? body.commentRaw : DEFAULTS.commentRaw,
    searchRaw: hasBodyField("searchRaw") ? body.searchRaw : DEFAULTS.searchRaw,

    postReturnWaitMs: toNumber(
      body.postReturnWaitMs,
      DEFAULTS.postReturnWaitMs
    ),

    tap: {
      ...DEFAULTS.tap,
      ...(body.tap || {}),
    },

    swipe: {
      ...DEFAULTS.swipe,
      ...(body.swipe || {}),
    },
  };
}

module.exports = {
  DEFAULTS,
  mergeCfg,
};
