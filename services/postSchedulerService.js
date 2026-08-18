const { readScheduleData } = require("../state/postScheduleState");
const { getBangkokDateParts, buildRoundId } = require("./postRoundService");
const { isDevicePostedInRound } = require("./postHistoryService");

function normalizeTimes(times) {
  if (!Array.isArray(times)) return [];

  return times
    .map((t) => String(t || "").trim())
    .filter(Boolean)
    .map((t) => {
      // ✅ แบบใหม่: YYYY-MM-DDTHH:mm
      if (t.includes("T")) {
        const [date, time] = t.split("T");
        const cleanTime = String(time || "").slice(0, 5);

        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
        if (!/^\d{2}:\d{2}$/.test(cleanTime)) return null;

        return `${date}T${cleanTime}`;
      }

      // ✅ แบบเก่า: HH:mm
      const m = t.match(/^(\d{1,2}):(\d{1,2})$/);
      if (!m) return null;

      const hh = String(Number(m[1])).padStart(2, "0");
      const mm = String(Number(m[2])).padStart(2, "0");

      return `${hh}:${mm}`;
    })
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

function getAllSchedules() {
  return readScheduleData();
}

function getScheduleForDevice(deviceId) {
  const all = getAllSchedules();
  return all?.devices?.[deviceId] || null;
}

function getCurrentBangkokTime() {
  return getBangkokDateParts(new Date());
}

function isScheduleEnabled(schedule) {
  if (!schedule) return false;
  return schedule.enabled === true;
}

function getManualOrderLimit(schedule = {}) {
  if (schedule.selectionMode !== "manual_order") return 0;

  const selected = Array.isArray(schedule.selectedMediaOrder)
    ? schedule.selectedMediaOrder
    : [];

  if (!selected.length) return 0;

  const limit = Number(schedule.manualOrderLimit || selected.length);

  return Number.isFinite(limit) && limit > 0
    ? Math.min(limit, selected.length)
    : selected.length;
}

function hhmmToMinutes(hhmm = "") {
  const m = String(hhmm).match(/^(\d{2}):(\d{2})$/);
  if (!m) return null;

  const hh = Number(m[1]);
  const mm = Number(m[2]);

  if (Number.isNaN(hh) || Number.isNaN(mm)) return null;
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;

  return hh * 60 + mm;
}

function getDateFromBangkokParts(now = {}) {
  return (
    now.date ||
    now.yyyyMMdd ||
    now.dateText ||
    now.ymd ||
    now.today ||
    ""
  );
}

function splitScheduleTime(timeText = "") {
  const text = String(timeText || "").trim();

  if (text.includes("T")) {
    const [date, time] = text.split("T");
    return {
      dateText: date,
      hhmm: String(time || "").slice(0, 5),
      original: text,
    };
  }

  return {
    dateText: "",
    hhmm: text.slice(0, 5),
    original: text,
  };
}

function getDueScheduleTimes(schedule, now) {
  if (!schedule || !now?.hhmm) return [];

  const today = getDateFromBangkokParts(now);
  const nowMinutes = hhmmToMinutes(now.hhmm);
  if (nowMinutes == null) return [];

  const times = normalizeTimes(schedule.times);
  if (!times.length) return [];

  return times.filter((timeText) => {
    const item = splitScheduleTime(timeText);

    // ✅ ถ้า schedule มีวันที่ ต้องตรงกับวันที่ปัจจุบันก่อน
    if (item.dateText) {
      if (!today) return false;
      if (item.dateText !== today) return false;
    }

    const timeMinutes = hhmmToMinutes(item.hhmm);
    if (timeMinutes == null) return false;

    // ถึงเวลาแล้ว หรือเลยมาแล้วในวันเดียวกัน
    return timeMinutes <= nowMinutes;
  });
}

function getRoundTimeText(timeText = "") {
  return splitScheduleTime(timeText).hhmm;
}

function getPendingPostCandidate(deviceId) {
  const schedule = getScheduleForDevice(deviceId);

  if (!isScheduleEnabled(schedule)) {
    return {
      shouldRun: false,
      reason: "schedule-disabled",
      schedule,
    };
  }

  const now = getCurrentBangkokTime();
  let dueTimes = getDueScheduleTimes(schedule, now);

  if (!dueTimes.length) {
    return {
      shouldRun: false,
      reason: "no-due-schedule-yet",
      now,
      schedule,
    };
  }

  const manualLimit = getManualOrderLimit(schedule);

  // ✅ ถ้าเลือกไฟล์เอง เช่น 2 ไฟล์ ให้ตรวจเฉพาะ 2 เวลาแรกเท่านั้น
  // เวลาเกินจากจำนวนไฟล์ที่เลือก จะไม่ถูกนำไปโพสต์
  if (manualLimit > 0) {
    dueTimes = dueTimes.slice(0, manualLimit);
  }

  if (!dueTimes.length) {
    return {
      shouldRun: false,
      reason: "manual-order-no-due-time",
      now,
      schedule,
      manualLimit,
    };
  }

  for (const timeText of dueTimes) {
    const roundTimeText = getRoundTimeText(timeText);
    const roundId = buildRoundId(new Date(), roundTimeText);

    if (!isDevicePostedInRound(roundId, deviceId)) {
      return {
        shouldRun: true,
        reason: "pending-due-schedule",
        now,
        schedule,
        roundId,
        matchedTime: timeText,
        matchedHhmm: roundTimeText,
        dueTimes,
        manualLimit,
      };
    }
  }

  return {
    shouldRun: false,
    reason: "all-due-schedules-already-posted",
    now,
    schedule,
    dueTimes,
    manualLimit,
    alreadyPosted: true,
  };
}

function shouldRunAtThisMinute(schedule, now) {
  if (!schedule || !now?.hhmm) return false;

  const today = getDateFromBangkokParts(now);
  const times = normalizeTimes(schedule.times);
  if (!times.length) return false;

  return times.some((timeText) => {
    const item = splitScheduleTime(timeText);

    if (item.dateText) {
      if (!today) return false;
      if (item.dateText !== today) return false;
    }

    return item.hhmm === now.hhmm;
  });
}

function shouldRunPostNow(deviceId) {
  return getPendingPostCandidate(deviceId);
}

module.exports = {
  normalizeTimes,
  getAllSchedules,
  getScheduleForDevice,
  getCurrentBangkokTime,
  isScheduleEnabled,
  getManualOrderLimit,
  hhmmToMinutes,
  getDueScheduleTimes,
  getPendingPostCandidate,
  shouldRunAtThisMinute,
  shouldRunPostNow,
};