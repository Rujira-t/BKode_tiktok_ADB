let currentDevice = null;
let selectedDeviceIds = new Set();
let selectedPostMediaOrderByDevice = {};
let currentLicense = null;

function getSelectedMediaOrder() {
  if (!currentDevice) return [];
  return selectedPostMediaOrderByDevice[currentDevice] || [];
}

function setSelectedMediaOrder(order = []) {
  if (!currentDevice) return;
  selectedPostMediaOrderByDevice[currentDevice] = Array.isArray(order) ? order : [];
}

function shuffleList(list = []) {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

const deviceLogs = {};
const LOG_CLEAR_BACKUP_KEY = "flowblue.clearedLogBackups";
const clearedLogBackups = loadClearedLogBackups();
const deviceStatuses = {};
let latestDevices = [];

// =========================
// ELEMENTS
// =========================
const el = {
  log: document.getElementById("log"),
  deviceCount: document.getElementById("deviceCount"),
  deviceList: document.getElementById("deviceList"),
  deviceTitle: document.getElementById("deviceTitle"),
  selectedDeviceCard: document.getElementById("selectedDeviceCard"),
  openDeviceAllBtn: document.getElementById("openDeviceAllBtn"),
  deviceModal: document.getElementById("deviceModal"),
  allDeviceList: document.getElementById("allDeviceList"),
  modalSelectedDeviceName: document.getElementById("modalSelectedDeviceName"),
  modalDeviceTotal: document.getElementById("modalDeviceTotal"),
  modalSelectedDeviceCount: document.getElementById("modalSelectedDeviceCount"),
  selectAllDevicesBtn: document.getElementById("selectAllDevicesBtn"),
  clearDeviceSelectionBtn: document.getElementById("clearDeviceSelectionBtn"),
  modalDeviceName: document.getElementById("modalDeviceName"),
  runStatusText: document.getElementById("runStatusText"),

  startBtn: document.getElementById("startBtn"),
  stopBtn: document.getElementById("stopBtn"),
  modalStartBtn: document.getElementById("modalStartBtn"),
  modalStopBtn: document.getElementById("modalStopBtn"),

  runF1: document.getElementById("runF1"),
  runF2: document.getElementById("runF2"),
  randomMode: document.getElementById("randomMode"),

  loops: document.getElementById("loops"),
  rounds: document.getElementById("rounds"),
  waitSec: document.getElementById("waitSec"),
  waitSwitch: document.getElementById("waitSwitch"),

  ds: document.getElementById("ds"),
  dm: document.getElementById("dm"),
  dl: document.getElementById("dl"),

  captionList: document.getElementById("captionList"),
  commentList: document.getElementById("commentList"),
  searchList: document.getElementById("searchList"),

  warmupMinutes: document.getElementById("warmupMinutes"),
  minWatchSeconds: document.getElementById("minWatchSeconds"),
  maxWatchSeconds: document.getElementById("maxWatchSeconds"),

  flow2AddCount: document.getElementById("flow2AddCount"),
  flow2WarmupMinutes: document.getElementById("flow2WarmupMinutes"),
  flow2MinWatchSeconds: document.getElementById("flow2MinWatchSeconds"),
  flow2MaxWatchSeconds: document.getElementById("flow2MaxWatchSeconds"),
  flow2Rounds: document.getElementById("flow2Rounds"),
  flow2WaitNextRound: document.getElementById("flow2WaitNextRound"),
  waitAfterF1ToF2: document.getElementById("waitAfterF1ToF2"),

  postEnabled: document.getElementById("postEnabled"),
  postMediaType: document.getElementById("postMediaType"),
  postCaptionText: document.getElementById("captionList"),
  postScheduleStatus: document.getElementById("postScheduleStatus"),
  postTimeList: document.getElementById("postTimeList"),
  postReturnWait: document.getElementById("postReturnWait"),

  postImageFiles: document.getElementById("postImageFiles"),
  postImageStatus: document.getElementById("postImageStatus"),
  postImageList: document.getElementById("postImageList"),
  postDistributeCount: document.getElementById("postDistributeCount"),

  selectedMediaList: document.getElementById("selectedMediaList"),
  selectedMediaCount: document.getElementById("selectedMediaCount"),

  settingsModal: document.getElementById("settingsModal"),
  licenseBox: document.getElementById("licenseBox"),
  licenseUser: document.getElementById("licenseUser"),
  licenseRole: document.getElementById("licenseRole"),
  licensePackage: document.getElementById("licensePackage"),
  licenseDevices: document.getElementById("licenseDevices"),
  licenseExpire: document.getElementById("licenseExpire"),

  appDialog: document.getElementById("appDialog"),
  appDialogIcon: document.getElementById("appDialogIcon"),
  appDialogEyebrow: document.getElementById("appDialogEyebrow"),
  appDialogTitle: document.getElementById("appDialogTitle"),
  appDialogMessage: document.getElementById("appDialogMessage"),
  appDialogDetails: document.getElementById("appDialogDetails"),
  appDialogOk: document.getElementById("appDialogOk"),
  appDialogCancel: document.getElementById("appDialogCancel")
};

let activeAppDialogResolve = null;

function escapeHtml(value = "") {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function renderDialogDetails(details) {
  if (!el.appDialogDetails) return;

  if (!details) {
    el.appDialogDetails.classList.remove("show");
    el.appDialogDetails.innerHTML = "";
    return;
  }

  const rows = Array.isArray(details)
    ? details
    : String(details)
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean);

  if (!rows.length) {
    el.appDialogDetails.classList.remove("show");
    el.appDialogDetails.innerHTML = "";
    return;
  }

  el.appDialogDetails.innerHTML = rows.map((row) => {
    if (Array.isArray(row)) {
      const [label, value] = row;
      return `<div class="app-dialog-detail-row"><span>${escapeHtml(label)}</span><b>${escapeHtml(value)}</b></div>`;
    }
    if (typeof row === "object" && row) {
      return `<div class="app-dialog-detail-row"><span>${escapeHtml(row.label || "")}</span><b>${escapeHtml(row.value || "")}</b></div>`;
    }
    return `<div>${escapeHtml(row)}</div>`;
  }).join("");
  el.appDialogDetails.classList.add("show");
}

function closeAppDialog(result = false) {
  if (!el.appDialog) return;
  el.appDialog.classList.remove("show", "confirm");
  el.appDialog.setAttribute("aria-hidden", "true");

  const resolve = activeAppDialogResolve;
  activeAppDialogResolve = null;
  if (resolve) resolve(result);
}

function showAppDialog(options = {}) {
  if (!el.appDialog) {
    return Promise.resolve(options.type !== "confirm");
  }

  if (activeAppDialogResolve) closeAppDialog(false);

  const type = options.type || "info";
  const isConfirm = type === "confirm";
  const tone = options.tone || (isConfirm ? "warn" : "info");

  el.appDialog.classList.toggle("confirm", isConfirm);
  el.appDialog.classList.add("show");
  el.appDialog.setAttribute("aria-hidden", "false");

  if (el.appDialogIcon) {
    el.appDialogIcon.className = `app-dialog-icon ${tone}`;
    el.appDialogIcon.textContent = options.icon || (isConfirm ? "!" : "i");
  }
  if (el.appDialogEyebrow) el.appDialogEyebrow.textContent = options.eyebrow || "FlowBlue";
  if (el.appDialogTitle) el.appDialogTitle.textContent = options.title || "แจ้งเตือน";
  if (el.appDialogMessage) el.appDialogMessage.textContent = options.message || "";
  if (el.appDialogOk) el.appDialogOk.textContent = options.okText || (isConfirm ? "ยืนยัน" : "ตกลง");
  if (el.appDialogCancel) el.appDialogCancel.textContent = options.cancelText || "ยกเลิก";

  renderDialogDetails(options.details);

  return new Promise((resolve) => {
    activeAppDialogResolve = resolve;
    el.appDialogOk.onclick = () => closeAppDialog(true);
    el.appDialogCancel.onclick = () => closeAppDialog(false);
    const backdrop = el.appDialog.querySelector(".app-dialog-backdrop");
    if (backdrop) backdrop.onclick = () => closeAppDialog(false);
    setTimeout(() => el.appDialogOk?.focus(), 0);
  });
}

function showAppAlert(title, message = "", options = {}) {
  return showAppDialog({ ...options, type: "alert", title, message });
}

function showAppConfirm(title, message = "", options = {}) {
  return showAppDialog({ ...options, type: "confirm", title, message });
}

function normalizeAppNotice(message = "") {
  const text = String(message || "");
  const lower = text.toLowerCase();

  if (text.includes("Device") || text.includes("device")) {
    if (text.includes("Apply All")) return { title: "ไม่มี Device", message: "ยังไม่มีเครื่องให้ใช้งาน", tone: "warn", icon: "!" };
    if (lower.includes("select") || text.includes("เลือก")) return { title: "เลือก Device ก่อน", message: "เลือกเครื่องที่ต้องการใช้งาน", tone: "warn", icon: "!" };
  }

  if (text.includes("Start") || lower.includes("start")) {
    return { title: "เริ่มงานไม่สำเร็จ", message: "ตรวจสอบ Device แล้วลองใหม่", tone: "warn", icon: "!" };
  }

  if (text.includes("ไฟล์") || text.includes("รูป")) {
    if (text.includes("ไม่พอ")) return { title: "ไฟล์ไม่พอ", message: "เพิ่มไฟล์แล้วลองใหม่", tone: "warn", icon: "!" };
    if (text.includes("ยังไม่มี")) return { title: "ยังไม่มีไฟล์", message: "เลือกไฟล์ก่อนกระจายงาน", tone: "warn", icon: "!" };
    return { title: "เลือกไฟล์ก่อน", message: "ยังไม่ได้เลือกไฟล์", tone: "warn", icon: "!" };
  }

  if (text.includes("สำเร็จ")) {
    return { title: "สำเร็จ", message: text.replace(/\s+/g, " ").trim(), tone: "success", icon: "✓" };
  }

  return { title: "แจ้งเตือน", message: text.replace(/\s+/g, " ").trim(), tone: "info", icon: "i" };
}

window.alert = function appAlert(message) {
  const notice = normalizeAppNotice(message);
  showAppAlert(notice.title, notice.message, notice);
};

function getPostMediaType() {
  return el.postMediaType?.value || "auto";
}

function setPostMediaType(value = "auto") {
  if (el.postMediaType) {
    el.postMediaType.value = value || "auto";
  }
}

// =========================
// API HELPERS
// =========================
function redirectToLogin() {
  window.location.href = "/login.html";
}

async function readJsonResponse(response) {
  const data = await response.json().catch(() => ({}));

  if (response.status === 401) {
    redirectToLogin();
    return { ok: false, error: "กรุณาเข้าสู่ระบบก่อน" };
  }

  return data;
}

async function apiGet(url) {
  const r = await fetch(url, { credentials: "same-origin", cache: "no-store" });
  return readJsonResponse(r);
}

async function apiPost(url, body = {}) {
  const r = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "same-origin",
    cache: "no-store",
    body: JSON.stringify(body),
  });
  return readJsonResponse(r);
}

