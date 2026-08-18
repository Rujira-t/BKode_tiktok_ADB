const { log, runStepSequence } = require("./flowRuntime");
const { openTikTok } = require("./setupFlow");

module.exports = function createSwitchAccountFlow() {
  return async function switchAccountByName(cfg = {}, deviceId, username = "") {
    log(deviceId, `Switch account: ${username || "unknown"}`);

    await openTikTok(cfg, deviceId);

    const ok = await runStepSequence({
      cfg,
      deviceId,
      flowName: "switchAccount",
      steps: [
        { key: "openProfile", label: "Switch account STEP 1: open profile" },
        { key: "openProfileMenu", label: "Switch account STEP 2: open profile menu" },
        { key: "openSettings", label: "Switch account STEP 3: open settings" },
        { key: "openSwitchAccount", label: "Switch account STEP 4: open switch account" },
        { key: "selectAccount", label: `Switch account STEP 5: select ${username || "account"}` },
        { key: "verifyAccount", label: "Switch account STEP 6: verify account" },
      ],
    });

    if (ok) log(deviceId, `Switch account: done ${username || ""}`.trim());
    return ok;
  };
};
