import { getPromptApiKeyCandidates } from "./api-key-store.mjs";
import { resolveCharacterVoice } from "../lib/pipeline/character-voice.mjs";
import { buildCareerCentralPrompt, resolveCareerMoodProfile, resolveCareerSceneRole } from "../lib/pipeline/career-prompt-guidance.mjs";

const REQUEST_TIMEOUT_MS = 45_000;
const MODELS = { openai: "gpt-4o-mini", openrouter: "openai/gpt-4o-mini", gemini: "gemini-2.5-flash-lite" };
const OUTPUT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    speech: { type: "string", description: "Natural spoken Thai dialogue that fits completely inside the scene duration." },
    visualAction: { type: "string", description: "Concrete natural body action matching the career scene." },
    cameraDirection: { type: "string", description: "Simple vertical-video camera movement and framing." },
    ambientAudio: { type: "string", description: "Natural location ambience; no music unless explicitly required." },
  },
  required: ["speech", "visualAction", "cameraDirection", "ambientAudio"],
};
const SYSTEM_PROMPT = `You are the Prompt Generate Video engine for Blue Viral Unit 1.
Create one short, realistic career encouragement scene for a Thai audience.
Return only the requested JSON fields. Write speech in natural native Thai (th-TH), concise enough to finish within the exact duration. Match the requested voice gender and use matching natural Thai sentence particles. Do not sell products, mention baskets, make exaggerated claims, or add calls to buy/follow. Keep the attached character's identity unchanged. Actions must be physically plausible, safe, and anatomically correct. Do not request captions, subtitles, logos, watermarks, or readable on-screen text.`;

function parseJsonText(value) {
  const text = String(value || "").trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const parsed = JSON.parse(text);
  for (const key of OUTPUT_SCHEMA.required) {
    if (typeof parsed?.[key] !== "string" || !parsed[key].trim()) throw new Error(`Prompt response is missing ${key}`);
    parsed[key] = parsed[key].trim().slice(0, 1_200);
  }
  return parsed;
}

async function responseJson(response, provider) {
  const raw = (await response.text()).slice(0, 256 * 1024);
  let payload;
  try { payload = raw ? JSON.parse(raw) : {}; } catch { payload = {}; }
  if (!response.ok) {
    const detail = String(payload?.error?.message || payload?.message || "").slice(0, 300);
    throw new Error(`${provider} Prompt API failed (HTTP ${response.status})${detail ? `: ${detail}` : ""}`);
  }
  return payload;
}

function userPrompt(input) {
  const voice = resolveCharacterVoice(input.characterVoice || {});
  const mood = resolveCareerMoodProfile(input.cinematicMood, input.customMood);
  return JSON.stringify({
    task: "Plan the spoken dialogue, action, camera and ambience for one image-to-video scene.",
    sceneNumber: Number(input.sceneNumber) || 1,
    durationSeconds: Number(input.durationSeconds) || 10,
    career: String(input.career || "อาชีพทั่วไป"),
    storyType: String(input.storyType || "ภารกิจในหนึ่งวัน"),
    storySummary: String(input.summary || ""),
    tone: String(input.tone || "สมจริง อบอุ่น และให้กำลังใจ"),
    selectedCinematicMood: mood.label,
    moodDirection: mood.narrative,
    sceneRole: resolveCareerSceneRole(input.sceneNumber, input.sceneCount),
    centralPrompt: buildCareerCentralPrompt({
      career: input.career,
      storyType: input.storyType,
      storyRequirements: input.tone,
      summary: input.summary,
      cinematicMood: input.cinematicMood,
      customMood: input.customMood,
      sceneCount: input.sceneCount,
      durationSeconds: input.durationSeconds,
      media: "video",
    }),
    sceneStory: String(input.sceneText || "").slice(0, 2_000),
    lockedCharacter: String(input.characterDescription || "Use the attached reference character exactly.").slice(0, 3_000),
    existingBrief: String(input.baseVideoPrompt || "").slice(0, 4_000),
    voice: {
      selection: voice.selection,
      gender: voice.gender,
      type: voice.description,
      instruction: voice.genderPrompt,
      continuity: Number(input.sceneNumber) > 1 ? "Keep exactly the same voice as every previous scene." : "Lock this voice for all following scenes.",
    },
  });
}

async function callOpenAI(key, input) {
  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: MODELS.openai,
      instructions: SYSTEM_PROMPT,
      input: userPrompt(input),
      text: { format: { type: "json_schema", name: "video_prompt_plan", strict: true, schema: OUTPUT_SCHEMA } },
      max_output_tokens: 900,
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const payload = await responseJson(response, "OpenAI");
  const outputText = payload.output_text || payload.output?.flatMap((item) => item.content || [])
    .find((item) => item.type === "output_text")?.text;
  return parseJsonText(outputText);
}