async function apiDelete(url) {
  const r = await fetch(url, { method: "DELETE", credentials: "same-origin" });
  return readJsonResponse(r);
}

async function logout() {
  try {
    await apiPost("/api/auth/logout", {});
  } finally {
    redirectToLogin();
  }
}

// =========================
// STORAGE HELPERS
// =========================
function getDeviceKey(prefix, deviceId) {
  return `${prefix}_${deviceId}`;
}

function saveTextForDevice(prefix, deviceId, value) {
  if (!deviceId) return;
  localStorage.setItem(getDeviceKey(prefix, deviceId), value || "");
}

function loadTextForDevice(prefix, deviceId) {
  if (!deviceId) return "";
  return localStorage.getItem(getDeviceKey(prefix, deviceId)) || "";
}

function loadClearedLogBackups() {
  try {
    return JSON.parse(localStorage.getItem(LOG_CLEAR_BACKUP_KEY) || "{}");
  } catch {
    return {};
  }
}

function saveClearedLogBackups() {
  localStorage.setItem(LOG_CLEAR_BACKUP_KEY, JSON.stringify(clearedLogBackups));
}

function filterClearedLogLines(deviceId, logs = []) {
  const clearedLines = clearedLogBackups[deviceId] || [];
  if (!clearedLines.length) return Array.isArray(logs) ? logs : [];

  const clearedSet = new Set(clearedLines);
  return (Array.isArray(logs) ? logs : []).filter((line) => !clearedSet.has(line));
}

function saveSettingsForDevice(deviceId) {
  if (!deviceId) return;

  const data = {
    runF1: el.runF1.checked,
    runF2: el.runF2.checked,
    randomMode: el.randomMode.checked,

    postEnabled: !!el.postEnabled.checked,
postMediaType: getPostMediaType(),

    loops: el.loops.value,
    rounds: el.rounds.value,
    waitSec: el.waitSec.value,
    waitSwitch: el.waitSwitch.value,

    warmupMinutes: el.warmupMinutes.value,
    minWatchSeconds: el.minWatchSeconds.value,
    maxWatchSeconds: el.maxWatchSeconds.value,

    flow2AddCount: el.flow2AddCount.value,
    flow2WarmupMinutes: el.flow2WarmupMinutes.value,
    flow2MinWatchSeconds: el.flow2MinWatchSeconds.value,
    flow2MaxWatchSeconds: el.flow2MaxWatchSeconds.value,
    flow2Rounds: el.flow2Rounds.value,
    flow2WaitNextRound: el.flow2WaitNextRound.value,
    waitAfterF1ToF2: el.waitAfterF1ToF2.value,

    postReturnWait: el.postReturnWait.value,

    ds: el.ds.value,
    dm: el.dm.value,
    dl: el.dl.value
  };

  localStorage.setItem(getDeviceKey("settings", deviceId), JSON.stringify(data));
}

function loadSettingsForDevice(deviceId) {
  if (!deviceId) return;

  const raw = localStorage.getItem(getDeviceKey("settings", deviceId));
  if (!raw) return;

  const data = JSON.parse(raw);

  el.runF1.checked = data.runF1 ?? true;
  el.runF2.checked = data.runF2 ?? false;
  el.randomMode.checked = data.randomMode ?? false;

  el.loops.value = data.loops ?? 3;
  el.rounds.value = data.rounds ?? 1;
  el.waitSec.value = data.waitSec ?? 20;
  el.waitSwitch.value = data.waitSwitch ?? 0;

  el.warmupMinutes.value = data.warmupMinutes ?? "";
  el.minWatchSeconds.value = data.minWatchSeconds ?? 15;
  el.maxWatchSeconds.value = data.maxWatchSeconds ?? 30;

  el.flow2AddCount.value = data.flow2AddCount ?? "";
  el.flow2WarmupMinutes.value = data.flow2WarmupMinutes ?? "";
  el.flow2MinWatchSeconds.value = data.flow2MinWatchSeconds ?? 15;
  el.flow2MaxWatchSeconds.value = data.flow2MaxWatchSeconds ?? 30;
  el.flow2Rounds.value = data.flow2Rounds ?? 1;
  el.flow2WaitNextRound.value = data.flow2WaitNextRound ?? 10;
  el.waitAfterF1ToF2.value = data.waitAfterF1ToF2 ?? 3;
  el.postReturnWait.value = data.postReturnWait ?? "";

  el.ds.value = data.ds ?? 800;
  el.dm.value = data.dm ?? 1200;
  el.dl.value = data.dl ?? 1500;
}

// =========================
// CONFIG
// =========================
function cfg() {
  return {
    deviceMode: "single",
    deviceId: currentDevice,

    runF1: el.runF1.checked,
    runF2: el.runF2.checked,

    postEnabled: !!el.postEnabled.checked,
    postMediaType: getPostMediaType(),

    loops: +el.loops.value,
    rounds: +el.rounds.value,
    waitAfterLoop: +el.waitSec.value * 60 * 1000,
    waitBeforeSwitch: +el.waitSwitch.value * 60 * 1000,

    delayShort: +el.ds.value,
    delayMed: +el.dm.value,
    delayLong: +el.dl.value,

    captionRaw: el.captionList.value || "",
    commentRaw: el.commentList.value || "",
    searchRaw: el.searchList.value || "",

    warmupMinutes: +el.warmupMinutes.value,
    minWatchSeconds: +el.minWatchSeconds.value,
    maxWatchSeconds: +el.maxWatchSeconds.value,

    flow2AddCount: Number(el.flow2AddCount.value),
    flow2WarmupMinutes: +el.flow2WarmupMinutes.value,
    flow2MinWatchSeconds: +el.flow2MinWatchSeconds.value,
    flow2MaxWatchSeconds: +el.flow2MaxWatchSeconds.value,
    flow2Rounds: +el.flow2Rounds.value,
    flow2WaitNextRoundMs: +el.flow2WaitNextRound.value * 60 * 1000,
    waitAfterF1ToF2Ms: +el.waitAfterF1ToF2.value * 60 * 1000,
    flowOrderMode: el.randomMode.checked ? "random" : "sequence",
    postReturnWaitMs: +el.postReturnWait.value * 60 * 1000,
  };
}

// =========================
// BUTTON STATE
// =========================
function setButtonState(button, state) {
  if (!button) return;

  button.classList.remove("primary", "danger", "running-btn", "stop-disabled", "stop-ready", "is-disabled");
  button.disabled = false;

  if (state === "start-idle") {
    button.innerHTML = "▶ Start";
    button.classList.add("primary");
    return;
  }

  if (state === "start-running") {
    button.innerHTML = "● Running";
    button.classList.add("running-btn");
    return;
  }

  if (state === "stop-disabled") {
    button.innerHTML = "■ Stop";
    button.classList.add("danger", "stop-disabled", "is-disabled");
    button.disabled = true;
    return;
  }

  if (state === "stop-ready") {
    button.innerHTML = "■ Stop";
    button.classList.add("danger", "stop-ready");
  }
}

function updateRunControls(status) {
  const running = !!status?.running;
  const hasDevice = !!currentDevice;

  setButtonState(el.startBtn, running ? "start-running" : "start-idle");
  setButtonState(el.modalStartBtn, running ? "start-running" : "start-idle");
  setButtonState(el.stopBtn, running ? "stop-ready" : "stop-disabled");
  setButtonState(el.modalStopBtn, running ? "stop-ready" : "stop-disabled");

  if (el.startBtn) el.startBtn.disabled = !hasDevice && !running;
  if (el.modalStartBtn) el.modalStartBtn.disabled = !hasDevice && !running;

  if (!hasDevice && !running) {
    el.startBtn?.classList.add("is-disabled");
    el.modalStartBtn?.classList.add("is-disabled");
  }

  if (!el.runStatusText) return;

  el.runStatusText.classList.remove("running", "stopped");

  if (!hasDevice) {
    el.runStatusText.textContent = "กรุณาเลือกอุปกรณ์ก่อน";
    el.runStatusText.classList.add("stopped");
  } else if (running) {
    const step = status?.currentStep ? ` | ${status.currentStep}` : "";
    el.runStatusText.textContent = `กำลังทำงาน${step}`;
    el.runStatusText.classList.add("running");
  } else if (status?.stop) {
    el.runStatusText.textContent = "กำลังหยุดการทำงาน";
    el.runStatusText.classList.add("stopped");
  } else {
    el.runStatusText.textContent = "ยังไม่เริ่มทำงาน";
    el.runStatusText.classList.add("stopped");
  }
}

function previewImage(src) {
  const modal = document.getElementById("imagePreviewModal");
  const img = document.getElementById("imagePreviewImg");

  img.src = src;
  modal.classList.add("show");
}

function closeImagePreview() {
  document.getElementById("imagePreviewModal").classList.remove("show");
}


// =========================
// LICENSE / CUSTOMER ACCOUNT
// =========================
function renderLicense(user) {
  if (!user) return;

  currentLicense = user;

  if (el.licenseUser) el.licenseUser.textContent = `@${user.username || "user"}`;
  if (el.licenseRole) el.licenseRole.textContent = user.roleLabel || user.role || "User";
  if (el.licensePackage) el.licensePackage.textContent = user.packageName || "-";
  if (el.licenseDevices) el.licenseDevices.textContent = `${user.deviceCount || 0}/${user.maxDevices || 0} เครื่อง`;
  if (el.licenseExpire) el.licenseExpire.textContent = user.expireDate ? `หมดอายุ ${user.expireDate}` : "-";
}

async function loadLicense() {
  const data = await apiGet("/api/auth/me");
  if (data?.ok && data.user) {
    renderLicense(data.user);
  }
  return data?.user || null;
}

function getMaxSelectableDevices() {
  const max = Number(currentLicense?.maxDevices || 0);
  return max > 0 ? max : latestDevices.length;
}

function showDeviceLimitNotice() {
  const max = getMaxSelectableDevices();
  const oldName = el.modalSelectedDeviceName?.textContent || "";
  if (el.modalSelectedDeviceName) {
    el.modalSelectedDeviceName.textContent = `เลือกได้สูงสุด ${max} เครื่อง`;
    el.modalSelectedDeviceName.classList.add("device-limit-notice");
    setTimeout(() => {
      el.modalSelectedDeviceName.classList.remove("device-limit-notice");
      updateDeviceHeaderText();
    }, 1200);
  }
  console.warn(`Package device limit: ${max}`);
}

function canSelectMoreDevice() {
  const max = getMaxSelectableDevices();
  return selectedDeviceIds.size < max;
}


// =========================
// DEVICE MODAL / SELECTED DEVICE VIEW
// =========================
function openDeviceModal() {
  if (!el.deviceModal) return;
  el.deviceModal.classList.add("show");
  document.body.style.overflow = "hidden";
  renderAllDeviceList();
}

