import { spawn, spawnSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { createServer } from "node:net";

const cli = process.platform === "win32" ? "npx.cmd" : "npx";
process.env["SUPABASE_TELEMETRY_DISABLED"] = "1";
const status = spawnSync(cli, ["supabase", "status", "--output", "env"], {
  encoding: "utf8",
  shell: process.platform === "win32",
});
if (status.error) {
  throw new Error("Could not launch the Supabase CLI. Check that Node.js and npm are installed.", {
    cause: status.error,
  });
}
if (status.status !== 0) {
  const diagnostic = status.stderr ?? "";
  if (
    /permission denied while trying to connect to the docker API|docker.*access is denied/i.test(
      diagnostic,
    )
  ) {
    throw new Error(
      "Supabase CLI cannot access Docker. Run this command from a terminal with access to Docker Desktop.",
    );
  }
  if (/no such container|supabase is not running/i.test(diagnostic)) {
    throw new Error(
      "The local Supabase stack is stopped. Start it with npm exec -- supabase start, then retry.",
    );
  }
  if (
    /dockerDesktopLinuxEngine.*500|500 Internal Server Error.*dockerDesktopLinuxEngine/i.test(
      diagnostic,
    )
  ) {
    throw new Error(
      "Docker Desktop's Linux engine returned an error. Check Docker Desktop before starting local Supabase.",
    );
  }
  throw new Error(
    "Could not read local Supabase status. Run npm exec -- supabase status to see the CLI diagnostic.",
  );
}
const values = Object.fromEntries(
  status.stdout.split(/\r?\n/).flatMap((line) => {
    const match = /^([A-Z_]+)="(.*)"$/.exec(line.trim());
    return match ? [[match[1], match[2]]] : [];
  }),
);
const api = new URL(values.API_URL ?? "");
const db = new URL(values.DB_URL ?? "");
if (
  api.protocol !== "http:" ||
  !["127.0.0.1", "localhost"].includes(api.hostname) ||
  api.port !== "54321" ||
  api.username ||
  api.password ||
  api.pathname !== "/" ||
  api.search ||
  api.hash ||
  db.protocol !== "postgresql:" ||
  db.hostname !== "127.0.0.1" ||
  db.port !== "54322" ||
  db.username !== "postgres" ||
  db.pathname !== "/postgres" ||
  values.PUBLISHABLE_KEY === undefined ||
  values.SERVICE_ROLE_KEY === undefined
) {
  throw new Error(
    "Refusing to run: Supabase CLI did not report the exact approved local test endpoints.",
  );
}
const migration = spawnSync(cli, ["supabase", "migration", "up", "--local"], {
  encoding: "utf8",
  shell: process.platform === "win32",
});
if (migration.error || migration.status !== 0) {
  throw new Error(
    "Could not apply pending migrations to the local Supabase database. Run npm exec -- supabase migration up --local and resolve the reported migration error.",
    { cause: migration.error },
  );
}
if (migration.stdout?.trim()) console.info(migration.stdout.trim());
// OAuth providers can require localhost callbacks. Keep application and test traffic on the existing IPv4 loopback.
const appApi = "http://127.0.0.1:54321";
Object.assign(process.env, {
  SUPABASE_URL: appApi,
  VITE_SUPABASE_URL: appApi,
  SUPABASE_PUBLISHABLE_KEY: values.PUBLISHABLE_KEY,
  VITE_SUPABASE_PUBLISHABLE_KEY: values.PUBLISHABLE_KEY,
  SUPABASE_SERVICE_ROLE_KEY: values.SERVICE_ROLE_KEY,
  PHASE2_TEST_DB_URL: values.DB_URL,
  PHASE2_TEST_DATABASE_APPROVED: "isolated-local-supabase-only",
  SUPABASE_LOCAL_URL: appApi,
  SUPABASE_LOCAL_ANON_KEY: values.ANON_KEY,
  SUPABASE_LOCAL_SERVICE_ROLE_KEY: values.SERVICE_ROLE_KEY,
  AURALIGN_DEV_AUTH_TEST_ALLOWED: "local-only",
  NODE_ENV: "development",
  SUPABASE_TELEMETRY_DISABLED: "1",
});
const runServe = process.argv.includes("--serve");
const runApp = process.argv.includes("--app");
const requestedPort = runApp ? 3000 : 0;
const probe = createServer();
await new Promise((resolve, reject) => {
  probe.once("error", (error) => {
    reject(
      runApp && error.code === "EADDRINUSE"
        ? new Error(
            "Port 3000 is already in use. Stop the process holding it and rerun npm.cmd run dev:local.",
          )
        : error,
    );
  });
  probe.listen(requestedPort, "127.0.0.1", resolve);
});
const port = probe.address().port;
await new Promise((resolve) => probe.close(resolve));
const appUrl = `http://127.0.0.1:${port}/`;
const base = new URL("dev/auth-test", appUrl).href;
const server = spawn(
  process.execPath,
  [
    "node_modules/vite/bin/vite.js",
    "dev",
    "--host",
    "127.0.0.1",
    "--port",
    String(port),
    "--strictPort",
  ],
  { stdio: "inherit", env: process.env },
);
try {
  if (runApp) {
    console.log(`AurAlign local app URL: ${appUrl}`);
    process.exitCode =
      (await new Promise((resolve, reject) => {
        server.once("exit", resolve);
        server.once("error", reject);
      })) ?? 0;
  } else {
    let ready = false;
    for (let i = 0; i < 60; i++) {
      if (server.exitCode !== null)
        throw new Error("Vite dev server exited before becoming ready.");
      try {
        const response = await fetch(base);
        const body = await response.text();
        if (response.ok && body.includes("Authentication test harness")) {
          ready = true;
          break;
        }
      } catch {}
      await delay(1000);
    }
    if (!ready) throw new Error("Development-only auth route did not become available.");
    const test = spawnSync(
      process.execPath,
      ["node_modules/@playwright/test/cli.js", "test", "--config=playwright.auth.config.ts"],
      { stdio: "inherit", env: { ...process.env, PLAYWRIGHT_BASE_URL: base } },
    );
    if (test.status !== 0) process.exitCode = test.status ?? 1;
    if (runServe) await new Promise((resolve) => server.on("exit", resolve));
  }
} finally {
  if (!runServe) server.kill("SIGTERM");
}
