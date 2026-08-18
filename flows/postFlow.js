const { cleanup } = require("./cleanupFlow");
const { openVpn } = require("./vpnFlow");
const { openTikTok } = require("./setupFlow");
const { home } = require("../core/device");
const { postMediaFlow } = require("./postMediaFlow");
const { postCaptionFlow } = require("./postCaptionFlow");
const { postPublishFlow } = require("./postPublishFlow");
const { postCleanupMediaFlow } = require("./postCleanupMediaFlow");
const { recoverPostFailure } = require("./postRecoveryFlow");
const {
  pickMediaForDevice,
  pushMediaToDevice,
} = require("../services/postMediaService");
const { appendPostHistory } = require("../services/postHistoryService");
const {
  ensureDeviceState,
  log,
  isStopRequested,
} = require("./flowRuntime");

function setPostingState(deviceId, payload = {}) {
  const state = ensureDeviceState(deviceId);
  Object.assign(state, payload);
  return state;
}

function getCaptionFromSchedule(schedule = {}, cfg = {}) {
  if (Object.prototype.hasOwnProperty.call(cfg, "captionRaw")) {
    return String(cfg.captionRaw || "").trim();
  }

  if (Object.prototype.hasOwnProperty.call(cfg, "captionText")) {
    return String(cfg.captionText || "").trim();
  }

  return String(schedule.captionText || "").trim();
}

function hasPostUiMap(cfg = {}) {
  return true;
}

function getPositiveNumber(value, fallback) {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? num : fallback;
}

function getPostErrorText(err) {
  const message = String(err?.message || err || "").trim();

  if (!message || message === "stopped") return "";
  if (/device_media_already_used|no_new_media_available_for_round|round_media_already_used/i.test(message)) {
    return "ไม่มีไฟล์ใหม่ให้โพสต์";
  }
  if (/ไม่พบไฟล์ที่เลือกไว้|ไม่พบไฟล์ที่เลือกไว้ในโฟลเดอร์โพสต์/i.test(message)) {
    return "ไม่พบไฟล์ที่เลือกไว้";
  }
  if (/No .* files found in:/i.test(message)) {
    return "ไม่มีไฟล์ในโฟลเดอร์โพสต์";
  }
  if (/Local file not found/i.test(message)) {
    return "ไม่พบไฟล์ต้นทาง";
  }
  if (/Push finished but remote file not found/i.test(message)) {
    return "ส่งไฟล์เข้าเครื่องไม่สำเร็จ";
  }
  if (/เลือกไฟล์\s*ไม่สำเร็จ|first media not found/i.test(message)) {
    return "ไม่พบไฟล์แรก";
  }
  if (/caption .*empty|caption verification failed|caption input failed/i.test(message)) {
    return "วางแคปชั่นไม่สำเร็จ";
  }
  if (/post button|still on caption screen|publish/i.test(message)) {
    return "กดโพสต์ไม่สำเร็จ";
  }
  if (/timeout/i.test(message)) {
    return "ขั้นตอนใช้เวลานานเกินไป";
  }

  return `สาเหตุ: ${message}`;
}

function isNoNewMediaError(err) {
  const message = String(err?.message || err || "").trim();
  return /device_media_already_used|no_new_media_available_for_round|round_media_already_used/i.test(message);
}

function shouldRecoverPostFailure({ failedStep = "", pushedMedia = null } = {}) {
  if (pushedMedia?.remotePath) return true;
  return ["open-tiktok", "post-media", "caption", "publish"].includes(String(failedStep || ""));
}

function buildMediaPickOptions({ cfg = {}, schedule = {}, deviceId, roundId }) {
  return {
    deviceId,
    roundId,
    mediaDir: schedule.mediaDir || cfg.postMediaDir,
    mediaType: schedule.mediaType || cfg.mediaType || cfg.postMediaType || "auto",
    selectionMode: schedule.selectionMode || cfg.postSelectionMode || "shuffle_per_cycle",
    selectedMediaOrder: Array.isArray(schedule.selectedMediaOrder)
      ? schedule.selectedMediaOrder
      : [],
    manualOrderLimit: schedule.manualOrderLimit || 0,
    stopWhenManualOrderDone: schedule.stopWhenManualOrderDone === true,
  };
}

