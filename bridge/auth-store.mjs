// Local login/session store — ported from BKode_tiktok_ADB's services/authService.js (same
// PBKDF2 scheme, same default seed credentials, same 12h sliding-session model), adapted from
// its Express+MySQL-shaped original to this project's own plain-JSON-file store convention
// (matches api-key-store.mjs/adb-post-store.mjs: %LOCALAPPDATA%\Blue Viral\<file>.json).
// Reference confirmed no DB either — BKode's own LOGIN_GUIDE.txt: "ระบบใช้ไฟล์
// runtime-data/data/auth-local-db.json แทน MySQL" (uses this JSON file instead of MySQL).

import crypto from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import * as licenseServer from "./license-server-client.mjs";

const SCHEMA_VERSION = 1;
// Exact PBKDF2 params BKode's authService.js uses — kept identical so this is a genuine port,
// not a reinterpretation.
const PBKDF2_ITERATIONS = 120_000;
const PBKDF2_KEYLEN = 32;
const PBKDF2_DIGEST = "sha256";
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12h, sliding — same as the reference

export const authFile = path.resolve(process.env.BLUE_VIRAL_AUTH_FILE
  || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "Blue Viral", "auth-local-db.json"));

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.pbkdf2Sync(password, salt, PBKDF2_ITERATIONS, PBKDF2_KEYLEN, PBKDF2_DIGEST).toString("hex");
  return `${salt}:${hash}`;
}

function verifyPasswordHash(password, stored) {
  const [salt, hash] = String(stored || "").split(":");
  if (!salt || !hash) return false;
  const candidate = crypto.pbkdf2Sync(String(password || ""), salt, PBKDF2_ITERATIONS, PBKDF2_KEYLEN, PBKDF2_DIGEST);
  const expected = Buffer.from(hash, "hex");
  // timingSafeEqual throws on length mismatch instead of returning false — guard first.
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}

async function writeDocument(doc) {
  await mkdir(path.dirname(authFile), { recursive: true });
  const temp = `${authFile}.${process.pid}.tmp`;
  await writeFile(temp, JSON.stringify(doc, null, 2), { mode: 0o600 });
  await rename(temp, authFile);
}

async function readDocument() {
  try {
    const parsed = JSON.parse(await readFile(authFile, "utf8"));
    if (parsed?.schemaVersion !== SCHEMA_VERSION || !Array.isArray(parsed.users)) throw new Error("invalid auth store");
    return parsed;
  } catch {
    // First run — seed exactly one admin user, matching BKode's own default (admin/admin1234),
    // overridable via env so this well-known default doesn't have to stick around.
    const username = process.env.BLUE_VIRAL_ADMIN_USER || "admin";
    const password = process.env.BLUE_VIRAL_ADMIN_PASSWORD || "admin1234";
    const seeded = {
      schemaVersion: SCHEMA_VERSION,
      users: [{
        id: `usr_${crypto.randomBytes(8).toString("hex")}`,
        username,
        passwordHash: hashPassword(password),
        active: true,
        createdAt: new Date().toISOString(),
      }],
    };
    await writeDocument(seeded);
    return seeded;
  }
}

function sanitizeUser(user) {
  if (!user) return null;
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName || user.username,
    role: user.role || "user",
    roleLabel: user.roleLabel,
    packageId: user.packageId,
    packageName: user.packageName,
    maxDevices: user.maxDevices,
    deviceCount: user.deviceCount,
    devices: user.devices,
    startDate: user.startDate,
    expireDate: user.expireDate,
    daysLeft: user.daysLeft,
    valid: user.valid,
  };
}

// ---- sessions: in-memory Map, sliding 12h TTL — same model as the reference (not a DB row) ----
const sessions = new Map(); // token -> { userId, username, expiresAt, authMode, licenseToken, user }

export function createSession(user, extra = {}) {
  const view = sanitizeUser(user);
  const token = crypto.randomBytes(32).toString("hex");
  sessions.set(token, {
    userId: view.id,
    username: view.username,
    user: view,
    expiresAt: Date.now() + SESSION_TTL_MS,
    ...extra,
  });
  return token;
}

export function getSession(token) {
  const session = sessions.get(String(token || ""));
  if (!session) return null;
  if (Date.now() > session.expiresAt) {
    sessions.delete(token);
    return null;
  }
  session.expiresAt = Date.now() + SESSION_TTL_MS;
  return session;
}

export function destroySession(token) {
  const key = String(token || "");
  const session = sessions.get(key);
  sessions.delete(key);
  if (licenseServer.isEnabled() && session?.licenseToken) {
    void licenseServer.logout(session.licenseToken);
  }
}

export async function login(username, password) {
  if (licenseServer.isEnabled()) {
    const result = await licenseServer.login(username, password);
    if (!result.ok) return { ok: false, status: result.status || 401, error: result.error };
    const user = sanitizeUser(result.user);
    if (!user) return { ok: false, error: "ข้อมูลผู้ใช้งานจากหลังบ้านไม่ถูกต้อง" };
    return {
      ok: true,
      token: createSession(user, { authMode: "remote", licenseToken: result.token }),
      user,
      maxAgeSeconds: result.maxAgeSeconds,
    };
  }

  const doc = await readDocument();
  const user = doc.users.find((row) => row.username === String(username || "").trim());
  if (!user || !user.active || !verifyPasswordHash(password, user.passwordHash)) {
    return { ok: false, error: "user หรือ password ไม่ถูกต้อง" };
  }
  return { ok: true, token: createSession(user), user: sanitizeUser(user) };
}

export async function currentUser(token) {
  const session = getSession(token);
  if (!session) return null;

  if (licenseServer.isEnabled() && session.authMode === "remote") {
    const result = await licenseServer.me(session.licenseToken);
    if (!result.ok || !result.user) {
      sessions.delete(String(token || ""));
      return null;
    }
    const user = sanitizeUser(result.user);
    const current = sessions.get(String(token || ""));
    if (current && user) {
      current.user = user;
      current.username = user.username;
      current.userId = user.id;
    }
    return user;
  }

  return session.user || { id: session.userId, username: session.username };
}

export async function changePassword(token, currentPassword, newPassword) {
  const session = getSession(token);
  if (!session) return { ok: false, error: "เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่" };
  if (licenseServer.isEnabled() && session.authMode === "remote") {
    return { ok: false, error: "กรุณาเปลี่ยนรหัสผ่านจากระบบหลังบ้าน" };
  }
  const doc = await readDocument();
  const user = doc.users.find((row) => row.id === session.userId);
  if (!user || !verifyPasswordHash(currentPassword, user.passwordHash)) {
    return { ok: false, error: "รหัสผ่านปัจจุบันไม่ถูกต้อง" };
  }
  if (!newPassword || String(newPassword).length < 6) {
    return { ok: false, error: "รหัสผ่านใหม่ต้องมีอย่างน้อย 6 ตัวอักษร" };
  }
  user.passwordHash = hashPassword(newPassword);
  await writeDocument(doc);
  return { ok: true };
}
