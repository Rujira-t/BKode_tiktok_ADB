const { cleanupRemoteMedia } = require("../services/postMediaService");
const { log } = require("./flowRuntime");

async function postCleanupMediaFlow(cfg = {}, deviceId, pushedMedia = null) {
  if (!pushedMedia?.remotePath) {
    return false;
  }

  log(deviceId, "ลบไฟล์หลังโพสต์");

  try {
    const ok = await cleanupRemoteMedia(deviceId, pushedMedia.remotePath, {
      remoteDir: pushedMedia.remoteDir,
      baselinePaths: pushedMedia.remoteBaselinePaths,
      extraPaths: pushedMedia.remoteExtraPaths,
    });

    if (ok) {
      log(deviceId, "ลบไฟล์หลังโพสต์แล้ว");
      return true;
    }

    log(deviceId, "ไม่พบไฟล์ค้างหลังโพสต์");
    return false;
  } catch (err) {
    log(deviceId, `ลบไฟล์หลังโพสต์ไม่สำเร็จ (${err?.message || err})`);
    return false;
  }
}

module.exports = {
  postCleanupMediaFlow,
};
