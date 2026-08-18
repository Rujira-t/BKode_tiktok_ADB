const express = require("express");
const router = express.Router();
const fs = require("fs");
const path = require("path");
const multer = require("multer");

const { createLogger } = require("../core/logger");
const { getDevices } = require("../core/adb");

const { createRunService } = require("../services/runService");
const registry = require("../services/deviceRegistry");
const authService = require("../services/authService");

const setupFlow = require("../flows/setupFlow");
const warmupFlow = require("../flows/warmupFlow");
const loopFlow = require("../flows/loopFlow");
const flow2Flow = require("../flows/flow2Flow");
const cleanupFlow = require("../flows/cleanupFlow");
const vpnFlow = require("../flows/vpnFlow");

// ===== NEW: post =====
const postFlowModule = require("../flows/postFlow");
const postRecoveryFlow = require("../flows/postRecoveryFlow");
const { readScheduleData, writeScheduleData } = require("../state/postScheduleState");
const { listMediaFiles } = require("../services/postMediaService");
const { getDeviceUsedMediaMap, getUsedMediaForDevice } = require("../services/postHistoryService");
const { DEFAULTS, mergeCfg } = require("../config/defaults");

const logger = createLogger();

const POST_ASSETS_DIR = DEFAULTS.postMediaDir;

function ensureDir(dir) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

ensureDir(POST_ASSETS_DIR);

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    ensureDir(POST_ASSETS_DIR);
    cb(null, POST_ASSETS_DIR);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || "").toLowerCase() || ".jpg";
    const base = path
      .basename(file.originalname || "image", ext)
      .replace(/[^\wก-๙-]+/g, "_")
      .slice(0, 40);

    cb(null, `${Date.now()}_${base}${ext}`);
  },
});

const uploadPostAssets = multer({
  storage,
  limits: {
    files: 200,
    fileSize: 30 * 1024 * 1024,
  },
  fileFilter: (req, file, cb) => {
    if (
      !file.mimetype ||
      (!file.mimetype.startsWith("image/") && !file.mimetype.startsWith("video/"))
    ) {
      return cb(new Error("รองรับเฉพาะไฟล์รูปภาพและวิดีโอเท่านั้น"));
    }

    cb(null, true);
  },
});

const runService = createRunService({
  logger,
  registry,
  flows: {
    setup: setupFlow,
    warmup: warmupFlow,
    loop: loopFlow,
    flow2: flow2Flow,
    cleanup: cleanupFlow,
    vpn: vpnFlow,
    post: postFlowModule,
    postRecovery: postRecoveryFlow,
  },
});

function getBody(req) {
  return req && req.body && typeof req.body === "object" ? req.body : {};
}

function getDeviceId(body) {
  return (
    body.deviceId ||
    body.selectedDeviceId ||
    body.selectedDevice ||
    body.device ||
    null
  );
}

function buildRawConfig(body) {
  const rawConfig = { ...body };
  delete rawConfig.deviceId;
  delete rawConfig.selectedDeviceId;
  delete rawConfig.selectedDevice;
  delete rawConfig.device;
  return rawConfig;
}

function sendError(res, status, err, fallback = "Unknown error") {
  return res.status(status).json({
    ok: false,
    error: err?.message || String(err || fallback),
  });
}

function toNumber(value, defaultValue = undefined) {
  if (value === undefined || value === null || value === "") {
    return defaultValue;
  }

  const num = Number(value);
  return Number.isFinite(num) ? num : defaultValue;
}

function toBoolean(value, defaultValue = undefined) {
  if (value === undefined || value === null || value === "") {
    return defaultValue;
  }

  if (typeof value === "boolean") return value;

  if (typeof value === "string") {
    const v = value.trim().toLowerCase();
    if (v === "true" || v === "1" || v === "yes") return true;
    if (v === "false" || v === "0" || v === "no") return false;
  }

  if (typeof value === "number") {
    return value !== 0;
  }

  return defaultValue;
}