function closeDeviceModal() {
  if (!el.deviceModal) return;
  el.deviceModal.classList.remove("show");
  document.body.style.overflow = "";
}

function shortDeviceId(deviceId = "") {
  const raw = String(deviceId || "");
  if (raw.length <= 18) return raw;
  return `${raw.slice(0, 10)}...${raw.slice(-5)}`;
}

function getSelectedDevices() {
  return latestDevices.filter((id) => selectedDeviceIds.has(id));
}

function updateDeviceHeaderText() {
  const selected = getSelectedDevices();

  if (el.deviceCount) el.deviceCount.textContent = `${selected.length} เครื่อง`;

  if (!selected.length) {
    currentDevice = null;
    if (el.deviceTitle) el.deviceTitle.textContent = "Select a device";
    if (el.modalSelectedDeviceName) el.modalSelectedDeviceName.textContent = "ยังไม่ได้เลือก";
    if (el.modalSelectedDeviceCount) el.modalSelectedDeviceCount.textContent = "0 เครื่อง";
    return;
  }

  if (!currentDevice || !selectedDeviceIds.has(currentDevice)) {
    currentDevice = selected[0];
  }

  if (el.deviceTitle) {
    el.deviceTitle.textContent = `📱 Device: ${currentDevice}`;
  }

  if (el.modalSelectedDeviceName) {
    el.modalSelectedDeviceName.textContent = selected.length === 1 ? selected[0] : `${selected.length} เครื่องที่เลือก`;
  }

  if (el.modalSelectedDeviceCount) {
    el.modalSelectedDeviceCount.textContent = `${selected.length} เครื่อง`;
  }
}
function resetCurrentDeviceUI() {
  currentDevice = null;
  if (el.deviceCount) el.deviceCount.textContent = "0 เครื่อง";
  if (el.deviceTitle) el.deviceTitle.textContent = "Select a device";
  if (el.modalDeviceName) el.modalDeviceName.textContent = "";
  if (el.modalSelectedDeviceName) el.modalSelectedDeviceName.textContent = "ยังไม่ได้เลือก";
  if (el.modalSelectedDeviceCount) el.modalSelectedDeviceCount.textContent = "0 เครื่อง";
  if (el.log) el.log.textContent = "";
  updateRunControls(null);
}

function renderSelectedDeviceSummary() {
  const card = el.selectedDeviceCard;
  const selected = getSelectedDevices();

  updateDeviceHeaderText();

  if (!card) return;

  if (!selected.length) {
    card.className = "selected-device-card empty";
    card.onclick = null;
    card.innerHTML = `
      <div class="selected-device-empty-title">ยังไม่ได้เลือก Device</div>
    `;
    return;
  }

  card.onclick = null;
  card.className = "selected-device-card selected-list";
  card.innerHTML = selected.map((id, index) => {
    const status = deviceStatuses[id] || {};
    const isCurrent = currentDevice === id;
    const stateText = isCurrent ? "กำลังคุม" : (status.running ? "กำลังรัน" : "Idle");
    return `
      <button class="selected-device-item ${isCurrent ? "active" : ""} ${status.running ? "running" : "idle"}" type="button" data-device-id="${id}" title="${id}">
        <span class="selected-device-no">${index + 1}</span>
        <span class="selected-device-main">
          <span class="selected-device-name">${shortDeviceId(id)}</span>
          <span class="selected-device-status">${stateText}</span>
        </span>
      </button>
    `;
  }).join("");

  card.querySelectorAll(".selected-device-item").forEach((item) => {
    item.onclick = async () => {
      const deviceId = item.dataset.deviceId;
      if (deviceId) await applyCurrentDevice(deviceId);
    };
  });
}

function renderAllDeviceList() {
  const container = el.allDeviceList;
  const selected = getSelectedDevices();

  if (el.modalDeviceTotal) el.modalDeviceTotal.textContent = `${latestDevices.length} เครื่อง`;
  if (el.modalSelectedDeviceCount) el.modalSelectedDeviceCount.textContent = `${selected.length} เครื่อง`;
  if (el.selectAllDevicesBtn) {
    const max = getMaxSelectableDevices();
    const selectableCount = Math.min(max, latestDevices.length);
    const allSelected = selectableCount > 0 && selected.length >= selectableCount;
    el.selectAllDevicesBtn.textContent = allSelected ? "เอาออกทั้งหมด" : "เลือกทั้งหมด";
    el.selectAllDevicesBtn.classList.toggle("danger", allSelected);
    el.selectAllDevicesBtn.classList.toggle("primary", !allSelected);
  }

  if (!container) return;

  container.innerHTML = "";

  if (!latestDevices.length) {
    container.innerHTML = `<div class="device-empty-state">ไม่พบ Device</div>`;
    return;
  }

  latestDevices.forEach((id, index) => {
    const status = deviceStatuses[id] || {};
    const isSelected = selectedDeviceIds.has(id);
    const div = document.createElement("button");
    div.type = "button";
    div.className = `device device-all-card ${isSelected ? "active" : ""} ${status.running ? "running" : ""}`;
    div.dataset.deviceId = id;
    div.innerHTML = `
      <div class="device-row-no">${index + 1}</div>
      <div class="device-check" aria-hidden="true">${isSelected ? "✓" : ""}</div>
      <div class="device-all-main">
        <div class="device-all-name" title="${id}">${id}</div>
        <div class="device-status">${status.running ? "Running" : "Idle"}</div>
      </div>
      <div class="device-pick-mark">${isSelected ? "เลือกอยู่" : "เลือก"}</div>
    `;
    div.onclick = () => selectDevice(id, div, { closeModal: false });
    container.appendChild(div);

    if (!deviceLogs[id]) deviceLogs[id] = [];
  });
}

async function applyCurrentDevice(deviceId) {
  if (!deviceId) {
    resetCurrentDeviceUI();
    renderSelectedDeviceSummary();
    renderAllDeviceList();
    return;
  }

  currentDevice = deviceId;
  updateDeviceHeaderText();

  if (el.modalDeviceName) el.modalDeviceName.textContent = deviceId;

  el.captionList.value = loadTextForDevice("captionRaw", deviceId);
  el.commentList.value = loadTextForDevice("commentRaw", deviceId);
  const savedSearchRaw = loadTextForDevice("searchRaw", deviceId);
  el.searchList.value = savedSearchRaw || DEFAULT_SEARCHES.join("\n");
  if (!savedSearchRaw) saveTextForDevice("searchRaw", deviceId, el.searchList.value);

  loadSettingsForDevice(deviceId);
  await loadPostScheduleForCurrentDevice();
  renderSelectedMediaList();
  renderSelectedDeviceSummary();
  renderAllDeviceList();

  el.log.textContent = "";

  const data = await apiGet("/logs/" + deviceId);
  if (data.logs) {
    deviceLogs[deviceId] = filterClearedLogLines(deviceId, data.logs);
    renderLogs();
  }

  await refreshDeviceStatus(deviceId);
}

async function toggleAllDevices() {
  if (!latestDevices.length) return;

  const selected = getSelectedDevices();
  const max = getMaxSelectableDevices();
  const selectableCount = Math.min(max, latestDevices.length);
  const allSelected = selectableCount > 0 && selected.length >= selectableCount;

  if (allSelected) {
    clearSelectedDevices();
    return;
  }

  selectedDeviceIds.clear();
  latestDevices.slice(0, selectableCount).forEach((deviceId) => selectedDeviceIds.add(deviceId));

  const firstDevice = [...selectedDeviceIds][0] || null;
  if (!firstDevice) {
    resetCurrentDeviceUI();
    renderAllDeviceList();
    renderSelectedDeviceSummary();
    return;
  }

  await applyCurrentDevice(firstDevice);
}


function clearSelectedDevices() {
  selectedDeviceIds.clear();
  resetCurrentDeviceUI();
  renderAllDeviceList();
  renderSelectedDeviceSummary();
}


// =========================
// START ALL SELECTED DEVICES
// =========================
async function startAll() {
  const devices = getSelectedDevices();

  if (!devices.length) {
    alert("กรุณาเลือก Device ก่อน");
    return;
  }

  const oldCurrentDevice = currentDevice;
  let success = 0;
  let failed = 0;

  for (const deviceId of devices) {
    try {
      currentDevice = deviceId;

      if (typeof saveSettingsForDevice === "function") {
        saveSettingsForDevice(deviceId);
      }

      await start();
      success += 1;
      await new Promise((resolve) => setTimeout(resolve, 3500));
    } catch (err) {
      console.error(err);
      failed += 1;
    }
  }

  currentDevice = oldCurrentDevice || devices[0];
  updateDeviceHeaderText();
  renderSelectedDeviceSummary();

  if (failed) {
    alert(`Start ทั้งหมดสำเร็จ ${success} เครื่อง, ล้มเหลว ${failed} เครื่อง`);
  }
}

window.startAll = startAll;

// =========================
// DEVICE STATUS
// =========================
async function refreshDeviceStatus(deviceId, { render = true } = {}) {
  if (!deviceId) {
    updateRunControls(null);
    return null;
  }

  try {
    const status = await apiGet(`/api/status/${encodeURIComponent(deviceId)}`);
    deviceStatuses[deviceId] = status;

    if (render) renderDeviceStatuses();
    if (deviceId === currentDevice) updateRunControls(status);

    return status;
  } catch (error) {
    console.error("status refresh failed", error);
    return null;
  }
}

function renderDeviceStatuses() {
  document.querySelectorAll(".device").forEach((item) => {
    const deviceId = item.dataset.deviceId || item.textContent.trim();
    const status = deviceStatuses[deviceId] || {};
    const statusText = item.querySelector(".device-status");

    item.classList.toggle("running", !!status.running);
    item.classList.toggle("active", selectedDeviceIds.has(deviceId));

    const check = item.querySelector(".device-check");
    if (check) check.textContent = selectedDeviceIds.has(deviceId) ? "✓" : "";

    const pickMark = item.querySelector(".device-pick-mark");
    if (pickMark) pickMark.textContent = selectedDeviceIds.has(deviceId) ? "เลือกอยู่" : "เลือก";

    if (statusText) {
      statusText.textContent = status.running ? "Running" : "Idle";
    }
  });

  renderSelectedDeviceSummary();
}

// =========================
// DEVICES
// =========================
async function loadDevices() {
  localStorage.removeItem("flowblue.currentDevice");

  const data = await apiGet("/api/ping");
  if (data.license) renderLicense(data.license);
  const devices = data.devices || [];
  latestDevices = devices;

  if (el.deviceList) el.deviceList.innerHTML = "";
  if (el.deviceCount) el.deviceCount.textContent = `${getSelectedDevices().length} เครื่อง`;
  if (el.modalDeviceTotal) el.modalDeviceTotal.textContent = `${devices.length} เครื่อง`;

  devices.forEach((id) => {
    if (!deviceLogs[id]) deviceLogs[id] = [];
  });

  // ลบ device ที่หายไปออกจากชุดที่เลือก
  selectedDeviceIds = new Set([...selectedDeviceIds].filter((id) => devices.includes(id)));

  if (currentDevice && !devices.includes(currentDevice)) {
    currentDevice = null;
  }

  if (!currentDevice && selectedDeviceIds.size) {
    currentDevice = [...selectedDeviceIds][0];
  }

  if (!devices.length) {
    selectedDeviceIds.clear();
    renderAllDeviceList();
    renderSelectedDeviceSummary();
    updateRunControls(null);
    return;
  }

  await Promise.all(devices.map((id) => refreshDeviceStatus(id, { render: false })));
  renderAllDeviceList();
  renderDeviceStatuses();

  if (currentDevice) {
    updateRunControls(deviceStatuses[currentDevice] || null);
  } else {
    updateRunControls(null);
  }
}

