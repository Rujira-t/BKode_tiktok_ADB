const { VPN_PKG } = require("../config/constants");
const { dumpXml, extractNodes } = require("../core/ui");
const { tap } = require("../core/device");
const {
  adb,
  log,
  executeAction,
  runMappedAction,
  runStepSequence,
  waitForStep,
} = require("./flowRuntime");

const OPEN_VPN_APP_ACTION = {
  type: "firstSuccess",
  actions: [
    {
      type: "adb",
      args: [
        "shell",
        "monkey",
        "-p",
        VPN_PKG,
        "-c",
        "android.intent.category.LAUNCHER",
        "1",
      ],
    },
    {
      type: "adb",
      args: [
        "shell",
        "am",
        "start",
        "-a",
        "android.intent.action.MAIN",
        "-c",
        "android.intent.category.LAUNCHER",
        "-p",
        VPN_PKG,
      ],
    },
  ],
};

const RETURN_HOME_ACTION = { type: "home" };

function hasResourceId(node = {}, resourceId = "") {
  const current = String(node.resourceId || "");
  return current === resourceId || current.endsWith(`/${resourceId}`);
}

function findNodeByResourceId(nodes = [], resourceIds = []) {
  const ids = Array.isArray(resourceIds) ? resourceIds : [resourceIds];

  return nodes.find((node) => (
    node?.bounds &&
    node.enabled !== false &&
    ids.some((id) => hasResourceId(node, id))
  ));
}

async function dumpVpnNodes(deviceId) {
  const xml = await dumpXml(deviceId).catch(() => "");
  return extractNodes(xml);
}

async function tapNode(deviceId, node) {
  if (!node?.bounds) return false;
  await tap(deviceId, node.bounds.cx, node.bounds.cy);
  return true;
}

async function dismissPopupIfNeeded(cfg = {}, deviceId) {
  const nodes = await dumpVpnNodes(deviceId);
  const popupNode = findNodeByResourceId(nodes, [
    "battery_dont_ask_again",
    "battery_maybe_later",
  ]);

  if (popupNode) {
    return tapNode(deviceId, popupNode);
  }

  return true;
}

async function readVpnStatus(deviceId) {
  const nodes = await dumpVpnNodes(deviceId);

  const hasConnecting = nodes.some((node) =>
    hasResourceId(node, "connection_status_connecting") ||
    /connecting|กำลังเชื่อมต่อ/i.test(String(node.text || ""))
  );

  if (hasConnecting) return "connecting";

  const hasDisconnected = nodes.some((node) =>
    hasResourceId(node, "connection_status_disconnected") ||
    String(node.text || "").trim().toUpperCase() === "OFF"
  );

  if (hasDisconnected) return "disconnected";

  const hasConnected = nodes.some((node) =>
    hasResourceId(node, "connection_status_connected") ||
    String(node.text || "").trim().toUpperCase() === "ON"
  );

  if (hasConnected) return "connected";

  return "unknown";
}

async function waitForVpnStatus(deviceId, expectedStatus, timeoutMs = 12000, intervalMs = 1000) {
  const startedAt = Date.now();

  while (Date.now() - startedAt < timeoutMs) {
    const status = await readVpnStatus(deviceId);
    if (status === expectedStatus) return true;
    if (!(await waitForStep(deviceId, intervalMs))) return false;
  }

  return false;
}

async function tapVpnButton(cfg = {}, deviceId) {
  const nodes = await dumpVpnNodes(deviceId);
  const buttonNode = findNodeByResourceId(nodes, "home_connect_button");
  const tapped = buttonNode
    ? await tapNode(deviceId, buttonNode)
    : await executeAction(deviceId, cfg, { type: "tapRatio", x: 0.8236, y: 0.1356 });

  if (!tapped) return false;

  return waitForStep(deviceId, cfg.vpnAfterToggleDelayMs ?? 2500);
}

async function turnVpnOn(cfg = {}, deviceId) {
  log(deviceId, "VPN: turn on");

  const attempts = Math.max(1, Number(cfg.vpnConnectAttempts || 2));
  const verifyTimeoutMs = cfg.vpnConnectVerifyTimeoutMs ?? 30000;
  const verifyIntervalMs = cfg.vpnConnectVerifyIntervalMs ?? 1000;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const status = await readVpnStatus(deviceId);
    if (status === "connected") return true;
    if (status === "connecting") {
      const connected = await waitForVpnStatus(
        deviceId,
        "connected",
        verifyTimeoutMs,
        verifyIntervalMs
      );
      if (connected) return true;
    }

    if (!(await tapVpnButton(cfg, deviceId))) return false;

    const connected = await waitForVpnStatus(
      deviceId,
      "connected",
      verifyTimeoutMs,
      verifyIntervalMs
    );

    if (connected) return true;

    if (attempt < attempts) {
      log(deviceId, "VPN: retry turn on");
      await waitForStep(deviceId, cfg.vpnRetryDelayMs ?? 1500);
    }
  }

  log(deviceId, "VPN: connect failed");
  return false;
}

async function refreshVpnConnection(cfg = {}, deviceId) {
  const status = await readVpnStatus(deviceId);

  if (status === "connected") {
    log(deviceId, "VPN: turn off");

    if (!(await tapVpnButton(cfg, deviceId))) return false;

    const disconnected = await waitForVpnStatus(
      deviceId,
      "disconnected",
      cfg.vpnDisconnectVerifyTimeoutMs ?? 15000,
      cfg.vpnDisconnectVerifyIntervalMs ?? 1000
    );

    if (!disconnected) {
      log(deviceId, "VPN: disconnect failed");
      return false;
    }

    return turnVpnOn(cfg, deviceId);
  }

  if (status === "unknown" && cfg.vpnTapWhenStatusUnknown === false) {
    log(deviceId, "VPN: status unknown");
    return false;
  }

  return turnVpnOn(cfg, deviceId);
}

async function openVpn(deviceId, cfg = {}) {
  log(deviceId, "VPN: open app");

  const opened = await executeAction(deviceId, cfg, OPEN_VPN_APP_ACTION);
  if (!opened) {
    log(deviceId, "VPN: open app failed");
    return false;
  }

  await waitForStep(deviceId, cfg.vpnOpenDelayMs ?? 1500);

  const ok = await runStepSequence({
    cfg,
    deviceId,
    flowName: "vpn",
    steps: [
      {
        key: "dismissPopup",
        label: "VPN: dismiss popup",
        fallback: dismissPopupIfNeeded,
        delayMs: cfg.vpnAfterDismissDelayMs ?? 800,
      },
      {
        key: "toggleConnection",
        label: "VPN: reconnect",
        fallback: refreshVpnConnection,
        required: true,
        delayMs: cfg.vpnAfterEnsureDelayMs ?? 500,
      },
      {
        key: "returnHome",
        label: "VPN: return home",
        fallback: RETURN_HOME_ACTION,
        required: true,
        delayMs: cfg.vpnReturnHomeDelayMs ?? 500,
      },
    ],
  });

  await runMappedAction({
    cfg,
    deviceId,
    flowName: "vpn",
    stepKey: "after",
    label: "VPN: custom after step",
  });

  log(deviceId, ok ? "VPN: done" : "VPN: failed");
  return ok;
}

async function openVpnSafe(deviceId, cfg = {}) {
  try {
    return await openVpn(deviceId, cfg);
  } catch (err) {
    log(deviceId, `VPN: skipped after error (${err.message || err})`);
    return false;
  }
}

module.exports = { openVpn, openVpnSafe };
