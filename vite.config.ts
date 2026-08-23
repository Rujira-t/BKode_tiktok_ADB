import vinext from "vinext";
import { defineConfig } from "vite";
import { sites } from "./build/sites-vite-plugin";

// macOS Seatbelt blocks FSEvents, so Codex previews need polling for HMR.
const isCodexSeatbeltSandbox = process.env.CODEX_SANDBOX === "seatbelt";

// Single source of truth for the web app's port. vinext dev and bridge/server.mjs
// both already fall back to this same PORT env var, so setting it once here
// keeps `npm run dev`, `npm start`, and the Bridge's CORS allowlist in sync.
const appPort = Number(process.env.PORT) || 3000;

export default defineConfig(async () => {
  const persistedStatePath = process.env.BLUE_VIRAL_D1_STATE_DIR?.trim();

  // Keep Wrangler and Miniflare state project-local. These are non-secret tool
  // settings; application environment belongs in ignored `.env*` files.
  process.env.WRANGLER_WRITE_LOGS ??= "false";
  process.env.WRANGLER_LOG_PATH ??= ".wrangler/logs";
  process.env.MINIFLARE_REGISTRY_PATH ??= ".wrangler/registry";

  // Wrangler snapshots its log path while the Cloudflare plugin is imported.
  const { cloudflare } = await import("@cloudflare/vite-plugin");

  return {
    ssr: {
      noExternal: ["lucide-react"],
    },
    optimizeDeps: {
      include: ["lucide-react"],
    },
    server: {
      port: appPort,
      ...(isCodexSeatbeltSandbox ? { watch: { useFsEvents: false, usePolling: true } } : {}),
    },
    preview: {
      host: "127.0.0.1",
      port: appPort,
    },
    plugins: [
      vinext(),
      sites(),
      cloudflare({
        viteEnvironment: { name: "rsc", childEnvironments: ["ssr"] },
        persistState: persistedStatePath ? { path: persistedStatePath } : true,
      }),
    ],
  };
});
