// Translates Blue Viral's per-device settings (app/tiktok-adb/device-settings-store.ts's
// DeviceSettings shape) + saved caption/search/comment text pools + the saved post schedule
// into the flat `cfg` object the ported run-service/flows expect. Field renames only — no
// behavior change.
//
// Text-pool mapping (corrected per explicit user feedback, three times: F1's keyword must
// come from the "คำค้นหา" box, not "แฮชแท็ก"; the Post caption must come from the "แฮชแท็ก" box
// (kind "caption"), not "คอมเมนต์"; and the Post caption is a rotation POOL, not one fixed
// value — post-flow.mjs picks one random line per post): "คำค้นหา" (kind "search") feeds F1's
// search keyword; "คอมเมนต์" (kind "comment") feeds only F1's loop-comment pool; "แฮชแท็ก"
// (kind "caption") feeds the Post caption pool.
export function buildAutomationConfig({ settings, captionPoolText, searchPoolText, commentPoolText, schedule }) {
  return {
    runF1: Boolean(settings?.f1Enabled),
    runF2: Boolean(settings?.f2Enabled),
    postEnabled: Boolean(settings?.postEnabled),
    flowOrderMode: settings?.randomOn ? "random" : "sequence",

    // F1
    f1SearchKeywords: searchPoolText || "",
    f1CommentPool: commentPoolText || "",
    loops: Math.max(0, Number(settings?.f1AddCount) || 0),
    rounds: Math.max(0, Number(settings?.f1Repeat) || 1),
    waitAfterLoopMs: Math.max(0, Number(settings?.f1Cooldown) || 0) * 60_000,
    f1WarmupMinutes: Math.max(0, Number(settings?.f1WarmupFeed) || 0),
    f1MinWatchSeconds: Math.max(1, Number(settings?.f1MinWatch) || 3),
    f1MaxWatchSeconds: Math.max(1, Number(settings?.f1MaxWatch) || 7),
    followAfterTapDelayMs: 500,

    // F2
    flow2AddCount: Math.max(0, Number(settings?.f2AddCount) || 0),
    flow2Rounds: Math.max(0, Number(settings?.f2Repeat) || 1),
    flow2WaitNextRoundMs: Math.max(0, Number(settings?.f2Cooldown) || 0) * 60_000,
    flow2WarmupMinutes: Math.max(0, Number(settings?.f2WarmupFeed) || 0),
    flow2MinWatchSeconds: Math.max(1, Number(settings?.f2MinWatch) || 3),
    flow2MaxWatchSeconds: Math.max(1, Number(settings?.f2MaxWatch) || 7),
    flow2PickVisibleRows: 5,
    flow2ScrollEvery: 5,
    flow2FollowDelayMs: Number(settings?.delayMed) || 800,

    // Was hardcoded to a fixed 3 minutes regardless of what the user set in the "รอหลัง F1 →
    // F2 (นาที)" field (settings.f2WaitAfterF1) — that UI value was silently never read.
    waitAfterF1ToF2Ms: Math.max(0, Number(settings?.f2WaitAfterF1) || 0) * 60_000,

    // shared delay tiers
    delayShort: Number(settings?.delayShort) || 800,
    delayMed: Number(settings?.delayMed) || 1200,
    delayLong: Number(settings?.delayLong) || 1500,

    // Post — a real pool (not pre-picked here): post-flow.mjs picks one random LINE per post,
    // the same way doLoop picks one random comment line per round.
    captionPool: captionPoolText || "",
    postRemoteDir: schedule?.postRemoteDir,
    postPublishWaitAfterTapMs: Math.max(1_000, Number(schedule?.postReturnWaitMs) || 10_000),
    postReturnWaitMs: Math.max(0, Number(schedule?.postReturnWaitMs) || 0),
  };
}
