import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { resolveCharacterVoice } from "../lib/pipeline/character-voice.mjs";

const SCHEMA_VERSION = 1;
const MAX_TEXT = 8_000;

export const characterLogDir = path.resolve(process.env.BLUE_VIRAL_CHARACTER_LOG_DIR
  || path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), "Blue Viral", "characters"));

function requiredId(value) {
  const id = String(value || "").trim();
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw new Error("character id is invalid");
  return id;
}

function text(value, limit = MAX_TEXT) {
  return String(value || "").trim().slice(0, limit);
}

function fileFor(characterId) {
  return path.join(characterLogDir, `${requiredId(characterId)}.js`);
}

function parseModule(source) {
  const match = String(source || "").match(/^\/\/ Blue Viral Character Log v1\r?\nexport default (\{[\s\S]*\});?\s*$/);
  if (!match) throw new Error("character log format is invalid");
  return JSON.parse(match[1]);
}

export function getCharacterLog(characterId) {
  const id = requiredId(characterId);
  try {
    const record = parseModule(fs.readFileSync(fileFor(id), "utf8"));
    return record?.schemaVersion === SCHEMA_VERSION && record?.characterId === id ? record : null;
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
}

export function overwriteCharacterLog(characterId, input = {}) {
  const id = requiredId(characterId);
  const gender = input.gender === "female" ? "female" : "male";
  const voice = resolveCharacterVoice({ voice: input.voice, gender });
  const now = new Date().toISOString();
  const record = {
    schemaVersion: SCHEMA_VERSION,
    characterId: id,
    updatedAt: now,
    character: {
      name: text(input.name, 200),
      career: text(input.career, 300),
      gender,
      provider: input.provider === "grok" ? "grok" : "google-flow",
    },
    voice,
  };
  fs.mkdirSync(characterLogDir, { recursive: true });
  const target = fileFor(id);
  const temporary = `${target}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(temporary, `// Blue Viral Character Log v1\nexport default ${JSON.stringify(record, null, 2)};\n`, {
    encoding: "utf8",
    mode: 0o600,
  });
  fs.renameSync(temporary, target);
  return record;
}

export function deleteCharacterLog(characterId) {
  const target = fileFor(characterId);
  try {
    fs.unlinkSync(target);
    return true;
  } catch (error) {
    if (error?.code === "ENOENT") return false;
    throw error;
  }
}
