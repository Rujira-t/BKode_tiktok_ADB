const fs = require("fs");
const path = require("path");
const http = require("http");
const net = require("net");
const { spawn } = require("child_process");

const {
  ensureDir,
  getUserDataRoot,
  getDataFile,
  getResourcesRoot,
} = require("../appPaths");
const { ADB_PATH, ANDROID_SDK_ROOT, PLATFORM_TOOLS_DIR } = require("../config/constants");
const { getAdbEnv } = require("../core/adb");

const DEFAULT_HOST = process.env.UI2A_HOST || "127.0.0.1";
const DEFAULT_PATH = process.env.UI2A_PATH || "/";

const PORT_MAP_VERSION = 2;
const BASE_APPIUM_PORT = Number(process.env.FLOWBLUE_APPIUM_BASE_PORT || process.env.UI2A_PORT || 4723);
const APPIUM_PORT_STEP = Number(process.env.FLOWBLUE_APPIUM_PORT_STEP || 1);
const BASE_SYSTEM_PORT = Number(process.env.FLOWBLUE_UI2_SYSTEM_PORT_BASE || 8200);
const BASE_MJPEG_PORT = Number(process.env.FLOWBLUE_UI2_MJPEG_PORT_BASE || 7810);
const MAX_DEVICE_SLOTS = Number(process.env.FLOWBLUE_MAX_DEVICE_SLOTS || 120);

const START_TIMEOUT_MS = Number(process.env.FLOWBLUE_APPIUM_START_TIMEOUT_MS || 60000);
const STATUS_TIMEOUT_MS = Number(process.env.FLOWBLUE_APPIUM_STATUS_TIMEOUT_MS || 1200);

const childByUdid = new Map();
const startingByUdid = new Map();
let portMapLock = Promise.resolve();

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function sanitizeUdid(udid) {
  return String(udid || "")
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .slice(0, 80);
}

function getPortMapFile() {
  return getDataFile("appium-port-map.json");
}

function getLegacyPortMapFile() {
  return path.join(__dirname, "..", "state", "udid-port-map.json");
}

function readJson(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (_) {
    return fallback;
  }
}

function writeJson(filePath, value) {
  ensureDir(path.dirname(filePath));
  fs.writeFileSync(filePath, JSON.stringify(value, null, 2), "utf8");
}

function normalizeMap(raw) {
  if (raw && raw.version === PORT_MAP_VERSION && raw.devices && typeof raw.devices === "object") {
    return raw;
  }

  const entries = [];
  const source = raw && typeof raw === "object" ? (raw.devices && typeof raw.devices === "object" ? raw.devices : raw) : {};

  for (const [udid, info] of Object.entries(source)) {
    if (!udid) continue;

    if (info && typeof info === "object") {
      entries.push({
        udid,
        slot: Number.isFinite(Number(info.slot)) ? Number(info.slot) : null,
        appiumPort: Number(info.appiumPort),
        systemPort: Number(info.systemPort),
        mjpegPort: Number(info.mjpegPort),
        host: info.host,
        path: info.path,
        updatedAt: info.updatedAt,
      });
      continue;
    }

    const port = Number(info);
    if (!Number.isFinite(port)) continue;

    entries.push({
      udid,
      slot: null,
      appiumPort: null,
      systemPort: port,
      mjpegPort: null,
      host: DEFAULT_HOST,
      path: DEFAULT_PATH,
      updatedAt: null,
    });
  }

  entries.sort((a, b) => {
    const sa = Number.isFinite(a.slot) ? a.slot : Number.MAX_SAFE_INTEGER;
    const sb = Number.isFinite(b.slot) ? b.slot : Number.MAX_SAFE_INTEGER;
    if (sa !== sb) return sa - sb;
    const pa = Number.isFinite(a.appiumPort) ? a.appiumPort : Number.MAX_SAFE_INTEGER;
    const pb = Number.isFinite(b.appiumPort) ? b.appiumPort : Number.MAX_SAFE_INTEGER;
    if (pa !== pb) return pa - pb;
    return String(a.udid).localeCompare(String(b.udid));
  });

  const devices = {};
  entries.forEach((entry, index) => {
    const slot = index;
    const info = makeSlot(slot, entry.udid);
    devices[entry.udid] = {
      ...info,
      host: entry.host || info.host,
      path: entry.path || info.path,
      updatedAt: entry.updatedAt || info.updatedAt,
    };
  });

  return {
    version: PORT_MAP_VERSION,
    updatedAt: new Date().toISOString(),
    devices,
  };
}

