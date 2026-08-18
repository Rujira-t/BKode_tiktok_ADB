const fs = require("fs");
const { getDataFile } = require("../appPaths");

const FILE_PATH = getDataFile("post-history.json");

function ensureFile() {
  if (!fs.existsSync(FILE_PATH)) {
    fs.writeFileSync(FILE_PATH, JSON.stringify({ rounds: {} }, null, 2), "utf8");
  }
}

function readHistory() {
  ensureFile();
  try {
    const raw = fs.readFileSync(FILE_PATH, "utf8");
    return JSON.parse(raw || '{"rounds":{}}');
  } catch {
    return { rounds: {} };
  }
}

function saveHistory(data) {
  ensureFile();
  fs.writeFileSync(FILE_PATH, JSON.stringify(data, null, 2), "utf8");
}

module.exports = {
  FILE_PATH,
  readHistory,
  saveHistory,
};