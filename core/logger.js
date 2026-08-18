require("../state/runtime");

const MAX_LOGS_PER_DEVICE = 1000;
const USER_LOG_DEDUP_MS = 1500;
const lastUserLogByDevice = new Map();

function safeStringify(message) {
  if (typeof message === "string") return message;

  try {
    return JSON.stringify(message);
  } catch {
    return String(message);
  }
}

function stripLeadingDecorations(text = "") {
  return String(text || "")
    .replace(/^[\s✅🚀🔵🩷🎲⏳⏹⛔❌▶■📱⚙🔄🚪✍️📥🔍💬📜]+/u, "")
    .trim();
}

function mapUserStepMessage(text, lower) {
  const plain = stripLeadingDecorations(text);

  if (/no mapped action|action failed|fallback|appium text input fallback|text input fallback|source=|bounds=|resource-id|selector|uiautomator|dump xml|adb dump|stack|trace/i.test(text)) return "";
  if (/custom (before|after) step|before submit search|verify ready page|prepare feed page|wait .*placeholder/i.test(text)) return "";

  if (/^เริ่มทำงาน$/i.test(plain) || /^received run request/i.test(text)) return "เริ่มทำงาน";
  if (/^เสร็จแล้ว$/i.test(plain) || /^run finished/i.test(text)) return "เสร็จแล้ว";
  if (/^หยุดแล้ว$/i.test(plain) || /^สั่งหยุด$/i.test(plain)) return "หยุดแล้ว";
  if (/^ผิดพลาด\s*:/i.test(plain) || /run failed/i.test(text)) return "งานไม่สำเร็จ";

  let match = plain.match(/^F1\s+รอบ\s+(.+)$/i);
  if (match) return `เริ่ม F1 รอบ ${match[1].trim()}`;

  match = plain.match(/^F2\s+รอบ\s+(.+)$/i);
  if (match) return `เริ่ม F2 รอบ ${match[1].trim()}`;

  if (/^open tiktok$/i.test(text)) return "เปิด TikTok";
  if (/^open tiktok:/i.test(text)) return "";

  if (/^warm feed: start/i.test(text)) return "วอร์มฟีด";
  if (/warm feed: skipped/i.test(text)) return "";
  if (/warm feed: done/i.test(text)) return "วอร์มฟีดเสร็จ";
  if (/warm feed: watch clip/i.test(text)) return "ดูคลิป";
  if (/warm feed step/i.test(text)) return "";

  if (/^setup:\s*start/i.test(text)) return "เตรียมค้นหา";
  match = text.match(/^setup:\s*keyword\s*=\s*(.+)$/i);
  if (match) return `คำค้นหา: ${match[1].trim()}`;
  if (/setup:\s*empty search keyword/i.test(text)) return "ไม่มีคำค้นหา";
  if (/setup:\s*ready/i.test(text)) return "พร้อมทำงาน";
  if (/setup:\s*open one result clip/i.test(text)) return "เปิดคลิป";
  if (/setup step 1|open search page/i.test(text)) return "เปิดหน้าค้นหา";
  if (/setup step 2|search input ready/i.test(text)) return "";
  if (/setup step 3|paste search keyword/i.test(text)) return "วางคำค้นหา";
  if (/^วางคำค้นหา$/i.test(text)) return "วางคำค้นหา";
  if (/setup step 4|press enter|กด\s*enter|keyevent\s*66/i.test(text)) return "กดค้นหา";
  if (/^enter$/i.test(text)) return "กดค้นหา";
  if (/setup step 5|open more menu/i.test(text)) return "เปิดเมนูเพิ่มเติม";
  if (/setup step 6|open filter/i.test(text)) return "เปิดฟิลเตอร์";
  if (/setup step 7|choose this week/i.test(text)) return "เลือกสัปดาห์นี้";
  if (/setup step 8|apply filter/i.test(text)) return "ใช้ฟิลเตอร์";
  if (/setup step 9|open result clip/i.test(text)) return "เปิดคลิป";
  if (/setup step 10/i.test(text)) return "";

  if (/^f1 loop: start/i.test(text)) return "เริ่ม F1";
  match = text.match(/^f1 loop:\s*round\s*(.+)$/i);
  if (match) return `ตรวจคลิป ${match[1].trim()}`;
  match = text.match(/^f1 loop:\s*done\s*\(([^)]+)\)/i);
  if (match) return `F1 เสร็จ ${match[1].trim()}`;
  if (/^f1 loop:\s*stopped/i.test(text)) return "หยุด F1";

  if (/^f2:\s*start round/i.test(text)) return "เริ่ม F2";
  if (/^f2:\s*retry/i.test(text)) return "ลอง F2 อีกครั้ง";
  if (/^f2:\s*done/i.test(text)) return "F2 เสร็จ";
  if (/^f2:\s*failed/i.test(text)) return "F2 ไม่สำเร็จ";
  if (/^f2:\s*cleanup/i.test(text)) return "รีเซ็ตก่อนลองใหม่";
  if (/^f2:\s*waiting for next flow data/i.test(text)) return "รอข้อมูล F2 ขั้นถัดไป";
  if (/f2 step 2|open profile tab/i.test(text)) return "เปิดหน้าโปรไฟล์";
  if (/f2 step 3|open following tab/i.test(text)) return "เปิดรายการกำลังติดตาม";
  if (/f2 step 4|pick following account/i.test(text)) return "เลือกบัญชี";
  if (/f2 step 5|verify picked profile/i.test(text)) return "";
  if (/f2 step 6|open picked account following list/i.test(text)) return "เปิดรายการของบัญชี";
  if (/f2 step 7|tap follow/i.test(text)) return "กดติดตาม";
  if (/f2 step 8|scroll following list/i.test(text)) return "เลื่อนรายการ";

  if (/f1 step 1|verify video page|f1 step 2|check content type/i.test(text)) return "";
  if (/^tiktok popup:\s*deny/i.test(text)) return "ปิดหน้าต่างรบกวน";
  if (/f1 first clip: open profile|f1 follow: open profile|f1 step 3|open profile/i.test(text)) return "เปิดโปรไฟล์";
  if (/f1 first clip: return to video|f1 follow: return to video|f1 step 5|return to video/i.test(text)) return "กลับหน้าคลิป";
  if (/f1 first clip: next clip|f1 step 6|next clip/i.test(text)) return "เลื่อนคลิปถัดไป";
  if (/f1 follow: tap follow|f1 step 4|tap follow/i.test(text)) return "กดติดตาม";
  if (/skip follow because profile is already connected/i.test(text)) return "ข้ามบัญชีที่ติดตามแล้ว";
  if (/skip follow because follow button is not ready/i.test(text)) return "ไม่พบปุ่มติดตาม";

  match = text.match(/^f1 comment:\s*(.+)$/i);
  if (match) {
    const detail = match[1].trim();
    if (/skipped because comment text is empty/i.test(detail)) return "";
    if (/open comment box/i.test(detail)) return "เปิดช่องคอมเมนต์";
    if (/paste comment|type comment/i.test(detail)) return "วางคอมเมนต์";
    if (/send comment/i.test(detail)) return "ส่งคอมเมนต์";
    if (/close comment/i.test(detail)) return "";
    return `คอมเมนต์: ${detail}`;
  }

  if (/^cleanup:\s*start|cleanup:\s*go home|cleanup:\s*force stop|cleanup:\s*go home again/i.test(text)) return "รีเซ็ตแอป";
  if (/^cleanup:\s*done/i.test(text)) return "";

  if (/^vpn:\s*open app failed/i.test(text)) return "ข้าม VPN";
  if (/^vpn:\s*open app/i.test(text)) return "เชื่อมต่อ VPN";
  if (/^vpn:\s*dismiss popup/i.test(text)) return "ปิดหน้าต่างรบกวน";
  if (/^vpn:\s*ensure connected/i.test(text)) return "ตรวจ VPN";
  if (/^vpn:\s*reconnect/i.test(text)) return "รีเฟรช VPN";
  if (/^vpn:\s*already connected/i.test(text)) return "VPN เปิดอยู่แล้ว";
  if (/^vpn:\s*turn off/i.test(text)) return "ปิด VPN";
  if (/^vpn:\s*turn on/i.test(text)) return "เปิด VPN";
  if (/^vpn:\s*retry turn on/i.test(text)) return "ลองเปิด VPN อีกครั้ง";
  if (/^vpn:\s*disconnect failed/i.test(text)) return "ปิด VPN ไม่สำเร็จ";
  if (/^vpn:\s*connect failed/i.test(text)) return "เปิด VPN ไม่สำเร็จ";
  if (/^vpn:\s*status unknown/i.test(text)) return "ตรวจ VPN ไม่ชัดเจน";
  if (/^vpn:\s*toggle connection/i.test(text)) return "กดปุ่ม VPN";
  if (/^vpn:\s*return home/i.test(text)) return "กลับหน้าหลัก";
  if (/^vpn step/i.test(text)) return "";
  if (/^vpn:\s*done/i.test(text)) return "VPN เสร็จ";
  if (/^vpn:\s*failed/i.test(text)) return "VPN ไม่สำเร็จ";
  if (/^vpn:\s*skipped/i.test(text)) return "ข้าม VPN";

  if (/^post flow: skipped/i.test(text)) return "";
  if (/^post flow: start/i.test(text)) return "เริ่มโพสต์";
  if (/^post flow: done/i.test(text)) return "โพสต์สำเร็จ";
  if (/^post flow: failed/i.test(text)) return "โพสต์ไม่สำเร็จ";
  if (/^post media:\s*start/i.test(text)) return "เตรียมเลือกไฟล์";
  if (/post media step 1|tap create/i.test(text)) return "กดสร้างโพสต์";
  if (/post media step 2|wait upload screen/i.test(text)) return "รอหน้าสร้างโพสต์";
  if (/post media step 3|tap upload/i.test(text)) return "เปิดคลังรูป";
  if (/post media step 4|wait media picker/i.test(text)) return "รอคลังรูป";
  if (/post media step 5|tap multi select/i.test(text)) return "เลือกหลายรายการ";
  if (/post media step 6|select media/i.test(text)) return "เลือกไฟล์แรก";
  if (/post media step 7|tap autocut|tap video next/i.test(text)) return "เตรียมไฟล์";
  if (/post media step 8|tap next|tap video second next/i.test(text)) return "กดถัดไป";
  if (/post media step 9|wait caption screen/i.test(text)) return "หน้าแคปชั่น";
  if (/^post media:\s*done/i.test(text)) return "เลือกไฟล์เสร็จ";
  if (/post caption step 1|tap caption input/i.test(text)) return "กดช่องแคปชั่น";
  if (/post caption step 2|before type caption/i.test(text)) return "ใส่แคปชั่น";
  if (/post caption:\s*paste caption/i.test(text)) return "วางแคปชั่น";
  if (/post caption:\s*done/i.test(text)) return "ใส่แคปชั่นแล้ว";
  if (/post publish step 1|tap post button/i.test(text)) return "กดโพสต์";
  if (/post publish step 2|wait for publish complete/i.test(text)) return "รอโพสต์สำเร็จ";
  if (/post publish:\s*still on caption screen/i.test(text)) return "ยังอยู่หน้าแคปชั่น";
  if (/post publish:\s*left caption screen|complete check passed/i.test(text)) return "โพสต์แล้ว";
  if (/post .*step/i.test(text)) return "";

  return undefined;
}