function normalizeTimes(times) {
  if (!Array.isArray(times)) return [];

  return times
    .map((t) => String(t || "").trim())
    .filter(Boolean)
    .map((t) => {
      // ✅ เก็บ datetime ไว้
      if (t.includes("T")) {
        const [date, time] = t.split("T");
        const cleanTime = String(time || "").slice(0, 5);

        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
        if (!/^\d{2}:\d{2}$/.test(cleanTime)) return null;

        return `${date}T${cleanTime}`;
      }

      const m = t.match(/^(\d{1,2}):(\d{1,2})$/);
      if (!m) return null;

      const hh = String(Number(m[1])).padStart(2, "0");
      const mm = String(Number(m[2])).padStart(2, "0");

      return `${hh}:${mm}`;
    })
    .filter(Boolean);
}

function sanitizeConfig(rawConfig) {
  const config = { ...rawConfig };

  const numberFields = [
    "loops",
    "rounds",
    "delay",
    "flow2Rounds",
    "flow2Delay",
    "warmupRounds",
    "cleanupDelay",
    "tapDelay",
    "swipeDelay",
    "waitAfterOpen",
    "waitAfterTap",
    "waitAfterSwipe",
    "maxRetries",
    "retryDelay",

    // post
    "postCreateDelay",
    "postUploadDelay",
    "postPickDelay",
    "postNextDelay",
    "postEditorReadyTimeout",
    "postCaptionDelay",
    "postPublishTimeout",
    "postProcessingPollMs",
    "postUploadScreenTimeout",
    "postMediaPickerTimeout",
    "manualOrderLimit",
  ];

  for (const field of numberFields) {
    if (field in config) {
      config[field] = toNumber(config[field], undefined);
    }
  }

  const booleanFields = [
    "useFlow2",
    "useVpn",
    "doCleanup",
    "doWarmup",
    "switchAccount",
    "stopOnError",
    "debug",

    // post
    "postEnabled",
    "postReturnToNormalLoop",
    "enabled",
    "stopWhenManualOrderDone",
  ];

  for (const field of booleanFields) {
    if (field in config) {
      config[field] = toBoolean(config[field], undefined);
    }
  }

  if ("times" in config) {
    config.times = normalizeTimes(config.times);
  }

  if ("captionText" in config) {
    config.captionText = String(config.captionText || "").trim();
  }

  if ("mediaType" in config) {
    config.mediaType = String(config.mediaType || "auto").trim().toLowerCase();
  }

  return config;
}

function validateRunPayload(deviceId, config) {
  if (!deviceId || typeof deviceId !== "string") {
    return "deviceId is required";
  }

  const nonNegativeFields = [
    "loops",
    "rounds",
    "delay",
    "flow2Rounds",
    "flow2Delay",
    "warmupRounds",
    "cleanupDelay",
    "tapDelay",
    "swipeDelay",
    "waitAfterOpen",
    "waitAfterTap",
    "waitAfterSwipe",
    "maxRetries",
    "retryDelay",

    "postCreateDelay",
    "postUploadDelay",
    "postPickDelay",
    "postNextDelay",
    "postEditorReadyTimeout",
    "postCaptionDelay",
    "postPublishTimeout",
    "postProcessingPollMs",
    "postUploadScreenTimeout",
    "postMediaPickerTimeout",
  ];

  for (const field of nonNegativeFields) {
    if (field in config && config[field] !== undefined) {
      if (!Number.isFinite(config[field])) {
        return `${field} must be a valid number`;
      }

      if (config[field] < 0) {
        return `${field} must be >= 0`;
      }
    }
  }

  if ("mediaType" in config && config.mediaType !== undefined) {
    const allowed = ["auto", "image", "video"];
    if (!allowed.includes(config.mediaType)) {
      return `mediaType must be one of: ${allowed.join(", ")}`;
    }
  }

  return null;
}

