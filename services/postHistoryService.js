const path = require("path");
const { readHistory, saveHistory } = require("../state/postHistoryState");

function ensureRound(data, roundId) {
  if (!data.rounds) data.rounds = {};
  if (!data.rounds[roundId]) {
    data.rounds[roundId] = {
      devices: {},
      usedMedia: [],
    };
  }
  return data.rounds[roundId];
}

function ensureMediaQueues(data) {
  if (!data.mediaQueues) {
    data.mediaQueues = {};
  }
  return data.mediaQueues;
}

function ensureDeviceQueue(data, deviceId) {
  const mediaQueues = ensureMediaQueues(data);

  if (!mediaQueues[deviceId]) {
    mediaQueues[deviceId] = {
      order: [],
      cursor: 0,
      cycle: 1,
      lastFileName: null,
      mode: "shuffle_per_cycle",
      sourceSignature: "",
      updatedAt: null,
    };
  }

  return mediaQueues[deviceId];
}

function ensureDeviceMediaHistory(data, deviceId) {
  if (!data.deviceMediaHistory) data.deviceMediaHistory = {};
  if (!data.deviceMediaHistory[deviceId]) {
    data.deviceMediaHistory[deviceId] = {
      received: [],
      posted: [],
      updatedAt: null,
    };
  }
  return data.deviceMediaHistory[deviceId];
}

function addUnique(list = [], value = "") {
  const text = String(value || "").trim();
  if (!text) return list;
  if (!list.includes(text)) list.push(text);
  return list;
}

function isDevicePostedInRound(roundId, deviceId) {
  const data = readHistory();
  const item = data.rounds?.[roundId]?.devices?.[deviceId];

  return item?.status === "success" || item?.status === "skipped";
}

function isMediaUsedInRound(roundId, fileName) {
  const data = readHistory();
  const round = data.rounds?.[roundId];
  const name = String(fileName || "").trim();
  if (!round || !name) return false;

  const devices = Object.values(round.devices || {});
  const matchingDevices = devices.filter((item) => String(item?.fileName || "").trim() === name);

  if (matchingDevices.length) {
    return matchingDevices.some((item) => item.status !== "failed");
  }

  const used = round.usedMedia || [];
  return used.includes(name);
}

function markMediaUsed(roundId, deviceId, fileName, meta = {}) {
  const data = readHistory();
  const round = ensureRound(data, roundId);

  if (fileName && !round.usedMedia.includes(fileName)) {
    round.usedMedia.push(fileName);
  }

  round.devices[deviceId] = {
    ...(round.devices[deviceId] || {}),
    fileName,
    ...meta,
  };

  saveHistory(data);
}

function appendPostHistory({
  roundId,
  deviceId,
  fileName,
  remoteFileName,
  remotePath,
  mediaType,
  caption,
  status,
  postedAt,
  error,
}) {
  const data = readHistory();
  const round = ensureRound(data, roundId);

  if (fileName && !round.usedMedia.includes(fileName)) {
    round.usedMedia.push(fileName);
  }

  round.devices[deviceId] = {
    fileName,
    remoteFileName: remoteFileName || null,
    remotePath: remotePath || null,
    mediaType: mediaType || null,
    caption,
    status,
    postedAt,
    ...(error ? { error } : {}),
  };

  if (deviceId && fileName) {
    const deviceHistory = ensureDeviceMediaHistory(data, deviceId);
    if (remotePath) addUnique(deviceHistory.received, fileName);
    if (status === "success") addUnique(deviceHistory.posted, fileName);
    deviceHistory.updatedAt = postedAt || new Date().toISOString();
  }

  saveHistory(data);
}

function rebuildDeviceMediaHistory(data = {}) {
  const byDevice = {};
  const rounds = data.rounds || {};

  for (const round of Object.values(rounds)) {
    const devices = round?.devices || {};
    for (const [deviceId, item] of Object.entries(devices)) {
      const fileName = String(item?.fileName || "").trim();
      if (!deviceId || !fileName) continue;

      if (!byDevice[deviceId]) {
        byDevice[deviceId] = {
          received: [],
          posted: [],
          updatedAt: null,
        };
      }

      if (item.status === "success" || item.remotePath) {
        addUnique(byDevice[deviceId].received, fileName);
      }
      if (item.status === "success") {
        addUnique(byDevice[deviceId].posted, fileName);
      }
      if (item.postedAt) byDevice[deviceId].updatedAt = item.postedAt;
    }
  }

  const stored = data.deviceMediaHistory || {};
  for (const [deviceId, item] of Object.entries(stored)) {
    if (!byDevice[deviceId]) {
      byDevice[deviceId] = {
        received: [],
        posted: [],
        updatedAt: item?.updatedAt || null,
      };
    }
    for (const fileName of item?.received || []) addUnique(byDevice[deviceId].received, fileName);
    for (const fileName of item?.posted || []) addUnique(byDevice[deviceId].posted, fileName);
    if (item?.updatedAt) byDevice[deviceId].updatedAt = item.updatedAt;
  }

  return byDevice;
}

