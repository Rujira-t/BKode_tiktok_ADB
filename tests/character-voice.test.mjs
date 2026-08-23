import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  buildVideoVoicePrompt,
  injectVideoVoicePrompt,
  resolveCharacterVoice,
} from "../lib/pipeline/character-voice.mjs";

test("Character voice selections resolve to concrete video voice instructions", () => {
  const male = resolveCharacterVoice({ voice: "เสียงชาย 03", gender: "male" });
  assert.equal(male.key, "male-deep");
  assert.equal(male.gender, "male");
  assert.match(male.description, /deep bass/i);
  assert.match(male.genderPrompt, /ครับ/);

  const female = resolveCharacterVoice({ voice: "เสียงหญิง 02", gender: "female" });
  assert.equal(female.key, "female-adult");
  assert.match(female.description, /mature, confident and warm/i);
  assert.match(female.genderPrompt, /ค่ะ/);
});

test("voice prompt is locked on scene one and kept identical in continuation scenes", () => {
  const voice = resolveCharacterVoice({ voice: "เสียงหญิง 03" });
  assert.match(buildVideoVoicePrompt(voice, 1), /lock this speaker for every following scene/i);
  const continuation = injectVideoVoicePrompt("Animate this image.", voice, 2);
  assert.match(continuation, /same speaker, gender, age, pitch, timbre/i);
  assert.match(continuation, /soft gentle tone/i);
});

test("each Character has an atomic standalone .js log that can be read without executing code", async () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "blue-viral-character-log-"));
  process.env.BLUE_VIRAL_CHARACTER_LOG_DIR = temp;
  const store = await import(`../bridge/character-log-store.mjs?test=${Date.now()}`);
  try {
    const saved = store.overwriteCharacterLog("chr_voice_test", {
      name: "พี", career: "หมอ", gender: "male", voice: "เสียงชาย 02", provider: "google-flow",
    });
    const file = path.join(temp, "chr_voice_test.js");
    assert.equal(fs.existsSync(file), true);
    assert.match(fs.readFileSync(file, "utf8"), /^\/\/ Blue Viral Character Log v1\nexport default \{/);
    assert.equal(store.getCharacterLog("chr_voice_test").voice.key, "male-adult");
    assert.equal(saved.characterId, "chr_voice_test");
    assert.equal(store.deleteCharacterLog("chr_voice_test"), true);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
    delete process.env.BLUE_VIRAL_CHARACTER_LOG_DIR;
  }
});