function readPortMap() {
  const file = getPortMapFile();
  const raw = readJson(file, null);
  if (raw) {
    const normalized = normalizeMap(raw);
    if (normalized.version !== raw.version) {
      savePortMap(normalized);
    }
    return normalized;
  }

  const legacy = readJson(getLegacyPortMapFile(), null);
  const normalized = normalizeMap(legacy || {});
  savePortMap(normalized);
  return normalized;
}

function savePortMap(map) {
  map.version = PORT_MAP_VERSION;
  map.updatedAt = new Date().toISOString();
  writeJson(getPortMapFile(), map);
}


async function withPortMapLock(handler) {
  const previous = portMapLock;
  let release;
  portMapLock = new Promise((resolve) => {
    release = resolve;
  });

  await previous.catch(() => {});
  try {
    return await handler();
  } finally {
    release();
  }
}

function makeSlot(slot, udid) {
  return {
    udid,
    slot,
    host: DEFAULT_HOST,
    path: DEFAULT_PATH,
    appiumPort: BASE_APPIUM_PORT + slot * APPIUM_PORT_STEP,
    systemPort: BASE_SYSTEM_PORT + slot,
    mjpegPort: BASE_MJPEG_PORT + slot,
    updatedAt: new Date().toISOString(),
  };
}

function isValidPortInfo(info) {
  return !!(
    info &&
    Number.isFinite(Number(info.appiumPort)) &&
    Number.isFinite(Number(info.systemPort)) &&
    Number.isFinite(Number(info.mjpegPort))
  );
}

function isSamePorts(a, b) {
  return (
    Number(a?.appiumPort) === Number(b?.appiumPort) ||
    Number(a?.systemPort) === Number(b?.systemPort) ||
    Number(a?.mjpegPort) === Number(b?.mjpegPort)
  );
}

function isPortOpen(port, host = DEFAULT_HOST, timeoutMs = STATUS_TIMEOUT_MS) {
  return new Promise((resolve) => {
    const req = http.get(
      {
        hostname: host,
        port,
        path: "/status",
        timeout: timeoutMs,
      },
      (res) => {
        res.resume();
        resolve(res.statusCode >= 200 && res.statusCode < 300);
      }
    );

    req.on("timeout", () => {
      req.destroy();
      resolve(false);
    });

    req.on("error", () => resolve(false));
  });
}

function isTcpPortInUse(port, host = DEFAULT_HOST) {
  return new Promise((resolve) => {
    const server = net.createServer();

    server.once("error", (err) => {
      resolve(err && err.code === "EADDRINUSE");
    });

    server.once("listening", () => {
      server.close(() => resolve(false));
    });

    server.listen(port, host);
  });
}

async function findAvailableSlot(udid) {
  return withPortMapLock(async () => {
  const map = readPortMap();
  const devices = map.devices || {};
  const existing = devices[udid];

  if (isValidPortInfo(existing)) {
    existing.udid = udid;
    existing.host = existing.host || DEFAULT_HOST;
    existing.path = existing.path || DEFAULT_PATH;
    existing.updatedAt = new Date().toISOString();

    // ถ้า port เดิมเป็น Appium ที่ตอบ /status อยู่ ใช้ต่อได้เลย
    if (await isPortOpen(existing.appiumPort, existing.host)) {
      savePortMap(map);
      return existing;
    }

    // ถ้า port เดิมยังว่าง ใช้ช่องเดิมต่อ เพื่อให้เครื่องเดิม port เดิมเสมอ
    if (!(await isTcpPortInUse(existing.appiumPort, existing.host))) {
      savePortMap(map);
      return existing;
    }
  }

  for (let slot = 0; slot < MAX_DEVICE_SLOTS; slot += 1) {
    const candidate = makeSlot(slot, udid);
    const usedByOther = Object.entries(devices).some(([otherUdid, info]) => {
      if (otherUdid === udid) return false;
      return isSamePorts(info, candidate);
    });

    if (usedByOther) continue;

    const appiumAlreadyRunning = await isPortOpen(candidate.appiumPort, candidate.host);
    const appiumPortBusy = await isTcpPortInUse(candidate.appiumPort, candidate.host);

    // ใช้ช่องนี้ได้ ถ้าว่างจริง หรือมี Appium ตอบ /status อยู่แล้ว
    if (!appiumPortBusy || appiumAlreadyRunning) {
      devices[udid] = candidate;
      map.devices = devices;
      savePortMap(map);
      return candidate;
    }
  }

  throw new Error("ไม่พบชุด port ว่างสำหรับ Appium/UIAutomator2");
  });
}
function getLogDir() {
  const dir = path.join(getUserDataRoot(), "appium-logs");
  ensureDir(dir);
  return dir;
}

