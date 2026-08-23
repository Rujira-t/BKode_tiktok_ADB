const VOICE_PRESETS = Object.freeze({
  "เสียงชาย 01": {
    key: "male-young",
    gender: "male",
    description: "young adult Thai male voice in his 20s, natural, friendly and encouraging",
  },
  "เสียงชาย 02": {
    key: "male-adult",
    gender: "male",
    description: "adult Thai male voice, mature, confident and warm",
  },
  "เสียงชาย 03": {
    key: "male-deep",
    gender: "male",
    description: "Thai male voice with a calm deep bass tone, steady and reassuring",
  },
  "เสียงหญิง 01": {
    key: "female-young",
    gender: "female",
    description: "young adult Thai female voice in her 20s, natural, friendly and encouraging",
  },
  "เสียงหญิง 02": {
    key: "female-adult",
    gender: "female",
    description: "adult Thai female voice, mature, confident and warm",
  },
  "เสียงหญิง 03": {
    key: "female-soft",
    gender: "female",
    description: "Thai female voice with a soft gentle tone, clear and reassuring",
  },
});

const EXTENDED_VOICE_PRESETS = Object.freeze({
  "male-teen": "young Thai male with a youthful energetic voice",
  "male-young": "young adult Thai male voice in his 20s, natural, friendly and encouraging",
  "male-adult": "adult Thai male voice, mature, confident and warm",
  "male-elder": "elderly Thai male voice, wise and experienced",
  "male-deep": "Thai male voice with a calm deep bass tone, steady and reassuring",
  "male-high": "Thai male voice with a naturally higher pitch",
  "male-calm": "calm, gentle Thai male voice",
  "male-narrator": "professional Thai male narrator voice",
  "female-teen": "young Thai female with a youthful energetic voice",
  "female-young": "young adult Thai female voice in her 20s, natural, friendly and encouraging",
  "female-adult": "adult Thai female voice, mature, confident and warm",
  "female-elder": "elderly Thai female voice, wise and experienced",
  "female-sweet": "sweet, friendly Thai female voice",
  "female-clear": "clear, articulate Thai female voice",
  "female-soft": "Thai female voice with a soft gentle tone, clear and reassuring",
  "female-narrator": "professional Thai female narrator voice",
});

function normalizeGender(value) {
  const text = String(value || "").trim().toLowerCase();
  if (text === "female" || text === "หญิง" || text.includes("female") || text.includes("ผู้หญิง")) return "female";
  if (text === "male" || text === "ชาย" || text.includes("male") || text.includes("ผู้ชาย")) return "male";
  return "";
}

function inferVoiceGender(value) {
  const text = String(value || "").trim().toLowerCase();
  if (text.startsWith("female-") || text.includes("หญิง") || /\bfemale\b/.test(text)) return "female";
  if (text.startsWith("male-") || text.includes("ชาย") || /\bmale\b/.test(text)) return "male";
  return "";
}

function textDescription(value) {
  return typeof value === "string" ? value.trim().slice(0, 1_000) : "";
}

export function resolveCharacterVoice(input = {}) {
  const selected = String(input.voice || input.selection || "").trim();
  const preset = VOICE_PRESETS[selected];
  const inferredGender = preset?.gender || inferVoiceGender(selected) || normalizeGender(input.gender) || "female";
  const fallbackKey = inferredGender === "male" ? "male-young" : "female-young";
  const extendedVoiceDescription = EXTENDED_VOICE_PRESETS[selected];
  const description = textDescription(input.description) || preset?.description
    || extendedVoiceDescription
    || (selected && !/^เสียง(?:ชาย|หญิง)\s*0[1-3]$/u.test(selected) ? selected : EXTENDED_VOICE_PRESETS[fallbackKey]);
  const key = String(input.key || "").trim() || preset?.key || (extendedVoiceDescription ? selected : fallbackKey);
  const genderPrompt = String(input.genderPrompt || "").trim() || (inferredGender === "male"
    ? "male. Use a natural adult Thai male voice and masculine Thai sentence particles such as ครับ when appropriate; never use a female voice"
    : "female. Use a natural adult Thai female voice and feminine Thai sentence particles such as ค่ะ or คะ when appropriate; never use a male voice");

  return {
    selection: selected || (inferredGender === "male" ? "เสียงชาย 01" : "เสียงหญิง 01"),
    key,
    gender: inferredGender,
    genderPrompt,
    description,
  };
}

export function buildVideoVoicePrompt(voice, sceneNumber = 1) {
  const continuity = Number(sceneNumber) > 1
    ? "match the previous scene exactly—same speaker, gender, age, pitch, timbre, Thai accent, pace and delivery"
    : "lock this speaker for every following scene";
  const genderRule = voice.gender === "male"
    ? "male; use natural masculine Thai particles such as ครับ; never use a female voice"
    : "female; use natural feminine Thai particles such as ค่ะ or คะ; never use a male voice";
  return [
    "AUDIO / VOICE (CRITICAL):",
    "- LANGUAGE: native Thai (th-TH) only; clear, natural pronunciation.",
    `- VOICE: ${voice.description}; ${genderRule}.`,
    `- CONTINUITY: ${continuity}.`,
    "- Use only one clear speaking voice. No voice change, duplicate voice, robotic voice or background music.",
  ].join("\n");
}

export function injectVideoVoicePrompt(prompt, voiceInput, sceneNumber = 1) {
  const voice = voiceInput?.description && voiceInput?.genderPrompt
    ? voiceInput
    : resolveCharacterVoice(voiceInput || {});
  const block = buildVideoVoicePrompt(voice, sceneNumber);
  const source = String(prompt || "").trim();
  const existing = /AUDIO \/ VOICE \(CRITICAL\):[\s\S]*?- Use only one clear speaking voice\. No voice change, duplicate voice, robotic voice or background music\./;
  return existing.test(source) ? source.replace(existing, block) : `${source}\n\n${block}`.trim();
}

export { VOICE_PRESETS };