function getDeviceUsedMediaMap() {
  const data = readHistory();
  return rebuildDeviceMediaHistory(data);
}

function getUsedMediaForDevice(deviceId) {
  const map = getDeviceUsedMediaMap();
  const item = map?.[deviceId] || { received: [], posted: [], updatedAt: null };
  return {
    received: normalizeFileList(item.received || []),
    posted: normalizeFileList(item.posted || []),
    used: normalizeFileList(item.posted || []),
    updatedAt: item.updatedAt || null,
  };
}

function normalizeFileList(files = []) {
  const seen = new Set();
  return [...files]
    .filter(Boolean)
    .map((f) => String(f).trim())
    .filter(Boolean)
    .filter((fileName) => {
      if (seen.has(fileName)) return false;
      seen.add(fileName);
      return true;
    });
}

function buildSourceSignature(files = [], mode = "shuffle_per_cycle") {
  const normalized = normalizeFileList(files);

  // ✅ manual_order ต้องจำลำดับด้วย
  // เช่น A,B กับ B,A ต้องถือว่าไม่เหมือนกัน
  if (mode === "manual_order") {
    return normalized.join("|");
  }

  return normalized
    .slice()
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }))
    .join("|");
}

function sortFilesNaturally(files = []) {
  return normalizeFileList(files)
    .slice()
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }));
}

