const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { getDataFile, ensureDir } = require("../appPaths");

// ใช้ไฟล์ JSON ใน runtime-data แทน MySQL เพื่อให้ย้ายไปรันเครื่องอื่นได้ทันที
const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const DB_FILE = process.env.FLOWBLUE_AUTH_FILE || getDataFile("auth-local-db.json");
const LEGACY_USERS_FILE = getDataFile("auth-users.json");

const sessions = new Map();
let storeInitPromise = null;

function nowIso() {
  return new Date().toISOString();
}

function createId(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${crypto.randomBytes(4).toString("hex")}`;
}

function normalizeUsername(value) {
  return String(value || "").trim().toLowerCase();
}

function normalizeText(value) {
  return String(value || "").trim();
}

function normalizeRole(value, fallback = "user") {
  const role = String(value || fallback).trim().toLowerCase();
  return ["user", "admin", "superadmin"].includes(role) ? role : fallback;
}

function roleLabel(role) {
  const map = { user: "User", admin: "Admin", superadmin: "SuperAdmin" };
  return map[normalizeRole(role)] || "User";
}

function daysLeft(expireDate) {
  if (!expireDate) return null;
  const end = new Date(`${String(expireDate).slice(0, 10)}T23:59:59`);
  if (Number.isNaN(end.getTime())) return null;
  return Math.ceil((end.getTime() - Date.now()) / 86400000);
}

function dateAfterDays(days) {
  const d = new Date();
  d.setDate(d.getDate() + Number(days || 30));
  return d.toISOString().slice(0, 10);
}

function hashPassword(password, salt = crypto.randomBytes(16).toString("hex")) {
  const hash = crypto.pbkdf2Sync(String(password || ""), salt, 120000, 32, "sha256").toString("hex");
  return `${salt}:${hash}`;
}

function verifyPassword(password, saved) {
  if (saved && typeof saved === "object") {
    const salt = saved.salt;
    const hash = saved.hash;
    if (!salt || !hash) return false;
    const iterations = Number(saved.iterations || 120000);
    const check = crypto.pbkdf2Sync(String(password || ""), salt, iterations, 32, "sha256").toString("hex");
    try { return crypto.timingSafeEqual(Buffer.from(hash, "hex"), Buffer.from(check, "hex")); } catch { return false; }
  }

  const [salt, hash] = String(saved || "").split(":");
  if (!salt || !hash) return false;
  const check = crypto.pbkdf2Sync(String(password || ""), salt, 120000, 32, "sha256").toString("hex");
  try { return crypto.timingSafeEqual(Buffer.from(hash, "hex"), Buffer.from(check, "hex")); } catch { return false; }
}

function createPasswordHash(password) {
  return hashPassword(password);
}

function defaultPackages() {
  const now = nowIso();
  return [
    { id: "pkg_5_devices_30_days", name: "5 เครื่อง / 30 วัน", maxDevices: 5, days: 30, price: "", active: true, createdAt: now, updatedAt: now },
    { id: "pkg_10_devices_30_days", name: "10 เครื่อง / 30 วัน", maxDevices: 10, days: 30, price: "", active: true, createdAt: now, updatedAt: now },
    { id: "pkg_20_devices_30_days", name: "20 เครื่อง / 30 วัน", maxDevices: 20, days: 30, price: "", active: true, createdAt: now, updatedAt: now },
  ];
}

function defaultStore() {
  const now = nowIso();
  const adminUser = normalizeUsername(process.env.FLOWBLUE_ADMIN_USER || "admin");
  const adminPass = process.env.FLOWBLUE_ADMIN_PASSWORD || "admin1234";
  return {
    version: 2,
    createdAt: now,
    updatedAt: now,
    packages: defaultPackages(),
    customers: [{
      id: "admin",
      username: adminUser,
      displayName: "FlowBlue Admin",
      role: "admin",
      passwordHash: createPasswordHash(adminPass),
      packageId: "pkg_20_devices_30_days",
      startDate: now.slice(0, 10),
      expireDate: dateAfterDays(3650),
      active: true,
      note: "local admin",
      lastLoginAt: "",
      lastLogoutAt: "",
      createdAt: now,
      updatedAt: now,
    }],
    devices: [],
    logs: [],
  };
}

function readJson(file) {
  try {
    if (!fs.existsSync(file)) return null;
    return JSON.parse(fs.readFileSync(file, "utf8") || "null");
  } catch (err) {
    console.warn(`[authService] read ${path.basename(file)} failed:`, err.message);
    return null;
  }
}

function writeJson(file, data) {
  ensureDir(path.dirname(file));
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), "utf8");
  fs.renameSync(tmp, file);
}

function migrateLegacyUsers(store) {
  const legacy = readJson(LEGACY_USERS_FILE);
  if (!legacy || !Array.isArray(legacy.users) || !legacy.users.length) return store;

  const packageId = "pkg_20_devices_30_days";
  for (const oldUser of legacy.users) {
    const username = normalizeUsername(oldUser.username);
    if (!username || store.customers.some((u) => u.username === username)) continue;
    const passwordHash = oldUser.passwordHash || (oldUser.password ? `${oldUser.password.salt}:${oldUser.password.hash}` : createPasswordHash("admin1234"));
    store.customers.push({
      id: oldUser.id || createId("user"),
      username,
      displayName: oldUser.displayName || username,
      role: normalizeRole(oldUser.role, "user"),
      passwordHash,
      packageId,
      startDate: String(oldUser.createdAt || nowIso()).slice(0, 10),
      expireDate: dateAfterDays(3650),
      active: oldUser.active !== false,
      note: "migrated from auth-users.json",
      lastLoginAt: oldUser.lastLoginAt || "",
      lastLogoutAt: oldUser.lastLogoutAt || "",
      createdAt: oldUser.createdAt || nowIso(),
      updatedAt: oldUser.updatedAt || nowIso(),
    });
  }
  return store;
}

async function initDatabase() {
  if (storeInitPromise) return storeInitPromise;
  storeInitPromise = (async () => {
    let store = readJson(DB_FILE);
    if (!store || !Array.isArray(store.customers)) {
      store = migrateLegacyUsers(defaultStore());
      writeJson(DB_FILE, store);
    } else {
      store.packages = Array.isArray(store.packages) && store.packages.length ? store.packages : defaultPackages();
      store.devices = Array.isArray(store.devices) ? store.devices : [];
      store.logs = Array.isArray(store.logs) ? store.logs : [];
      writeJson(DB_FILE, store);
    }
    return store;
  })();
  return storeInitPromise;
}

async function loadStore() {
  await initDatabase();
  return readJson(DB_FILE) || defaultStore();
}

async function saveStore(store) {
  store.updatedAt = nowIso();
  writeJson(DB_FILE, store);
  return store;
}

async function addActivityLog(type, data = {}) {
  const store = await loadStore();
  const labels = { client_login: "Login", client_logout: "Logout", device_register: "Register device", run_check: "Run check" };
  store.logs.push({
    id: createId("log"),
    type,
    label: labels[type] || type,
    actor: normalizeText(data.actor),
    username: normalizeText(data.username),
    role: normalizeRole(data.role, "user"),
    deviceId: normalizeText(data.deviceId),
    note: normalizeText(data.note),
    createdAt: nowIso(),
  });
  if (store.logs.length > 1000) store.logs = store.logs.slice(-1000);
  await saveStore(store);
}

function mapPackage(row) {
  if (!row) return null;
  return { id: row.id, name: row.name, maxDevices: Number(row.maxDevices ?? row.max_devices ?? 0), days: Number(row.days || 0), price: row.price || "", active: row.active !== false };
}

function mapCustomer(row) {
  if (!row) return null;
  return { ...row, role: normalizeRole(row.role, "user"), active: row.active !== false };
}

function mapDevice(row) {
  return { id: row.deviceId || row.id || row.device_id, name: row.name || "", active: row.active !== false, firstSeen: row.firstSeenAt || row.firstSeen || "", lastSeen: row.lastSeenAt || row.lastSeen || "" };
}

async function getPackage(packageId) {
  const store = await loadStore();
  return mapPackage(store.packages.find((p) => p.id === packageId));
}

async function getCustomerById(id) {
  const store = await loadStore();
  return mapCustomer(store.customers.find((u) => u.id === id));
}

async function getCustomerByUsername(username) {
  const store = await loadStore();
  const clean = normalizeUsername(username);
  return mapCustomer(store.customers.find((u) => normalizeUsername(u.username) === clean));
}

async function getCustomerDevices(customerId) {
  const store = await loadStore();
  return store.devices.filter((d) => d.customerId === customerId && d.active !== false).sort((a, b) => String(b.lastSeenAt || "").localeCompare(String(a.lastSeenAt || ""))).map(mapDevice);
}

async function decorateCustomer(customer) {
  if (!customer) return null;
  const pkg = await getPackage(customer.packageId);
  const devices = await getCustomerDevices(customer.id);
  const left = daysLeft(customer.expireDate);
  return {
    id: customer.id,
    username: customer.username,
    displayName: customer.displayName || customer.username,
    role: customer.role,
    roleLabel: roleLabel(customer.role),
    packageId: customer.packageId,
    packageName: pkg?.name || "ไม่พบแพ็กเกต",
    maxDevices: Number(pkg?.maxDevices || 0),
    days: Number(pkg?.days || 0),
    startDate: customer.startDate || "",
    expireDate: customer.expireDate || "",
    active: customer.active !== false,
    note: customer.note || "",
    lastLoginAt: customer.lastLoginAt || "",
    lastLogoutAt: customer.lastLogoutAt || "",
    devices,
    deviceCount: devices.length,
    daysLeft: left,
    expired: typeof left === "number" ? left < 0 : false,
    valid: customer.active !== false && !(typeof left === "number" && left < 0) && pkg?.active !== false,
  };
}

function sanitizeUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName || user.username,
    role: user.role || "user",
    roleLabel: user.roleLabel || roleLabel(user.role),
    packageId: user.packageId,
    packageName: user.packageName,
    maxDevices: user.maxDevices,
    deviceCount: user.deviceCount,
    devices: user.devices || [],
    startDate: user.startDate,
    expireDate: user.expireDate,
    daysLeft: user.daysLeft,
    valid: user.valid,
  };
}

function createSession(user) {
  const token = crypto.randomBytes(32).toString("hex");
  const now = Date.now();
  sessions.set(token, { token, userId: user.id, username: user.username, role: user.role || "user", createdAt: now, expiresAt: now + SESSION_TTL_MS, user: sanitizeUser(user) });
  return token;
}

async function login(username, password) {
  const customer = await getCustomerByUsername(username);
  if (!customer || !verifyPassword(password, customer.passwordHash)) return { ok: false, error: "user หรือ password ไม่ถูกต้อง" };
  const view = await decorateCustomer(customer);
  if (!view?.valid) return { ok: false, error: "บัญชีไม่พร้อมใช้งานหรือหมดอายุแล้ว" };

  const store = await loadStore();
  const target = store.customers.find((u) => u.id === customer.id);
  if (target) { target.lastLoginAt = nowIso(); target.updatedAt = nowIso(); await saveStore(store); }
  await addActivityLog("client_login", { username: customer.username, role: customer.role });

  const fresh = await decorateCustomer(await getCustomerById(customer.id));
  return { ok: true, token: createSession(fresh), maxAgeSeconds: Math.floor(SESSION_TTL_MS / 1000), user: sanitizeUser(fresh) };
}

function getSession(token) {
  if (!token) return null;
  const session = sessions.get(token);
  if (!session) return null;
  if (Date.now() > session.expiresAt) { sessions.delete(token); return null; }
  session.expiresAt = Date.now() + SESSION_TTL_MS;
  return { ...session, user: sanitizeUser(session.user) };
}

async function logout(token) {
  const session = getSession(token);
  if (session) {
    const store = await loadStore();
    const target = store.customers.find((u) => u.id === session.userId);
    if (target) { target.lastLogoutAt = nowIso(); target.updatedAt = nowIso(); await saveStore(store); }
    await addActivityLog("client_logout", { username: session.username, role: session.role });
  }
  if (token) sessions.delete(token);
}

async function getCurrentUserView(userId) {
  return sanitizeUser(await decorateCustomer(await getCustomerById(userId)));
}

async function refreshSessionUser(token) {
  const session = getSession(token);
  if (!session) return null;
  const fresh = await getCurrentUserView(session.userId);
  if (!fresh || fresh.valid === false) { sessions.delete(token); return null; }
  const current = sessions.get(token);
  if (current) current.user = fresh;
  return fresh;
}

async function registerDeviceForUser(userId, deviceId, deviceName = "") {
  const store = await loadStore();
  const customer = store.customers.find((u) => u.id === userId);
  const view = await decorateCustomer(customer);
  const pkg = await getPackage(customer?.packageId);
  if (!customer || !view?.valid) return { ok: false, status: 403, error: "บัญชีไม่พร้อมใช้งานหรือหมดอายุแล้ว" };
  if (!pkg || pkg.active === false) return { ok: false, status: 403, error: "แพ็กเกตไม่พร้อมใช้งาน" };

  const cleanDeviceId = normalizeText(deviceId);
  if (!cleanDeviceId) return { ok: false, status: 400, error: "ไม่พบ Device ID" };

  const now = nowIso();
  let dev = store.devices.find((d) => d.customerId === customer.id && d.deviceId === cleanDeviceId);
  if (dev) {
    dev.name = normalizeText(deviceName) || dev.name || "";
    dev.active = true;
    dev.lastSeenAt = now;
  } else {
    dev = { customerId: customer.id, deviceId: cleanDeviceId, name: normalizeText(deviceName), active: true, firstSeenAt: now, lastSeenAt: now };
    store.devices.push(dev);
    store.logs.push({ id: createId("log"), type: "device_register", label: "Register device", actor: "", username: customer.username, role: customer.role, deviceId: cleanDeviceId, note: "", createdAt: now });
  }
  customer.updatedAt = now;
  await saveStore(store);

  const updated = await decorateCustomer(await getCustomerById(customer.id));
  return { ok: true, allowed: true, user: sanitizeUser(updated), package: pkg, maxDevices: updated.maxDevices, deviceCount: updated.deviceCount };
}

async function changePassword(userId, oldPassword, newPassword) {
  const password = String(newPassword || "");
  if (password.length < 6) return { ok: false, error: "รหัสผ่านใหม่ต้องมีอย่างน้อย 6 ตัวอักษร" };
  const store = await loadStore();
  const customer = store.customers.find((u) => u.id === userId);
  if (!customer) return { ok: false, error: "ไม่พบผู้ใช้งาน" };
  if (!verifyPassword(oldPassword, customer.passwordHash)) return { ok: false, error: "รหัสผ่านเดิมไม่ถูกต้อง" };
  customer.passwordHash = createPasswordHash(password);
  customer.updatedAt = nowIso();
  await saveStore(store);
  return { ok: true };
}

module.exports = {
  SESSION_TTL_MS,
  login,
  logout,
  getSession,
  changePassword,
  ensureUserStore: initDatabase,
  initDatabase,
  getCurrentUserView,
  refreshSessionUser,
  registerDeviceForUser,
};