function cleanUserMessage(message) {
  let text = safeStringify(message).trim();
  if (!text) return "";

  if (/แคปชั่นที่ดึงมา\s*:/i.test(text)) {
    return text;
  }

  const lower = text.toLowerCase();
  const mappedStep = mapUserStepMessage(text, lower);
  if (mappedStep !== undefined) return mappedStep;

  if (lower.includes("stopped")) return "หยุดทำงานแล้ว";
  if (lower.includes("push finished but remote file not found")) return "ส่งไฟล์เข้าเครื่องไม่สำเร็จ";
  if (lower.includes("video editor second next button not ready")) return "หน้าแก้ไขวิดีโอยังไม่พร้อม";
  if (lower.includes("next button not ready")) return "ปุ่มถัดไปยังไม่พร้อม";
  if (lower.includes("tap create button")) return "ไม่พบปุ่มสร้างโพสต์";
  if (lower.includes("tap autocut failed")) return "AutoCut ไม่พร้อม";
  if (lower.includes("tap next failed")) return "ไม่พบปุ่มถัดไป";
  if (lower.includes("select first media failed") || lower.includes("first media not found")) return "ไม่พบไฟล์แรก";
  if (lower.includes("background run failed")) return "งานหยุดชั่วคราว";
  if (lower.includes("received run request")) return "เริ่มทำงาน";
  if (lower.includes("run finished")) return "ทำงานเสร็จ";
  if (lower.includes("received stop all request")) return "หยุดทุกเครื่อง";
  if (lower.includes("received stop request")) return "หยุดทำงานแล้ว";
  if (lower.includes("run failed")) return "งานไม่สำเร็จ";
  if (lower.includes("switching to:")) return "เปลี่ยนบัญชี";
  if (lower.includes("switched to:")) return "เปลี่ยนบัญชีแล้ว";
  if (lower.includes("post screen =")) return "";

  if (/post flow/i.test(text) && /เริ่ม|start|🚀/i.test(text)) return "เริ่มโพสต์";
  if (/post flow/i.test(text) && /สำเร็จ|success|✅/i.test(text)) return "โพสต์สำเร็จ";
  if (/post flow/i.test(text) && /ล้มเหลว|failed|error|❌/i.test(text)) return "โพสต์ไม่สำเร็จ";
  if (/post media flow|mediatype/i.test(text)) return "เตรียมไฟล์โพสต์";
  if (/ปุ่มสร้าง|create\/สร้าง|กดปุ่มสร้าง/i.test(text)) return "สร้างโพสต์";
  if (/พบปุ่มติดตาม|กดติดตาม/i.test(text)) return "ติดตาม";
  if (/ติดตามสำเร็จ/i.test(text)) return "ติดตามแล้ว";
  if (/caption screen not ready/i.test(text)) return "ยังไม่ถึงหน้าแคปชั่น";
  if (/ใส่แคปชั่นครบ/i.test(text)) return "ใส่แคปชั่นแล้ว";

  if (/nodes\s|parent card|source=|bounds=|resource-id|selector|uiautomator|appium|dump xml|adb dump|ratio|fallback|xml ยังว่าง|ไม่กด fallback|x=\d|y=\d|round=|remote(path|file)|local(path|file)|originalfilename|remotefilename|adb_input|spacebar|debug|stack|trace/i.test(text)) {
    return "";
  }

  if (/push media|ส่งไฟล์/i.test(text) && /สำเร็จ|success|✅/i.test(text)) return "ส่งไฟล์เข้าเครื่องแล้ว";
  if (/cleanup|ลบไฟล์/i.test(text) && /สำเร็จ|หลังโพสต์|✅/i.test(text)) return "ลบไฟล์หลังโพสต์แล้ว";
  if (/ลบไฟล์/i.test(text) && /ไม่สำเร็จ|failed|error|⚠️/i.test(text)) return "ลบไฟล์หลังโพสต์ไม่สำเร็จ";
  if (/manual_order|manual order|ครบตามไฟล์|no_new_media/i.test(text)) return "ไม่มีไฟล์ใหม่ให้โพสต์";

  if (/ยังไม่ถึงเวลาโพสต์|no-due-schedule/i.test(text)) return "รอเวลาโพสต์";
  if (/ไม่มีโพสต์|schedule-disabled|post-loop-disabled/i.test(text)) return "ยังไม่ได้ตั้งเวลาโพสต์";
  if (/มีโพสต์|ถึงเวลาโพสต์|matchedtime/i.test(text)) return "ถึงเวลาโพสต์";

  if (/เปิด tiktok/i.test(text)) return "เปิด TikTok";
  if (/เริ่มเตรียมฟีด|เตรียมฟีด/i.test(text)) return "เตรียมฟีด";

  // F1 search log ต้องโชว์เป็นลำดับจริงเท่านั้น:
  // เปิดหน้าค้นหา -> วางคำค้นหา -> Enter
  // ห้ามให้ log คำว่า "คำค้นหา" หรือ debug หลังเปิดหน้า search ถูกแปลงเป็น "ค้นหา" ซ้ำ
  if (/กดเปิดหน้าค้นหา|อยู่หน้า\s*search input|จบ\s*openSearchPage|ช่องค้นหาจริง|ยังไม่ยืนยันช่องค้นหา/i.test(text)) return "";
  if (/เปิดหน้าค้นหา/i.test(text)) return "เปิดหน้าค้นหา";
  if (/วางคำค้นหา/i.test(text)) return "วางคำค้นหา";
  if (/กด\s*enter|keyevent\s*66|submitSearch/i.test(text)) return "Enter";
  if (/คำค้นหา|พิมพ์คำค้นหา|แตะช่องค้นหา|input text|adb keyboard/i.test(text)) return "";

  if (/ใช้ฟิลเตอร์/i.test(text)) return "ใช้ฟิลเตอร์";
  if (/สุ่มเปิด|เลือกเปิดการ์ด|เปิดคลิป/i.test(text)) return "เปิดคลิป";
  if (/live|โฆษณา|คลิปปกติใน 4/i.test(text)) return "ไม่พบคลิปปกติให้เปิด";
  if (/พร้อมใช้งาน/i.test(text)) return "พร้อมทำงาน";

  if (/เริ่มวอร์มฟีด|วอร์มฟีด/i.test(text)) return "เตรียมฟีด";
  if (/ดูคลิป/i.test(text)) return text.replace(/\s*\|.*$/, "").slice(0, 40);
  if (/คลิปถัดไป/i.test(text)) return "ไปคลิปถัดไป";
  if (/popup|แชร์|ส่งต่อ/i.test(text)) return "ปิดหน้าต่างรบกวน";
  if (/อ่านหน้าจอไม่สำเร็จ/i.test(text)) return "อ่านหน้าจอไม่สำเร็จ";
  if (/กดถูกใจ|ถูกใจ|บันทึกคลิป|ปุ่มบันทึก|favorite|bookmark|like video/i.test(text)) return "";

  if (/vpn/i.test(text) && /พร้อม|จบ|success|เชื่อมต่อแล้ว/i.test(text)) return "VPN พร้อมใช้งาน";
  if (/vpn/i.test(text) && /เปิด|เชื่อมต่อ|ตรวจสอบ/i.test(text)) return "เชื่อมต่อ VPN";
  if (/battery optimization/i.test(text)) return "ข้ามหน้าตั้งค่าแบตเตอรี่";
  if (/cleanup|กลับหน้า home|รีเซ็ต/i.test(text)) return "รีเซ็ตแอป";

  if (/อัปโหลด|upload|หน้าเลือกรูป|เลือกรูป\/วิดีโอ/i.test(text)) return "เปิดคลังรูป";
  if (/รอหน้าแก้ไขวิดีโอ|หน้าแก้ไขวิดีโอพร้อม/i.test(text)) return "เตรียมวิดีโอ";
  if (/เลือกไฟล์แรก|กดคลิปแรก/i.test(text)) return "เลือกไฟล์";
  if (/ยังไม่เลือกคลิปแรก|กดซ้ำ/i.test(text)) return "เลือกไฟล์";
  if (/autocut/i.test(text) && /เสร็จ|สำเร็จ/i.test(text)) return "ตัดต่ออัตโนมัติแล้ว";
  if (/autocut/i.test(text)) return "ตัดต่ออัตโนมัติ";
  if (/กดถัดไป|ปุ่มถัดไป/i.test(text)) return "ไปขั้นตอนถัดไป";
  if (/โหมดรูปภาพ|โหมดวิดีโอ/i.test(text)) return "เตรียมไฟล์โพสต์";
  if (/เริ่มใส่แคปชั่น|เพิ่มคำอธิบาย|แคปชั่น/i.test(text)) return "ใส่แคปชั่น";
  if (/ไม่มีแคปชั่น/i.test(text)) return "ไม่มีแคปชั่น";
  if (/กดปุ่มโพสต์|รอโพสต์เสร็จ/i.test(text)) return "กำลังโพสต์";
  if (/โพสต์เสร็จ|โพสต์สำเร็จ|ออกจากหน้าโพสต์|ปุ่มโพสต์หาย/i.test(text)) return "โพสต์สำเร็จ";

  if (/หน้าเลือกการ์ด|เปิดการ์ดใหม่/i.test(text)) return "เปิดคลิปใหม่";
  if (/เข้าหน้าโปรไฟล์|เข้าโปรไฟล์/i.test(text) && /สำเร็จ|✅/i.test(text)) return "เข้าโปรไฟล์แล้ว";
  if (/เข้าหน้าโปรไฟล์|เข้าโปรไฟล์/i.test(text)) return "เข้าโปรไฟล์";
  if (/ไม่มีปุ่มติดตาม/i.test(text)) return "ข้ามโปรไฟล์นี้";
  if (/กลับเข้าหน้าวิดีโอ/i.test(text)) return "กลับหน้าวิดีโอ";
  if (/ไม่ใช่หน้าวิดีโอ|ยังไม่เข้าหน้าวิดีโอ|หน้ายังไม่นิ่ง/i.test(text)) return "รอหน้าวิดีโอ";
  if (/ติดตามแล้ว|จบการติดตาม/i.test(text)) return text.replace(/\s*\|.*$/, "");
  if (/คอมเมนต์แล้ว/i.test(text)) return "คอมเมนต์แล้ว";
  if (/เริ่มคอมเมนต์|คอมเมนต์/i.test(text)) return "คอมเมนต์";
  if (/ข้าม|skip/i.test(text)) return text.replace(/\s*\|.*$/, "").slice(0, 80);
  if (/หยุดการทำงาน|หยุดทำงาน/i.test(text)) return "หยุดทำงานแล้ว";

  text = text
    .replace(/\s*\|.*$/, "")
    .replace(/\s*:\s*(?:[A-Z]:\\|\/sdcard\/|\/system\/).*/i, "")
    .trim();

  return text.length > 90 ? `${text.slice(0, 87)}...` : text;
}

