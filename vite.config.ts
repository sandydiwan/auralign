// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - TanStack devtools (dev-only, first), tanstackStart, viteReact, tailwindcss, tsConfigPaths,
//     nitro (build-only using cloudflare as a default target), VITE_* env injection, @ path alias,
//     React/TanStack dedupe, error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";
import { loadEnv, type ConfigEnv } from "vite";

export default async (env: ConfigEnv) => {
  if (env.command === "serve" && env.mode === "development") {
    const airwallexEnv = loadEnv(env.mode, process.cwd(), "AIRWALLEX_");
    for (const [name, value] of Object.entries(airwallexEnv)) process.env[name] ??= value;
    const todayEnv = loadEnv(env.mode, process.cwd(), "TODAY_");
    const { GEMINI_API_KEY } = loadEnv(env.mode, process.cwd(), "GEMINI_");
    if (GEMINI_API_KEY !== undefined) process.env["GEMINI_API_KEY"] ??= GEMINI_API_KEY;
    const { FREEASTRO_API_KEY } = loadEnv(env.mode, process.cwd(), "FREEASTRO_");
    if (FREEASTRO_API_KEY !== undefined) process.env["FREEASTRO_API_KEY"] ??= FREEASTRO_API_KEY;
    for (const name of ["TODAY_LIVE_PROVIDERS", "TODAY_LOG_DASHA_REQUEST"]) {
      if (todayEnv[name] !== undefined) process.env[name] ??= todayEnv[name];
    }
    const astrologyEnv = loadEnv(env.mode, process.cwd(), "ASTROLOGY_API_");
    const { ACCESS_TOKEN } = loadEnv(env.mode, process.cwd(), "ACCESS_TOKEN");
    if (ACCESS_TOKEN !== undefined) process.env["ACCESS_TOKEN"] ??= ACCESS_TOKEN;
    for (const name of [
      "ASTROLOGY_API_KEY",
      "ASTROLOGY_API_BASE_URL",
      "ASTROLOGY_API_DAILY_LIMIT",
    ]) {
      const value = astrologyEnv[name];
      if (value !== undefined) process.env[name] ??= value;
    }
  }
  const config = defineConfig({
    tanstackStart: {
      // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
      server: { entry: "server" },
      router: {
        // The dev-only harness and all of its server functions are absent from production routing.
        routeFileIgnorePattern: env.mode === "production" ? "dev\\.auth-test\\.tsx" : "a^",
      },
    },
  });
  return config(env);
};