function validateSchedulePayload(deviceId, payload) {
  if (!deviceId || typeof deviceId !== "string") {
    return "deviceId is required";
  }

  if ("times" in payload) {
    if (!Array.isArray(payload.times)) {
      return "times must be an array";
    }

    for (const t of payload.times) {
      const str = String(t || "");

      // ✅ รองรับทั้ง HH:mm และ YYYY-MM-DDTHH:mm
      if (
        !/^\d{2}:\d{2}$/.test(str) &&
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(str)
      ) {
        return `Invalid time format: ${t}`;
      }
    }
  }

  if ("mediaType" in payload) {
    if (!["auto", "image", "video"].includes(payload.mediaType)) {
      return "mediaType must be auto, image or video";
    }
  }

  return null;
}


async function getFreshLicense(req) {
  return authService.getCurrentUserView(req.user.id);
}

async function requireDeviceAllowance(req, res, deviceId) {
  const result = await authService.registerDeviceForUser(
    req.user.id,
    deviceId,
    deviceId
  );

  if (!result.ok) {
    res.status(result.status || 403).json({
      ok: false,
      error: result.error || "ไม่สามารถใช้งาน Device นี้ได้",
      user: result.user || null,
    });
    return null;
  }

  return result;
}

async function requireRunningAllowance(req, res, deviceId) {
  const user = await getFreshLicense(req);

  if (!user || user.valid === false) {
    res.status(403).json({
      ok: false,
      error: "บัญชีไม่พร้อมใช้งานหรือหมดอายุแล้ว",
      user: user || null,
    });
    return null;
  }

  const maxDevices = Number(user.maxDevices || 0);
  if (maxDevices <= 0) return user;

  const devices = await getDevices();
  const runningDevices = (devices || []).filter((id) => {
    if (id === deviceId) return false;
    const status = runService.getStatus(id) || {};
    return !!status.running;
  });

  if (runningDevices.length >= maxDevices) {
    res.status(403).json({
      ok: false,
      error: `แพ็กเกตนี้รันพร้อมกันได้สูงสุด ${maxDevices} เครื่อง`,
      user,
      runningDevices,
    });
    return null;
  }

  return user;
}

router.get("/license/me", async (req, res) => {
  try {
    const user = await getFreshLicense(req);
    return res.json({ ok: true, user });
  } catch (err) {
    return sendError(res, 500, err);
  }
});

router.post("/license/register-device", async (req, res) => {
  try {
    const body = getBody(req);
    const deviceId = getDeviceId(body);

    if (!deviceId) {
      return res.status(400).json({ ok: false, error: "deviceId is required" });
    }

    const result = await requireDeviceAllowance(req, res, deviceId);
    if (!result) return;

    return res.json(result);
  } catch (err) {
    return sendError(res, 500, err);
  }
});

router.get("/ping", async (req, res) => {
  try {
    const devices = await getDevices();

    const license = await getFreshLicense(req);

    return res.json({
      ok: true,
      devices,
      count: Array.isArray(devices) ? devices.length : 0,
      license,
    });
  } catch (err) {
    return sendError(res, 500, err);
  }
});

router.get("/devices", async (req, res) => {
  try {
    const devices = await getDevices();
    const license = await getFreshLicense(req);
    return res.json({
      ok: true,
      devices,
      license,
    });
  } catch (err) {
    return sendError(res, 500, err);
  }
});

router.get("/post-assets", (req, res) => {
  try {
    ensureDir(POST_ASSETS_DIR);

    const files = listMediaFiles(POST_ASSETS_DIR);

    return res.json({
      ok: true,
      mediaDir: POST_ASSETS_DIR,
      count: files.length,
      files,
    });
  } catch (err) {
    return sendError(res, 500, err);
  }
});

router.post("/post-assets/upload", uploadPostAssets.array("images", 200), (req, res) => {
  try {
    const uploaded = (req.files || []).map((file) => file.filename);

    return res.json({
      ok: true,
      mediaDir: POST_ASSETS_DIR,
      count: uploaded.length,
      files: uploaded,
    });
  } catch (err) {
    return sendError(res, 500, err);
  }
});

