const { home } = require("../core/device");
const { adb } = require("../core/adb");
const { TIKTOK_PKG } = require("../config/constants");
const {
  log,
  runMappedAction,
  waitForStep,
  isStopRequested,
} = require("./flowRuntime");

async function cleanup(cfg = {}, deviceId) {
  log(deviceId, "Cleanup: start");

  await runMappedAction({
    cfg,
    deviceId,
    flowName: "cleanup",
    stepKey: "before",
    label: "Cleanup: custom before step",
  });

  if (isStopRequested(deviceId)) return false;

  log(deviceId, "Cleanup: go home");
  await home(deviceId);
  if (!(await waitForStep(deviceId, cfg.delayShort ?? 500))) return false;

  log(deviceId, "Cleanup: force stop TikTok");
  await adb(deviceId, ["shell", "am", "force-stop", TIKTOK_PKG]);
  if (!(await waitForStep(deviceId, cfg.delayMed ?? 800))) return false;

  log(deviceId, "Cleanup: go home again");
  await home(deviceId);

  await runMappedAction({
    cfg,
    deviceId,
    flowName: "cleanup",
    stepKey: "after",
    label: "Cleanup: custom after step",
  });

  log(deviceId, "Cleanup: done");
  return true;
}

module.exports = { cleanup };
