const fs = require("fs");
const { getDataFile } = require("../appPaths");

const FILE_PATH = getDataFile("post-schedules.json");

function ensureFile() {
  if (!fs.existsSync(FILE_PATH)) {
    fs.writeFileSync(FILE_PATH, JSON.stringify({ devices: {} }, null, 2), "utf8");
  }
}

function readScheduleData() {
  ensureFile();
  try {
    const raw = fs.readFileSync(FILE_PATH, "utf8");
    return JSON.parse(raw || '{"devices":{}}');
  } catch {
    return { devices: {} };
  }
}

function writeScheduleData(data) {
  ensureFile();
  fs.writeFileSync(FILE_PATH, JSON.stringify(data, null, 2), "utf8");
}

module.exports = {
  FILE_PATH,
  readScheduleData,
  writeScheduleData,
};