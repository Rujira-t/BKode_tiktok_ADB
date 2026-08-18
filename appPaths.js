const fs = require("fs");
const path = require("path");

function getElectronAppSafely() {
  try {
    const electron = require("electron");
    return electron.app || null;
  } catch (_) {
    return null;
  }
}

function ensureDir(dirPath) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

function getProjectRoot() {
  return __dirname;
}

function getUserDataRoot() {
  const app = getElectronAppSafely();

  if (app && typeof app.getPath === "function") {
    try {
      return app.getPath("userData");
    } catch (_) {}
  }

  return path.join(getProjectRoot(), "runtime-data");
}

function getDataDir() {
  const dir = path.join(getUserDataRoot(), "data");
  ensureDir(dir);
  return dir;
}

function getDataFile(fileName) {
  return path.join(getDataDir(), fileName);
}

function getResourcesRoot() {
  if (process.resourcesPath) {
    return process.resourcesPath;
  }
  return getProjectRoot();
}

// 🔥 ใช้ C:\image เป็นหลัก + fallback กันพัง
function getPostAssetsDir() {
  const fixedDir = "C:\\image";

  try {
    ensureDir(fixedDir);
    return fixedDir;
  } catch (err) {
    // fallback ถ้าเขียน C:\ ไม่ได้
    const fallback = path.join(getUserDataRoot(), "post-assets");
    ensureDir(fallback);
    return fallback;
  }
}

module.exports = {
  ensureDir,
  getProjectRoot,
  getUserDataRoot,
  getDataDir,
  getDataFile,
  getResourcesRoot,
  getPostAssetsDir,
};