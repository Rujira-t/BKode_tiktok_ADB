const path = require("path");
const fs = require("fs");
const os = require("os");

const isDev = !process.resourcesPath;
const basePath = isDev ? __dirname.replace(/\\config$/, "") : process.resourcesPath;

function existingDir(dirPath) {
  try {
    return dirPath && fs.existsSync(dirPath) && fs.statSync(dirPath).isDirectory()
      ? dirPath
      : null;
  } catch (_) {
    return null;
  }
}

function existingFile(filePath) {
  try {
    return filePath && fs.existsSync(filePath) && fs.statSync(filePath).isFile()
      ? filePath
      : null;
  } catch (_) {
    return null;
  }
}

function findAndroidSdkRoot() {
  const candidates = [
    process.env.FLOWBLUE_ANDROID_SDK_ROOT,
    process.env.ANDROID_SDK_ROOT,
    process.env.ANDROID_HOME,
    path.join(os.homedir(), "AppData", "Local", "Android", "Sdk"),
  ];

  for (const candidate of candidates) {
    const sdkRoot = existingDir(candidate);
    if (
      sdkRoot &&
      existingFile(path.join(sdkRoot, "platform-tools", "adb.exe")) &&
      existingDir(path.join(sdkRoot, "build-tools"))
    ) {
      return sdkRoot;
    }
  }

  return null;
}

const ANDROID_SDK_ROOT = findAndroidSdkRoot();
const PLATFORM_TOOLS_DIR = ANDROID_SDK_ROOT
  ? path.join(ANDROID_SDK_ROOT, "platform-tools")
  : path.join(basePath, "tools");

const PORT = 3000;
const TIKTOK_PKG = "com.ss.android.ugc.trill";
const VPN_PKG = "com.windscribe.vpn";
const ADB_PATH =
  existingFile(process.env.FLOWBLUE_ADB_PATH) ||
  existingFile(path.join(basePath, "tools", "adb.exe")) ||
  existingFile(path.join(PLATFORM_TOOLS_DIR, "adb.exe")) ||
  "adb";

module.exports = {
  PORT,
  TIKTOK_PKG,
  VPN_PKG,
  ANDROID_SDK_ROOT,
  PLATFORM_TOOLS_DIR,
  ADB_PATH,
};
