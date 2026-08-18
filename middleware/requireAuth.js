const authService = require("../services/authService");

const COOKIE_NAME = "flowblue_session";

function parseCookies(req) {
  const header = req.headers.cookie || "";
  return header.split(";").reduce((cookies, part) => {
    const [rawName, ...rawValue] = part.trim().split("=");
    if (!rawName) return cookies;
    cookies[decodeURIComponent(rawName)] = decodeURIComponent(rawValue.join("=") || "");
    return cookies;
  }, {});
}

function getAuthToken(req) {
  const cookies = parseCookies(req);
  return cookies[COOKIE_NAME] || "";
}

function attachAuth(req) {
  const token = getAuthToken(req);
  const session = authService.getSession(token);

  if (!session) return null;

  req.authToken = token;
  req.user = session.user;
  req.session = session;
  return session;
}

function requireAuth(req, res, next) {
  const session = attachAuth(req);

  if (!session) {
    return res.status(401).json({ ok: false, error: "กรุณาเข้าสู่ระบบก่อน" });
  }

  return next();
}

function requirePageAuth(req, res, next) {
  const session = attachAuth(req);

  if (!session) {
    return res.redirect("/login.html");
  }

  return next();
}

function redirectIfAuthed(req, res, next) {
  const session = attachAuth(req);

  if (session) {
    return res.redirect("/");
  }

  return next();
}

module.exports = {
  COOKIE_NAME,
  getAuthToken,
  requireAuth,
  requirePageAuth,
  redirectIfAuthed,
};
