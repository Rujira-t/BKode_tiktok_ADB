const { adb } = require("./adb");

function toInt(v, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : fallback;
}

async function getScreenSize(d) {
  const out = await adb(d, ["shell", "wm", "size"]);
  const text = String(out || "");

  let m = text.match(/Physical size:\s*(\d+)x(\d+)/i);
  if (!m) {
    m = text.match(/Override size:\s*(\d+)x(\d+)/i);
  }

  if (!m) {
    return { width: 1080, height: 1920 };
  }

  return {
    width: Number(m[1]),
    height: Number(m[2]),
  };
}

async function getDisplayDensity(d) {
  const out = await adb(d, ["shell", "wm", "density"]);
  const text = String(out || "");
  const m =
    text.match(/Physical density:\s*(\d+)/i) ||
    text.match(/Override density:\s*(\d+)/i);

  return m ? Number(m[1]) : null;
}

async function tap(d, x, y) {
  await adb(d, ["shell", "input", "tap", String(toInt(x)), String(toInt(y))]);
  return true;
}

async function tapRatio(d, rx, ry) {
  const { width, height } = await getScreenSize(d);
  const x = Math.round(width * Number(rx));
  const y = Math.round(height * Number(ry));
  await tap(d, x, y);
  return true;
}

async function swipe(d, x1, y1, x2, y2, ms = 250) {
  await adb(d, [
    "shell",
    "input",
    "swipe",
    String(toInt(x1)),
    String(toInt(y1)),
    String(toInt(x2)),
    String(toInt(y2)),
    String(toInt(ms, 250)),
  ]);
}

async function swipeRatio(d, rx1, ry1, rx2, ry2, ms = 250) {
  const { width, height } = await getScreenSize(d);

  const x1 = Math.round(width * Number(rx1));
  const y1 = Math.round(height * Number(ry1));
  const x2 = Math.round(width * Number(rx2));
  const y2 = Math.round(height * Number(ry2));

  await swipe(d, x1, y1, x2, y2, ms);
}

async function longPress(d, x, y, ms = 500) {
  await swipe(d, x, y, x, y, ms);
}

async function longPressRatio(d, rx, ry, ms = 500) {
  const { width, height } = await getScreenSize(d);
  const x = Math.round(width * Number(rx));
  const y = Math.round(height * Number(ry));
  await longPress(d, x, y, ms);
}

async function back(d) {
  await adb(d, ["shell", "input", "keyevent", "4"]);
}

async function home(d) {
  await adb(d, ["shell", "input", "keyevent", "3"]);
}

async function recent(d) {
  await adb(d, ["shell", "input", "keyevent", "187"]);
}

async function enter(d) {
  await adb(d, ["shell", "input", "keyevent", "66"]);
}

async function escape(d) {
  await adb(d, ["shell", "input", "keyevent", "111"]);
}

async function deleteText(d, repeat = 30) {
  for (let i = 0; i < repeat; i++) {
    await adb(d, ["shell", "input", "keyevent", "67"]);
  }
}

async function inputText(d, text) {
  const safe = String(text || "")
    .replace(/ /g, "%s")
    .replace(/"/g, '\\"');

  await adb(d, ["shell", "input", "text", safe]);
}

module.exports = {
  getScreenSize,
  getDisplayDensity,
  tap,
  tapRatio,
  swipe,
  swipeRatio,
  longPress,
  longPressRatio,
  back,
  home,
  recent,
  enter,
  escape,
  deleteText,
  inputText,
};