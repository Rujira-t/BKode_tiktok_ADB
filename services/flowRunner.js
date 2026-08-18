const { createFlowAdapters } = require("./flowAdapters");
const { shouldRunPostNow } = require("./postSchedulerService");
const { postFlow } = require("../flows/postFlow");

function createStoppedError() {
  return new Error("stopped");
}

function isStopRequested(registry, deviceId) {
  const state = registry.getDeviceState(deviceId) || {};
  return Boolean(state.stop || state.stopRequested);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getPostReturnWaitMs(cfg) {
  const raw =
    cfg?.postReturnWaitMs ??
    cfg?.postWaitAfterVpnMs ??
    cfg?.postWaitMs ??
    0;

  const ms = Number(raw);
  return Number.isFinite(ms) && ms > 0 ? ms : 0;
}

async function waitWithStopCheck({ registry, deviceId, ms, chunkMs = 1000 }) {
  if (!ms || ms <= 0) return;

  const startedAt = Date.now();

  while (Date.now() - startedAt < ms) {
    if (isStopRequested(registry, deviceId)) {
      throw createStoppedError();
    }

    const remaining = ms - (Date.now() - startedAt);
    await sleep(Math.min(chunkMs, remaining));
  }
}

async function runStep({ deviceId, registry, stepName, handler, cfg }) {
  if (isStopRequested(registry, deviceId)) {
    throw createStoppedError();
  }

  registry.setStep(deviceId, stepName);

  if (typeof handler !== "function") {
    throw new Error(`Step handler is not available: ${stepName}`);
  }

  const result = await handler(cfg, deviceId);

  if (isStopRequested(registry, deviceId)) {
    throw createStoppedError();
  }

  return result;
}

function getPostCheckpointText(checkpoint = "") {
  const map = {
    "before-open-tiktok": "ก่อนเปิด TikTok",
    "after-open-tiktok": "หลังเปิด TikTok",
    "after-warmup": "หลังดูวิดีโอเตรียมเครื่อง",
    "after-setup": "หลังตั้งค่ารอบงาน",
    "after-loop": "หลังจบลูปหลัก",
    "before-flow2": "ก่อนเริ่ม Flow 2",
    "after-flow2": "หลังจบ Flow 2",
  };

  return map[checkpoint] || checkpoint || "จุดตรวจโพสต์";
}

function getPostReasonText(reason = "") {
  const map = {
    "schedule-disabled": "ปิดลูปโพสต์อยู่ จึงยังไม่โพสต์",
    "no-due-schedule-yet": "ยังไม่ถึงเวลาโพสต์",
    "pending-due-schedule": "ถึงเวลาโพสต์แล้ว",
    "all-due-schedules-already-posted": "โพสต์ครบทุกเวลาที่กำหนดแล้ว",
    "manual-order-completed": "โพสต์ครบตามไฟล์ที่เลือกไว้แล้ว",
    "manual-order-no-due-time": "ยังไม่มีเวลาโพสต์สำหรับไฟล์ที่เลือก",
    "post-loop-disabled-by-ui": "ปิด Post Loop จากหน้าจอควบคุมอยู่",
  };

  return map[reason] || reason || "ยังไม่ทราบสาเหตุ";
}

function hasPostSchedule(postInfo = {}) {
  const schedule = postInfo.schedule || {};
  const enabled = schedule.enabled === true;
  const hasTimes = Array.isArray(schedule.times) && schedule.times.length > 0;

  return enabled && hasTimes;
}

function logPostCheck({ logger, deviceId, checkpoint = "", postInfo = {} }) {
  const checkpointText = getPostCheckpointText(checkpoint);
  const reasonText = getPostReasonText(postInfo.reason);
  const hasPost = hasPostSchedule(postInfo);

  if (postInfo.shouldRun) {
    logger?.log(
      deviceId,
      `📮 มีโพสต์ | ตรวจโพสต์ (${checkpointText}) : ถึงเวลาโพสต์แล้ว | เวลาโพสต์ ${postInfo.matchedTime || "-"}`
    );
    return;
  }

  if (hasPost) {
    logger?.log(
      deviceId,
      `📌 มีโพสต์ | ตรวจโพสต์ (${checkpointText}) : ยังไม่โพสต์ | ${reasonText}`
    );
    return;
  }

  logger?.log(
    deviceId,
    `📭 ไม่มีโพสต์ | ตรวจโพสต์ (${checkpointText}) : ยังไม่โพสต์ | ${reasonText}`
  );
}

async function maybeRunPostPipeline(ctx, checkpoint = "") {
  const { deviceId, cfg, services } = ctx;
  const { registry, flows, logger } = services;

  if (isStopRequested(registry, deviceId)) {
    throw createStoppedError();
  }

  const postInfo = shouldRunPostNow(deviceId);

  logPostCheck({
  logger,
  deviceId,
  checkpoint,
  postInfo,
});

  if (!postInfo?.shouldRun) {
    return false;
  }

  const adapters = createFlowAdapters(flows);

  logger?.log(
  deviceId,
  `📮 เริ่มโพสต์ตามเวลาที่ตั้งไว้ | เวลาโพสต์ ${postInfo?.matchedTime || "-"}`
);

  registry.setStep(deviceId, "post");

  const postResult = await postFlow(cfg, deviceId, postInfo);

  if (postResult?.skipped) {
    logger?.log(
      deviceId,
      `⏭️ ข้ามโพสต์รอบนี้ | ${postResult.reason || "skipped"}`
    );

    return false;
  }

  if (isStopRequested(registry, deviceId)) {
    throw createStoppedError();
  }

  await runStep({
    deviceId,
    registry,
    stepName: "cleanup",
    handler: adapters.cleanup,
    cfg,
  });

  await runStep({
    deviceId,
    registry,
    stepName: "vpn",
    handler: adapters.openVpnSafe,
    cfg,
  });

  const postReturnWaitMs = getPostReturnWaitMs(cfg);

  if (postReturnWaitMs > 0) {
    const waitMinutes = Math.floor(postReturnWaitMs / 60000);

    registry.setStep(deviceId, "post-wait");
    logger?.log(deviceId, `⏳ พักหลังโพสต์ ${waitMinutes} นาที`);

    await waitWithStopCheck({
      registry,
      deviceId,
      ms: postReturnWaitMs,
    });

    logger?.log(deviceId, "✅ พักหลังโพสต์เสร็จแล้ว");
  }

  if (isStopRequested(registry, deviceId)) {
    throw createStoppedError();
  }

  if (!global.deviceState) {
  global.deviceState = {};
}

if (!global.deviceState[deviceId]) {
  global.deviceState[deviceId] = {};
}

global.deviceState[deviceId].skipNextMainWaitAfterPost = true;

  logger?.log(
  deviceId,
  "✅ โพสต์เสร็จแล้ว"
);

  return true;
}

async function runF1Pipeline(ctx) {
  const { deviceId, cfg, services } = ctx;
  const { registry, flows } = services;

  const adapters = createFlowAdapters(flows);

  await maybeRunPostPipeline(ctx, "before-open-tiktok");

  await runStep({
    deviceId,
    registry,
    stepName: "open-tiktok",
    handler: adapters.openTikTok,
    cfg,
  });

  if (await maybeRunPostPipeline(ctx, "after-open-tiktok")) {
    return { endedByPost: true };
  }

  await runStep({
    deviceId,
    registry,
    stepName: "warmup",
    handler: adapters.warmupFeed,
    cfg,
  });

  if (await maybeRunPostPipeline(ctx, "after-warmup")) {
    return { endedByPost: true };
  }

  const setupResult = await runStep({
    deviceId,
    registry,
    stepName: "setup",
    handler: adapters.doSetup,
    cfg,
  });

  if (setupResult?.skipRemainingF1) {
    services?.logger?.log?.(
      deviceId,
      "⏸️ Setup ไม่สำเร็จ → ไม่ทำ loop/step ถัดไป รอรอบสั่งงานถัดไป"
    );
    return { endedBySetupSkip: true, reason: setupResult.reason || "setup-skip" };
  }

  if (await maybeRunPostPipeline(ctx, "after-setup")) {
    return { endedByPost: true };
  }

  await runStep({
    deviceId,
    registry,
    stepName: "loop",
    handler: adapters.doLoop,
    cfg,
  });

  if (await maybeRunPostPipeline(ctx, "after-loop")) {
    return { endedByPost: true };
  }

  await runStep({
    deviceId,
    registry,
    stepName: "cleanup",
    handler: adapters.cleanup,
    cfg,
  });

  await runStep({
    deviceId,
    registry,
    stepName: "vpn",
    handler: adapters.openVpnSafe,
    cfg,
  });

  return { endedByPost: false };
}

async function runF2Pipeline(ctx) {
  const { deviceId, cfg, services } = ctx;
  const { registry, flows } = services;

  const adapters = createFlowAdapters(flows);

  await maybeRunPostPipeline(ctx, "before-flow2");

  const flow2Result = await runStep({
    deviceId,
    registry,
    stepName: "flow2",
    handler: adapters.doFlow2,
    cfg,
  });

  if (flow2Result?.incomplete) {
    return flow2Result;
  }

  if (await maybeRunPostPipeline(ctx, "after-flow2")) {
    return { endedByPost: true };
  }

  await runStep({
    deviceId,
    registry,
    stepName: "cleanup",
    handler: adapters.cleanup,
    cfg,
  });

  await runStep({
    deviceId,
    registry,
    stepName: "vpn",
    handler: adapters.openVpnSafe,
    cfg,
  });

  return { endedByPost: false };
}

module.exports = {
  runF1Pipeline,
  runF2Pipeline,
};
