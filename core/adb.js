// core/adb.js
const { execFile } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { ADB_PATH } = require("../config/constants");
const { isStopRequested } = require("../services/deviceRegistry");

let lastKnownDevices = [];
let lastKnownDevicesAt = 0;
const DEVICE_CACHE_MS = 15000;

function getAdbEnv() {
  const candidates = [
    process.env.USERPROFILE,
    process.env.HOME,
    os.homedir(),
    "C:\\Users\\user",
  ].filter(Boolean);

  const homeDir = candidates.find((item) => {
    const text = String(item || "").trim();
    return /^[A-Za-z]:\\/.test(text) && text.length > 3;
  }) || "C:\\Users\\user";
  const androidDir = path.join(homeDir, ".android");

  try {
    fs.mkdirSync(androidDir, { recursive: true });
  } catch (_) {}

  const vendorKeys = String(process.env.ADB_VENDOR_KEYS || "").trim();
  const safeVendorKeys = /^[A-Za-z]:\\/.test(vendorKeys)
    ? vendorKeys
    : path.join(androidDir, "adbkey");

  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    const lower = key.toLowerCase();
    if ([
      "userprofile",
      "home",
      "homedrive",
      "homepath",
      "android_user_home",
      "android_sdk_home",
      "adb_vendor_keys",
    ].includes(lower)) {
      delete env[key];
    }
  }

  return {
    ...env,
    USERPROFILE: homeDir,
    HOME: homeDir,
    HOMEDRIVE: path.parse(homeDir).root.replace(/\\$/, "") || "C:",
    HOMEPATH: homeDir.replace(path.parse(homeDir).root, "\\"),
    ANDROID_USER_HOME: androidDir,
    ANDROID_SDK_HOME: homeDir,
    ADB_VENDOR_KEYS: safeVendorKeys,
  };
}

function adb(deviceId, args, options = {}) {
  return new Promise((resolve, reject) => {
    const finalArgs = deviceId
      ? ["-s", deviceId, ...args]
      : args;
    const timeout = Number(options.timeoutMs || 30000);

    const child = execFile(
      ADB_PATH,
      finalArgs,
      { timeout, env: getAdbEnv() }
    );

    let stdout = "";
    let stderr = "";

    const stopWatcher = setInterval(() => {
      try {
        if (deviceId && isStopRequested(deviceId)) {
          child.kill("SIGTERM");
          clearInterval(stopWatcher);
          return reject(new Error("Stopped"));
        }
      } catch (err) {
        child.kill("SIGTERM");
        clearInterval(stopWatcher);
        return reject(err);
      }
    }, 50);

    child.stdout.on("data", data => {
      stdout += data.toString();
    });

    child.stderr.on("data", data => {
      stderr += data.toString();
    });

    child.on("error", err => {
      clearInterval(stopWatcher);
      reject(err);
    });

    child.on("close", code => {
      clearInterval(stopWatcher);

      if (code !== 0 && stderr) {
        return reject(new Error(stderr));
      }

      resolve(stdout);
    });
  });
}

function adbRaw(args) {
  return new Promise((resolve, reject) => {
    execFile(ADB_PATH, args, { timeout: 20000, env: getAdbEnv() }, (err, stdout, stderr) => {
      if (err) {
        return reject(err);
      }

      if (stderr) {
        // ปล่อยผ่านได้ ถ้าอยากเข้มขึ้นค่อยเช็กเพิ่ม
      }

      resolve(stdout.toString());
    });
  });
}

function adbBuffer(deviceId, args, options = {}) {
  return new Promise((resolve, reject) => {
    const finalArgs = deviceId
      ? ["-s", deviceId, ...args]
      : args;
    const timeout = Number(options.timeoutMs || 10000);

    execFile(
      ADB_PATH,
      finalArgs,
      { timeout, env: getAdbEnv(), encoding: "buffer", maxBuffer: options.maxBuffer || 20 * 1024 * 1024 },
      (err, stdout, stderr) => {
        if (err) return reject(err);
        if (stderr && stderr.length && options.rejectOnStderr === true) {
          return reject(new Error(stderr.toString()));
        }
        resolve(stdout);
      }
    );
  });
}

async function getDevices() {
  const attempts = 4;
  let lastErr = null;

  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      if (attempt === 1) {
        await adbRaw(["start-server"]).catch(() => {});
      } else if (
        attempt === 3 &&
        String(process.env.FLOWBLUE_ADB_RECOVER_KILL_SERVER || "0") === "1"
      ) {
        await adbRaw(["kill-server"]).catch(() => {});
        await sleep(300);
        await adbRaw(["start-server"]).catch(() => {});
      }

      const out = await adbRaw(["devices", "-l"]);
      const devices = out
        .split(/\r?\n/)
        .map(line => line.trim())
        .map(line => line.match(/^(\S+)\s+device(?:\s|$)/)?.[1])
        .filter(Boolean);

      if (devices.length > 0 || attempt === attempts) {
        if (devices.length > 0) {
          lastKnownDevices = devices;
          lastKnownDevicesAt = Date.now();
        }
        return devices;
      }
    } catch (err) {
      lastErr = err;
    }

    await sleep(500);
  }

  if (
    lastKnownDevices.length > 0 &&
    Date.now() - lastKnownDevicesAt <= DEVICE_CACHE_MS
  ) {
    return [...lastKnownDevices];
  }

  if (lastErr) throw lastErr;
  return [];
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function sleepWithStop(deviceId, ms) {
  let elapsed = 0;
  const step = 100;

  while (elapsed < ms) {
    if (deviceId && isStopRequested(deviceId)) {
      return true;
    }

    await sleep(step);
    elapsed += step;
  }

  return false;
}

module.exports = {
  adb,
  adbBuffer,
  adbRaw,
  getAdbEnv,
  getDevices,
  sleep,
  sleepWithStop,
};
