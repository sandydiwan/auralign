import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import postgres from "postgres";

const project = "auralign_phase17j_disposable";
const validated = "bkgqzeyqlobiopysfmgr";
const directory = join(tmpdir(), "auralign-phase17j-disposable");
const browserOrigin = "http://127.0.0.1:55429";
const restOrigin = "http://127.0.0.1:55421";
const catalogueTables = [
  "palm_rule_sets",
  "palm_rule_sources",
  "palm_features",
  "palm_rules",
  "palm_compound_rules",
  "palm_compound_conditions",
  "palm_timing_scales",
  "palm_timing_rules",
];
const config = readFileSync(join(directory, "supabase", "config.toml"), "utf8");
assert.match(config, /^project_id = "auralign_phase17j_disposable"$/m);
assert.match(config, /^port = 55421$/m);
assert.match(config, /^port = 55422$/m);
assert.match(config, /^site_url = "http:\/\/127\.0\.0\.1:55429"$/m);
assert.equal(
  existsSync(join(directory, "supabase", ".temp", "project-ref")),
  false,
  "Linked stack is forbidden",
);
const migration = "20261207154529_phase17i_palm_v5_persistence.sql";
const hash = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");
const expectedHash = "937bcf9266c9a3cac0d90dc36856a9d5ed827c95ce80706f43315bba4b42df09";
assert.equal(hash(join(directory, "supabase", "migrations", migration)), expectedHash);
assert.equal(hash(join("supabase", "migrations", migration)), expectedHash);

function command(executable, args, options = {}) {
  const result = spawnSync(executable, args, {
    encoding: "utf8",
    maxBuffer: 16_000_000,
    windowsHide: true,
    ...options,
  });
  if (result.status !== 0)
    throw Error(`Isolated ${args[0]} failed (${result.status ?? "unavailable"})`);
  return result.stdout;
}
const docker = (args, options) => command("docker.exe", args, options);
const cliEnv = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !/^(SUPABASE_|PG|VITE_SUPABASE_)/i.test(key)),
);
const status = command(
  process.execPath,
  ["node_modules/supabase/dist/supabase.js", "status", "--workdir", directory, "-o", "env"],
  {
    env: { ...cliEnv, SUPABASE_TELEMETRY_DISABLED: "1" },
  },
);
const values = Object.fromEntries(
  status.split(/\r?\n/).flatMap((line) => {
    const pair = /^([A-Z_]+)="(.*)"$/.exec(line);
    return pair ? [[pair[1], pair[2]]] : [];
  }),
);
const dbUrl = new URL(values.DB_URL);
assert.equal(values.API_URL, restOrigin);
assert.equal(dbUrl.hostname, "127.0.0.1");
assert.equal(dbUrl.port, "55422");
assert.equal(dbUrl.pathname, "/postgres");
assert.equal(dbUrl.protocol, "postgresql:");
assert.equal(dbUrl.search, "");
assert.ok(values.PUBLISHABLE_KEY?.startsWith("sb_publishable_"));
assert.ok(values.SECRET_KEY?.startsWith("sb_secret_"));

function inspect(name) {
  const [entry] = JSON.parse(docker(["inspect", name]));
  assert.equal(entry.Name, "/" + name);
  return entry;
}
const database = inspect("supabase_db_" + project);
const gateway = inspect("supabase_kong_" + project);
const auth = inspect("supabase_auth_" + project);
const rest = inspect("supabase_rest_" + project);
for (const container of [database, gateway, auth, rest]) {
  assert.equal(container.Config.Labels["com.supabase.cli.project"], project);
  assert.equal(container.State.Running, true);
}
assert.equal(database.HostConfig.PortBindings["5432/tcp"][0].HostPort, "55422");
assert.equal(gateway.HostConfig.PortBindings["8000/tcp"][0].HostPort, "55421");
const originalDb = inspect("supabase_db_" + validated);
assert.equal(originalDb.HostConfig.PortBindings["5432/tcp"][0].HostPort, "54322");
const validatedVolume = new Set(originalDb.Mounts.map(({ Source }) => Source));
assert.ok(database.Mounts.every(({ Source }) => !validatedVolume.has(Source)));
const network = Object.keys(database.NetworkSettings.Networks);
assert.ok(
  network.length &&
    network.every((name) => !Object.hasOwn(originalDb.NetworkSettings.Networks, name)),
);