function findExistingFile(candidates) {
  for (const filePath of candidates) {
    try {
      if (filePath && fs.existsSync(filePath)) return filePath;
    } catch (_) {}
  }
  return null;
}

function getProjectRoot() {
  return path.join(__dirname, "..");
}

function getNodeBinDir() {
  try {
    const binDir = path.dirname(process.execPath);
    if (binDir && fs.existsSync(path.join(binDir, "node.exe"))) {
      return binDir;
    }
  } catch (_) {}
  return null;
}

function findNodeTool(toolName) {
  const nodeBinDir = getNodeBinDir();
  const candidates = [
    nodeBinDir ? path.join(nodeBinDir, toolName) : null,
    process.env["ProgramFiles"] ? path.join(process.env["ProgramFiles"], "nodejs", toolName) : null,
    process.env["ProgramFiles(x86)"] ? path.join(process.env["ProgramFiles(x86)"], "nodejs", toolName) : null,
  ].filter(Boolean);

  return findExistingFile(candidates);
}

function getAppiumLauncher() {
  const isWin = process.platform === "win32";
  const binName = isWin ? "appium.cmd" : "appium";
  const root = getProjectRoot();
  const resourcesRoot = getResourcesRoot();

  const localIndex = path.join(root, "node_modules", "appium", "index.js");
  if (isWin && fs.existsSync(localIndex) && process.execPath) {
    return { command: process.execPath, prefixArgs: [localIndex] };
  }

  const candidates = [
    path.join(resourcesRoot, "tools", "appium", binName),
    path.join(resourcesRoot, "tools", "appium", "node_modules", ".bin", binName),
    path.join(root, "tools", "appium", binName),
    path.join(root, "tools", "appium", "node_modules", ".bin", binName),
    path.join(root, "node_modules", ".bin", binName),
  ];

  const local = findExistingFile(candidates);
  if (local) return { command: local, prefixArgs: [] };

  // fallback: ใช้ npx appium เพื่อให้ source project เปิด Appium เองได้ง่ายที่สุด
  // ถ้าต้องการบังคับใช้ appium global ให้ตั้ง FLOWBLUE_APPIUM_GLOBAL=1
  if (process.env.FLOWBLUE_APPIUM_GLOBAL === "1") {
    return { command: binName, prefixArgs: [] };
  }

  const npxTool = isWin ? findNodeTool("npx.cmd") || "npx.cmd" : "npx";
  return { command: npxTool, prefixArgs: ["--yes", "appium"] };
}

function getBundledAppiumHome() {
  const resourcesRoot = getResourcesRoot();
  const candidates = [
    process.env.FLOWBLUE_APPIUM_HOME,
    path.join(resourcesRoot, "tools", "appium-home"),
    path.join(getProjectRoot(), "tools", "appium-home"),
  ].filter(Boolean);

  return findExistingFile(candidates);
}

function buildEnv() {
  const env = getAdbEnv();
  const nodeBinDir = getNodeBinDir();
  const toolsDir = PLATFORM_TOOLS_DIR || path.dirname(ADB_PATH);

  if (nodeBinDir && fs.existsSync(nodeBinDir)) {
    env.PATH = `${nodeBinDir}${path.delimiter}${env.PATH || ""}`;
  }

  if (toolsDir && fs.existsSync(toolsDir)) {
    env.PATH = `${toolsDir}${path.delimiter}${env.PATH || ""}`;
    if (ANDROID_SDK_ROOT && fs.existsSync(ANDROID_SDK_ROOT)) {
      env.ANDROID_HOME = ANDROID_SDK_ROOT;
      env.ANDROID_SDK_ROOT = ANDROID_SDK_ROOT;
    }
    if (ADB_PATH && ADB_PATH !== "adb" && fs.existsSync(ADB_PATH)) {
      env.FLOWBLUE_ADB_PATH = ADB_PATH;
    }
  }

  env.LANG = env.LANG || "en_US.UTF-8";
  env.LC_ALL = env.LC_ALL || "en_US.UTF-8";
  env.NODE_DISABLE_COLORS = "1";

  const appiumHome = getBundledAppiumHome();
  if (appiumHome) {
    env.APPIUM_HOME = appiumHome;
  }

  return env;
}

