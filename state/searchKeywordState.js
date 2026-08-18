const state = global.searchKeywordState || new Map();
global.searchKeywordState = state;

function normalizeKeywords(raw) {
  return String(raw || "")
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function shuffleArray(list) {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function pickKeywordForDevice(deviceId, raw) {
  const lines = normalizeKeywords(raw);
  if (!lines.length) return "";

  const signature = lines.join("\n");
  let bucket = state.get(deviceId);

  if (!bucket || bucket.signature !== signature) {
    bucket = {
      signature,
      pool: shuffleArray(lines),
      used: new Set(),
    };
    state.set(deviceId, bucket);
  }

  if (!bucket.pool.length) {
    bucket.used = new Set();
    bucket.pool = shuffleArray(lines);
  }

  const keyword = bucket.pool.shift() || "";
  if (keyword) bucket.used.add(keyword);

  return keyword;
}

function clearKeywordState(deviceId) {
  state.delete(deviceId);
}

module.exports = {
  pickKeywordForDevice,
  clearKeywordState,
};