async function selectDevice(deviceId, elementNode = null, options = {}) {
  const alreadySelected = selectedDeviceIds.has(deviceId);

  if (alreadySelected) {
    selectedDeviceIds.delete(deviceId);

    if (currentDevice === deviceId) {
      currentDevice = [...selectedDeviceIds][0] || null;
    }

    if (currentDevice) {
      await applyCurrentDevice(currentDevice);
    } else {
      resetCurrentDeviceUI();
      renderAllDeviceList();
      renderSelectedDeviceSummary();
    }
    return;
  }

  if (!canSelectMoreDevice()) {
    showDeviceLimitNotice();
    renderSelectedDeviceSummary();
    renderAllDeviceList();
    return;
  }

  selectedDeviceIds.add(deviceId);
  await applyCurrentDevice(deviceId);

  if (options.closeModal) closeDeviceModal();
}


// =========================
// LOGS
// =========================
function renderLogs() {
  if (!currentDevice) return;
  el.log.textContent = (deviceLogs[currentDevice] || []).join("\n");
  el.log.scrollTop = el.log.scrollHeight;
}

async function clearLog() {
  if (!currentDevice) return;
  const deviceId = currentDevice;
  const previousLogs = (deviceLogs[deviceId] || []).slice();

  clearedLogBackups[deviceId] = [...new Set([...(clearedLogBackups[deviceId] || []), ...previousLogs])].slice(-1000);
  saveClearedLogBackups();
  deviceLogs[deviceId] = [];
  renderLogs();

  let result = null;
  try {
    result = await apiPost(`/logs/${encodeURIComponent(deviceId)}/clear`, {});
  } catch (error) {
    result = { ok: false };
  }

  if (result && result.ok === false) {
    clearedLogBackups[deviceId] = (clearedLogBackups[deviceId] || []).filter((line) => !previousLogs.includes(line));
    saveClearedLogBackups();
    deviceLogs[deviceId] = previousLogs;
    renderLogs();
  }
}

async function restoreLog() {
  if (!currentDevice) return;
  const deviceId = currentDevice;
  const currentLogs = deviceLogs[deviceId] || [];
  let restoredLogs = [];

  let result = null;
  try {
    result = await apiPost(`/logs/${encodeURIComponent(deviceId)}/restore`, {});
  } catch (error) {
    result = null;
  }

  if (result && Array.isArray(result.logs)) {
    restoredLogs = result.logs;
  } else {
    restoredLogs = [...new Set([...(clearedLogBackups[deviceId] || []), ...currentLogs])].slice(-1000);
  }

  delete clearedLogBackups[deviceId];
  saveClearedLogBackups();
  deviceLogs[deviceId] = restoredLogs;
  renderLogs();
}

window.clearLog = clearLog;
window.restoreLog = restoreLog;

const evt = new EventSource("/logs");

evt.onmessage = function (e) {
  const line = e.data;
  const match = line.match(/\[(.*?)\]\s\[(.*?)\]/);
  if (!match) return;

  const deviceId = match[2];

  if ((clearedLogBackups[deviceId] || []).includes(line)) return;

  if (!deviceLogs[deviceId]) deviceLogs[deviceId] = [];
  deviceLogs[deviceId].push(line);

  if (deviceId === currentDevice) {
    el.log.textContent += line + "\n";
    el.log.scrollTop = el.log.scrollHeight;
  }
};

evt.onerror = function () {
  if (window.FLOWBLUE_DEBUG === true) {
    console.log("Log stream disconnected");
  }
};

// =========================
// RUN / STOP
// =========================
async function start() {
  if (!currentDevice) return alert("Select device first");

  const currentStatus = await refreshDeviceStatus(currentDevice, { render: false });
  if (currentStatus?.running) {
    updateRunControls(currentStatus);
    return;
  }

  updateRunControls({ running: true, currentStep: "starting" });

  if (el.postEnabled?.checked && typeof savePostSchedule === "function") {
    await savePostSchedule({ reloadAfterSave: false });
  }

  const result = await apiPost("/api/run", cfg());
  if (!result?.ok) {
    if (result?.user) renderLicense(result.user);
    alert(result?.error || "Start failed");
  }

  await loadLicense();
  await refreshDeviceStatus(currentDevice);
}

async function stop() {
  if (!currentDevice) return;

  const currentStatus = deviceStatuses[currentDevice] || await refreshDeviceStatus(currentDevice, { render: false });

  if (!currentStatus?.running) {
    updateRunControls(currentStatus || null);
    return;
  }

  await apiPost("/api/stop", { deviceId: currentDevice });
  await refreshDeviceStatus(currentDevice);
}

async function stopAll() {
  const ok = await showAppConfirm("หยุดทุกเครื่อง?", "ระบบจะหยุดงานที่กำลังรัน", {
    tone: "warn",
    icon: "!",
    okText: "หยุด",
  });
  if (!ok) return;

  const devices = latestDevices.slice();

  if (!devices.length) {
    alert("ไม่พบอุปกรณ์ที่จะหยุด");
    return;
  }

  // อัปเดตหน้าจอก่อนทันที
  devices.forEach((deviceId) => {
    deviceStatuses[deviceId] = {
      ...(deviceStatuses[deviceId] || {}),
      running: false,
      stop: true,
      currentStep: "stopping",
    };
  });

  renderDeviceStatuses();

  if (currentDevice) {
    updateRunControls({
      running: false,
      stop: true,
      currentStep: "stopping",
    });
  }

  // สั่งหยุดทีละเครื่อง เหมือนกด Stop ปกติ
  const results = await Promise.allSettled(
    devices.map((deviceId) =>
      apiPost("/api/stop", { deviceId })
    )
  );

  if (window.FLOWBLUE_DEBUG === true) {
    console.log("stop all results", results);
  }

  await loadDevices();

  if (currentDevice) {
    await refreshDeviceStatus(currentDevice);
  }
}

// =========================
// MODAL
// =========================
function resetSettingsModalScroll() {
  const modal = document.getElementById("settingsModal");
  const modalPanel = modal?.querySelector(".modal-panel");

  if (!modalPanel) return;

  requestAnimationFrame(() => {
    modalPanel.scrollTop = 0;
  });
}

function openSettings(tabName) {
  if (!tabName || ["flow1", "flow2", "post"].includes(tabName)) {
    tabName = "image";
  }

  el.settingsModal.classList.add("show");
  document.body.style.overflow = "hidden";

  switchTab(tabName, document.querySelector(`.tab-btn[data-tab="${tabName}"]`));

  if (tabName === "image") {
    renderSelectedMediaList();
    el.settingsModal.classList.add("media-picker-open");
    loadPostImages();
  }
}

function closeSettings() {
  el.settingsModal.classList.remove("show");
  el.settingsModal.classList.remove("media-picker-open");

  resetSettingsModalScroll();

  document.body.style.overflow = "";
}

function switchTab(name, buttonNode) {
  document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
  document.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));

  if (buttonNode) buttonNode.classList.add("active");

  const panel = document.getElementById("tab-" + name);
  if (panel) panel.classList.add("active");
}

function mountDashboardSettingsPanels() {
  const placements = [
    { panelId: "tab-flow1", mountId: "dashboardFlow1Mount" },
    { panelId: "tab-flow2", mountId: "dashboardFlow2Mount" },
    { panelId: "tab-post", mountId: "dashboardPostMount" },
  ];

  placements.forEach(({ panelId, mountId }) => {
    const panel = document.getElementById(panelId);
    const mount = document.getElementById(mountId);

    if (!panel || !mount || panel.parentElement === mount) return;

    mount.appendChild(panel);
    panel.classList.add("dashboard-tab-panel");
  });

  document
    .querySelectorAll('.settings-tabs .tab-btn[data-tab="flow1"], .settings-tabs .tab-btn[data-tab="flow2"], .settings-tabs .tab-btn[data-tab="post"]')
    .forEach((button) => button.classList.add("settings-flow-tab-hidden"));

  const imageTabButton = document.querySelector('.settings-tabs .tab-btn[data-tab="image"]');
  if (imageTabButton) switchTab("image", imageTabButton);
}

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if (el.appDialog?.classList.contains("show")) {
      closeAppDialog(false);
      return;
    }
    closeSettings();
    closeDeviceModal();
  }
});

// =========================
// POST TIME UI
// =========================
function refreshPostTimeRemoveButtons() {
  const rows = document.querySelectorAll("#postTimeList .time-row");
  const onlyOne = rows.length <= 1;

  rows.forEach((row) => {
    const removeBtn = row.querySelector(".time-remove-btn");
    if (!removeBtn) return;

    if (onlyOne) {
      removeBtn.disabled = true;
      removeBtn.classList.add("is-disabled");
      removeBtn.title = "ต้องมีเวลาโพสต์อย่างน้อย 1 เวลา";
      return;
    }

    // ✅ มีมากกว่า 1 เวลา ลบแถวไหนก็ได้ รวมถึงแถวแรก
    removeBtn.disabled = false;
    removeBtn.classList.remove("is-disabled");
    removeBtn.title = "";
  });
}

function normalizePostTimeValue(value, fallback = "08:00") {
  const raw = String(value || "").trim();
  const match = raw.match(/^(\d{1,2}):(\d{1,2})$/);

  if (!match) return fallback;

  let hh = Number(match[1]);
  let mm = Number(match[2]);

  if (!Number.isFinite(hh) || hh < 0) hh = 0;
  if (!Number.isFinite(mm) || mm < 0) mm = 0;

  if (hh > 23) hh = 23;
  if (mm > 59) mm = 59;

  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}


function closeAllTimePickerPanels(exceptPanel = null) {
  document.querySelectorAll(".time-picker-panel").forEach((panel) => {
    if (panel !== exceptPanel) panel.classList.add("hidden");
  });
}

function padTimeNumber(value, max) {
  let n = parseInt(String(value || "0").replace(/\D/g, ""), 10);
  if (!Number.isFinite(n) || n < 0) n = 0;
  if (n > max) n = max;
  return String(n).padStart(2, "0");
}

let activePostTimePickerRow = null;
let postTimePickerDraft = { hour: 8, minute: 0, mode: "minute" };