router.get("/post-assets/file/:name", (req, res) => {
  try {
    const fileName = path.basename(req.params.name);
    const filePath = path.join(POST_ASSETS_DIR, fileName);

    if (!fs.existsSync(filePath)) {
      return res.status(404).send("Not found");
    }

    return res.sendFile(filePath);
  } catch (err) {
    return res.status(500).send("error");
  }
});

router.get("/media", async (req, res) => {
  try {
    const files = listMediaFiles(DEFAULTS.postMediaDir);
    return res.json({
      ok: true,
      mediaDir: DEFAULTS.postMediaDir,
      count: files.length,
      files,
    });
  } catch (err) {
    return sendError(res, 500, err);
  }
});

router.get("/post-schedules", (req, res) => {
  try {
    const data = readScheduleData();
    return res.json({
      ok: true,
      ...data,
    });
  } catch (err) {
    return sendError(res, 500, err);
  }
});

router.get("/post-history/used-media", (req, res) => {
  try {
    return res.json({
      ok: true,
      devices: getDeviceUsedMediaMap(),
    });
  } catch (err) {
    return sendError(res, 500, err);
  }
});

router.get("/post-history/used-media/:deviceId", (req, res) => {
  try {
    const { deviceId } = req.params;
    return res.json({
      ok: true,
      deviceId,
      media: getUsedMediaForDevice(deviceId),
    });
  } catch (err) {
    return sendError(res, 500, err);
  }
});

router.get("/post-schedules/:deviceId", (req, res) => {
  try {
    const { deviceId } = req.params;
    const data = readScheduleData();

    return res.json({
      ok: true,
      deviceId,
      schedule: data.devices?.[deviceId] || null,
    });
  } catch (err) {
    return sendError(res, 500, err);
  }
});

router.post("/post-schedules", async (req, res) => {
  try {
    const body = getBody(req);
    const deviceId = getDeviceId(body);

    const payload = sanitizeConfig(buildRawConfig(body));
    const validationError = validateSchedulePayload(deviceId, payload);

    if (validationError) {
      return res.status(400).json({
        ok: false,
        error: validationError,
      });
    }

    const allowed = await requireDeviceAllowance(req, res, deviceId);
    if (!allowed) return;

    const current = readScheduleData();
    const prev = current.devices?.[deviceId] || {};

    const nextSchedule = {
  enabled: payload.enabled !== undefined ? payload.enabled : (prev.enabled ?? true),
  times: payload.times || prev.times || [],
  mediaType: payload.mediaType || prev.mediaType || "auto",
  captionText: payload.captionText !== undefined ? payload.captionText : (prev.captionText || ""),

  selectionMode:
    payload.selectionMode || prev.selectionMode || "shuffle_per_cycle",

  selectedMediaOrder:
    Array.isArray(payload.selectedMediaOrder)
      ? payload.selectedMediaOrder
      : (prev.selectedMediaOrder || []),

  manualOrderLimit:
    payload.manualOrderLimit !== undefined
      ? payload.manualOrderLimit
      : (prev.manualOrderLimit || 0),

  stopWhenManualOrderDone:
    payload.stopWhenManualOrderDone !== undefined
      ? payload.stopWhenManualOrderDone
      : (prev.stopWhenManualOrderDone === true),

  returnToNormalLoop:
    payload.postReturnToNormalLoop !== undefined
      ? payload.postReturnToNormalLoop
      : (prev.returnToNormalLoop ?? true),

  postReturnWaitMs:
    payload.postReturnWaitMs !== undefined
      ? payload.postReturnWaitMs
      : (prev.postReturnWaitMs ?? 0),
};

    current.devices = current.devices || {};
    current.devices[deviceId] = nextSchedule;

    writeScheduleData(current);

    return res.json({
      ok: true,
      deviceId,
      schedule: nextSchedule,
    });
  } catch (err) {
    return sendError(res, 500, err);
  }
});

