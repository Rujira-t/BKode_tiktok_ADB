const { mergeCfg } = require("../config/defaults");
const { runF1Pipeline, runF2Pipeline } = require("./flowRunner");
const { sleepWithStop } = require("../core/adb");
const { shouldRunPostNow } = require("./postSchedulerService");
const { postFlow } = require("../flows/postFlow");

function pickWeighted(choices) {
  const validChoices = choices.filter(
    (item) => Number.isFinite(item.weight) && item.weight > 0
  );

  if (!validChoices.length) {
    return choices[0]?.value;
  }

  const total = validChoices.reduce((sum, item) => sum + item.weight, 0);
  let r = Math.random() * total;

  for (const item of validChoices) {
    r -= item.weight;
    if (r <= 0) {
      return item.value;
    }
  }

  return validChoices[validChoices.length - 1].value;
}

function toSafeNumber(value, fallback = 0) {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

function getPositiveOrZero(value, fallback = 0) {
  return Math.max(0, toSafeNumber(value, fallback));
}

function getPositiveOrOne(value, fallback = 1) {
  return Math.max(1, toSafeNumber(value, fallback));
}

function formatWait(ms) {
  const minutes = Math.ceil(ms / 60000);

  if (minutes <= 0) {
    return "0 นาที";
  }

  return `${minutes} นาที`;
}

function getPostOnlyReasonText(reason = "") {
  const map = {
    "schedule-disabled": "ยังไม่ได้ตั้งเวลาโพสต์",
    "no-due-schedule-yet": "รอเวลาโพสต์",
    "all-due-schedules-already-posted": "โพสต์ครบเวลาที่ตั้งไว้แล้ว",
    "manual-order-completed": "โพสต์ครบตามไฟล์ที่เลือกไว้แล้ว",
    "manual-order-no-due-time": "ยังไม่มีเวลาโพสต์สำหรับไฟล์ที่เลือก",
  };

  return map[reason] || "ยังไม่พร้อมโพสต์";
}

function buildSmartPlan(cfg) {
  let f1Left = cfg.runF1 ? getPositiveOrZero(cfg.rounds, 0) : 0;
  let f2Left = cfg.runF2 ? getPositiveOrZero(cfg.flow2Rounds, 0) : 0;

  const plan = [];
  let last = null;
  let streak = 0;

  while (f1Left > 0 || f2Left > 0) {
    const choices = [];

    if (f1Left > 0) {
      let weight = f1Left;

      if (last === "f1") {
        if (streak === 1) weight *= 0.72;
        else if (streak === 2) weight *= 0.38;
        else if (streak >= 3) weight *= 0.15;
      }

      if (plan.length >= 2 && plan[plan.length - 2] === "f1" && last === "f2") {
        weight *= 0.82;
      }

      choices.push({ value: "f1", weight });
    }

    if (f2Left > 0) {
      let weight = f2Left;

      if (last === "f2") {
        if (streak === 1) weight *= 0.72;
        else if (streak === 2) weight *= 0.38;
        else if (streak >= 3) weight *= 0.15;
      }

      if (plan.length >= 2 && plan[plan.length - 2] === "f2" && last === "f1") {
        weight *= 0.82;
      }

      choices.push({ value: "f2", weight });
    }

    const next = pickWeighted(choices);
    if (!next) break;

    plan.push(next);

    if (next === "f1") f1Left--;
    if (next === "f2") f2Left--;

    if (next === last) {
      streak++;
    } else {
      last = next;
      streak = 1;
    }
  }

  return plan;
}

function formatPlan(plan) {
  return plan.map((x) => x.toUpperCase()).join(" > ");
}

function getTransitionWaitMs(cfg, current, next) {
  if (!current || !next) return 0;

  if (current === "f1" && next === "f1") {
    return getPositiveOrZero(cfg.waitAfterLoop, 0);
  }

  if (current === "f2" && next === "f2") {
    return getPositiveOrZero(cfg.flow2WaitNextRoundMs, 0);
  }

  if (current === "f1" && next === "f2") {
    return getPositiveOrZero(cfg.waitAfterF1ToF2Ms, 0);
  }

  return 0;
}

function createRunService(deps) {
  const { logger, registry, flows } = deps;

  function isStopRequested(deviceId) {
    const state = registry.getDeviceState(deviceId) || {};
    return Boolean(state.stop || state.stopRequested);
  }

  function setStep(deviceId, step) {
    registry.setStep(deviceId, step);
  }

    function consumeSkipNextMainWaitAfterPost(deviceId) {
    const state = global.deviceState?.[deviceId];

    if (!state?.skipNextMainWaitAfterPost) {
      return false;
    }

    state.skipNextMainWaitAfterPost = false;
    logger.log(deviceId, "⏭️ ข้ามพักลูปหลัก เพราะเพิ่งพักหลังโพสต์มาแล้ว");
    return true;
  }

    async function waitBetweenSteps(deviceId, cfg, current, next, label) {
    const waitMs = getTransitionWaitMs(cfg, current, next);

    if (waitMs <= 0 || isStopRequested(deviceId)) {
      return;
    }

    if (consumeSkipNextMainWaitAfterPost(deviceId)) {
      return;
    }

    setStep(deviceId, label || `wait-${current}-to-${next}`);
    logger.log(
      deviceId,
      `⏳ พักก่อน ${String(next).toUpperCase()} ${formatWait(waitMs)}`
    );

    await sleepWithStop(deviceId, waitMs);
  }

  async function runSingleF1(deviceId, cfg, round, totalRounds) {
    if (isStopRequested(deviceId)) return;

    setStep(deviceId, `f1-round-${round}`);
    logger.log(deviceId, `🔵 F1 รอบ ${round}/${totalRounds}`);

    await runF1Pipeline({
      deviceId,
      cfg: { ...cfg, rounds: 1 },
      services: { logger, registry, flows },
    });
  }

  async function runSingleF2(deviceId, cfg, round, totalRounds) {
    if (isStopRequested(deviceId)) return;

    setStep(deviceId, `f2-round-${round}`);
    logger.log(deviceId, `🩷 F2 รอบ ${round}/${totalRounds}`);

    return await runF2Pipeline({
      deviceId,
      cfg: {
        ...cfg,
        flow2Rounds: 1,
        flow2RoundIndex: round,
        flow2RoundTotal: totalRounds,
      },
      services: { logger, registry, flows },
    });
  }

  async function runRandomMode(deviceId, cfg) {
    const plan = buildSmartPlan(cfg);

    if (!plan.length) {
      if (cfg.postEnabled === true) {
        return await runPostOnly(deviceId, cfg);
      }

      logger.log(deviceId, "ไม่มีงานให้ทำ");
      logger.log(deviceId, "✅ เสร็จแล้ว");
      return { ok: true };
    }

    logger.log(deviceId, `🎲 แผน: ${formatPlan(plan)}`);

    for (let i = 0; i < plan.length; i++) {
      if (isStopRequested(deviceId)) {
        break;
      }

      const step = plan[i];
      const index = i + 1;

      if (step === "f1") {
        setStep(deviceId, `f1-random-${index}`);
        logger.log(deviceId, `🔵 F1 (${index}/${plan.length})`);

        await runF1Pipeline({
          deviceId,
          cfg: { ...cfg, rounds: 1 },
          services: { logger, registry, flows },
        });
      } else if (step === "f2") {
        setStep(deviceId, `f2-random-${index}`);
        logger.log(deviceId, `🩷 F2 (${index}/${plan.length})`);

        const result = await runF2Pipeline({
          deviceId,
          cfg: {
            ...cfg,
            flow2Rounds: 1,
            flow2RoundIndex: index,
            flow2RoundTotal: plan.length,
          },
          services: { logger, registry, flows },
        });

        if (result?.incomplete) {
          return { ok: true, incomplete: true, reason: result.reason };
        }
      }

      const next = plan[i + 1];
      if (next) {
        await waitBetweenSteps(
          deviceId,
          cfg,
          step,
          next,
          `wait-${step}-to-${next}-${index}`
        );
      }
    }

    if (isStopRequested(deviceId)) {
      logger.log(deviceId, "⏹ หยุดแล้ว");
      return { ok: true, stopped: true };
    }

    logger.log(deviceId, "✅ เสร็จแล้ว");
    return { ok: true };
  }

  async function runSequenceMode(deviceId, cfg) {
    if (!cfg.runF1 && !cfg.runF2) {
      if (cfg.postEnabled === true) {
        return await runPostOnly(deviceId, cfg);
      }

      logger.log(deviceId, "ไม่มีงานให้ทำ");
      logger.log(deviceId, "✅ เสร็จแล้ว");
      return { ok: true };
    }

    if (cfg.runF1) {
      const rounds = getPositiveOrOne(cfg.rounds, 1);
      const waitAfterLoopMs = getPositiveOrZero(cfg.waitAfterLoop, 0);

      for (let round = 1; round <= rounds; round++) {
        if (isStopRequested(deviceId)) {
          break;
        }

        await runSingleF1(deviceId, cfg, round, rounds);

        if (round < rounds && !isStopRequested(deviceId) && waitAfterLoopMs > 0) {
          if (consumeSkipNextMainWaitAfterPost(deviceId)) {
            continue;
          }

          setStep(deviceId, `wait-next-f1-round-${round}`);
          logger.log(deviceId, `⏳ พัก ${formatWait(waitAfterLoopMs)}`);
          await sleepWithStop(deviceId, waitAfterLoopMs);
        }
      }
    }

    if (cfg.runF1 && cfg.runF2 && !isStopRequested(deviceId)) {
      const waitMs = getPositiveOrZero(cfg.waitAfterF1ToF2Ms, 0);

      if (waitMs > 0) {
  if (consumeSkipNextMainWaitAfterPost(deviceId)) {
    // ข้ามพัก เพราะเพิ่งพักหลังโพสต์มาแล้ว
  } else {
    setStep(deviceId, "wait-f1-to-f2");
    logger.log(deviceId, `⏳ พักก่อน F2 ${formatWait(waitMs)}`);
    await sleepWithStop(deviceId, waitMs);
  }
}
    }

    if (cfg.runF2) {
      const rounds = getPositiveOrOne(cfg.flow2Rounds, 1);
      const waitNextRoundMs = getPositiveOrZero(cfg.flow2WaitNextRoundMs, 0);

      for (let round = 1; round <= rounds; round++) {
        if (isStopRequested(deviceId)) {
          break;
        }

        const result = await runSingleF2(deviceId, cfg, round, rounds);

        if (result?.incomplete) {
          return { ok: true, incomplete: true, reason: result.reason };
        }

        if (round < rounds && !isStopRequested(deviceId) && waitNextRoundMs > 0) {
          if (consumeSkipNextMainWaitAfterPost(deviceId)) {
            continue;
          }

          setStep(deviceId, `wait-next-f2-round-${round}`);
          logger.log(deviceId, `⏳ พัก F2 ${formatWait(waitNextRoundMs)}`);
          await sleepWithStop(deviceId, waitNextRoundMs);
        }
      }
    }

    if (isStopRequested(deviceId)) {
      logger.log(deviceId, "⏹ หยุดแล้ว");
      return { ok: true, stopped: true };
    }

    logger.log(deviceId, "✅ เสร็จแล้ว");
    return { ok: true };
  }

  async function runPostOnly(deviceId, cfg) {
    if (isStopRequested(deviceId)) {
      logger.log(deviceId, "⏹ หยุดแล้ว");
      return { ok: true, stopped: true };
    }

    setStep(deviceId, "post-check");
    logger.log(deviceId, "ตรวจเวลาโพสต์");

    const postInfo = shouldRunPostNow(deviceId);

    if (!postInfo?.shouldRun) {
      logger.log(deviceId, getPostOnlyReasonText(postInfo?.reason));
      logger.log(deviceId, "✅ เสร็จแล้ว");
      return {
        ok: true,
        postSkipped: true,
        reason: postInfo?.reason || "not-ready",
      };
    }

    logger.log(
      deviceId,
      `ถึงเวลาโพสต์${postInfo.matchedTime ? ` ${postInfo.matchedTime}` : ""}`
    );

    setStep(deviceId, "post");
    await postFlow(cfg, deviceId, postInfo);

    if (isStopRequested(deviceId)) {
      logger.log(deviceId, "⏹ หยุดแล้ว");
      return { ok: true, stopped: true };
    }

    logger.log(deviceId, "✅ เสร็จแล้ว");
    return { ok: true, endedByPost: true };
  }

  async function runDevice(deviceId, rawConfig) {
    if (!deviceId) {
      throw new Error("deviceId is required");
    }

    const cfg = mergeCfg(rawConfig || {});
    const current = registry.getDeviceState(deviceId) || {};

    if (current.running) {
      throw new Error(`Device ${deviceId} is already running`);
    }

    registry.setRunning(deviceId, true);
    registry.clearStop(deviceId);
    registry.setLastError(deviceId, null);
    setStep(deviceId, "starting");

    try {
      logger.log(deviceId, "🚀 เริ่มทำงาน");

      if (cfg.flowOrderMode === "random") {
        return await runRandomMode(deviceId, cfg);
      }

      return await runSequenceMode(deviceId, cfg);
    } catch (err) {
      const msg = String(err?.message || err || "").trim();

      if (msg.toLowerCase() === "stopped") {
        logger.log(deviceId, "⏹ หยุดแล้ว");
        return { ok: true, stopped: true };
      }

      registry.setLastError(deviceId, err);
      logger.log(deviceId, `❌ ผิดพลาด: ${msg || "Unknown error"}`);
      throw err;
    } finally {
      registry.setRunning(deviceId, false);
      setStep(deviceId, "idle");
    }
  }

  function stopDevice(deviceId) {
    if (!deviceId) {
      throw new Error("deviceId is required");
    }

    registry.requestStop(deviceId);
    logger.log(deviceId, "⛔ สั่งหยุด");

    return {
      ok: true,
      deviceId,
      stopRequested: true,
    };
  }

  function getStatus(deviceId) {
    if (!deviceId) {
      throw new Error("deviceId is required");
    }

    return registry.getDeviceState(deviceId) || {
      running: false,
      stopRequested: false,
      step: "idle",
      lastError: null,
    };
  }

  function getAllStatuses() {
    return registry.getAllStates();
  }

  return {
    runDevice,
    stopDevice,
    getStatus,
    getAllStatuses,
  };
}

module.exports = { createRunService };
