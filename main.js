const { app, BrowserWindow } = require("electron");
const path = require("path");
const { spawn } = require("child_process");
const fs = require("fs");
const http = require("http");
const { stopAllAppiumServers } = require("./services/appiumManager");
const { ADB_PATH } = require("./config/constants");
const { getAdbEnv } = require("./core/adb");
const DEBUG_ADB = String(process.env.FLOWBLUE_DEBUG_ADB || "0") === "1";

try {
  process.stdout?.setDefaultEncoding?.("utf8");
  process.stderr?.setDefaultEncoding?.("utf8");
} catch (_) {}

app.disableHardwareAcceleration();

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.exit(0);
}

let mainWindow = null;

function getAdbPath() {
  if (ADB_PATH && ADB_PATH !== "adb" && fs.existsSync(ADB_PATH)) return ADB_PATH;
  const localAdb = path.join(__dirname, "tools", "adb.exe");
  if (fs.existsSync(localAdb)) return localAdb;
  return "adb";
}

function waitForServer(url, timeout = 15000) {
  return new Promise((resolve, reject) => {
    const start = Date.now();

    function check() {
      const req = http.get(url, (res) => {
        res.resume();
        resolve(true);
      });

      req.on("error", () => {
        if (Date.now() - start >= timeout) {
          reject(new Error("รอ server นานเกินเวลา"));
        } else {
          setTimeout(check, 500);
        }
      });

      req.setTimeout(2000, () => {
        req.destroy();
        if (Date.now() - start >= timeout) {
          reject(new Error("server ไม่ตอบกลับภายในเวลาที่กำหนด"));
        } else {
          setTimeout(check, 500);
        }
      });
    }

    check();
  });
}

async function createWindow() {
  const webPreferences = {
    contextIsolation: true,
    nodeIntegration: false
  };

  const preloadPath = path.join(__dirname, "preload.js");
  if (fs.existsSync(preloadPath)) {
    webPreferences.preload = preloadPath;
  }

  mainWindow = new BrowserWindow({
    width: 1000,
    height: 700,
    title: "FlowBlue",
    webPreferences
  });

  try {
    await mainWindow.loadURL("http://127.0.0.1:3000");
  } catch (err) {
    console.error("โหลดหน้าเว็บไม่สำเร็จ:", err.message);
  }
}

function runADB() {
  const adbPath = getAdbPath();
  const adb = spawn(adbPath, ["devices", "-l"], { env: getAdbEnv() });

  adb.stdout.on("data", (data) => {
    if (DEBUG_ADB) {
      console.log("[ADB]", data.toString().trim());
    }
  });

  adb.stderr.on("data", (data) => {
    if (DEBUG_ADB) {
      console.error("[ADB ERROR]", data.toString().trim());
    }
  });

  adb.on("error", (err) => {
    console.error("ไม่สามารถเรียก ADB ได้:", err.message);
  });

  adb.on("close", (code) => {
    if (DEBUG_ADB) {
      console.log(`ADB process exited with code ${code}`);
    }
  });
}

app.on("second-instance", () => {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
});

app.whenReady().then(async () => {
  try {
    const { startServer } = require("./server");

    await startServer();
    await waitForServer("http://127.0.0.1:3000");
    await createWindow();

    runADB();
  } catch (err) {
    console.error("เริ่มระบบไม่สำเร็จ:", err.message);
    app.quit();
  }

  app.on("activate", async () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      try {
        await createWindow();
      } catch (err) {
        console.error("เปิดหน้าต่างใหม่ไม่สำเร็จ:", err.message);
      }
    }
  });
});

app.on("before-quit", () => {
  try {
    stopAllAppiumServers();
  } catch (err) {
    console.error("ปิด Appium ไม่สำเร็จ:", err.message || err);
  }
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