function getPostTimePickerModal() {
  let modal = document.getElementById("postTimePickerModal");
  if (modal) return modal;

  modal = document.createElement("div");
  modal.id = "postTimePickerModal";
  modal.className = "post-time-picker-modal hidden";
  modal.setAttribute("role", "dialog");
  modal.setAttribute("aria-modal", "true");
  modal.setAttribute("aria-label", "เลือกเวลาโพสต์");

  modal.innerHTML = `
    <div class="post-time-picker-card" role="document">
      <div class="post-time-picker-display" aria-label="เวลาที่เลือก">
        <button class="post-time-picker-display-part is-active" data-picker-mode="hour" type="button" aria-label="เลือกชั่วโมง">08</button>
        <span class="post-time-picker-colon">:</span>
        <button class="post-time-picker-display-part" data-picker-mode="minute" type="button" aria-label="เลือกนาที">00</button>
      </div>

      <div class="post-time-picker-dial" aria-label="หน้าปัดนาฬิกา">
        <div class="post-time-picker-hand"><span></span></div>
        <div class="post-time-picker-center"></div>
        <div class="post-time-picker-numbers"></div>
      </div>

      <div class="post-time-picker-mode-hint">แตะชั่วโมงหรือนาทีด้านบนเพื่อเปลี่ยนค่า</div>

      <div class="post-time-picker-actions">
        <button class="post-time-picker-btn ghost" data-time-picker-dismiss type="button">ยกเลิก</button>
        <button class="post-time-picker-btn primary" data-time-picker-confirm type="button">ยืนยันเวลา</button>
      </div>
    </div>
  `;

  document.body.appendChild(modal);

  modal.querySelectorAll("[data-picker-mode]").forEach((button) => {
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      postTimePickerDraft.mode = button.dataset.pickerMode === "hour" ? "hour" : "minute";
      renderPostTimePicker();
    });
  });

  modal.querySelector("[data-time-picker-dismiss]")?.addEventListener("click", (event) => {
    event.stopPropagation();
    closePostTimePicker(false);
  });

  modal.querySelector("[data-time-picker-confirm]")?.addEventListener("click", (event) => {
    event.stopPropagation();
    closePostTimePicker(true);
  });

  modal.addEventListener("click", (event) => {
    if (event.target === modal) closePostTimePicker(false);
  });

  modal.querySelector(".post-time-picker-dial")?.addEventListener("click", (event) => {
    const numberButton = event.target.closest(".post-time-picker-number");
    if (numberButton) return;

    const dial = event.currentTarget;
    const rect = dial.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = event.clientX - cx;
    const dy = event.clientY - cy;
    const radius = Math.sqrt(dx * dx + dy * dy);

    // 0° อยู่ด้านบน และเพิ่มตามเข็มนาฬิกา
    let deg = Math.atan2(dx, -dy) * 180 / Math.PI;
    if (deg < 0) deg += 360;

    if (postTimePickerDraft.mode === "minute") {
      postTimePickerDraft.minute = Math.round(deg / 6) % 60;
    } else {
      const baseHour = Math.round(deg / 30) % 12;
      const useInnerRing = radius < rect.width * 0.32;
      postTimePickerDraft.hour = baseHour + (useInnerRing ? 12 : 0);
    }

    renderPostTimePicker();
  });

  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || modal.classList.contains("hidden")) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    closePostTimePicker(false);
  }, true);

  return modal;
}

function renderPostTimePicker() {
  const modal = getPostTimePickerModal();
  const hourButton = modal.querySelector('[data-picker-mode="hour"]');
  const minuteButton = modal.querySelector('[data-picker-mode="minute"]');
  const dial = modal.querySelector(".post-time-picker-dial");
  const numbers = modal.querySelector(".post-time-picker-numbers");
  const hand = modal.querySelector(".post-time-picker-hand");

  if (!hourButton || !minuteButton || !dial || !numbers || !hand) return;

  const hour = Math.max(0, Math.min(23, Number(postTimePickerDraft.hour) || 0));
  const minute = Math.max(0, Math.min(59, Number(postTimePickerDraft.minute) || 0));
  postTimePickerDraft.hour = hour;
  postTimePickerDraft.minute = minute;

  hourButton.textContent = String(hour).padStart(2, "0");
  minuteButton.textContent = String(minute).padStart(2, "0");
  hourButton.classList.toggle("is-active", postTimePickerDraft.mode === "hour");
  minuteButton.classList.toggle("is-active", postTimePickerDraft.mode === "minute");

  numbers.innerHTML = "";

  const addNumber = (label, value, angle, ring, selected) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `post-time-picker-number ${ring}${selected ? " is-selected" : ""}`;
    button.textContent = label;
    button.dataset.value = String(value);
    const ringRadius = ring === "inner" ? 67 : 106;
    const rad = angle * Math.PI / 180;
    button.style.left = `calc(50% + ${Math.sin(rad) * ringRadius}px)`;
    button.style.top = `calc(50% - ${Math.cos(rad) * ringRadius}px)`;
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      if (postTimePickerDraft.mode === "minute") {
        postTimePickerDraft.minute = value;
      } else {
        postTimePickerDraft.hour = value;
      }
      renderPostTimePicker();
    });
    numbers.appendChild(button);
  };

  if (postTimePickerDraft.mode === "minute") {
    for (let value = 0; value < 60; value += 5) {
      addNumber(String(value), value, value * 6, "outer", minute === value);
    }

    const angle = minute * 6;
    hand.style.setProperty("--hand-angle", `${angle}deg`);
    hand.style.setProperty("--hand-length", "106px");
    dial.classList.remove("hour-mode");
    dial.classList.add("minute-mode");
  } else {
    for (let value = 0; value < 12; value += 1) {
      addNumber(String(value).padStart(2, "0"), value, value * 30, "outer", hour === value);
    }
    for (let value = 12; value < 24; value += 1) {
      const angle = (value % 12) * 30;
      addNumber(String(value).padStart(2, "0"), value, angle, "inner", hour === value);
    }

    const angle = (hour % 12) * 30;
    hand.style.setProperty("--hand-angle", `${angle}deg`);
    hand.style.setProperty("--hand-length", hour >= 12 ? "67px" : "106px");
    dial.classList.remove("minute-mode");
    dial.classList.add("hour-mode");
  }
}

function openPostTimePicker(row) {
  if (!row) return;

  const timeInput = row.querySelector(".time-input");
  const value = normalizePostTimeValue(timeInput?.value || "08:00");
  const [hh, mm] = value.split(":").map(Number);

  activePostTimePickerRow = row;
  postTimePickerDraft = {
    hour: Number.isFinite(hh) ? hh : 8,
    minute: Number.isFinite(mm) ? mm : 0,
    // เปิดมาที่นาทีเหมือนหน้าปัดตัวอย่าง และกดชั่วโมงด้านบนเพื่อเปลี่ยนชั่วโมงได้
    mode: "minute",
  };

  const modal = getPostTimePickerModal();
  renderPostTimePicker();
  modal.classList.remove("hidden");
  modal.querySelector('[data-picker-mode="minute"]')?.focus();
}

function closePostTimePicker(confirmSelection = false) {
  const modal = document.getElementById("postTimePickerModal");

  if (confirmSelection && activePostTimePickerRow) {
    const timeInput = activePostTimePickerRow.querySelector(".time-input");
    const preview = activePostTimePickerRow.querySelector(".time-preview-value");
    const nextValue = `${String(postTimePickerDraft.hour).padStart(2, "0")}:${String(postTimePickerDraft.minute).padStart(2, "0")}`;

    if (timeInput) {
      timeInput.value = nextValue;
      timeInput.dispatchEvent(new Event("change", { bubbles: true }));
    }
    if (preview) preview.textContent = nextValue;
    updateSchedulePreview();
  }

  if (modal) modal.classList.add("hidden");
  activePostTimePickerRow = null;
}

function syncTimePickerPanel(row) {
  const input = row?.querySelector(".time-input");
  const preview = row?.querySelector(".time-preview-value");
  const value = normalizePostTimeValue(input?.value || "08:00");

  if (input) input.value = value;
  if (preview) preview.textContent = value;
}

function setupTimePickerPanel(row) {
  const timeInput = row.querySelector(".time-input");
  const openButton = row.querySelector(".time-open-picker-btn");

  if (!timeInput || !openButton) return;

  openButton.addEventListener("click", (event) => {
    event.stopPropagation();
    openPostTimePicker(row);
  });

  timeInput.addEventListener("change", () => {
    syncTimePickerPanel(row);
    updateSchedulePreview();
  });

  syncTimePickerPanel(row);
}

function addPostTime(date = "", time = "08:00") {
  const container = document.getElementById("postTimeList");
  if (!container) return;

  const row = document.createElement("div");
  row.className = "time-row time-row-modern";

  const today = new Date().toISOString().slice(0, 10);
  const cleanDate = date || today;

  let cleanTime = String(time || "08:00").slice(0, 5);
  if (!/^\d{2}:\d{2}$/.test(cleanTime)) {
    cleanTime = "08:00";
  }

  row.innerHTML = `
    <div class="date-box date-box-modern time-date-cell">
      <input class="time-date" type="date" value="${cleanDate}" aria-label="วันที่โพสต์">
    </div>

    <button class="time-card-picker time-table-picker time-open-picker-btn" type="button" aria-label="เลือกเวลาโพสต์ ${cleanTime}">
      <span class="time-preview-value">${cleanTime}</span>
      <span class="time-picker-inline-text">แตะเพื่อเลือกเวลา</span>
      <span class="time-picker-inline-icon" aria-hidden="true">◷</span>
    </button>
    <input class="time-input" type="hidden" value="${cleanTime}">

    <div class="time-row-actions">
      <button class="mini-btn danger time-remove-btn" type="button">ลบ</button>
    </div>
  `;

  row.querySelector(".time-remove-btn").addEventListener("click", () => {
    const rows = document.querySelectorAll("#postTimeList .time-row");

    if (rows.length <= 1) {
      const today = new Date().toISOString().slice(0, 10);

      row.querySelector(".time-date").value = today;
      row.querySelector(".time-input").value = "08:00";
      syncTimePickerPanel(row);

      updateSchedulePreview();
      refreshPostTimeRemoveButtons();
      return;
    }

    row.remove();
    updateSchedulePreview();
    refreshPostTimeRemoveButtons();
  });

  row.querySelector(".time-date").addEventListener("change", updateSchedulePreview);

  setupTimePickerPanel(row);

  container.appendChild(row);
  updateSchedulePreview();
  refreshPostTimeRemoveButtons();
}

function getPostTimes() {
  const rows = document.querySelectorAll("#postTimeList .time-row");

  return Array.from(rows)
    .map((row) => {
      const date = row.querySelector(".time-date")?.value;
      const time = row.querySelector(".time-input")?.value;

      if (!date || !time) return null;

      const cleanTime = String(time).slice(0, 5);

      if (!/^\d{2}:\d{2}$/.test(cleanTime)) return null;

      return `${date}T${cleanTime}`;
    })
    .filter(Boolean);
}


