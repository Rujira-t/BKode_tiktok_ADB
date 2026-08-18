process.on("uncaughtException", (err) => {
  console.error("[UNCAUGHT EXCEPTION]", err);
});

try {
  process.stdout?.setDefaultEncoding?.("utf8");
  process.stderr?.setDefaultEncoding?.("utf8");
} catch (_) {}

process.on("unhandledRejection", (err) => {
  console.error("[UNHANDLED REJECTION]", err);
});

const express = require("express");
const path = require("path");
const { stopAllAppiumServers } = require("./services/appiumManager");

const { PORT } = require("./config/constants");
const { DEFAULTS, mergeCfg } = require("./config/defaults");

const { adb, adbRaw, getDevices, sleep, sleepWithStop } = require("./core/adb");
const { tap, swipe, back, home, recent } = require("./core/device");
const { log } = require("./core/logger");
const { dumpXml, waitForText } = require("./core/ui");

const { doSetup, waitForPackage, openTikTok } = require("./flows/setupFlow");
const { doLoop } = require("./flows/loopFlow");
const { cleanup } = require("./flows/cleanupFlow");
const { openVpn } = require("./flows/vpnFlow");
const createSwitchAccountFlow = require("./flows/switchAccountFlow");
const { doFlow2 } = require("./flows/flow2Flow");

// ===== NEW: post flows =====
const { postFlow } = require("./flows/postFlow");
const postRecoveryFlow = require("./flows/postRecoveryFlow");

// ===== NEW: login / auth =====
const authService = require("./services/authService");
const authApi = require("./api/authApi");
const { requireAuth, requirePageAuth, redirectIfAuthed } = require("./middleware/requireAuth");

const switchAccountByName = createSwitchAccountFlow({ dumpXml, tap });

const app = express();
const uiDir = path.join(__dirname, "ui");
let serverInstance = null;

function stopManagedProcesses() {
  try {
    stopAllAppiumServers();
  } catch (err) {
    console.error("[APPIUM STOP ERROR]", err?.message || err);
  }
}

process.once("SIGINT", () => {
  stopManagedProcesses();
  process.exit(0);
});

process.once("SIGTERM", () => {
  stopManagedProcesses();
  process.exit(0);
});

process.once("exit", () => {
  stopManagedProcesses();
});

app.disable("x-powered-by");
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true }));

function ensureGlobals() {
  global.adb = adb;
  global.adbRaw = adbRaw;
  global.getDevices = getDevices;
  global.sleep = sleep;
  global.sleepWithStop = sleepWithStop;
  global.tap = tap;
  global.swipe = swipe;
  global.back = back;
  global.home = home;
  global.recent = recent;
  global.cleanup = cleanup;
  global.switchAccountByName = switchAccountByName;
  global.log = log;
  global.mergeCfg = mergeCfg;
  global.doSetup = doSetup;
  global.doLoop = doLoop;
  global.waitForText = waitForText;
  global.waitForPackage = waitForPackage;
  global.openTikTok = openTikTok;
  global.openVpn = openVpn;
  global.doFlow2 = doFlow2;
  global.postFlow = postFlow;
  global.postRecoveryFlow = postRecoveryFlow;
  global.DEFAULTS = DEFAULTS;

  if (!global.logClients) {
    global.logClients = [];
  }

  if (!global.deviceLogs) {
    global.deviceLogs = {};
  }

  if (!global.clearedDeviceLogsBackup) {
    global.clearedDeviceLogsBackup = {};
  }

  if (!global.deviceState) {
    global.deviceState = {};
  }
}

// Login page assets are public. Dashboard/API/logs are protected.
app.get(["/login", "/login.html"], redirectIfAuthed, (req, res) => {
  res.sendFile(path.join(uiDir, "login.html"));
});
app.get("/login.css", (req, res) => res.sendFile(path.join(uiDir, "login.css")));
app.get("/login.js", (req, res) => res.sendFile(path.join(uiDir, "login.js")));
app.use("/icon", express.static(path.join(__dirname, "icon")));

app.use("/api/auth", authApi);
app.use("/api", requireAuth, require("./api/api"));

app.get("/logs", requireAuth, (req, res) => {
  ensureGlobals();

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache");
  res.setHeader("Connection", "keep-alive");
  res.flushHeaders();

  global.logClients.push(res);

  const heartbeat = setInterval(() => {
    try {
      res.write(": keep-alive\n\n");
    } catch (err) {
      clearInterval(heartbeat);
    }
  }, 20000);

  req.on("close", () => {
    clearInterval(heartbeat);
    global.logClients = global.logClients.filter((client) => client !== res);
    res.end();
  });
});

app.get("/logs/:deviceId", requireAuth, (req, res) => {
  ensureGlobals();

  const { deviceId } = req.params;

  res.setHeader("Cache-Control", "no-store");
  res.json({
    ok: true,
    logs: global.deviceLogs[deviceId] || [],
  });
});

app.post("/logs/:deviceId/clear", requireAuth, (req, res) => {
  ensureGlobals();

  const { deviceId } = req.params;
  const currentLogs = global.deviceLogs[deviceId] || [];

  global.clearedDeviceLogsBackup[deviceId] = currentLogs.slice();
  global.deviceLogs[deviceId] = [];

  res.setHeader("Cache-Control", "no-store");
  res.json({
    ok: true,
    cleared: currentLogs.length,
  });
});

app.post("/logs/:deviceId/restore", requireAuth, (req, res) => {
  ensureGlobals();

  const { deviceId } = req.params;
  const backupLogs = global.clearedDeviceLogsBackup[deviceId] || [];
  const currentLogs = global.deviceLogs[deviceId] || [];
  const restoredLogs = [...new Set([...backupLogs, ...currentLogs])].slice(-1000);

  global.deviceLogs[deviceId] = restoredLogs;

  res.setHeader("Cache-Control", "no-store");
  res.json({
    ok: true,
    logs: restoredLogs,
  });
});

app.get("/", requirePageAuth, (req, res) => {
  res.sendFile(path.join(uiDir, "index.html"));
});

app.use(requirePageAuth, express.static(uiDir));

async function startServer() {
  if (serverInstance) {
    return serverInstance;
  }

  ensureGlobals();
  await authService.ensureUserStore();

  return new Promise((resolve, reject) => {
    const server = app.listen(PORT, "127.0.0.1", () => {
      serverInstance = server;
      console.log(`FlowBlue Dashboard running on http://127.0.0.1:${PORT}`);
      resolve(serverInstance);
    });

    server.on("error", (err) => {
      console.error("[SERVER ERROR]", err);
      reject(err);
    });
  });
}

function getServer() {
  return serverInstance;
}

module.exports = {
  app,
  startServer,
  getServer,
};

if (require.main === module) {
  startServer().catch((err) => {
    console.error("Start server failed:", err);
    process.exit(1);
  });
}
