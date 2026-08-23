import { apiError, apiSuccess } from "@/app/api/_shared/http";
import { claimQueueItemsForRun } from "@/lib/data/queue";

export async function POST() {
  try {
    const queueItems = await claimQueueItemsForRun();
    return apiSuccess({ queueItems, queueItem: queueItems[0] });
  }
  catch (error) { return apiError(error); }
}
