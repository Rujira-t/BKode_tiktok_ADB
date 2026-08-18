const fs = require("fs");
const path = require("path");
const { adb, sleep } = require("../core/adb");
const {
  isMediaUsedInRound,
  markMediaUsed,
  getNextMediaForDevice,
  getUsedMediaForDevice,
} = require("./postHistoryService");

const IMAGE_EXTS = new Set([".jpg", ".jpeg", ".png", ".webp"]);
const VIDEO_EXTS = new Set([".mp4", ".mov", ".m4v"]);
const DEBUG_POST_MEDIA = String(process.env.FLOWBLUE_DEBUG_POST_MEDIA || "0") === "1";

function getMediaTypeByExt(ext = "") {
  const e = String(ext).toLowerCase();

  if (IMAGE_EXTS.has(e)) return "image";
  if (VIDEO_EXTS.has(e)) return "video";
  return "unknown";
}

function listMediaFiles(mediaDir) {
  const dir = path.resolve(mediaDir);

  if (!fs.existsSync(dir)) {
    return [];
  }

  return fs
    .readdirSync(dir)
    .filter((fileName) => {
      const fullPath = path.join(dir, fileName);
      return fs.existsSync(fullPath) && fs.statSync(fullPath).isFile();
    })
    .map((fileName) => {
      const ext = path.extname(fileName).toLowerCase();
      const type = getMediaTypeByExt(ext);

      return {
        fileName,
        ext,
        type,
        localPath: path.join(dir, fileName),
      };
    })
    .filter((item) => item.type !== "unknown");
}

/**
 * mode:
 * - "shuffle_per_cycle" = สุ่ม 1 ครั้งต่อรอบ แล้วใช้ให้ครบทุกไฟล์ก่อนค่อยสุ่มใหม่
 * - "sequential" = เรียงตามชื่อไฟล์ ใช้ให้ครบก่อนค่อยวนใหม่
 */