async function waitForStatus(info, timeoutMs = START_TIMEOUT_MS) {
  const startedAt = Date.now();

  while (Date.now() - startedAt < timeoutMs) {
    if (await isPortOpen(info.appiumPort, info.host || DEFAULT_HOST)) {
      return true;
    }
    await sleep(500);
  }

  return false;
}

function spawnAppium(info) {
  const launcher = getAppiumLauncher();
  const logFile = path.join(getLogDir(), `${sanitizeUdid(info.udid)}-${info.appiumPort}.log`);
  const logStream = fs.createWriteStream(logFile, { flags: "a" });
  const useShell = process.platform === "win32" && /\.(cmd|bat)$/i.test(launcher.command);

  const args = [
    ...launcher.prefixArgs,
    "--address",
    info.host || DEFAULT_HOST,
    "--port",
    String(info.appiumPort),
    "--base-path",
    info.path || DEFAULT_PATH,
    "--log-no-colors",
  ];

  if (String(process.env.FLOWBLUE_APPIUM_RELAXED_SECURITY || "0") === "1") {
    args.push("--relaxed-security");
  }

  const child = spawn(launcher.command, args, {
    cwd: getProjectRoot(),
    windowsHide: true,
    shell: useShell,
    stdio: ["ignore", "pipe", "pipe"],
    env: buildEnv(),
  });

  child.stdout.on("data", (chunk) => {
    const text = chunk.toString("utf8");
    logStream.write(text);
    if (process.env.FLOWBLUE_APPIUM_DEBUG === "1") {
      console.log(`[APPIUM ${info.udid}]`, text.trim());
    }
  });

  child.stderr.on("data", (chunk) => {
    const text = chunk.toString("utf8");
    logStream.write(text);
    if (process.env.FLOWBLUE_APPIUM_DEBUG === "1") {
      console.error(`[APPIUM ${info.udid}]`, text.trim());
    }
  });

  child.on("error", (err) => {
    logStream.write(`\n[SPAWN ERROR] ${err.message || err}\n`);
  });

  child.on("exit", (code, signal) => {
    logStream.write(`\n[EXIT] code=${code} signal=${signal}\n`);
    logStream.end();
    if (childByUdid.get(info.udid) === child) {
      childByUdid.delete(info.udid);
    }
  });

  childByUdid.set(info.udid, child);
  return { child, logFile, command: launcher.command, args };
}

async function ensureAppiumForDevice(udidInput) {
  const udid = String(udidInput || "").trim();
  if (!udid) throw new Error("missing device udid");

  if (startingByUdid.has(udid)) {
    return startingByUdid.get(udid);
  }

  const task = (async () => {
    const info = await findAvailableSlot(udid);

    if (await isPortOpen(info.appiumPort, info.host || DEFAULT_HOST)) {
      return info;
    }

    const oldChild = childByUdid.get(udid);
    if (oldChild && !oldChild.killed) {
      const ok = await waitForStatus(info, 5000);
      if (ok) return info;
    }

    const spawned = spawnAppium(info);
    const ready = await waitForStatus(info, START_TIMEOUT_MS);

    if (!ready) {
      try {
        spawned.child.kill();
      } catch (_) {}
      throw new Error(
        `เปิด Appium ไม่สำเร็จที่ ${info.host}:${info.appiumPort} | log: ${spawned.logFile}`
      );
    }

    return info;
  })();

  startingByUdid.set(udid, task);

  try {
    return await task;
  } finally {
    startingByUdid.delete(udid);
  }
}

function getAppiumPortInfo(udidInput) {
  const udid = String(udidInput || "").trim();
  if (!udid) return null;
  const map = readPortMap();
  return map.devices?.[udid] || null;
}

async function stopAppiumForDevice(udidInput) {
  const udid = String(udidInput || "").trim();
  const child = childByUdid.get(udid);
  childByUdid.delete(udid);
  if (!child) return false;

  try {
    child.kill();
    return true;
  } catch (_) {
    return false;
  }
}

async function stopAllAppiumServers() {
  const children = [...childByUdid.entries()];
  childByUdid.clear();

  for (const [, child] of children) {
    try {
      child.kill();
    } catch (_) {}
  }
}

module.exports = {
  ensureAppiumForDevice,
  getAppiumPortInfo,
  stopAppiumForDevice,
  stopAllAppiumServers,
};
