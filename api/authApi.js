const express = require("express");
const router = express.Router();
const authService = require("../services/authService");
const { COOKIE_NAME, getAuthToken, requireAuth } = require("../middleware/requireAuth");

function sessionCookie(token, maxAgeSeconds) {
  return [
    `${COOKIE_NAME}=${encodeURIComponent(token)}`,
    "HttpOnly",
    "SameSite=Lax",
    "Path=/",
    `Max-Age=${maxAgeSeconds}`,
  ].join("; ");
}

function clearSessionCookie() {
  return [
    `${COOKIE_NAME}=`,
    "HttpOnly",
    "SameSite=Lax",
    "Path=/",
    "Max-Age=0",
  ].join("; ");
}

router.post("/login", async (req, res) => {
  try {
    const { username, user, password } = req.body || {};
    const result = await authService.login(username || user, password);

    if (!result.ok) {
      return res.status(result.status || 401).json(result);
    }

    res.setHeader("Set-Cookie", sessionCookie(result.token, result.maxAgeSeconds));
    return res.json({ ok: true, user: result.user });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message || "login error" });
  }
});

router.post("/logout", async (req, res) => {
  try {
    const token = getAuthToken(req);
    await authService.logout(token);
    res.setHeader("Set-Cookie", clearSessionCookie());
    return res.json({ ok: true });
  } catch (err) {
    res.setHeader("Set-Cookie", clearSessionCookie());
    return res.json({ ok: true });
  }
});

router.get("/me", requireAuth, async (req, res) => {
  try {
    const token = getAuthToken(req);
    const user = await authService.refreshSessionUser(token);
    if (!user) {
      res.setHeader("Set-Cookie", clearSessionCookie());
      return res.status(401).json({ ok: false, error: "กรุณาเข้าสู่ระบบก่อน" });
    }
    return res.json({ ok: true, user });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message || "auth error" });
  }
});

router.post("/change-password", requireAuth, async (req, res) => {
  try {
    const { oldPassword, newPassword } = req.body || {};
    const result = await authService.changePassword(req.user.id, oldPassword, newPassword);

    if (!result.ok) {
      return res.status(400).json(result);
    }

    const token = getAuthToken(req);
    await authService.logout(token);
    res.setHeader("Set-Cookie", clearSessionCookie());
    return res.json({ ok: true, message: "เปลี่ยนรหัสผ่านแล้ว กรุณาเข้าสู่ระบบใหม่" });
  } catch (err) {
    return res.status(500).json({ ok: false, error: err.message || "change password error" });
  }
});

module.exports = router;
