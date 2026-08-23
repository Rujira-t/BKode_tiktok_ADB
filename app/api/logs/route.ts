import { apiError, apiSuccess } from "@/app/api/_shared/http";
import { clearGenerationLogs, listGenerationLogs } from "@/lib/data/generation-logs";

export async function GET() {
  try { return apiSuccess({ logs: await listGenerationLogs({ limit: 200 }) }); }
  catch (error) { return apiError(error); }
}

export async function DELETE() {
  try { await clearGenerationLogs(); return apiSuccess({ cleared: true }); }
  catch (error) { return apiError(error); }
}