function updateSchedulePreview() {
  if (!el.postScheduleStatus) return;

  const times = getPostTimes();

  if (!times.length) {
    el.postScheduleStatus.textContent = "";
    return;
  }

  // ไม่ต้องแสดงรายการเวลาแล้ว เพราะมีฝั่งขวาอยู่แล้ว
  el.postScheduleStatus.textContent = "";
}


let postStatusClearTimer = null;

function showPostScheduleStatus(message, timeout = 2800) {
  if (!el.postScheduleStatus) return;

  clearTimeout(postStatusClearTimer);
  el.postScheduleStatus.textContent = message || "";

  if (message && timeout) {
    postStatusClearTimer = setTimeout(() => {
      if (el.postScheduleStatus) el.postScheduleStatus.textContent = "";
    }, timeout);
  }
}

// =========================
// POST SCHEDULE
// =========================
async function savePostSchedule(options = {}) {
  const { reloadAfterSave = true } = options;
  if (!currentDevice) return alert("Select device first");

  const selectedMediaOrder = getSelectedMediaOrder();
  const allTimes = getPostTimes();

  // ✅ ถ้าเลือกไฟล์เอง ให้จำนวนเวลาโพสต์ไม่เกินจำนวนไฟล์ที่เลือก
  // เช่น เลือก 2 ไฟล์ แต่ตั้ง 5 เวลา → ใช้แค่ 2 เวลาแรก
  const finalTimes = selectedMediaOrder.length
    ? allTimes.slice(0, selectedMediaOrder.length)
    : allTimes;

  const body = {
  deviceId: currentDevice,
  enabled: !!el.postEnabled.checked,
  times: finalTimes,
  mediaType: getPostMediaType(),
  captionText: el.captionList.value || "",

  selectionMode: selectedMediaOrder.length ? "manual_order" : "shuffle_per_cycle",
  selectedMediaOrder,

  manualOrderLimit: selectedMediaOrder.length || 0,
  stopWhenManualOrderDone: selectedMediaOrder.length > 0,

  postReturnToNormalLoop: true,
  postReturnWaitMs: +el.postReturnWait.value * 60 * 1000,
};

  saveTextForDevice("captionRaw", currentDevice, el.captionList.value);

  const result = await apiPost("/api/post-schedules", body);

  if (!result?.ok) {
    showPostScheduleStatus(result?.error || "บันทึกไม่สำเร็จ", 4200);
    return;
  }

  showPostScheduleStatus("บันทึก Schedule สำเร็จ");

  if (reloadAfterSave) {
  await loadPostScheduleForCurrentDevice();
}
}

async function loadPostScheduleForCurrentDevice() {
  if (!currentDevice) return;

  try {
    const data = await apiGet(`/api/post-schedules/${encodeURIComponent(currentDevice)}`);
    const schedule = data?.schedule;

    el.postEnabled.checked = schedule?.enabled === true;
    el.postTimeList.innerHTML = "";

    if (!schedule) {
      el.postEnabled.checked = false;
      setSelectedMediaOrder([]);
      renderSelectedMediaBadges();

      addPostTime();

      setPostMediaType("auto");
      el.postReturnWait.value = "";

      // ดึงแคปชั่นที่เคยพิมพ์ค้างไว้กลับมา
      el.captionList.value = loadTextForDevice("captionRaw", currentDevice);

      el.postImageStatus.textContent = "ใช้คลังทั้งหมด";
      showPostScheduleStatus("ยังไม่มี Schedule", 2200);
      return;
    }

    setSelectedMediaOrder(
      Array.isArray(schedule.selectedMediaOrder)
        ? schedule.selectedMediaOrder
        : []
    );

    if (Array.isArray(schedule.times) && schedule.times.length) {
      schedule.times.forEach((t) => {
        if (String(t).includes("T")) {
          const [date, time] = String(t).split("T");
          addPostTime(date, time);
        } else {
          addPostTime("", String(t));
        }
      });
    } else {
      addPostTime();
    }

    setPostMediaType(schedule.mediaType || "auto");

const localCaption = loadTextForDevice("captionRaw", currentDevice);
const serverCaption = schedule.captionText || "";
el.captionList.value = localCaption || serverCaption;


    el.postReturnWait.value = schedule?.postReturnWaitMs
      ? Math.floor(schedule.postReturnWaitMs / 60000)
      : "";

    renderSelectedMediaBadges();

    showPostScheduleStatus("โหลด Schedule แล้ว");
  } catch (error) {
    console.error(error);
    showPostScheduleStatus("โหลด Schedule ไม่สำเร็จ", 4200);
  }
}

async function deletePostScheduleForCurrentDevice() {
  if (!currentDevice) return alert("Select device first");

  const result = await apiDelete(`/api/post-schedules/${encodeURIComponent(currentDevice)}`);

  if (!result?.ok) {
    showPostScheduleStatus(result?.error || "ลบไม่สำเร็จ", 4200);
    return;
  }

  el.postEnabled.checked = false;
el.postTimeList.innerHTML = "";
addPostTime();
setPostMediaType("auto");
el.postReturnWait.value = "";
showPostScheduleStatus("ลบ Schedule แล้ว");
}

// =========================
// POST IMAGES
// =========================
function openPostMediaPicker() {
  const panel = document.getElementById("mediaPickerPanel");
  const modal = document.getElementById("settingsModal");

  if (!panel) return;

  panel.classList.remove("hidden");
  modal?.classList.add("media-picker-open");

  loadPostImages();
  renderSelectedMediaBadges();
}

async function uploadPostImages() {
  if (!el.postImageFiles) return;

  const files = el.postImageFiles.files;
  if (!files || !files.length) {
    alert("เลือกรูปก่อน");
    return;
  }

  const formData = new FormData();

  for (const file of files) {
    formData.append("images", file);
  }

  el.postImageStatus.textContent = "กำลังอัปโหลด";

  try {
    const res = await fetch("/api/post-assets/upload", {
      method: "POST",
      credentials: "same-origin",
      body: formData,
    });

    const json = await res.json();

    if (!json?.ok) {
      el.postImageStatus.textContent = json?.error || "อัปโหลดไม่สำเร็จ";
      return;
    }

    el.postImageStatus.textContent = `อัปโหลด ${json.files?.length || 0} ไฟล์`;
    el.postImageFiles.value = "";

    await loadPostImages();
  } catch (error) {
    console.error(error);
    el.postImageStatus.textContent = "อัปโหลดไม่สำเร็จ";
  }
}

async function loadPostImages() {
  if (!el.postImageList) return;

  el.postImageStatus.textContent = "กำลังโหลด";

  try {
    const json = await apiGet("/api/post-assets");

    el.postImageList.innerHTML = "";

    const files = json?.files || [];

    if (!files.length) {
      el.postImageList.innerHTML = `<div class="muted">ยังไม่มีรูปภาพหรือวิดีโอ</div>`;
      el.postImageStatus.textContent = "ยังไม่มีไฟล์";
      return;
    }

    files.forEach((file) => {
      const fileName = typeof file === "string" ? file : file.fileName;
      if (!fileName) return;

      const item = document.createElement("div");
      item.className = "post-image-item selectable-media";
item.dataset.fileName = fileName;

const selectedIndex = getSelectedMediaOrder().indexOf(fileName);
if (selectedIndex >= 0) item.classList.add("selected");

      const imgUrl = `/api/post-assets/file/${encodeURIComponent(fileName)}`;

const type = file.type || "";
const isVideo = type === "video" || /\.(mp4|mov|m4v)$/i.test(fileName);


item.innerHTML = `
  <div class="media-order-badge" aria-label="${selectedIndex >= 0 ? `เลือกเป็นลำดับ ${selectedIndex + 1}` : "ยังไม่ได้เลือก"}">
    ${selectedIndex >= 0 ? selectedIndex + 1 : ""}
  </div>

  ${
    isVideo
      ? `<video src="${imgUrl}" class="post-image-thumb" controls muted></video>`
      : `<img src="${imgUrl}" class="post-image-thumb" onclick="previewImage('${imgUrl}')">`
  }

  <div class="post-image-name">${isVideo ? "🎬" : "🖼"} ${fileName}</div>
`;

item.addEventListener("click", () => {
  togglePostMediaSelect(fileName);
});

      el.postImageList.appendChild(item);
    });

    el.postImageStatus.textContent = `คลัง ${files.length} ไฟล์`;
  } catch (error) {
    console.error(error);
    el.postImageStatus.textContent = "โหลดไม่สำเร็จ";
  }
}

function closePostMediaPicker() {
  const panel = document.getElementById("mediaPickerPanel");
  const modal = document.getElementById("settingsModal");

  if (!panel) return;

  panel.classList.add("hidden");
  modal?.classList.remove("media-picker-open");

  renderSelectedMediaList();
  resetSettingsModalScroll();
}

let postMediaSelectSaveTimer = null;

function togglePostMediaSelect(fileName) {
  const selectedOrder = [...getSelectedMediaOrder()];
  const idx = selectedOrder.indexOf(fileName);

  if (idx >= 0) {
    selectedOrder.splice(idx, 1);
  } else {
    selectedOrder.push(fileName);
  }

  setSelectedMediaOrder(selectedOrder);
  renderSelectedMediaBadges();

  el.postImageStatus.textContent = selectedOrder.length
  ? `เลือก ${selectedOrder.length} ไฟล์`
  : "ใช้คลังทั้งหมด";

  // ✅ ติ๊กเลือก/เอาติ๊กออกแล้วบันทึกอัตโนมัติ
  clearTimeout(postMediaSelectSaveTimer);

  postMediaSelectSaveTimer = setTimeout(async () => {
    try {
      await savePostSchedule({ reloadAfterSave: false });

      const latestSelected = getSelectedMediaOrder();

      el.postImageStatus.textContent = latestSelected.length
        ? `บันทึก ${latestSelected.length} ไฟล์`
        : "ใช้คลังทั้งหมด";
    } catch (error) {
      console.error(error);
      el.postImageStatus.textContent = "บันทึกไม่สำเร็จ";
    }
  }, 350);
}

async function clearSelectedPostMedia() {
  if (!currentDevice) {
    alert("กรุณาเลือก Device ก่อน");
    return;
  }

  setSelectedMediaOrder([]);
  renderSelectedMediaBadges();

  el.postImageStatus.textContent =
    "ล้างแล้ว";

  const body = {
  deviceId: currentDevice,
  enabled: !!el.postEnabled.checked,
  times: getPostTimes(),
  mediaType: getPostMediaType(),
  captionText: el.captionList.value || "",

  selectionMode: "shuffle_per_cycle",
  selectedMediaOrder: [],

  manualOrderLimit: 0,
  stopWhenManualOrderDone: false,

  postReturnToNormalLoop: true,
  postReturnWaitMs: +el.postReturnWait.value * 60 * 1000,
};

  await apiPost("/api/post-schedules", body);
}

