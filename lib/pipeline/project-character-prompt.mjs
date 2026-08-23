import { resolveCharacterLocaleGuidance } from "./character-locale.mjs";

export function normalizeStoredCharacterDescription(value) {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) return "";
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === "object" && typeof parsed.description === "string") {
      return parsed.description.trim();
    }
  } catch { /* Legacy Character descriptions can be plain text. */ }
  return text;
}

export function buildLockedCharacterDescription(input = {}) {
  const gender = input.gender === "female" ? "female" : input.gender === "male" ? "male" : "adult";
  const career = String(input.career || "professional").trim() || "professional";
  const ageRange = String(input.ageRange || "adult").trim() || "adult";
  const savedDescription = normalizeStoredCharacterDescription(input.savedDescription);
  const savedAppearance = String(input.savedAppearance || "").trim();
  const savedIdentity = [savedDescription, savedAppearance].filter(Boolean).join(" ");
  const localeGuidance = resolveCharacterLocaleGuidance({
    nationality: input.nationality,
    ethnicity: input.ethnicity,
    userText: [
      input.characterPrompt,
      input.appearancePrompt,
      input.summary,
      input.storyType,
      input.tone,
      ...(Array.isArray(input.sceneInputs) ? input.sceneInputs : []),
      savedIdentity,
    ].filter(Boolean).join("\n"),
  });
  const mood = [input.cinematicMood, input.customMood, input.tone].filter(Boolean).join("; ").trim();
  return [
    `Create one locked-identity adult ${gender} ${career} professional as a photorealistic vertical 9:16 portrait.`,
    localeGuidance,
    `Preserve the selected gender (${gender}), age range (${ageRange}), profession (${career}), profession-appropriate wardrobe, and requested mood${mood ? ` (${mood})` : ""}.`,
    savedIdentity ? `Identity specification: ${savedIdentity}.` : "Keep facial structure, age, hair, skin tone and profession wardrobe stable across all scenes.",
    "Natural face, clear head, shoulders and upper body, profession-appropriate clothing and environment.",
    "This is a wholly fictional, original face — not any real, identifiable, historical, or famous/public person. Do not generate a likeness of any celebrity, public figure, or recognizable individual; invent generic, non-distinctive features instead.",
    "No text, logo or watermark.",
  ].join(" ");
}

export function buildCharacterGenerationPrompt(input = {}) {
  return `${buildLockedCharacterDescription(input)} Generate exactly one Character Image for reuse as the identity reference across every Storyboard scene.`;
}
