const {
  dumpXml,
  findBestNode,
} = require("../core/ui");
const {
  ensureDeviceState,
  executeAction,
  log,
  runMappedAction,
  runStepSequence,
  waitForStep,
  isStopRequested,
} = require("./flowRuntime");
const {
  inputTextLikeCaption,
  normalizeInputText,
  setFocusedEditText,
} = require("../core/textInput");
const ui2 = require("../core/ui2Automate");

const UI2_TAP_OPTIONS = {
  force: true,
  timeoutMs: 2500,
  mustBeDisplayed: true,
};

const FOLLOW_ICON_SELECTORS = [
  {
    resourceId: "com.ss.android.ugc.trill:id/ife",
    descContains: "ติดตาม",
    className: "android.widget.Button",
    clickable: true,
    enabled: true,
  },
  {
    resourceId: "com.ss.android.ugc.trill:id/ife",
    className: "android.widget.Button",
    clickable: true,
    enabled: true,
  },
];

const OPEN_PROFILE_ACTION = {
  type: "firstSuccess",
  actions: [
    {
      type: "ui2TapAny",
      selectors: [
        {
          resourceId: "com.ss.android.ugc.trill:id/user_avatar",
          descContains: "โปรไฟล์",
          className: "android.widget.ImageView",
          clickable: true,
          enabled: true,
        },
        {
          resourceId: "com.ss.android.ugc.trill:id/user_avatar",
          className: "android.widget.ImageView",
          clickable: true,
          enabled: true,
        },
      ],
      options: UI2_TAP_OPTIONS,
    },
    { type: "tap", x: 660, y: 650 },
    { type: "tapRatio", x: 0.9167, y: 0.4063 },
  ],
};

const NEXT_CLIP_ACTION = {
  type: "swipeRatio",
  x1: 0.5,
  y1: 0.78,
  x2: 0.5,
  y2: 0.24,
  ms: 450,
};

const TAP_PROFILE_FOLLOW_ACTION = {
  type: "firstSuccess",
  actions: [
    {
      type: "ui2TapAny",
      selectors: [
        {
          resourceId: "com.ss.android.ugc.trill:id/ff8",
          text: "ติดตาม",
          className: "android.widget.TextView",
          enabled: true,
        },
        {
          resourceId: "com.ss.android.ugc.trill:id/ff8",
          enabled: true,
        },
        {
          text: "ติดตาม",
          className: "android.widget.TextView",
          enabled: true,
          minRx: 0,
          maxRx: 0.5,
          minRy: 0.2,
          maxRy: 0.45,
        },
      ],
      options: UI2_TAP_OPTIONS,
    },
    { type: "tap", x: 164, y: 460 },
    { type: "tapRatio", x: 0.2278, y: 0.2875 },
  ],
};

const RETURN_TO_VIDEO_ACTION = {
  type: "back",
};

const COMMENT_INPUT_ACTION = {
  type: "firstSuccess",
  actions: [
    {
      type: "ui2TapAny",
      selectors: [
        {
          resourceId: "com.ss.android.ugc.trill:id/eea",
          className: "android.widget.EditText",
          clickable: true,
          enabled: true,
        },
        {
          resourceId: "com.ss.android.ugc.trill:id/eea",
          className: "android.widget.EditText",
          enabled: true,
        },
      ],
      options: UI2_TAP_OPTIONS,
    },
    { type: "tap", x: 368, y: 1446 },
    { type: "tapRatio", x: 0.5111, y: 0.9038 },
  ],
};

const SEND_COMMENT_ACTION = {
  type: "firstSuccess",
  actions: [
    {
      type: "ui2TapAny",
      selectors: [
        {
          resourceId: "com.ss.android.ugc.trill:id/cxl",
          className: "android.widget.Button",
          clickable: true,
          enabled: true,
        },
        {
          resourceId: "com.ss.android.ugc.trill:id/cxl",
          descMatches: "@\\d+",
          className: "android.widget.Button",
          clickable: true,
          enabled: true,
        },
      ],
      options: UI2_TAP_OPTIONS,
    },
    { type: "tap", x: 644, y: 948 },
    { type: "tapRatio", x: 0.8944, y: 0.5925 },
  ],
};

const PROFILE_FOLLOW_TEXT_SELECTOR = {
  resourceId: "com.ss.android.ugc.trill:id/ff8",
  text: "ติดตาม",
  className: "android.widget.TextView",
  enabled: true,
};

const PROFILE_NO_FOLLOW_TEXTS = [
  "ข้อความ",
  "กำลังติดตาม",
  "เพื่อน",
];

