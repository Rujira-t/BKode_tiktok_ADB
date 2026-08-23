// Top-level per-device dispatcher — port of BKode_tiktok_ADB's services/runService.js,
// "sequence" mode only for this pass (F1 rounds -> wait -> F2 rounds, Post run once up
// front if enabled) — the reference's separate weighted-random interleaving mode isn't
// ported yet; every run here is deterministic and easy to reason about while this is still
// being verified live.
import { requestStop, clearStop, isStopRequested, sleepWithStop } from "./adb-exec.mjs";
import { resolveAndDownloadMedia } from "./media-source.mjs";
import { postFlow } from "./flows/post-flow.mjs";
import { doSetup } from "./flows/setup.mjs";
import { doLoop } from "./flows/loop.mjs";
import { doFlow2 } from "./flows/flow2.mjs";
import { warmupFeed } from "./flows/warmup.mjs";
import { rotateVpn } from "./flows/vpn.mjs";
import { cleanupDevice } from "./flows/cleanup.mjs";

const activeRuns = new Map(); // deviceId -> { startedAt, promise }

export function isDeviceRunning(deviceId) {
  return activeRuns.has(deviceId);
}

export function requestDeviceStop(deviceId) {
  requestStop(deviceId);
}

async function runPostOnce(deviceId, cfg, selectedMediaOrder, appBaseUrl, log) {
  if (!cfg.postEnabled) return;
  if (!selectedMediaOrder?.length) { log("Post: ยังไม่ได้เลือกไฟล์จาก Result — ข้าม"); return; }
  const resolved = await resolveAndDownloadMedia(selectedMediaOrder, appBaseUrl);
  if (!resolved.length) { log("Post: ไม่พบไฟล์ที่เลือกไว้ใน Result แล้ว — ข้าม"); return; }
  for (const media of resolved) {
    if (isStopRequested(deviceId)) break;
    try {
      await postFlow(deviceId, media, cfg, { log });
    } catch (error) {
      log(`Post: ข้าม "${media.title}" — ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}

async function runF1Once(deviceId, cfg, log) {
  for (let round = 0; round < cfg.rounds; round += 1) {
    if (isStopRequested(deviceId)) return;
    log(`F1: รอบที่ ${round + 1}/${cfg.rounds}`);
    await cleanupDevice(deviceId);
    const { openTikTok } = await import("./tiktok-app.mjs");
    if (!(await openTikTok(deviceId))) { log("F1: เปิด TikTok ไม่สำเร็จ"); return; }
    if (cfg.f1WarmupMinutes > 0) {
      await warmupFeed(deviceId, { minutes: cfg.f1WarmupMinutes, minWatchSeconds: cfg.f1MinWatchSeconds, maxWatchSeconds: cfg.f1MaxWatchSeconds, log });
    }
    if (isStopRequested(deviceId)) return;
    const opened = await doSetup(deviceId, cfg, { log });
    if (opened) await doLoop(deviceId, cfg, { log });
    await rotateVpn(deviceId, { log }).catch(() => {});
    if (round < cfg.rounds - 1 && cfg.waitAfterLoopMs > 0) {
      log(`F1: พัก ${Math.round(cfg.waitAfterLoopMs / 1000)} วิ ก่อนรอบถัดไป`);
      if (!(await sleepWithStop(deviceId, cfg.waitAfterLoopMs))) return;
    }
  }
}

async function runF2Once(deviceId, cfg, log) {
  for (let round = 0; round < cfg.flow2Rounds; round += 1) {
    if (isStopRequested(deviceId)) return;
    log(`F2: รอบที่ ${round + 1}/${cfg.flow2Rounds}`);
    await cleanupDevice(deviceId);
    const { openTikTok } = await import("./tiktok-app.mjs");
    if (!(await openTikTok(deviceId))) { log("F2: เปิด TikTok ไม่สำเร็จ"); return; }
    if (cfg.flow2WarmupMinutes > 0) {
      await warmupFeed(deviceId, { minutes: cfg.flow2WarmupMinutes, minWatchSeconds: cfg.flow2MinWatchSeconds, maxWatchSeconds: cfg.flow2MaxWatchSeconds, log });
    }
    if (isStopRequested(deviceId)) return;
    await doFlow2(deviceId, cfg, { log });
    await rotateVpn(deviceId, { log }).catch(() => {});
    if (round < cfg.flow2Rounds - 1 && cfg.flow2WaitNextRoundMs > 0) {
      log(`F2: พัก ${Math.round(cfg.flow2WaitNextRoundMs / 1000)} วิ ก่อนรอบถัดไป`);
      if (!(await sleepWithStop(deviceId, cfg.flow2WaitNextRoundMs))) return;
    }
  }
}

async function runSequence(deviceId, cfg, selectedMediaOrder, appBaseUrl, log) {
  await runPostOnce(deviceId, cfg, selectedMediaOrder, appBaseUrl, log);
  if (isStopRequested(deviceId)) return;
  if (cfg.runF1) await runF1Once(deviceId, cfg, log);
  if (isStopRequested(deviceId)) return;
  if (cfg.runF1 && cfg.runF2 && cfg.waitAfterF1ToF2Ms > 0) {
    if (!(await sleepWithStop(deviceId, cfg.waitAfterF1ToF2Ms))) return;
  }
  if (cfg.runF2) await runF2Once(deviceId, cfg, log);
}

// Fire-and-forget: caller (bridge/adb-bridge.mjs) tracks completion via isDeviceRunning().
export function startDeviceRun(deviceId, cfg, { selectedMediaOrder = [], appBaseUrl, onLog = () => {} } = {}) {
  if (activeRuns.has(deviceId)) throw new Error(`Device ${deviceId} is already running`);
  clearStop(deviceId);
  const log = (message) => { try { onLog(message); } catch { /* logging must never crash the run */ } };
  const promise = runSequence(deviceId, cfg, selectedMediaOrder, appBaseUrl, log)
    .catch((error) => log(`เกิดข้อผิดพลาด — ${error instanceof Error ? error.message : String(error)}`))
    .finally(() => { activeRuns.delete(deviceId); clearStop(deviceId); });
  activeRuns.set(deviceId, { startedAt: new Date().toISOString(), promise });
  return { startedAt: activeRuns.get(deviceId).startedAt };
}
