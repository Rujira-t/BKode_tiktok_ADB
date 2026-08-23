import { apiError, apiSuccess, readJsonObject } from "@/app/api/_shared/http";
import { DataError } from "@/lib/data/errors";
import { createProject } from "@/lib/data/projects";
import { enqueueProject } from "@/lib/data/queue";

const careers = ["นักดับเพลิง", "พยาบาล", "ครู", "ตำรวจ", "เชฟ", "ช่างยนต์", "นักบิน", "สัตวแพทย์"];
const storyTypes = ["ภารกิจช่วยชีวิต", "หนึ่งวันในที่ทำงาน", "เหตุการณ์ไม่คาดฝัน", "ภารกิจสร้างแรงบันดาลใจ"];
const tones = ["สมจริง เข้มข้น และให้กำลังใจ", "อบอุ่น มีความหวัง และเป็นธรรมชาติ", "ตื่นเต้น กระชับ และเห็นการตัดสินใจชัดเจน"];

function sample<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)];
}

export async function POST(request: Request) {
  try {
    const payload = await readJsonObject(request);
    const provider = payload.provider === "grok" ? "grok" : payload.provider === "google-flow" ? "google-flow" : null;
    if (!provider) throw new DataError(400, "PROVIDER_OUT_OF_SCOPE", "Auto Play supports google-flow or grok");
    const requestedCareer = typeof payload.career === "string" ? payload.career.trim() : "";
    const requestedCount = Number(payload.count);
    const count = Number.isInteger(requestedCount) && requestedCount >= 1 && requestedCount <= 100 ? requestedCount : 1;
    const requestedSceneCount = Number(payload.sceneCount);
    const sceneCount = Number.isInteger(requestedSceneCount) && requestedSceneCount >= 1 && requestedSceneCount <= 10 ? requestedSceneCount : 1;
    const videoPromptMode = payload.videoPromptMode === "api-assisted" ? "api-assisted" : "local-template";
    const validVideoModels = ["abra_r2v_4s", "abra_r2v_6s", "abra_r2v_8s", "abra_r2v_10s", "veo_3_1_r2v_lite_low_priority", "veo_3_1_r2v_lite"];
    const requestedVideoModel = typeof payload.videoModel === "string" && validVideoModels.includes(payload.videoModel)
      ? payload.videoModel as "abra_r2v_4s" | "abra_r2v_6s" | "abra_r2v_8s" | "abra_r2v_10s" | "veo_3_1_r2v_lite_low_priority" | "veo_3_1_r2v_lite"
      : undefined;
    const created: Array<{ project: Awaited<ReturnType<typeof createProject>>; queueItem: Awaited<ReturnType<typeof enqueueProject>> }> = [];
    for (let index = 0; index < count; index += 1) {
      const career = requestedCareer || sample(careers);
      const storyType = sample(storyTypes);
      const gender = Math.random() > 0.5 ? "female" : "male";
      const project = await createProject({
        title: `${storyType}: ${career}`,
        career,
        gender,
        storyType,
        tone: sample(tones),
        provider,
        videoPromptMode,
        videoModel: provider === "google-flow" ? requestedVideoModel : undefined,
        sceneCount,
        sceneInputs: [],
        summary: `Auto Play สร้างเรื่องราวอาชีพ${career}แบบ ${sceneCount} ฉาก`,
      });
      const queueItem = await enqueueProject(project.id, provider);
      created.push({ project, queueItem });
    }
    return apiSuccess({ created }, 201);
  } catch (error) {
    return apiError(error);
  }
}
