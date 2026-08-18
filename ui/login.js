// เปลี่ยนลิงก์นี้เป็น LINE OA / LINE Admin จริงของทีม
const FLOWBLUE_LINE_ADMIN_URL = "https://line.me/R/ti/p/@YOUR_LINE_ID";

const form = document.getElementById("loginForm");
const usernameInput = document.getElementById("username");
const passwordInput = document.getElementById("password");
const loginBtn = document.getElementById("loginBtn");
const loginMessage = document.getElementById("loginMessage");
const togglePassword = document.getElementById("togglePassword");
const lineAdminLink = document.getElementById("lineAdminLink");

lineAdminLink.href = FLOWBLUE_LINE_ADMIN_URL;

function setMessage(message, type = "error") {
  loginMessage.textContent = message || "";
  loginMessage.classList.toggle("ok", type === "ok");
}

function setLoading(isLoading) {
  loginBtn.disabled = isLoading;
  loginBtn.querySelector("span").textContent = isLoading ? "กำลังเข้าสู่ระบบ..." : "เข้าสู่ระบบ";
}

togglePassword.addEventListener("click", () => {
  const visible = passwordInput.type === "text";
  passwordInput.type = visible ? "password" : "text";
  togglePassword.textContent = visible ? "ดู" : "ซ่อน";
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();

  const username = usernameInput.value.trim();
  const password = passwordInput.value;

  if (!username || !password) {
    setMessage("กรุณากรอก user และ password");
    return;
  }

  setLoading(true);
  setMessage("");

  try {
    const response = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({ username, password }),
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok || !data.ok) {
      setMessage(data.error || "เข้าสู่ระบบไม่สำเร็จ");
      return;
    }

    setMessage("เข้าสู่ระบบสำเร็จ กำลังเปิดหน้าหลังบ้าน...", "ok");
    setTimeout(() => {
      window.location.href = "/";
    }, 350);
  } catch (err) {
    setMessage("เชื่อมต่อระบบไม่ได้ กรุณาลองใหม่");
  } finally {
    setLoading(false);
  }
});

usernameInput.focus();
