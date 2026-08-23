// Generic declarative action dispatcher — port of BKode_tiktok_ADB's
// flows/flowRuntime.js's executeAction/runMappedAction concept. Every flow defines its taps
// as plain action objects (e.g. `{ type: "firstSuccess", actions: [...] }`) instead of
// hand-writing try/catch chains, matching the reference's style. Fallback order is Appium
// selector -> XML dump+coordinate -> ratio tap — no fixed-pixel tap step: Blue Viral runs
// across many devices/screen sizes (the reference assumes one dev screen), and the "tap"
// case below always reports success, so a fixed-pixel entry ahead of tapRatio in a
// firstSuccess chain would silently stop the fallback there and tapRatio would never run.

import { ui2Tap } from "./ui2.mjs";
import { xmlTap, xmlTapAny, xmlTapAncestorOfAny, xmlWaitAny } from "./ui-xml.mjs";
import { tap, tapRatio, back, swipeRatio } from "./device-gestures.mjs";
import { dismissTikTokPopupIfPresent } from "./tiktok-popup.mjs";

// action shapes:
//   { type: "ui2Tap", selector }
//   { type: "ui2TapAny", selectors: [selector, ...] }
//   { type: "xmlTap", selector }
//   { type: "xmlTapAny", selectors: [selector, ...] }
//   { type: "xmlTapAncestorOfAny", selectors: [selector, ...] }  // taps the nearest clickable
//     ancestor of the matched node when the node itself isn't clickable (e.g. a label inside
//     a clickable-but-text-less container)
//   { type: "xmlWaitAny", selectors: [selector, ...], timeoutMs }
//   { type: "tap", x, y }
//   { type: "tapRatio", x, y }
//   { type: "back" }
//   { type: "swipeRatio", x1, y1, x2, y2, ms }
//   { type: "firstSuccess", actions: [action, ...] }  // tries each until one returns true
export async function runAction(deviceId, action) {
  switch (action.type) {
    case "ui2Tap":
      return ui2Tap(deviceId, action.selector, action.options);
    case "ui2TapAny": {
      for (const selector of action.selectors) {
        if (await ui2Tap(deviceId, selector, action.options)) return true;
      }
      return false;
    }
    case "xmlTap":
      return xmlTap(deviceId, action.selector);
    case "xmlTapAny":
      return xmlTapAny(deviceId, action.selectors);
    case "xmlTapAncestorOfAny":
      return xmlTapAncestorOfAny(deviceId, action.selectors);
    case "xmlWaitAny":
      return xmlWaitAny(deviceId, action.selectors, { timeoutMs: action.timeoutMs });
    case "tap":
      await tap(deviceId, action.x, action.y);
      return true;
    case "tapRatio":
      await tapRatio(deviceId, action.x, action.y);
      return true;
    case "back":
      await back(deviceId);
      return true;
    case "swipeRatio":
      await swipeRatio(deviceId, action.x1, action.y1, action.x2, action.y2, action.ms);
      return true;
    case "firstSuccess": {
      for (const inner of action.actions) {
        try {
          if (await runAction(deviceId, inner)) return true;
        } catch { /* try the next fallback */ }
      }
      return false;
    }
    default:
      throw new Error(`Unknown action type: ${action.type}`);
  }
}

// Every mapped step in the reference auto-dismisses TikTok's single-button permission popup
// first (flowRuntime.js's shouldDismissTikTokPopup gate) — reproduced here as a thin wrapper
// so flow files call one function instead of remembering to do this every time.
export async function runMappedAction(deviceId, action, { autoDismissPopup = true } = {}) {
  if (autoDismissPopup) await dismissTikTokPopupIfPresent(deviceId).catch(() => {});
  return runAction(deviceId, action);
}