function parseComments(raw = "") {
  return String(raw || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function pickComment(comments = []) {
  if (!comments.length) return "";
  return comments[Math.floor(Math.random() * comments.length)];
}

async function hasFollowIconOnVideo(deviceId) {
  return ui2.ui2ExistsAny(deviceId, FOLLOW_ICON_SELECTORS, {
    ...UI2_TAP_OPTIONS,
    timeoutMs: 1200,
  });
}

function resetCurrentProfileState(deviceId) {
  const state = ensureDeviceState(deviceId);
  state.f1ProfileOpened = false;
  state.f1SkipCurrentProfile = false;
  state.f1FollowTapped = false;
  return state;
}

async function getProfileFollowState(deviceId) {
  const hasFollowText = await ui2.ui2Exists(deviceId, PROFILE_FOLLOW_TEXT_SELECTOR, {
    ...UI2_TAP_OPTIONS,
    timeoutMs: 1200,
  });

  if (hasFollowText) return "can-follow";

  const hasNoFollowText = await ui2.ui2ExistsAny(
    deviceId,
    PROFILE_NO_FOLLOW_TEXTS.map((text) => ({
      resourceId: "com.ss.android.ugc.trill:id/ff8",
      text,
      className: "android.widget.TextView",
      enabled: true,
    })),
    {
      ...UI2_TAP_OPTIONS,
      timeoutMs: 800,
    }
  );

  if (hasNoFollowText) return "skip";

  const xml = await dumpXml(deviceId).catch(() => "");
  const followNode = findBestNode(xml, PROFILE_FOLLOW_TEXT_SELECTOR);
  if (followNode) return "can-follow";

  const noFollowNode = findBestNode(xml, {
    resourceId: "com.ss.android.ugc.trill:id/ff8",
    textIn: PROFILE_NO_FOLLOW_TEXTS,
    className: "android.widget.TextView",
    enabled: true,
  });

  return noFollowNode ? "skip" : "unknown";
}

async function openProfileFromVideo(deviceId, cfg = {}, options = {}) {
  const state = resetCurrentProfileState(deviceId);
  const flowName = options.flowName || "loop";
  const label = options.label || "F1 STEP 3: open profile";

  const ok = await runMappedAction({
    cfg,
    deviceId,
    flowName,
    stepKey: "openProfile",
    label,
    fallback: OPEN_PROFILE_ACTION,
    required: true,
  });

  state.f1ProfileOpened = ok === true;
  return ok;
}

async function tapFollowFromProfile(deviceId, cfg = {}, options = {}) {
  const state = ensureDeviceState(deviceId);
  if (state.f1SkipCurrentProfile || !state.f1ProfileOpened) return true;

  state.f1FollowTapped = false;

  const followState = await getProfileFollowState(deviceId);
  if (followState === "skip") {
    log(deviceId, "F1: skip follow because profile is already connected");
    return true;
  }

  if (followState !== "can-follow") {
    log(deviceId, "F1: skip follow because follow button is not ready");
    return true;
  }

  const ok = await runMappedAction({
    cfg,
    deviceId,
    flowName: options.flowName || "loop",
    stepKey: "tapFollow",
    label: options.label || "F1 STEP 4: tap follow",
    fallback: TAP_PROFILE_FOLLOW_ACTION,
    required: true,
  });

  state.f1FollowTapped = ok === true;
  return ok;
}

async function returnToVideoFromProfile(deviceId, cfg = {}, options = {}) {
  const state = ensureDeviceState(deviceId);
  if (state.f1SkipCurrentProfile || !state.f1ProfileOpened) return true;

  return runMappedAction({
    cfg,
    deviceId,
    flowName: options.flowName || "loop",
    stepKey: "returnVideo",
    label: options.label || "F1 STEP 5: return to video",
    fallback: RETURN_TO_VIDEO_ACTION,
    required: true,
  });
}

async function goNextClip(deviceId, cfg = {}, options = {}) {
  return runMappedAction({
    cfg,
    deviceId,
    flowName: options.flowName || "loop",
    stepKey: "nextClip",
    label: options.label || "F1 STEP 6: next clip",
    fallback: NEXT_CLIP_ACTION,
    required: true,
  });
}

async function typeCommentText(deviceId, value, cfg = {}) {
  const text = normalizeInputText(value);
  if (!text) return true;

  try {
    const ok = await setFocusedEditText(deviceId, text, {
      force: true,
      clear: true,
      attempts: 2,
      verify: false,
      allowUnreadableText: true,
    });
    if (ok) return true;
  } catch (err) {
    log(deviceId, `F1 comment: text input fallback (${err?.message || err})`);
  }

  await inputTextLikeCaption(deviceId, text);
  return true;
}

async function closeCommentComposerIfOpen(deviceId, cfg = {}) {
  const sendStillVisible = await ui2.ui2Exists(deviceId, {
    resourceId: "com.ss.android.ugc.trill:id/cxl",
    className: "android.widget.Button",
    enabled: true,
  }, {
    ...UI2_TAP_OPTIONS,
    timeoutMs: 700,
  });

  if (!sendStillVisible) return true;

  return executeAction(deviceId, cfg, { type: "back" });
}

async function warmupFirstClipProfileSwipe(deviceId, cfg = {}) {
  const opened = await openProfileFromVideo(deviceId, cfg, {
    flowName: "loop.firstClip",
    label: "F1 first clip: open profile",
  });
  if (!opened) return false;

  const returned = await returnToVideoFromProfile(deviceId, cfg, {
    flowName: "loop.firstClip",
    label: "F1 first clip: return to video",
  });
  if (!returned) return false;

  return goNextClip(deviceId, cfg, {
    flowName: "loop.firstClip",
    label: "F1 first clip: next clip",
  });
}

async function followFromProfileFlow(deviceId, cfg = {}) {
  const opened = await openProfileFromVideo(deviceId, cfg, {
    flowName: "loop.follow",
    label: "F1 follow: open profile",
  });
  if (!opened) return false;

  const followed = await tapFollowFromProfile(deviceId, cfg, {
    flowName: "loop.follow",
    label: "F1 follow: tap follow",
  });
  if (!followed) return false;

  return returnToVideoFromProfile(deviceId, cfg, {
    flowName: "loop.follow",
    label: "F1 follow: return to video",
  });
}

async function commentVideo(deviceId, text, cfg = {}) {
  const comment = normalizeInputText(text);
  if (!comment) {
    log(deviceId, "F1 comment: skipped because comment text is empty");
    return true;
  }

  log(deviceId, `F1 comment: ${comment}`);
  const ok = await runStepSequence({
    cfg,
    deviceId,
    flowName: "loop.comment",
    steps: [
      { key: "openComment", label: "F1 comment: open comment box", fallback: COMMENT_INPUT_ACTION, required: true, delayMs: cfg.commentInputDelayMs ?? 500 },
      { key: "typeComment", label: "F1 comment: paste comment", fallback: () => typeCommentText(deviceId, comment, cfg), required: true, delayMs: cfg.commentTypeDelayMs ?? 500 },
      { key: "sendComment", label: "F1 comment: send comment", fallback: SEND_COMMENT_ACTION, required: true, delayMs: cfg.commentAfterSendDelayMs ?? 700 },
      { key: "closeComment", label: "F1 comment: close comment box", fallback: () => closeCommentComposerIfOpen(deviceId, cfg) },
    ],
  });

  return ok;
}

async function doLoop(cfg = {}, deviceId) {
  const totalChecks = Math.max(1, Number(cfg.loops || 1));
  const comments = parseComments(cfg.commentRaw);
  let checked = 0;
  let followSuccess = 0;

  log(deviceId, `F1 loop: start (${totalChecks} round(s))`);

  await warmupFirstClipProfileSwipe(deviceId, cfg);

  while (checked < totalChecks) {
    if (isStopRequested(deviceId)) {
      log(deviceId, "F1 loop: stopped");
      return { stopped: true, checked, followSuccess };
    }

    checked += 1;
    log(deviceId, `F1 loop: round ${checked}/${totalChecks}`);

    const ok = await runStepSequence({
      cfg,
      deviceId,
      flowName: "loop",
      steps: [
        { key: "verifyVideo", label: "F1 STEP 1: verify video page" },
        { key: "checkContent", label: "F1 STEP 2: check content type" },
      ],
    });

    if (!ok) return { stopped: true, checked, followSuccess };

    if (!(await openProfileFromVideo(deviceId, cfg))) {
      return { stopped: true, checked, followSuccess };
    }

    const state = ensureDeviceState(deviceId);
    if (!state.f1SkipCurrentProfile) {
      if (!(await tapFollowFromProfile(deviceId, cfg))) {
        return { stopped: true, checked, followSuccess };
      }
      const afterFollowState = ensureDeviceState(deviceId);
      if (afterFollowState.f1FollowTapped) followSuccess += 1;

      if (!(await waitForStep(deviceId, cfg.followAfterTapDelayMs ?? 500))) {
        return { stopped: true, checked, followSuccess };
      }

      if (!(await returnToVideoFromProfile(deviceId, cfg))) {
        return { stopped: true, checked, followSuccess };
      }

      const comment = pickComment(comments);
      await commentVideo(deviceId, comment, cfg);
    }

    await goNextClip(deviceId, cfg);

    if (!(await waitForStep(deviceId, cfg.delayMed ?? 800))) {
      return { stopped: true, checked, followSuccess };
    }
  }

  log(deviceId, `F1 loop: done (${followSuccess}/${totalChecks})`);
  return {
    finished: true,
    checked,
    totalChecks,
    followSuccess,
  };
}

module.exports = {
  doLoop,
  commentVideo,
  followFromProfileFlow,
  goNextClip,
  hasFollowIconOnVideo,
  openProfileFromVideo,
  returnToVideoFromProfile,
  tapFollowFromProfile,
  typeCommentText,
  warmupFirstClipProfileSwipe,
};
