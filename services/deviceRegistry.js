require("../state/runtime");

const state = new Map();

function createInitialState() {
  return {
    running: false,
    stop: false,
    stopRequested: false,
    currentStep: "idle",
    startedAt: null,
    lastError: null,
  };
}

function ensureDevice(deviceId) {
  if (!deviceId) {
    throw new Error("deviceId is required");
  }

  if (!state.has(deviceId)) {
    state.set(deviceId, createInitialState());
  }

  return state.get(deviceId);
}

function syncGlobal(deviceId) {
  const s = ensureDevice(deviceId);

  global.deviceState ??= {};
  global.deviceState[deviceId] = { ...s }; // clone ป้องกัน reference เพี้ยน
}

function update(deviceId, updater) {
  const s = ensureDevice(deviceId);
  updater(s);
  syncGlobal(deviceId);
  return { ...s }; // คืนค่า clone เสมอ
}

function getDeviceState(deviceId) {
  const s = ensureDevice(deviceId);
  return { ...s }; // กันโดนแก้จากภายนอก
}

function setRunning(deviceId, running) {
  return update(deviceId, (s) => {
    s.running = !!running;

    if (running) {
      s.startedAt = new Date().toISOString();
      s.stop = false;
      s.stopRequested = false;
      s.lastError = null;
    } else {
      s.currentStep = "idle";
    }
  });
}

function requestStop(deviceId) {
  return update(deviceId, (s) => {
    s.stop = true;
    s.stopRequested = true;
  });
}

function clearStop(deviceId) {
  return update(deviceId, (s) => {
    s.stop = false;
    s.stopRequested = false;
  });
}

function setStep(deviceId, step) {
  return update(deviceId, (s) => {
    s.currentStep = step || "unknown";
  });
}

function setLastError(deviceId, error) {
  return update(deviceId, (s) => {
    s.lastError = error ? String(error.message || error) : null;
  });
}

function isStopRequested(deviceId) {
  const s = ensureDevice(deviceId);
  return s.stop === true || s.stopRequested === true;
}

function getAllStates() {
  const result = {};
  for (const [deviceId, s] of state.entries()) {
    result[deviceId] = { ...s };
  }
  return result;
}

module.exports = {
  getDeviceState,
  setRunning,
  requestStop,
  clearStop,
  setStep,
  setLastError,
  isStopRequested,
  getAllStates,
};