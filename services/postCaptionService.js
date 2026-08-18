function getCaptionForDevice(deviceId, cfg = {}, schedule = {}) {
  return String(schedule.captionText || "").trim();
}

module.exports = {
  getCaptionForDevice,
};