function renderSelectedMediaList() {
  if (!el.selectedMediaList || !el.selectedMediaCount) return;

  const selectedOrder = getSelectedMediaOrder();

  if (!currentDevice) {
    el.selectedMediaCount.textContent = "ยังไม่ได้เลือก Device";
    el.selectedMediaList.innerHTML = `
      <div class="selected-media-empty">
        กรุณาเลือก Device ก่อน
      </div>
    `;
    return;
  }

  if (!selectedOrder.length) {
    el.selectedMediaCount.textContent = "ใช้คลังทั้งหมด";
    el.selectedMediaList.innerHTML = `
      <div class="selected-media-empty">
        ยังไม่ได้เลือกไฟล์เฉพาะ Device นี้<br>
      </div>
    `;
    return;
  }

  el.selectedMediaCount.textContent = "ใช้คลังทั้งหมด";

  el.selectedMediaList.innerHTML = selectedOrder
    .map((fileName, index) => {
      const icon = /\.(mp4|mov|m4v)$/i.test(fileName) ? "🎬" : "🖼";

      return `
        <div class="selected-media-row">
          <div class="selected-media-no">${index + 1}</div>
          <div class="selected-media-name" title="${fileName}">
            ${icon} ${fileName}
          </div>
        </div>
      `;
    })
    .join("");
}

function renderSelectedMediaBadges() {
  const selectedOrder = getSelectedMediaOrder();

  document.querySelectorAll(".selectable-media").forEach((item) => {
    const fileName = item.dataset.fileName;
    const idx = selectedOrder.indexOf(fileName);
    const badge = item.querySelector(".media-order-badge");

    if (idx >= 0) {
      item.classList.add("selected");
      if (badge) badge.textContent = idx + 1;
      if (badge) badge.setAttribute("aria-label", `เลือกเป็นลำดับ ${idx + 1}`);
    } else {
      item.classList.remove("selected");
      if (badge) badge.textContent = "";
      if (badge) badge.setAttribute("aria-label", "ยังไม่ได้เลือก");
    }
  });

  renderSelectedMediaList();
}



// =========================
// DISTRIBUTE POST MEDIA
// =========================
async function getPostAssetFileNames() {
  const json = await apiGet("/api/post-assets");
  return (json?.files || [])
    .map((file) => (typeof file === "string" ? file : file?.fileName))
    .filter(Boolean);
}

async function getPostUsedMediaMap() {
  try {
    const json = await apiGet("/api/post-history/used-media");
    return json?.devices || {};
  } catch (err) {
    console.warn("Cannot load post used media history", err);
    return {};
  }
}

async function randomPickMediaForCurrentDevice() {
  if (!currentDevice) {
    alert("กรุณาเลือก Device ก่อน");
    return;
  }

  const allFiles = uniqueFileNames(await getPostAssetFileNames());
  if (!allFiles.length) {
    alert("ยังไม่มีไฟล์ในคลัง");
    return;
  }

  setSelectedMediaOrder([]);
  renderSelectedMediaBadges();

  const saveBody = {
    deviceId: currentDevice,
    enabled: !!el.postEnabled?.checked,
    times: getPostTimes(),
    mediaType: getPostMediaType(),
    captionText: el.captionList?.value || "",
    selectionMode: "shuffle_per_cycle",
    selectedMediaOrder: [],
    manualOrderLimit: 0,
    stopWhenManualOrderDone: false,
    postReturnToNormalLoop: true,
    postReturnWaitMs: +(el.postReturnWait?.value || 0) * 60 * 1000,
  };

  await apiPost("/api/post-schedules", saveBody).catch((error) => {
    console.error(error);
  });

  if (el.postImageStatus) {
    el.postImageStatus.textContent = `คลัง ${allFiles.length} ไฟล์`;
  }
}

window.randomPickMediaForCurrentDevice = randomPickMediaForCurrentDevice;

function chunkArray(list = [], size = 3) {
  const result = [];
  for (let i = 0; i < list.length; i += size) {
    result.push(list.slice(i, i + size));
  }
  return result;
}

function uniqueFileNames(list = []) {
  const seen = new Set();
  return (Array.isArray(list) ? list : [])
    .map((fileName) => String(fileName || "").trim())
    .filter(Boolean)
    .filter((fileName) => {
      if (seen.has(fileName)) return false;
      seen.add(fileName);
      return true;
    });
}

function getPostDistributeCount() {
  const value = Number(el.postDistributeCount?.value || 0);
  const count = Number.isFinite(value) ? Math.floor(value) : 0;
  return Math.max(1, count || 1);
}

async function saveDistributedScheduleForDevice(deviceId, mediaOrder) {
  const allTimes = getPostTimes();
  const finalTimes = allTimes.length ? allTimes.slice(0, mediaOrder.length) : [];

  const body = {
    deviceId,
    enabled: !!el.postEnabled.checked,
    times: finalTimes,
    mediaType: getPostMediaType(),
    captionText: el.captionList.value || "",

    selectionMode: mediaOrder.length ? "manual_order" : "shuffle_per_cycle",
    selectedMediaOrder: mediaOrder,

    manualOrderLimit: mediaOrder.length || 0,
    stopWhenManualOrderDone: mediaOrder.length > 0,

    postReturnToNormalLoop: true,
    postReturnWaitMs: +el.postReturnWait.value * 60 * 1000,
  };

  return apiPost("/api/post-schedules", body);
}

async function distributePostMediaToDevices() {
  const devices = getSelectedDevices();

  if (!devices.length) {
    alert("กรุณาเลือก Device ก่อน");
    return;
  }

  let sourceFiles = uniqueFileNames(getSelectedMediaOrder());

  if (!sourceFiles.length) {
    sourceFiles = uniqueFileNames(await getPostAssetFileNames());
  }

  if (!sourceFiles.length) {
    alert("ยังไม่มีไฟล์สำหรับกระจายงาน");
    return;
  }

  const perDevice = getPostDistributeCount();
  const usedMediaByDevice = await getPostUsedMediaMap();
  const assignedThisRun = new Set();
  const assignments = [];
  const skippedDevices = [];

  for (const deviceId of devices) {
    const history = usedMediaByDevice?.[deviceId] || {};
    const usedByDevice = new Set([
      ...(history.posted || []),
      ...(history.used || []),
    ]);
    const mediaOrder = sourceFiles
      .filter((fileName) => !assignedThisRun.has(fileName))
      .filter((fileName) => !usedByDevice.has(fileName))
      .slice(0, perDevice);

    if (mediaOrder.length < perDevice) {
      skippedDevices.push({ deviceId, available: mediaOrder.length });
      continue;
    }

    for (const fileName of mediaOrder) assignedThisRun.add(fileName);
    assignments.push({ deviceId, mediaOrder });
  }

  const targetDevices = assignments.map((item) => item.deviceId);
  const unusedFileCount = sourceFiles.length - assignedThisRun.size;
  const skippedDeviceCount = skippedDevices.length;

  if (!targetDevices.length) {
    alert("จำนวนไฟล์ไม่พอสำหรับกระจายงาน");
    return;
  }

  if (false && sourceFiles.length < devices.length * perDevice) {
    const ok = await showAppConfirm("กระจายงานต่อไหม?", "ไฟล์ไม่พอสำหรับทุกเครื่อง", {
      tone: "warn",
      icon: "!",
      details: [
        ["ไฟล์", `${sourceFiles.length} ไฟล์`],
        ["กระจายได้", `${targetDevices.length} เครื่อง`],
        ["งานต่อเครื่อง", `${perDevice} งาน`],
        ["ข้าม", `${skippedDeviceCount} เครื่อง`],
      ],
    });
    if (!ok) return;
  }

  if (targetDevices.length < devices.length || unusedFileCount > 0) {
    const ok = await showAppConfirm("กระจายงานต่อไหม?", "ระบบจะแจกเฉพาะไฟล์ที่พร้อมใช้", {
      tone: "warn",
      icon: "!",
      details: [
        ["กระจายได้", `${targetDevices.length}/${devices.length} เครื่อง`],
        ["งานต่อเครื่อง", `${perDevice} งาน`],
        ["ข้าม", `${skippedDeviceCount} เครื่อง`],
        ["ไฟล์เหลือ", `${unusedFileCount} ไฟล์`],
      ],
    });
    if (!ok) return;
  }

  if (false && sourceFiles.length < devices.length * perDevice) {
    const ok = await showAppConfirm("กระจายงานต่อไหม?", "ระบบจะแจกไฟล์ตามจำนวนที่มี", {
      tone: "warn",
      icon: "!",
      details: [
        ["ไฟล์", `${sourceFiles.length} ไฟล์`],
        ["กระจายได้", `${targetDevices.length} เครื่อง`],
        ["งานต่อเครื่อง", `${perDevice} งาน`],
      ],
    });
    if (!ok) return;
  }

  if (el.postImageStatus) {
    el.postImageStatus.textContent = `กำลังแจก ${targetDevices.length} ช่อง`;
  }

  let success = 0;
  let failed = 0;

  for (const assignment of assignments) {
    const { deviceId, mediaOrder } = assignment;
    selectedPostMediaOrderByDevice[deviceId] = mediaOrder;

    try {
      const result = await saveDistributedScheduleForDevice(deviceId, mediaOrder);
      if (result?.ok) success++;
      else failed++;
    } catch (err) {
      console.error(err);
      failed++;
    }
  }

  renderSelectedMediaBadges();
  renderSelectedMediaList();

  if (el.postImageStatus) {
    el.postImageStatus.textContent = failed
      ? `สำเร็จ ${success} | พลาด ${failed}`
      : `แจกแล้ว ${success} ช่อง`;
  }
  if (el.postImageStatus && !failed) {
    const skippedText = skippedDeviceCount || unusedFileCount
      ? ` | ข้าม ${skippedDeviceCount} เครื่อง, ไฟล์เศษ ${unusedFileCount} ไฟล์`
      : "";
    el.postImageStatus.textContent = skippedText
      ? `แจกแล้ว ${success} | ข้าม ${skippedDeviceCount}`
      : `แจกแล้ว ${success} ช่อง`;
  }
}

window.distributePostMediaToDevices = distributePostMediaToDevices;


// =========================
// APPLY ALL: F1 / F2 / POST
// =========================
function getAllKnownDevicesForApplyAll() {
  const fromLatest = Array.isArray(latestDevices) ? latestDevices : [];
  const fromSelected = typeof getSelectedDevices === "function" ? getSelectedDevices() : [];
  const merged = [...fromLatest, ...fromSelected].filter(Boolean);
  return Array.from(new Set(merged));
}

function readDeviceSettingsObject(deviceId) {
  const raw = localStorage.getItem(getDeviceKey("settings", deviceId));
  try {
    return raw ? JSON.parse(raw) : {};
  } catch (_) {
    return {};
  }
}

function writeDeviceSettingsObject(deviceId, data) {
  localStorage.setItem(getDeviceKey("settings", deviceId), JSON.stringify(data || {}));
}

