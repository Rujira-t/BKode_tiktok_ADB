import {
  apiError,
  apiSuccess,
  readJsonObject,
} from "@/app/api/_shared/http";
import {
  deleteProject,
  getProject,
  updateProject,
  updateProjectSetup,
  type UpdateProjectInput,
} from "@/lib/data/projects";
import { DataError } from "@/lib/data/errors";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    return apiSuccess({ project: await getProject(id) });
  } catch (error) {
    return apiError(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const payload = await readJsonObject(request);
    const validVideoModels = ["abra_r2v_4s", "abra_r2v_6s", "abra_r2v_8s", "abra_r2v_10s", "abra_t2v_10s", "veo_3_1_r2v_lite_low_priority", "veo_3_1_r2v_lite"];
    if (payload.videoModel !== undefined && payload.videoModel !== null && !validVideoModels.includes(payload.videoModel as string)) {
      throw new DataError(400, "VIDEO_MODEL_INVALID", "videoModel must be one of abra_r2v_4s, abra_r2v_6s, abra_r2v_8s, abra_r2v_10s, veo_3_1_r2v_lite_low_priority, or veo_3_1_r2v_lite");
    }
    if (payload.sceneDurationSec !== undefined && payload.sceneDurationSec !== null && ![4, 6, 8, 10].includes(payload.sceneDurationSec as number)) {
      throw new DataError(400, "VIDEO_MODEL_DURATION_MISMATCH", "sceneDurationSec must match the selected video model");
    }
    const hasProjectFields = ["title", "career", "summary", "status"].some((key) => payload[key] !== undefined);
    const hasSetup = ["gender", "storyType", "tone", "provider", "grokImageProvider", "videoPromptMode", "videoModel", "sceneDurationSec", "sceneCount", "sceneInputs", "dialogueLibraryVersion", "cinematicMood", "customMood"].some((key) => payload[key] !== undefined);
    if (!hasProjectFields && !hasSetup) {
      throw new DataError(400, "VALIDATION_ERROR", "No supported fields supplied");
    }
    if (hasProjectFields) {
      await updateProject(id, {
        title: payload.title as string | undefined,
        career: payload.career as string | undefined,
        summary: payload.summary as string | undefined,
        status: payload.status as UpdateProjectInput["status"],
      });
    }
    if (hasSetup) {
      await updateProjectSetup(id, {
        gender: payload.gender === "female" ? "female" : payload.gender === "male" ? "male" : undefined,
        storyType: typeof payload.storyType === "string" ? payload.storyType : undefined,
        tone: typeof payload.tone === "string" ? payload.tone : undefined,
        provider: payload.provider === "grok" ? "grok" : payload.provider === "google-flow" ? "google-flow" : undefined,
        grokImageProvider: payload.grokImageProvider === "grok" ? "grok" : payload.grokImageProvider === "google-flow" ? "google-flow" : undefined,
        videoPromptMode: payload.videoPromptMode === "api-assisted" ? "api-assisted" : payload.videoPromptMode === "local-template" ? "local-template" : undefined,
        videoModel: payload.videoModel as "abra_r2v_4s" | "abra_r2v_6s" | "abra_r2v_8s" | "abra_r2v_10s" | "abra_t2v_10s" | "veo_3_1_r2v_lite_low_priority" | "veo_3_1_r2v_lite" | undefined,
        sceneDurationSec: [4, 6, 8, 10].includes(payload.sceneDurationSec as number) ? (payload.sceneDurationSec as 4 | 6 | 8 | 10) : payload.sceneDurationSec === null ? null : undefined,
        sceneCount: typeof payload.sceneCount === "number" ? payload.sceneCount : undefined,
        sceneInputs: Array.isArray(payload.sceneInputs)
          ? payload.sceneInputs.filter((value): value is string => typeof value === "string")
          : undefined,
        dialogueLibraryVersion: payload.dialogueLibraryVersion === 1 ? 1 : undefined,
        cinematicMood: typeof payload.cinematicMood === "string" ? payload.cinematicMood : undefined,
        customMood: typeof payload.customMood === "string" ? payload.customMood : undefined,
      });
    }

    return apiSuccess({ project: await getProject(id) });
  } catch (error) {
    return apiError(error);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const { id } = await context.params;
    const project = await deleteProject(id);
    return apiSuccess({ deleted: true, project });
  } catch (error) {
    return apiError(error);
  }
}