async function withTimeout(factory, timeoutMs, label) {
  const ms = getPositiveNumber(timeoutMs, 0);
  if (!ms) return factory();

  let timer = null;

  try {
    return await Promise.race([
      Promise.resolve().then(factory),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          reject(new Error(`${label} timeout`));
        }, ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function runRequiredPostStage({
  cfg,
  deviceId,
  stateStep,
  message,
  timeoutMs,
  handler,
}) {
  setPostingState(deviceId, { currentStep: stateStep });
  log(deviceId, message);

  const result = await withTimeout(handler, timeoutMs, message);

  if (result === false) {
    throw new Error(`${message} ไม่สำเร็จ`);
  }

  if (isStopRequested(deviceId)) {
    throw new Error("stopped");
  }

  return result;
}

async function postFlow(inputCfg = {}, deviceId, scheduleInfo = {}) {
  const cfg = { ...inputCfg };
  const schedule = scheduleInfo.schedule || {};
  const roundId = scheduleInfo.roundId || new Date().toISOString();
  const caption = getCaptionFromSchedule(schedule, cfg);
  let pickedMedia = null;
  let pushedMedia = null;

  ensureDeviceState(deviceId);
  setPostingState(deviceId, {
    mode: "posting",
    isPosting: true,
    currentRoundId: roundId,
    currentStep: "prepare-post",
    lastError: null,
  });

  try {
    log(deviceId, `Post flow: start round=${roundId}`);

    if (!hasPostUiMap(cfg) && cfg.allowUnmappedPostFlow !== true) {
      log(deviceId, "Post flow: skipped because UI2/Appium steps are not mapped yet");
      setPostingState(deviceId, {
        mode: "normal",
        isPosting: false,
        currentRoundId: null,
        currentStep: "post-ui-map-missing",
        lastPostStatus: "not-run",
      });
      return { skipped: true, reason: "post-ui-map-missing" };
    }

    if (isStopRequested(deviceId)) throw new Error("stopped");

    await runRequiredPostStage({
      cfg,
      deviceId,
      stateStep: "pick-media",
      message: "ตรวจไฟล์โพสต์",
      timeoutMs: cfg.postPickMediaTimeoutMs || 10000,
      handler: () => {
        pickedMedia = pickMediaForDevice(
          buildMediaPickOptions({ cfg, schedule, deviceId, roundId })
        );
        return true;
      },
    });

    await runRequiredPostStage({
      cfg,
      deviceId,
      stateStep: "cleanup",
      message: "รีเซ็ตแอป",
      timeoutMs: cfg.postCleanupTimeoutMs || 45000,
      handler: () => cleanup(cfg, deviceId),
    });

    await runRequiredPostStage({
      cfg,
      deviceId,
      stateStep: "vpn",
      message: "VPN",
      timeoutMs: cfg.postVpnTimeoutMs || 90000,
      handler: () => openVpn(deviceId, cfg),
    });

    await runRequiredPostStage({
      cfg,
      deviceId,
      stateStep: "push-media",
      message: "ส่งไฟล์เข้าแอป",
      timeoutMs: cfg.postPushTimeoutMs || 180000,
      handler: async () => {
        pushedMedia = await pushMediaToDevice(
          deviceId,
          pickedMedia,
          cfg.postRemoteDir || "/sdcard/DCIM/Camera"
        );
        log(deviceId, "ส่งไฟล์เข้าเครื่องแล้ว");
        return true;
      },
    });

    await runRequiredPostStage({
      cfg,
      deviceId,
      stateStep: "open-tiktok",
      message: "เปิด TikTok",
      timeoutMs: cfg.postOpenTikTokTimeoutMs || 45000,
      handler: () => openTikTok(cfg, deviceId),
    });

    await runRequiredPostStage({
      cfg,
      deviceId,
      stateStep: "post-media",
      message: "เลือกไฟล์",
      timeoutMs: cfg.postMediaFlowTimeoutMs || 150000,
      handler: () => postMediaFlow({
        ...cfg,
        mediaType: pushedMedia?.type || schedule.mediaType || cfg.mediaType || "auto",
      }, deviceId),
    });

    await runRequiredPostStage({
      cfg,
      deviceId,
      stateStep: "caption",
      message: "ใส่แคปชั่น",
      timeoutMs: cfg.postCaptionFlowTimeoutMs || 60000,
      handler: () => postCaptionFlow(cfg, deviceId, caption),
    });

    await runRequiredPostStage({
      cfg,
      deviceId,
      stateStep: "publish",
      message: "โพสต์",
      timeoutMs: cfg.postPublishFlowTimeoutMs || 30000,
      handler: () => postPublishFlow(cfg, deviceId),
    });

    appendPostHistory({
      roundId,
      deviceId,
      fileName: pushedMedia?.fileName,
      remoteFileName: pushedMedia?.remoteFileName,
      remotePath: pushedMedia?.remotePath,
      mediaType: pushedMedia?.type || schedule.mediaType || cfg.mediaType || "auto",
      caption,
      status: "success",
      postedAt: new Date().toISOString(),
    });

    await postCleanupMediaFlow(cfg, deviceId, pushedMedia);
    log(deviceId, "กลับหน้าหลัก");
    await home(deviceId).catch(() => false);

    setPostingState(deviceId, {
      mode: "normal",
      isPosting: false,
      currentStep: "",
      currentRoundId: null,
      lastPostAt: new Date().toISOString(),
      lastPostRoundId: roundId,
      lastPostStatus: "success",
      lastError: null,
      skipNextMainWaitAfterPost: true,
    });

    log(deviceId, "Post flow: done");
    return true;
  } catch (err) {
    const errorText = getPostErrorText(err);
    if (errorText) log(deviceId, errorText);
    const failedStep = ensureDeviceState(deviceId).currentStep || "";

    if (isNoNewMediaError(err) && !pushedMedia?.remotePath) {
      setPostingState(deviceId, {
        mode: "normal",
        isPosting: false,
        currentStep: "",
        currentRoundId: null,
        lastPostAt: new Date().toISOString(),
        lastPostRoundId: roundId,
        lastPostStatus: "skipped",
        lastError: null,
        skipNextMainWaitAfterPost: true,
      });

      return { skipped: true, reason: "no-new-media" };
    }

    setPostingState(deviceId, {
      mode: "normal",
      isPosting: false,
      currentStep: "",
      currentRoundId: null,
      lastPostAt: new Date().toISOString(),
      lastPostRoundId: roundId,
      lastPostStatus: "failed",
      lastError: err?.message || String(err),
      skipNextMainWaitAfterPost: false,
    });

    const failedMedia = pushedMedia || pickedMedia;
    if (failedMedia?.fileName) {
      appendPostHistory({
        roundId,
        deviceId,
        fileName: failedMedia.fileName,
        remoteFileName: failedMedia.remoteFileName,
        remotePath: failedMedia.remotePath,
        mediaType: failedMedia.type || schedule.mediaType || cfg.mediaType || "auto",
        caption,
        status: "failed",
        postedAt: new Date().toISOString(),
        error: err?.message || String(err),
      });
    }

    await postCleanupMediaFlow(cfg, deviceId, pushedMedia);

    if (shouldRecoverPostFailure({ failedStep, pushedMedia })) {
      await recoverPostFailure(cfg, deviceId).catch((recoveryErr) => {
        log(deviceId, `กู้คืนไม่สำเร็จ (${recoveryErr?.message || recoveryErr})`);
      });
    }

    log(deviceId, `Post flow: failed (${err?.message || err})`);
    throw err;
  }
}

module.exports = {
  postFlow,
  setPostingState,
  getCaptionFromSchedule,
};