function shouldSkipDuplicate(deviceId, message) {
  const now = Date.now();
  const last = lastUserLogByDevice.get(deviceId);

  if (last && last.message === message && now - last.at < USER_LOG_DEDUP_MS) {
    return true;
  }

  lastUserLogByDevice.set(deviceId, { message, at: now });
  return false;
}

function formatLine(deviceId, message) {
  const time = new Date().toLocaleTimeString();
  return `[${time}] [${deviceId}] ${message}`;
}

function pushLog(deviceId, line) {
  global.deviceLogs ??= {};

  if (!global.deviceLogs[deviceId]) {
    global.deviceLogs[deviceId] = [];
  }

  const logs = global.deviceLogs[deviceId];
  logs.push(line);

  // จำกัด memory
  if (logs.length > MAX_LOGS_PER_DEVICE) {
    logs.splice(0, logs.length - MAX_LOGS_PER_DEVICE);
  }
}

function broadcast(line) {
  global.logClients ??= [];

  const deadClients = [];

  for (const res of global.logClients) {
    try {
      res.write(`data: ${line}\n\n`);
    } catch (err) {
      deadClients.push(res);
    }
  }

  // ลบ client ที่พังออก
  if (deadClients.length > 0) {
    global.logClients = global.logClients.filter(
      (c) => !deadClients.includes(c)
    );
  }
}

function log(deviceId, message) {
  if (!deviceId) {
    console.warn("[LOGGER] missing deviceId");
    return;
  }

  const rawMsg = safeStringify(message);
  const msg = String(process.env.SHOW_DEV_LOGS || "0") === "1"
    ? rawMsg
    : cleanUserMessage(rawMsg);

  if (!msg || shouldSkipDuplicate(deviceId, msg)) {
    if (String(process.env.SHOW_DEV_LOGS || "0") === "1" && rawMsg) {
      console.log(formatLine(deviceId, rawMsg));
    }
    return;
  }

  const line = formatLine(deviceId, msg);

  console.log(line);

  pushLog(deviceId, line);
  broadcast(line);
}

function createLogger() {
  return {
    log,
  };
}

module.exports = {
  log,
  createLogger,
  cleanUserMessage,
};
