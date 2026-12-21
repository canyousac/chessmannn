// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { loadEnv, type ConfigEnv } from "vite";
import "./scripts/generate-corner-art.mjs";

export default (env: ConfigEnv) => {
  // Local server actions need unprefixed values too. Never inline them into
  // browser defines; deployed environments supply private settings at runtime.
  if (env.command === "serve") {
    for (const [name, value] of Object.entries(loadEnv(env.mode, process.cwd(), ""))) {
      process.env[name] ??= value;
    }
  }
  return defineConfig({
    tanstackStart: {
      // Redirect TanStack Start's bundled server entry to our SSR error wrapper.
      server: { entry: "server" },
    },
    // The Lovable build pins its own target; external CI can select Vercel.
    ...(process.env.NITRO_PRESET ? { nitro: { preset: process.env.NITRO_PRESET } } : {}),
  })(env);
};
