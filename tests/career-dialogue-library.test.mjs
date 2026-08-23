import assert from "node:assert/strict";
import test from "node:test";
import {
  CAREER_DIALOGUE_LIBRARY,
  careerDialoguePool,
  pickCareerDialogues,
  sanitizeCareerDialogue,
} from "../lib/data/career-dialogue-library.js";

const EXPECTED_MOODS = ["ดราม่า", "ตลกอบอุ่น", "ขำขันเบาสมอง", "ซึ้งกินใจ", "สร้างแรงบันดาลใจ", "ระทึกขวัญ", "โรแมนติก"];

test("career dialogue library contains 600 unique 8-10 second foundations per mood", () => {
  const segmenter = new Intl.Segmenter("th", { granularity: "word" });
  assert.deepEqual(Object.keys(CAREER_DIALOGUE_LIBRARY), EXPECTED_MOODS);
  for (const mood of EXPECTED_MOODS) {
    const scripts = CAREER_DIALOGUE_LIBRARY[mood];
    assert.equal(scripts.length, 600, mood);
    assert.equal(new Set(scripts).size, 600, mood);
    for (const script of scripts) {
      const words = [...segmenter.segment(script)].filter((entry) => entry.isWordLike).length;
      assert.ok(words >= 18 && words <= 36, `${mood}: ${words} words — ${script}`);
      assert.doesNotMatch(script, /\{career\}|\[career\]|ชื่ออาชีพ/i);
    }
  }
});

test("mood selection returns distinct scripts and custom mood uses the neutral uplifting pool", () => {
  const randomValues = [0, 0.25, 0.5];
  let index = 0;
  const picked = pickCareerDialogues("ดราม่า", 3, () => randomValues[index++]);
  assert.equal(picked.length, 3);
  assert.equal(new Set(picked).size, 3);
  assert.equal(careerDialoguePool("อื่นๆ"), CAREER_DIALOGUE_LIBRARY["สร้างแรงบันดาลใจ"]);
});

test("final dialogue sanitizer prevents the character from saying the occupation name", () => {
  assert.equal(
    sanitizeCareerDialogue("งานครูวันนี้เหนื่อย แต่ครูยังตั้งใจ", "ครู"),
    "หน้าที่นี้วันนี้เหนื่อย แต่หน้าที่นี้ยังตั้งใจ",
  );
});
