function createFlowAdapters(flows) {
  function safeCall(fn, name) {
    if (typeof fn !== "function") {
      throw new Error(`Flow function missing: ${name}`);
    }
    return fn;
  }

  return {
    openTikTok: async (cfg, d) => {
      return safeCall(flows.setup.openTikTok, "setup.openTikTok")(cfg, d);
    },

    warmupFeed: async (cfg, d) => {
      return safeCall(flows.warmup.warmupFeed, "warmup.warmupFeed")(cfg, d);
    },

    doSetup: async (cfg, d) => {
      return safeCall(flows.setup.doSetup, "setup.doSetup")(cfg, d);
    },

    doLoop: async (cfg, d) => {
      return safeCall(flows.loop.doLoop, "loop.doLoop")(cfg, d);
    },

    doFlow2: async (cfg, d) => {
      return safeCall(flows.flow2.doFlow2, "flow2.doFlow2")(cfg, d);
    },

    cleanup: async (cfg, d) => {
      return safeCall(flows.cleanup.cleanup, "cleanup.cleanup")(cfg, d);
    },

    openVpnSafe: async (cfg, d) => {
      if (typeof flows.vpn?.openVpnSafe === "function") {
        return flows.vpn.openVpnSafe(d, cfg);
      }

      if (typeof flows.vpn?.openVpn === "function") {
        return flows.vpn.openVpn(d, cfg);
      }

      return true;
    },

    post: async (cfg, d, scheduleInfo) => {
      return safeCall(flows.post.postFlow, "post.postFlow")(cfg, d, scheduleInfo);
    },
  };
}

module.exports = { createFlowAdapters };