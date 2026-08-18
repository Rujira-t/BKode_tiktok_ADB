const state = {
  devices: {},
};

function ensureDevice(deviceId) {
  if (!state.devices[deviceId]) {
    state.devices[deviceId] = {
      mode: "normal",
      stop: false,
      isPosting: false,
      currentRoundId: null,
      currentMedia: null,
      lastPostAt: null,
      lastPostRoundId: null,
      lastPostStatus: null,
    };
  }
  return state.devices[deviceId];
}

function setDeviceMode(deviceId, mode) {
  const d = ensureDevice(deviceId);
  d.mode = mode;
  d.isPosting = mode === "posting" || mode === "switching_to_post" || mode === "recovering";
  return d;
}

function setDevicePostContext(deviceId, ctx = {}) {
  const d = ensureDevice(deviceId);
  Object.assign(d, ctx);
  return d;
}

function getDeviceState(deviceId) {
  return ensureDevice(deviceId);
}

module.exports = {
  state,
  ensureDevice,
  setDeviceMode,
  setDevicePostContext,
  getDeviceState,
};