function pickMediaForDevice({
  deviceId,
  roundId,
  mediaDir,
  mediaType = "auto",
  selectionMode = "shuffle_per_cycle",
  selectedMediaOrder = [],
  manualOrderLimit = 0,
  stopWhenManualOrderDone = false,
}) {
  const isManualOrder =
  selectionMode === "manual_order" &&
  Array.isArray(selectedMediaOrder) &&
  selectedMediaOrder.length;

const requestedMediaType = String(mediaType || "auto").trim().toLowerCase();
const libraryMedia = listMediaFiles(mediaDir).filter((item) => {
  // ถ้าเลือกเองจากหน้าแอพ ให้ใช้ตามไฟล์ที่ติ๊ก ไม่ต้องกรอง image/video
  if (!requestedMediaType || requestedMediaType === "auto") return true;
  return item.type === requestedMediaType;
});

const allMedia = libraryMedia.filter((item) => {
  if (isManualOrder) {
    return selectedMediaOrder.includes(item.fileName);
  }

  return true;
});

  if (!allMedia.length) {
  throw new Error(
    isManualOrder
      ? "ไม่พบไฟล์ที่เลือกไว้ในโฟลเดอร์โพสต์"
      : `No ${mediaType || "media"} files found in: ${mediaDir}`
  );
}

let fileNames = allMedia.map((item) => item.fileName);

if (
  selectionMode === "manual_order" &&
  Array.isArray(selectedMediaOrder) &&
  selectedMediaOrder.length
) {
  fileNames = selectedMediaOrder.filter((name) =>
    allMedia.some((item) => item.fileName === name)
  );

  if (!fileNames.length) {
    throw new Error("ไม่พบไฟล์ที่เลือกไว้");
  }
}

const manualLimit = Number(manualOrderLimit || fileNames.length || 0);

if (
  selectionMode === "manual_order" &&
  stopWhenManualOrderDone &&
  manualLimit > 0
) {
  fileNames = fileNames.slice(0, manualLimit);
}

const usedByThisDevice = new Set(getUsedMediaForDevice(deviceId).used || []);
fileNames = fileNames.filter((fileName) => !usedByThisDevice.has(fileName));

if (!fileNames.length) {
  throw new Error("device_media_already_used");
}

let pickedFromFallback = false;

if (roundId) {
  fileNames = fileNames.filter((fileName) => !isMediaUsedInRound(roundId, fileName));

  if (!fileNames.length && isManualOrder) {
    const selectedSet = new Set(selectedMediaOrder);
    fileNames = libraryMedia
      .map((item) => item.fileName)
      .filter((fileName) => !selectedSet.has(fileName))
      .filter((fileName) => !usedByThisDevice.has(fileName))
      .filter((fileName) => !isMediaUsedInRound(roundId, fileName));

    pickedFromFallback = fileNames.length > 0;
  }

  if (!fileNames.length) {
    throw new Error(
      isManualOrder
        ? "no_new_media_available_for_round"
        : "round_media_already_used"
    );
  }
}

  const effectiveSelectionMode = pickedFromFallback ? "fallback_shuffle" : selectionMode;
  const pickedInfo = pickedFromFallback
    ? {
        fileName: fileNames[Math.floor(Math.random() * fileNames.length)],
        cycle: 1,
        cursor: 1,
        total: fileNames.length,
        mode: effectiveSelectionMode,
      }
    : isManualOrder
      ? {
          fileName: fileNames[0],
          cycle: 1,
          cursor: Math.max(1, selectedMediaOrder.indexOf(fileNames[0]) + 1),
          total: selectedMediaOrder.length || fileNames.length,
          mode: effectiveSelectionMode,
        }
      : getNextMediaForDevice(deviceId, fileNames, effectiveSelectionMode);

  const picked = libraryMedia.find((item) => item.fileName === pickedInfo.fileName);

  if (!picked) {
    throw new Error(`Selected media not found in directory: ${pickedInfo.fileName}`);
  }

  if (roundId) {
    const alreadyUsedInRound = isMediaUsedInRound(roundId, picked.fileName);

    markMediaUsed(roundId, deviceId, picked.fileName, {
      status: "reserved",
      reservedAt: new Date().toISOString(),
      mediaType: picked.type || mediaType,
      selectionMode: effectiveSelectionMode,
      originalSelectionMode: selectionMode,
      pickedFromFallback,
      cycle: pickedInfo.cycle,
      cursor: pickedInfo.cursor,
      total: pickedInfo.total,
      alreadyUsedInRound,
    });
  }

  return {
    ...picked,
    cycle: pickedInfo.cycle,
    cursor: pickedInfo.cursor,
    total: pickedInfo.total,
    selectionMode: effectiveSelectionMode,
    originalSelectionMode: selectionMode,
    pickedFromFallback,
  };
}

function buildRemoteMediaPath(remoteDir, fileName) {
  const safeRemoteDir = String(remoteDir || "").replace(/\/+$/, "");
  return `${safeRemoteDir}/${fileName}`;
}

function getSafeMediaExt(fileName) {
  const ext = String(path.extname(fileName || "") || "").toLowerCase();
  if (/^\.[a-z0-9]{1,8}$/.test(ext)) return ext;
  return ".mp4";
}

function safeAsciiToken(value, fallback = "media") {
  const token = String(value || "")
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 48);
  return token || fallback;
}

function buildUniqueRemoteFileName(fileName, deviceId) {
  const ext = getSafeMediaExt(fileName);
  const deviceToken = safeAsciiToken(deviceId, "device");
  const stamp = Date.now();
  const random = Math.random().toString(36).slice(2, 8);
  return `tt_${deviceToken}_${stamp}_${random}${ext}`;
}