router.delete("/post-schedules/:deviceId", (req, res) => {
  try {
    const { deviceId } = req.params;
    const current = readScheduleData();

    if (current.devices && current.devices[deviceId]) {
      delete current.devices[deviceId];
      writeScheduleData(current);
    }

    return res.json({
      ok: true,
      deviceId,
      deleted: true,
    });
  } catch (err) {
    return sendError(res, 500, err);
  }
});

router.post("/run", async (req, res) => {
  const body = getBody(req);
  const deviceId = getDeviceId(body);

  if (String(process.env.FLOWBLUE_DEBUG || "0") === "1") {
    console.log("[API /run] BODY =", body);
  }

  if (!deviceId) {
    return res.status(400).json({
      ok: false,
      error: "deviceId is required",
      receivedKeys: Object.keys(body),
    });
  }

  try {
    const current = runService.getStatus(deviceId) || {};

    if (current.running) {
      return res.status(409).json({
        ok: false,
        error: `Device ${deviceId} is already running`,
      });
    }

    const runningAllowed = await requireRunningAllowance(req, res, deviceId);
    if (!runningAllowed) return;

    const allowed = await requireDeviceAllowance(req, res, deviceId);
    if (!allowed) return;

    const rawConfig = buildRawConfig(body);
    const config = sanitizeConfig(mergeCfg(rawConfig));

    const validationError = validateRunPayload(deviceId, config);
    if (validationError) {
      return res.status(400).json({
        ok: false,
        error: validationError,
      });
    }

    logger.log(deviceId, "Received run request");

    res.json({
      ok: true,
      started: true,
      deviceId,
      config,
    });

    setImmediate(() => {
      Promise.resolve(runService.runDevice(deviceId, config))
        .then((result) => {
          if (result?.incomplete) {
            return;
          }
          logger.log(deviceId, "Run finished");
        })
        .catch((err) => {
          logger.log(
            deviceId,
            `Background run failed: ${err?.message || String(err)}`
          );
          if (String(process.env.FLOWBLUE_DEBUG || "0") === "1") {
            console.error(`[RUN ERROR][${deviceId}]`, err);
          }
        });
    });
  } catch (err) {
    return sendError(res, 500, err);
  }
});

router.post("/stop", (req, res) => {
  try {
    const body = getBody(req);
    const deviceId = getDeviceId(body);

    if (!deviceId) {
      return res.status(400).json({
        ok: false,
        error: "deviceId is required",
      });
    }

    logger.log(deviceId, "Received stop request");

    const result = runService.stopDevice(deviceId);

    return res.json({
      ok: true,
      deviceId,
      ...result,
    });
  } catch (err) {
    return sendError(res, 500, err);
  }
});

router.post("/stop-all", async (req, res) => {
  try {
    const devices = await getDevices();

    const results = [];

    for (const deviceId of devices) {
      try {
        logger.log(deviceId, "Received stop all request");
        const result = runService.stopDevice(deviceId);

        results.push({
          deviceId,
          ok: true,
          ...result,
        });
      } catch (err) {
        results.push({
          deviceId,
          ok: false,
          error: err?.message || String(err),
        });
      }
    }

    return res.json({
      ok: true,
      count: devices.length,
      results,
    });
  } catch (err) {
    return sendError(res, 500, err);
  }
});

router.get("/status/:deviceId", (req, res) => {
  try {
    const { deviceId } = req.params;

    if (!deviceId) {
      return res.status(400).json({
        ok: false,
        error: "deviceId is required",
      });
    }

    const status = runService.getStatus(deviceId) || {
      running: false,
      stopRequested: false,
    };

    return res.json({
      ok: true,
      deviceId,
      ...status,
    });
  } catch (err) {
    return sendError(res, 500, err);
  }
});

module.exports = router;