const headers = { apikey: values.SECRET_KEY, "Content-Type": "application/json" };
const authHealth = await fetch(restOrigin + "/auth/v1/health", { headers, redirect: "error" });
assert.equal(authHealth.status, 200, "Verified disposable Auth through Kong");
const sql = postgres(values.DB_URL, { connect_timeout: 4, max: 5 });
const marker = "auralign_phase17j_disposable";
let server;
try {
  const [identity] = await sql`select current_database() database,inet_server_port() port,
    (select shobj_description(oid,'pg_database') from pg_database where datname=current_database()) as marker`;
  assert.equal(identity.database, "postgres");
  assert.equal(identity.port, 5432);
  const ledger =
    await sql`select version from supabase_migrations.schema_migrations order by version`;
  assert.equal(ledger.length, 14);
  assert.equal(ledger.at(-1).version, "20261207154529");
  const target = "supabase_db_" + project;
  if (identity.marker === null) {
    const [before] = await sql`select (select count(*)::int from public.palm_rule_sets) rules,
      (select count(*)::int from auth.users) users`;
    assert.deepEqual(
      { ...before },
      { rules: 0, users: 0 },
      "Refusing to seed nonempty disposable project",
    );
    const fixture = docker([
      "exec",
      "supabase_db_" + validated,
      "pg_dump",
      "--data-only",
      "--no-owner",
      "--no-privileges",
      "-U",
      "postgres",
      "-d",
      "postgres",
      ...catalogueTables.flatMap((name) => ["-t", "public." + name]),
    ]);
    docker(
      [
        "exec",
        "-i",
        target,
        "psql",
        "-X",
        "-q",
        "-1",
        "-v",
        "ON_ERROR_STOP=1",
        "-U",
        "postgres",
        "-d",
        "postgres",
      ],
      {
        input: fixture + "\nCOMMENT ON DATABASE postgres IS 'auralign_phase17j_disposable';\n",
      },
    );
  } else assert.equal(identity.marker, marker);

  const [verified] =
    await sql`select shobj_description(oid,'pg_database') marker from pg_database where datname=current_database()`;
  assert.equal(verified.marker, marker);
  const sizes = await sql.unsafe(
    catalogueTables.map((name) => `select count(*)::int n from public.${name}`).join(" union all "),
  );
  assert.equal(
    sizes.reduce((total, { n }) => total + n, 0),
    550,
  );
  const canon = await fetch(restOrigin + "/rest/v1/palm_rule_sets?select=id,status,version", {
    headers,
  });
  assert.ok(canon.ok);
  assert.deepEqual(await canon.json(), [
    { id: "5913ebb7-edf2-4ceb-bd44-7c933528c369", status: "draft", version: 5 },
  ]);
  const denied = await fetch(restOrigin + "/rest/v1/palm_readings?select=full_reading", {
    headers: { apikey: values.PUBLISHABLE_KEY },
  });
  assert.ok([401, 403].includes(denied.status));
  const control = join(directory, "browser-fixture-mode.txt");
  const journal = join(directory, "mock-vision-requests.txt");
  writeFileSync(control, "eligible");
  writeFileSync(journal, "");
  const { pathToFileURL } = await import("node:url");
  const preload = pathToFileURL(join(process.cwd(), "scripts", "phase17j-provider-mock.mjs")).href;
  server = spawn(
    process.execPath,
    [
      "--import",
      preload,
      "node_modules/vite/bin/vite.js",
      "dev",
      "--host",
      "127.0.0.1",
      "--port",
      "55429",
      "--strictPort",
    ],
    {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...cliEnv,
        NODE_ENV: "development",
        SUPABASE_URL: restOrigin,
        VITE_SUPABASE_URL: restOrigin,
        SUPABASE_PUBLISHABLE_KEY: values.PUBLISHABLE_KEY,
        VITE_SUPABASE_PUBLISHABLE_KEY: values.PUBLISHABLE_KEY,
        SUPABASE_SERVICE_ROLE_KEY: values.SECRET_KEY,
        AURALIGN_DEV_AUTH_TEST_ALLOWED: "disabled",
        AURALIGN_PHASE17J_DISPOSABLE: marker,
        PALM_RULE_SET_VERSION: "5",
        PALM_ALLOW_DRAFT: "true",
        PALM_V5_PERSISTENCE: "true",
        PALM_VISION_MODEL: "gpt-6-luna",
        PALM_VISION_API_KEY: "synthetic-phase17j-provider",
        AURALIGN_PHASE17J_MODE_FILE: control,
        AURALIGN_PHASE17J_JOURNAL_FILE: journal,
        TODAY_LIVE_PROVIDERS: "false",
      },
    },
  );
  // Consume Vite output without capturing request bodies or credentials in the test report.
  server.stdout.resume();
  server.stderr.resume();
  let ready = false;
  for (let attempt = 0; attempt < 60; attempt++) {
    if (server.exitCode !== null) throw Error("Disposable application server exited");
    try {
      const response = await fetch(browserOrigin, { signal: AbortSignal.timeout(3000) });
      if (response.ok && (await response.text()).includes("AURALIGN")) {
        ready = true;
        break;
      }
    } catch {}
    await delay(650);
  }
  assert.ok(ready, "Disposable application server did not become ready");
  const accounts = {};
  for (const name of [
    "signed",
    "guest",
    "failure",
    "racer",
    "legacy",
    "concurrent",
    "unknown",
    "moderate",
    "nullable",
    "timeout",
  ]) {
    const email = `phase17j-${randomUUID()}@example.test`;
    const password = randomUUID() + "A7!";
    const response = await fetch(restOrigin + "/auth/v1/admin/users", {
      method: "POST",
      headers,
      body: JSON.stringify({ email, password, email_confirm: true }),
    });
    assert.ok(response.ok, "Synthetic Auth user could not be created");
    accounts[name] = { email, password, id: (await response.json()).id };
  }
  const { runPhase17jBrowser } = await import("../tests/browser/phase17j.browser.mjs");
  const output = join(directory, "evidence");
  mkdirSync(output, { recursive: true });
  await runPhase17jBrowser({
    accounts,
    browserOrigin,
    restOrigin,
    output,
    sql,
    publishableKey: values.PUBLISHABLE_KEY,
    mockCount: () => readFileSync(journal, "utf8").split(/\r?\n/).filter(Boolean).length,
    mockMode: (mode) => writeFileSync(control, mode),
  });
} finally {
  server?.kill("SIGTERM");
  await sql.end();
}