function readCurrentF1Values() {
  return {
    runF1: !!el.runF1?.checked,
    loops: el.loops?.value || "",
    rounds: el.rounds?.value || "",
    waitSec: el.waitSec?.value || "",
    waitSwitch: el.waitSwitch?.value || "",
    warmupMinutes: el.warmupMinutes?.value || "",
    minWatchSeconds: el.minWatchSeconds?.value || "",
    maxWatchSeconds: el.maxWatchSeconds?.value || "",
  };
}

function readCurrentF2Values() {
  return {
    runF2: !!el.runF2?.checked,
    waitAfterF1ToF2: el.waitAfterF1ToF2?.value || "",
    flow2AddCount: el.flow2AddCount?.value || "",
    flow2Rounds: el.flow2Rounds?.value || "",
    flow2WaitNextRound: el.flow2WaitNextRound?.value || "",
    flow2WarmupMinutes: el.flow2WarmupMinutes?.value || "",
    flow2MinWatchSeconds: el.flow2MinWatchSeconds?.value || "",
    flow2MaxWatchSeconds: el.flow2MaxWatchSeconds?.value || "",
  };
}

async function applyAllFlow1() {
  if (!currentDevice) return alert("กรุณาเลือก Device ก่อน");

  const devices = getAllKnownDevicesForApplyAll();
  if (!devices.length) return alert("ยังไม่มี Device สำหรับ Apply All");

  const values = readCurrentF1Values();

  devices.forEach((deviceId) => {
    const data = readDeviceSettingsObject(deviceId);
    Object.assign(data, values);
    writeDeviceSettingsObject(deviceId, data);
  });

  if (typeof showPostScheduleStatus === "function") {
    showPostScheduleStatus(`Apply All F1 สำเร็จ ${devices.length} เครื่อง`, 3000);
  } else {
    alert(`Apply All F1 สำเร็จ ${devices.length} เครื่อง`);
  }
}

async function applyAllFlow2() {
  if (!currentDevice) return alert("กรุณาเลือก Device ก่อน");

  const devices = getAllKnownDevicesForApplyAll();
  if (!devices.length) return alert("ยังไม่มี Device สำหรับ Apply All");

  const values = readCurrentF2Values();

  devices.forEach((deviceId) => {
    const data = readDeviceSettingsObject(deviceId);
    Object.assign(data, values);
    writeDeviceSettingsObject(deviceId, data);
  });

  if (typeof showPostScheduleStatus === "function") {
    showPostScheduleStatus(`Apply All F2 สำเร็จ ${devices.length} เครื่อง`, 3000);
  } else {
    alert(`Apply All F2 สำเร็จ ${devices.length} เครื่อง`);
  }
}

async function applyAllPost() {
  if (!currentDevice) return alert("กรุณาเลือก Device ก่อน");

  const devices = getAllKnownDevicesForApplyAll();
  if (!devices.length) return alert("ยังไม่มี Device สำหรับ Apply All");

  const selectedMediaOrder = typeof getSelectedMediaOrder === "function" ? getSelectedMediaOrder() : [];
  const allTimes = typeof getPostTimes === "function" ? getPostTimes() : [];
  const finalTimes = selectedMediaOrder.length ? allTimes.slice(0, selectedMediaOrder.length) : allTimes;

  let success = 0;
  let failed = 0;

  for (const deviceId of devices) {
    const body = {
      deviceId,
      enabled: !!el.postEnabled?.checked,
      times: finalTimes,
      mediaType: typeof getPostMediaType === "function" ? getPostMediaType() : "auto",
      captionText: el.captionList?.value || "",

      selectionMode: selectedMediaOrder.length ? "manual_order" : "shuffle_per_cycle",
      selectedMediaOrder,

      manualOrderLimit: selectedMediaOrder.length || 0,
      stopWhenManualOrderDone: selectedMediaOrder.length > 0,

      postReturnToNormalLoop: true,
      postReturnWaitMs: +(el.postReturnWait?.value || 0) * 60 * 1000,
    };

    try {
      const result = await apiPost("/api/post-schedules", body);
      if (result?.ok) success++;
      else failed++;
    } catch (err) {
      console.error(err);
      failed++;
    }
  }

  const message = failed
    ? `Apply All Post สำเร็จ ${success} เครื่อง, ล้มเหลว ${failed} เครื่อง`
    : `Apply All Post สำเร็จ ${success} เครื่อง`;

  if (typeof showPostScheduleStatus === "function") {
    showPostScheduleStatus(message, 4200);
  } else {
    alert(message);
  }
}

window.applyAllFlow1 = applyAllFlow1;
window.applyAllFlow2 = applyAllFlow2;
window.applyAllPost = applyAllPost;

// =========================
// DEFAULT PRESETS
// =========================
const DEFAULT_CAPTIONS = [
  '#fyp',
  '#เสียสละเพื่อเรา',
  '#วนลูปความเสียสละ',
  '#ข้อคิดชีวิต',
  '#แรงบันดาลใจ'
];

const DEFAULT_COMMENTS = [
  'ฝากเอ็นดูเค้าด้วยน๊า',
  'แวะมาหาเค้าบ้างน๊า',
  'ขอฝากตัวด้วยค่าา',
  'ฝากมุมเล็กๆของเค้าด้วยน๊า',
  'เค้ายังมือใหม่อยู่เลย',
  'แวะมาทักเค้าได้น๊า',
  'ขอพื้นที่นิดนึงน๊าา',
  'ฝากเค้าไว้ในอ้อมใจด้วยค่า',
  'มาส่งกำลังใจให้ทุกคนค่า',
  'ขอฝากผลงานเล็กๆด้วยน๊า'
];

const DEFAULT_SEARCHES = [
  'เพื่อนช่วยเพื่อน',
  'ติดตามมาติดตามกลับ'
];

function setTextareaValueAndSave(textarea, storageKey, values) {
  if (!textarea) return;
  textarea.value = values.join("\n");

  if (currentDevice && typeof saveTextForDevice === "function") {
    saveTextForDevice(storageKey, currentDevice, textarea.value);
  }

  textarea.dispatchEvent(new Event("input", { bubbles: true }));
}

function useDefaultCaptions() {
  setTextareaValueAndSave(el.captionList, "captionRaw", DEFAULT_CAPTIONS);
}

function resetDefaultCaptions() {
  setTextareaValueAndSave(el.captionList, "captionRaw", DEFAULT_CAPTIONS);
}

function useDefaultComments() {
  setTextareaValueAndSave(el.commentList, "commentRaw", DEFAULT_COMMENTS);
}

function resetDefaultComments() {
  setTextareaValueAndSave(el.commentList, "commentRaw", DEFAULT_COMMENTS);
}

function appendPresetLines(currentValue = "", values = []) {
  const currentLines = String(currentValue || "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const seen = new Set(currentLines.map((line) => line.toLowerCase()));
  const nextLines = [...currentLines];

  values.forEach((value) => {
    const line = String(value || "").trim();
    const key = line.toLowerCase();
    if (!line || seen.has(key)) return;
    seen.add(key);
    nextLines.push(line);
  });

  return nextLines.join("\n");
}

function getAllKnownDevicesForTextAll() {
  const fromLatest = Array.isArray(latestDevices) ? latestDevices : [];
  const fromSelected = typeof getSelectedDevices === "function" ? getSelectedDevices() : [];
  const merged = [...fromLatest, ...fromSelected, currentDevice].filter(Boolean);
  return Array.from(new Set(merged));
}

function addPresetToAllDevices(storageKey, textarea, values, label) {
  const devices = getAllKnownDevicesForTextAll();
  if (!devices.length) return alert("ยังไม่มี Device สำหรับเพิ่มข้อมูล");

  devices.forEach((deviceId) => {
    const nextValue = appendPresetLines(loadTextForDevice(storageKey, deviceId), values);
    saveTextForDevice(storageKey, deviceId, nextValue);
  });

  if (currentDevice && textarea) {
    textarea.value = loadTextForDevice(storageKey, currentDevice);
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
  }

  if (typeof showPostScheduleStatus === "function") {
    showPostScheduleStatus(`เพิ่ม${label}แล้ว ${devices.length} เครื่อง`, 3000);
  }
}

function addDefaultCaptionsToAll() {
  addPresetToAllDevices("captionRaw", el.captionList, DEFAULT_CAPTIONS, "แฮชแท็ก");
}

function addDefaultSearchesToAll() {
  addPresetToAllDevices("searchRaw", el.searchList, DEFAULT_SEARCHES, "คำค้นหา");
}

function addDefaultCommentsToAll() {
  addPresetToAllDevices("commentRaw", el.commentList, DEFAULT_COMMENTS, "คอมเมนต์");
}

window.addDefaultCaptionsToAll = addDefaultCaptionsToAll;
window.addDefaultSearchesToAll = addDefaultSearchesToAll;
window.addDefaultCommentsToAll = addDefaultCommentsToAll;

// =========================
// BIND EVENTS
// =========================
function bindInputEvents() {
  el.captionList.addEventListener("input", () => {
    if (currentDevice) saveTextForDevice("captionRaw", currentDevice, el.captionList.value);
  });

  el.searchList.addEventListener("input", () => {
    if (currentDevice) saveTextForDevice("searchRaw", currentDevice, el.searchList.value);
  });

  el.commentList.addEventListener("input", () => {
    if (currentDevice) saveTextForDevice("commentRaw", currentDevice, el.commentList.value);
  });

    [
  el.runF1, el.runF2, el.randomMode,
  el.loops, el.rounds, el.waitSec, el.waitSwitch,
  el.warmupMinutes, el.minWatchSeconds, el.maxWatchSeconds,
  el.flow2AddCount, el.flow2WarmupMinutes, el.flow2MinWatchSeconds, el.flow2MaxWatchSeconds,
  el.flow2Rounds, el.flow2WaitNextRound, el.waitAfterF1ToF2,

  // ✅ เพิ่ม 3 ตัวนี้
  el.postEnabled, el.postMediaType, el.postReturnWait,

  el.ds, el.dm, el.dl
].filter(Boolean).forEach((input) => {
  const eventName = input.type === "checkbox" ? "change" : "input";

  input.addEventListener(eventName, () => {
    if (currentDevice) saveSettingsForDevice(currentDevice);

    // ✅ ปิด/เปิด Post Loop แล้วบันทึก schedule ทันที
    if (
      currentDevice &&
      (
        input === el.postEnabled ||
        input === el.postMediaType ||
        input === el.postReturnWait
      )
    ) {
      savePostSchedule();
    }
  });
});
}

// =========================
// AUTO REFRESH
// =========================
function startStatusPolling() {
  setInterval(() => {
    if (currentDevice) {
      refreshDeviceStatus(currentDevice);
    }
  }, 2000);
}

// =========================
// INIT
// =========================
async function init() {
  mountDashboardSettingsPanels();
  bindInputEvents();
  addPostTime();
  await loadLicense();
  await loadDevices();
  renderSelectedMediaList();
  updateRunControls(null);
  startStatusPolling();
}

init().catch((err) => {
  console.error("init failed", err);
});

document.addEventListener("click", () => closeAllTimePickerPanels());
