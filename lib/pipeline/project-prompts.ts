import { buildVideoVoicePrompt, resolveCharacterVoice } from "./character-voice.mjs";
import { buildCareerCentralPrompt, buildCareerMoodDialogue, resolveCareerMoodProfile, resolveCareerSceneRole } from "./career-prompt-guidance.mjs";
import { sanitizeCareerDialogue } from "../data/career-dialogue-library.js";

export type ProjectScenePromptInput = {
  sceneNumber: number;
  sceneText: string;
  career: string;
  tone?: string;
  storyType?: string;
  summary?: string;
  cinematicMood?: string;
  customMood?: string;
  sceneCount?: number;
  dialogue?: string;
  characterDescription?: string;
  voiceSelection?: string;
  voiceGender?: string;
  durationSeconds?: 4 | 6 | 8 | 10;
};

export function buildProjectScenePrompts(input: ProjectScenePromptInput) {
  const scene = input.sceneText.trim() || `Introduce the daily work of ${input.career.trim() || "the selected profession"}.`;
  const durationSeconds = [4, 6, 8, 10].includes(Number(input.durationSeconds)) ? Number(input.durationSeconds) : 8;
  const sceneCount = Math.min(10, Math.max(1, Number(input.sceneCount) || 1));
  const mood = resolveCareerMoodProfile(input.cinematicMood, input.customMood);
  const sceneRole = resolveCareerSceneRole(input.sceneNumber, sceneCount);
  const centralPrompt = buildCareerCentralPrompt({
    career: input.career, storyType: input.storyType, storyRequirements: input.tone, summary: input.summary,
    cinematicMood: input.cinematicMood, customMood: input.customMood, sceneCount, durationSeconds, media: "video",
  });
  const dialogue = sanitizeCareerDialogue(input.dialogue?.trim() || buildCareerMoodDialogue({
    sceneNumber: input.sceneNumber,
    sceneCount,
    career: input.career,
    cinematicMood: input.cinematicMood,
    customMood: input.customMood,
    durationSeconds,
  }), input.career);
  const voice = resolveCharacterVoice({ voice: input.voiceSelection, gender: input.voiceGender });
  const voicePrompt = buildVideoVoicePrompt(voice, input.sceneNumber);
  const shotPlans = [
    "eye-level medium shot with a slow purposeful push-in",
    "three-quarter medium-wide shot with a controlled lateral track",
    "close observational shot with a gentle pull-back",
    "over-the-shoulder composition with a stable follow movement",
  ];
  const shotPlan = shotPlans[(Math.max(1, input.sceneNumber) - 1) % shotPlans.length];
  const identityLock = [
    "IDENTITY LOCK: The attached Character reference is the only identity source.",
    "Match the reference exactly: same person, face, facial geometry, age, skin tone, hair, body proportions and core work clothing.",
    "Never replace, redesign, beautify, age, blend, swap or morph the person.",
  ].join(" ");

  return {
    imagePrompt: [
      "Create one photorealistic cinematic storyboard still, vertical 9:16.",
      `SCENE: ${scene}`,
      `STORY BEAT: ${sceneRole}.`,
      `VISUAL: ${mood.visual}; ${mood.lighting}; ${mood.palette}; ${shotPlan}.`,
      identityLock,
      "Show one clear main character, an authentic safe work action, correct tools and a coherent workplace. Natural Thai skin texture, realistic anatomy and hands.",
      "The character is a wholly fictional, generic face — never a real, identifiable, historical, or famous/public person.",
      "NEGATIVE: text, subtitles, logos, watermark, collage, identity drift, face change, wardrobe change, extra fingers, malformed hands, cartoon, anime, illustration, 3D render, resemblance to any real or famous/public person, celebrity likeness.",
    ].join("\n"),
    videoPrompt: [
      `Animate the supplied storyboard into one continuous ${durationSeconds}-second photorealistic vertical 9:16 video.`,
      `ACTION: ${scene}`,
      `STORY BEAT: ${sceneRole}.`,
      `DIRECTION: ${mood.performance}; ${mood.motion}; ${shotPlan}. Natural breathing, eye movement, hands and workplace ambience.`,
      identityLock,
      `DIALOGUE (exact Thai, once): “${dialogue}”`,
      `Complete every word naturally within ${durationSeconds} seconds. Do not say the occupation name.`,
      voicePrompt,
      "Precise natural lip sync; keep facial identity unchanged while speaking.",
      input.sceneNumber > 1 ? "Start fresh; do not repeat, echo or overlap words from the previous scene." : "",
      "NEGATIVE: identity drift, face morph, different person, voice change, repeated words, extra dialogue, clipped speech, background music, text, subtitles, logo, watermark, deformed anatomy, impossible motion, resemblance to any real or famous/public person, celebrity likeness.",
    ].filter(Boolean).join("\n"),
    voice,
    centralPrompt,
    mood,
    dialogue,
  };
}