function getPushStageDir() {
  const dir = path.join(__dirname, "..", "runtime-data", "tmp-push");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function prepareAdbPushSource(media, deviceId) {
  const ext = getSafeMediaExt(media.fileName || media.localPath);
  const fileName = `${safeAsciiToken(deviceId, "device")}_${Date.now()}_${Math.random()
    .toString(36)
    .slice(2, 8)}${ext}`;
  const stagedPath = path.join(getPushStageDir(), fileName);
  fs.copyFileSync(media.localPath, stagedPath);
  return stagedPath;
}

async function ensureRemoteDir(deviceId, remoteDir) {
  await adb(deviceId, ["shell", "mkdir", "-p", remoteDir]);
}

async function removeRemoteIfExists(deviceId, remotePath) {
  try {
    await adb(deviceId, ["shell", "rm", "-f", remotePath]);
    return true;
  } catch (_) {
    return false;
  }
}

async function listRemoteDirFiles(deviceId, remoteDir) {
  const dir = String(remoteDir || "").trim();
  if (!dir) return [];

  try {
    const out = await adb(deviceId, [
      "shell",
      "find",
      dir,
      "-maxdepth",
      "1",
      "-type",
      "f",
      "-print",
    ]);

    return String(out || "")
      .split(/\r?\n/)
      .map((item) => item.trim())
      .filter((item) => item.startsWith(`${dir}/`));
  } catch (_) {
    return [];
  }
}

function getRemoteDir(remotePath) {
  const text = String(remotePath || "").trim();
  const index = text.lastIndexOf("/");
  if (index <= 0) return "";
  return text.slice(0, index);
}

function getGeneratedRemotePrefix(deviceId) {
  return `tt_${safeAsciiToken(deviceId, "device")}_`;
}

async function deleteMediaStoreEntry(deviceId, remotePath) {
  const pathText = String(remotePath || "").replace(/'/g, "''");
  if (!pathText) return;

  const where = `_data='${pathText}'`;
  const uris = [
    "content://media/external/video/media",
    "content://media/external/images/media",
    "content://media/external/file",
  ];

  for (const uri of uris) {
    try {
      await adb(deviceId, ["shell", "content", "delete", "--uri", uri, "--where", where]);
    } catch (_) {}
  }
}

async function cleanupGeneratedRemoteMedia(deviceId, remoteDir) {
  const dir = String(remoteDir || "").trim();
  if (!dir) return false;

  const prefix = getGeneratedRemotePrefix(deviceId);

  try {
    const out = await adb(deviceId, [
      "shell",
      "find",
      dir,
      "-maxdepth",
      "1",
      "-type",
      "f",
      "-name",
      `${prefix}*`,
      "-print",
    ]);

    const paths = String(out || "")
      .split(/\r?\n/)
      .map((item) => item.trim())
      .filter((item) => item.startsWith(`${dir}/`) && item.includes(`/${prefix}`));

    let removed = false;
    for (const item of paths) {
      removed = (await removeRemoteIfExists(deviceId, item)) || removed;
      await deleteMediaStoreEntry(deviceId, item);
    }

    return removed;
  } catch (_) {
    return false;
  }
}

async function cleanupAddedRemoteMedia(deviceId, remoteDir, baselinePaths = []) {
  const dir = String(remoteDir || "").trim();
  if (!dir || !Array.isArray(baselinePaths)) return false;

  const baseline = new Set(baselinePaths.map((item) => String(item || "").trim()));
  const currentPaths = await listRemoteDirFiles(deviceId, dir);
  const addedPaths = currentPaths.filter((item) => !baseline.has(item));

  let removed = false;
  for (const item of addedPaths) {
    removed = (await removeRemoteIfExists(deviceId, item)) || removed;
    await deleteMediaStoreEntry(deviceId, item);
  }

  return removed;
}

async function verifyRemoteFile(deviceId, remotePath) {
  try {
    const out = await adb(deviceId, ["shell", "ls", "-l", remotePath]);
    return String(out || "").includes(path.basename(remotePath));
  } catch (_) {
    return false;
  }
}

async function scanMedia(deviceId, remotePath) {
  const uri = `file://${remotePath}`;

  try {
    await adb(deviceId, [
      "shell",
      "am",
      "broadcast",
      "-a",
      "android.intent.action.MEDIA_SCANNER_SCAN_FILE",
      "-d",
      uri,
    ]);
  } catch (_) {}

  try {
    await adb(deviceId, ["shell", "cmd", "media", "scan", remotePath]);
  } catch (_) {}

  try {
    await adb(deviceId, [
      "shell",
      "am",
      "broadcast",
      "-a",
      "android.intent.action.MEDIA_MOUNTED",
      "-d",
      "file:///sdcard",
    ]);
  } catch (_) {}
}

async function waitForRemoteVisible(deviceId, remotePath, timeoutMs = 5000) {
  const started = Date.now();

  while (Date.now() - started < timeoutMs) {
    const exists = await verifyRemoteFile(deviceId, remotePath);
    if (exists) return true;
    await sleep(500);
  }

  return false;
}

async function pushMediaToDevice(deviceId, media, remoteDir) {
  if (!media?.localPath || !media?.fileName) {
    throw new Error("Invalid media object");
  }

  if (!remoteDir) {
    throw new Error("remoteDir is required");
  }

  if (!fs.existsSync(media.localPath)) {
    throw new Error(`Local file not found: ${media.localPath}`);
  }

  const stat = fs.statSync(media.localPath);
  if (!stat.isFile()) {
    throw new Error(`Local path is not a file: ${media.localPath}`);
  }

  await ensureRemoteDir(deviceId, remoteDir);
  const filesBeforePush = new Set(await listRemoteDirFiles(deviceId, remoteDir));

  const remoteFileName = buildUniqueRemoteFileName(media.fileName, deviceId);
  const remotePath = buildRemoteMediaPath(remoteDir, remoteFileName);
  const pushSourcePath = prepareAdbPushSource(media, deviceId);

  try {
    await removeRemoteIfExists(deviceId, remotePath);

    if (DEBUG_POST_MEDIA) {
      console.log("[pushMediaToDevice] localPath =", media.localPath);
      console.log("[pushMediaToDevice] pushSourcePath =", pushSourcePath);
      console.log("[pushMediaToDevice] originalFileName =", media.fileName);
      console.log("[pushMediaToDevice] remoteFileName =", remoteFileName);
      console.log("[pushMediaToDevice] remotePath =", remotePath);
    }

    const pushOut = await adb(deviceId, ["push", pushSourcePath, remotePath]);
    if (DEBUG_POST_MEDIA) {
      console.log("[pushMediaToDevice] adb push output =", String(pushOut || "").trim());
    }
  } finally {
    try {
      fs.unlinkSync(pushSourcePath);
    } catch (_) {}
  }

  try {
    await adb(deviceId, ["shell", "touch", remotePath]);
  } catch (e) {
    if (DEBUG_POST_MEDIA) {
      console.log("[pushMediaToDevice] touch failed =", String(e?.message || e));
    }
  }

  const existsAfterPush = await waitForRemoteVisible(deviceId, remotePath, 6000);
  if (!existsAfterPush) {
    throw new Error(`Push finished but remote file not found: ${remotePath}`);
  }

  await scanMedia(deviceId, remotePath);
  await sleep(12000);
  const filesAfterPush = await listRemoteDirFiles(deviceId, remoteDir);
  const remoteExtraPaths = filesAfterPush.filter(
    (item) => item !== remotePath && !filesBeforePush.has(item)
  );

  return {
    ...media,
    remoteFileName,
    remotePath,
    remoteDir,
    remoteBaselinePaths: [...filesBeforePush],
    remoteExtraPaths,
  };
}

async function cleanupRemoteMedia(deviceId, remotePath, options = {}) {
  if (!remotePath) return false;
  const remoteDir = options.remoteDir || getRemoteDir(remotePath);
  const removedExact = await removeRemoteIfExists(deviceId, remotePath);
  await deleteMediaStoreEntry(deviceId, remotePath);

  let removedExtra = false;
  const extraPaths = Array.isArray(options.extraPaths) ? options.extraPaths : [];
  for (const item of extraPaths) {
    if (String(item || "").startsWith(`${remoteDir}/`)) {
      removedExtra = (await removeRemoteIfExists(deviceId, item)) || removedExtra;
      await deleteMediaStoreEntry(deviceId, item);
    }
  }

  const removedGenerated = await cleanupGeneratedRemoteMedia(deviceId, remoteDir);
  const removedAdded = await cleanupAddedRemoteMedia(
    deviceId,
    remoteDir,
    options.baselinePaths
  );
  await scanMedia(deviceId, remoteDir || remotePath);
  return removedExact || removedExtra || removedGenerated || removedAdded;
}

module.exports = {
  IMAGE_EXTS,
  VIDEO_EXTS,
  listMediaFiles,
  pickMediaForDevice,
  buildRemoteMediaPath,
  buildUniqueRemoteFileName,
  pushMediaToDevice,
  cleanupRemoteMedia,
};
