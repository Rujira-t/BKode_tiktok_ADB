const DEFAULT_SERIAL_ACTIONS = new Set(["ensureFlowTab", "mintCaptcha", "refreshCaptcha"]);

export function createSerializedFlowExtensionCommand(dispatch, { serialActions = DEFAULT_SERIAL_ACTIONS } = {}) {
  if (typeof dispatch !== "function") throw new Error("Extension command dispatch is required");
  const tails = new Map();
  return async function serializedFlowExtensionCommand(action, data = {}, timeoutMs = 10_000, installId = "", options = {}) {
    if (!serialActions.has(action)) return dispatch(action, data, timeoutMs, installId, options);
    const key = installId || "active-flow-profile";
    const prior = tails.get(key) || Promise.resolve();
    let release;
    const done = new Promise((resolve) => { release = resolve; });
    const tail = prior.catch(() => undefined).then(() => done);
    tails.set(key, tail);
    let abort;
    try {
      if (options.signal?.aborted) throw new Error("Queue runner stopped");
      await Promise.race([
        prior.catch(() => undefined),
        options.signal ? new Promise((_, reject) => {
          abort = () => reject(new Error("Queue runner stopped"));
          options.signal.addEventListener("abort", abort, { once: true });
        }) : new Promise(() => {}),
      ]);
      if (options.signal?.aborted) throw new Error("Queue runner stopped");
      return await dispatch(action, data, timeoutMs, installId, options);
    } finally {
      if (abort) options.signal?.removeEventListener("abort", abort);
      release();
      if (tails.get(key) === tail) tails.delete(key);
    }
  };
}

export const SERIAL_FLOW_EXTENSION_ACTIONS = Object.freeze([...DEFAULT_SERIAL_ACTIONS]);
