import {
  apiError,
  apiSuccess,
  readJsonObject,
} from "@/app/api/_shared/http";
import { DataError } from "@/lib/data/errors";
import {
  createProject,
  listProjects,
  PROJECT_STATUSES,
  type ProjectStatus,
} from "@/lib/data/projects";

export async function GET(request: Request) {
  try {
    const status = new URL(request.url).searchParams.get("status");
    if (status && !PROJECT_STATUSES.includes(status as ProjectStatus)) {
      throw new DataError(400, "VALIDATION_ERROR", "status is invalid");
    }

    return apiSuccess({
      projects: await listProjects((status as ProjectStatus | null) ?? undefined),
    });
  } catch (error) {
    return apiError(error);
  }
}

export async function POST(request: Request) {
  try {
    const payload = await readJsonObject(request);
    if (payload.summary !== undefined && typeof payload.summary !== "string") {
      throw new DataError(400, "VALIDATION_ERROR", "summary must be a string");
    }
    const validVideoModels = ["abra_r2v_4s", "abra_r2v_6s", "abra_r2v_8s", "abra_r2v_10s", "abra_t2v_10s", "veo_3_1_r2v_lite_low_priority", "veo_3_1_r2v_lite"];
    if (payload.videoModel !== undefined && payload.videoModel !== null && !validVideoModels.includes(payload.videoModel as string)) {
      throw new DataError(400, "VIDEO_MODEL_INVALID", "videoModel must be one of abra_r2v_4s, abra_r2v_6s, abra_r2v_8s, abra_r2v_10s, veo_3_1_r2v_lite_low_priority, or veo_3_1_r2v_lite");
    }
    if (payload.sceneDurationSec !== undefined && payload.sceneDurationSec !== null && ![4, 6, 8, 10].includes(payload.sceneDurationSec as number)) {
      throw new DataError(400, "VIDEO_MODEL_DURATION_MISMATCH", "sceneDurationSec must match the selected video model");
    }

    const project = await createProject({
      title: typeof payload.title === "string" ? payload.title : "",
      career: typeof payload.career === "string" ? payload.career : "",
      summary: payload.summary as string | undefined,
      gender: payload.gender === "female" ? "female" : "male",
      storyType:
        typeof payload.storyType === "string" ? payload.storyType : undefined,
      tone: typeof payload.tone === "string" ? payload.tone : undefined,
      provider: payload.provider === "grok" ? "grok" : "google-flow",
      grokImageProvider: payload.grokImageProvider === "grok" ? "grok" : "google-flow",
      videoPromptMode: payload.videoPromptMode === "api-assisted" ? "api-assisted" : "local-template",
      videoModel: payload.videoModel as "abra_r2v_4s" | "abra_r2v_6s" | "abra_r2v_8s" | "abra_r2v_10s" | "abra_t2v_10s" | "veo_3_1_r2v_lite_low_priority" | "veo_3_1_r2v_lite" | undefined,
      sceneDurationSec: [4, 6, 8, 10].includes(payload.sceneDurationSec as number) ? (payload.sceneDurationSec as 4 | 6 | 8 | 10) : payload.sceneDurationSec === null ? null : undefined,
      sceneCount:
        typeof payload.sceneCount === "number" ? payload.sceneCount : undefined,
      sceneInputs: Array.isArray(payload.sceneInputs)
        ? payload.sceneInputs.filter((value): value is string => typeof value === "string")
        : undefined,
      dialogueLibraryVersion: payload.dialogueLibraryVersion === 1 ? 1 : undefined,
      cinematicMood: typeof payload.cinematicMood === "string" ? payload.cinematicMood : undefined,
      customMood: typeof payload.customMood === "string" ? payload.customMood : undefined,
      characterId: typeof payload.characterId === "string" ? payload.characterId : undefined,
    });

    return apiSuccess({ project }, 201);
  } catch (error) {
    return apiError(error);
  }
}