function shuffleArray(list = []) {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function buildOrder(files = [], mode = "shuffle_per_cycle") {
  const normalized = normalizeFileList(files);

  // ✅ manual_order = ใช้ตามลำดับที่ผู้ใช้เลือก ห้าม sort ห้าม shuffle
  if (mode === "manual_order") {
    return normalized;
  }

  const sorted = sortFilesNaturally(normalized);

  if (mode === "sequential") {
    return sorted;
  }

  return shuffleArray(sorted);
}

/**
 * รีเซ็ตคิวของ device ใหม่
 */
function resetDeviceMediaQueue(deviceId, files = [], mode = "shuffle_per_cycle") {
  const data = readHistory();
  const queue = ensureDeviceQueue(data, deviceId);

  const normalizedFiles = normalizeFileList(files);
  const nextOrder = buildOrder(normalizedFiles, mode);

  queue.order = nextOrder;
  queue.cursor = 0;
  queue.cycle = 1;
  queue.lastFileName = null;
  queue.mode = mode;
  queue.sourceSignature = buildSourceSignature(normalizedFiles, mode);
  queue.updatedAt = new Date().toISOString();

  saveHistory(data);
  return queue;
}

/**
 * ใช้ตอนมีไฟล์ในโฟลเดอร์เปลี่ยน / เพิ่ม / ลด
 * จะพยายามอัปเดตคิวโดยไม่ทำให้มั่ว
 */
function syncDeviceMediaQueue(deviceId, files = [], mode = "shuffle_per_cycle") {
  const data = readHistory();
  const queue = ensureDeviceQueue(data, deviceId);

  const normalizedFiles = normalizeFileList(files);
  const sourceSignature = buildSourceSignature(normalizedFiles, mode);

  // 👉 ถ้ายังไม่มีคิว → สร้างใหม่
  if (!queue.order?.length) {
    queue.order = buildOrder(normalizedFiles, mode);
    queue.cursor = 0;
    queue.cycle = 1;
    queue.mode = mode;
    queue.sourceSignature = sourceSignature;
    queue.updatedAt = new Date().toISOString();

    saveHistory(data);
    return queue;
  }

  // 👉 ถ้าไฟล์ไม่เปลี่ยนเลย → ใช้ต่อ
  if (queue.sourceSignature === sourceSignature && queue.mode === mode) {
    return queue;
  }

  // ✅ manual_order ถ้าลำดับ/รายการเปลี่ยน ให้ reset คิวใหม่ตามที่ผู้ใช้เลือก
  if (mode === "manual_order") {
    return resetDeviceMediaQueue(deviceId, normalizedFiles, mode);
  }

  // 🔥 สำคัญ: ไม่ reset แต่ “ปรับคิว”
  const oldOrder = [...queue.order];
  const oldCursor = queue.cursor || 0;

  // ส่วนที่ใช้ไปแล้ว (ห้ามยุ่ง)
  const usedPart = oldOrder.slice(0, oldCursor).filter(f => normalizedFiles.includes(f));

  // ส่วนที่ยังไม่ใช้
  const remainingPart = oldOrder.slice(oldCursor).filter(f => normalizedFiles.includes(f));

  // หาไฟล์ใหม่ที่เพิ่มเข้ามา
  const existing = new Set([...usedPart, ...remainingPart]);
  const newFiles = normalizedFiles.filter(f => !existing.has(f));

  let newRemaining;

  if (mode === "sequential") {
    const sorted = sortFilesNaturally(normalizedFiles);
    const usedSet = new Set(usedPart);
    newRemaining = sorted.filter(f => !usedSet.has(f));
  } else {
    // 👇 ไม่ shuffle ทั้งก้อน → shuffle เฉพาะไฟล์ใหม่
    newRemaining = [...remainingPart, ...shuffleArray(newFiles)];
  }

  queue.order = [...usedPart, ...newRemaining];
  queue.cursor = usedPart.length;
  queue.mode = mode;
  queue.sourceSignature = sourceSignature;
  queue.updatedAt = new Date().toISOString();

  saveHistory(data);
  return queue;
}

/**
 * ดึงไฟล์ถัดไปของ device
 * - ใช้ให้ครบทุกไฟล์ก่อน
 * - ครบแล้วค่อยขึ้น cycle ใหม่
 * - sequential = ไล่ตามชื่อ
 * - shuffle_per_cycle = สุ่มหนึ่งครั้งต่อรอบ
 */
function getNextMediaForDevice(deviceId, files = [], mode = "shuffle_per_cycle") {
  const data = readHistory();
  const queue = ensureDeviceQueue(data, deviceId);

  const normalizedFiles = normalizeFileList(files);
  if (!normalizedFiles.length) {
    throw new Error("ไม่พบไฟล์ media สำหรับโพสต์");
  }

  syncDeviceMediaQueue(deviceId, normalizedFiles, mode);

  const freshData = readHistory();
  const freshQueue = ensureDeviceQueue(freshData, deviceId);

  if (!freshQueue.order.length) {
    freshQueue.order = buildOrder(normalizedFiles, mode);
    freshQueue.cursor = 0;
    freshQueue.cycle = freshQueue.cycle || 1;
    freshQueue.mode = mode;
    freshQueue.sourceSignature = buildSourceSignature(normalizedFiles, mode);
  }

  if (freshQueue.cursor >= freshQueue.order.length) {
  // ✅ manual_order = ผู้ใช้เลือกเองกี่ไฟล์ ก็ใช้แค่นั้น ห้ามวนซ้ำ
  if (mode === "manual_order") {
    throw new Error("manual_order_completed");
  }

  freshQueue.cycle += 1;
  freshQueue.order = buildOrder(normalizedFiles, mode);
  freshQueue.cursor = 0;
}

  const fileName = freshQueue.order[freshQueue.cursor];
  freshQueue.lastFileName = fileName;
  freshQueue.cursor += 1;
  freshQueue.updatedAt = new Date().toISOString();

  saveHistory(freshData);

  return {
    fileName,
    cycle: freshQueue.cycle,
    cursor: freshQueue.cursor,
    total: freshQueue.order.length,
    mode: freshQueue.mode,
  };
}

function getDeviceMediaQueue(deviceId) {
  const data = readHistory();
  return data.mediaQueues?.[deviceId] || null;
}

function clearDeviceMediaQueue(deviceId) {
  const data = readHistory();
  if (data.mediaQueues?.[deviceId]) {
    delete data.mediaQueues[deviceId];
    saveHistory(data);
  }
}

module.exports = {
  isDevicePostedInRound,
  isMediaUsedInRound,
  markMediaUsed,
  appendPostHistory,

  resetDeviceMediaQueue,
  syncDeviceMediaQueue,
  getNextMediaForDevice,
  getDeviceMediaQueue,
  clearDeviceMediaQueue,
  getDeviceUsedMediaMap,
  getUsedMediaForDevice,
};