async function callOpenRouter(key, input) {
  const response = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: MODELS.openrouter,
      messages: [{ role: "system", content: SYSTEM_PROMPT }, { role: "user", content: userPrompt(input) }],
      response_format: { type: "json_schema", json_schema: { name: "video_prompt_plan", strict: true, schema: OUTPUT_SCHEMA } },
      provider: { require_parameters: true },
      max_tokens: 900,
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const payload = await responseJson(response, "OpenRouter");
  return parseJsonText(payload.choices?.[0]?.message?.content);
}

async function callGemini(key, input) {
  const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODELS.gemini}:generateContent`, {
    method: "POST",
    headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents: [{ role: "user", parts: [{ text: userPrompt(input) }] }],
      generationConfig: { responseMimeType: "application/json", responseSchema: OUTPUT_SCHEMA, maxOutputTokens: 900 },
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const payload = await responseJson(response, "Gemini");
  return parseJsonText(payload.candidates?.[0]?.content?.parts?.map((part) => part.text || "").join(""));
}

function composeVideoPrompt(input, plan) {
  const durationSeconds = Number(input.durationSeconds) || 10;
  const voice = resolveCharacterVoice(input.characterVoice || {});
  const mood = resolveCareerMoodProfile(input.cinematicMood, input.customMood);
  return JSON.stringify({
    step: 2,
    action: "Frame_to_Video",
    tool: input.videoProvider === "grok" ? "Grok Imagine Image-to-Video" : "Google Flow Abra Reference-to-Video",
    duration_seconds: durationSeconds,
    aspect_ratio: "9:16",
    central_prompt: buildCareerCentralPrompt({
      career: input.career,
      storyType: input.storyType,
      storyRequirements: input.tone,
      summary: input.summary,
      cinematicMood: input.cinematicMood,
      customMood: input.customMood,
      sceneCount: input.sceneCount,
      durationSeconds,
      media: "video",
    }),
    reference_lock: {
      instruction: "Use the attached storyboard image as the single authoritative identity and first-frame reference.",
      identity: "Keep the same person, face, age, skin tone, hair, body proportions and clothing exactly. Never replace, redesign, beautify, age, de-age, blend, swap or reinterpret the person.",
      allowed_changes: "Only natural motion, expression, camera movement and scene action may change.",
    },
    scene: {
      story: String(input.sceneText || ""), visual_action: plan.visualAction, camera: plan.cameraDirection,
      role: resolveCareerSceneRole(input.sceneNumber, input.sceneCount),
      selected_mood: mood.label,
      mood_visual_direction: `${mood.visual}; ${mood.lighting}; ${mood.palette}`,
      mood_performance_direction: `${mood.performance}; ${mood.motion}`,
      performance: "Natural documentary/UGC performance, realistic eye movement, hands and lip movement synchronized exactly to the Thai words.",
    },
    dialogue_script: plan.speech,
    audio: {
      language: "Thai (th-TH)",
      voice_gender: voice.genderPrompt,
      voice_type: voice.description,
      voice_continuity: Number(input.sceneNumber) > 1
        ? "Keep exactly the same speaker identity, gender, vocal age, pitch, timbre, Thai accent, delivery and speed as the previous scene. Do not change or drift the voice."
        : "Establish and lock this speaker voice for every following scene.",
      timing: `The full spoken line must start and finish naturally within ${durationSeconds} seconds without being cut off.`,
      ambience: plan.ambientAudio,
      restrictions: "Clear speech and natural ambience only; no incorrect language, opposite-gender voice, voice change, duplicate voice, robotic voice, background music or clipped ending.",
    },
    technical_settings: {
      consistency_mode: "strict_character_lock", face_lock: "absolute",
      anatomy: "realistic face, hands, fingers, body motion and object interaction",
      negative_prompt: "identity drift, face swap, different person, wardrobe change, deformed anatomy, extra fingers, fused hands, duplicate body, floating objects, jitter, flicker, captions, subtitles, readable text, logo, watermark",
    },
  }, null, 2);
}

export async function generateVideoPrompt(input) {
  const candidates = await getPromptApiKeyCandidates();
  if (!candidates.length) throw new Error("Prompt Generate Video requires OpenAI, OpenRouter or Gemini API Key in Setting API");
  const failures = [];
  for (const candidate of candidates) {
    try {
      const plan = candidate.provider === "openai" ? await callOpenAI(candidate.key, input)
        : candidate.provider === "openrouter" ? await callOpenRouter(candidate.key, input)
          : await callGemini(candidate.key, input);
      return { prompt: composeVideoPrompt(input, plan), speech: plan.speech, provider: candidate.provider, model: MODELS[candidate.provider] };
    } catch (error) {
      failures.push(`${candidate.provider}: ${String(error?.message || error).slice(0, 350)}`);
    }
  }
  throw new Error(`Prompt Generate Video failed with every configured provider — ${failures.join(" | ")}`);
}
