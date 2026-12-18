import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, mkdtemp, readFile, readdir, realpath, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const root = fileURLToPath(new URL("../", import.meta.url));
const sql = await readFile(new URL("./phase2f-verify.sql", import.meta.url), "utf8");
const project = "bkgqzeyqlobiopysfmgr";
const image = "public.ecr.aws/supabase/postgres:17.12.0.000";
const baseline = ["20261121090022", "20261121140610", "20261122094635", "20261122100157"];
const knowledge = [
  "palm_rule_sets",
  "palm_rule_sources",
  "palm_features",
  "palm_rules",
  "palm_timing_scales",
  "palm_timing_rules",
  "palm_compound_rules",
  "palm_compound_conditions",
];
const appDump = ["--format=custom", "--schema=public", "--schema=supabase_migrations"];
const snapshot = "auralign-snapshot.dump";
const portable = "auralign-palmistry-data.sql";
const metadataFile = "snapshot-verification.json";

function run(step, command, args, options = {}) {
  const { syntheticDiagnostics, ...spawnOptions } = options;
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 8 * 1024 * 1024,
    windowsHide: true,
    ...spawnOptions,
  });
  // SQL diagnostics can include row values or connection details. Log only the status.
  if (result.status !== 0) {
    if (syntheticDiagnostics) console.error(result.stderr.trim());
    throw new Error(`${step} failed (exit ${result.status ?? "unavailable"}).`);
  }
  console.log(`PASS ${step} (exit 0)`);
  return result.stdout.trim();
}

function docker(step, args, options) {
  return run(step, "docker.exe", ["--context", "desktop-linux", ...args], options);
}

function localEnvironment() {
  const env = { ...process.env, SUPABASE_TELEMETRY_DISABLED: "1" };
  for (const key of Object.keys(env)) {
    if (/^PG/i.test(key) || /^SUPABASE_DB_/i.test(key)) delete env[key];
  }
  return env;
}

function cli(step, args, workdir) {
  const entry = path.join(root, "node_modules", "supabase", "dist", "supabase.js");
  return run(step, process.execPath, [entry, ...args, "--workdir", workdir], {
    env: localEnvironment(),
  });
}

function mount(source, dest, readOnly = false) {
  if (/[,\r\n]/.test(source))
    throw new Error("A Docker mount path contains an unsupported character.");
  return ["--mount", `type=bind,source=${source},target=${dest}${readOnly ? ",readonly" : ""}`];
}

function productionConnection() {
  const { PGHOST, PGPORT, PGDATABASE, PGUSER, PGPASSWORD, PGPASSFILE, PGSSLROOTCERT } = process.env;
  const direct = PGHOST === `db.${project}.supabase.co`;
  const pooler = /^aws-\d+-[a-z0-9-]+\.pooler\.supabase\.com$/.test(PGHOST ?? "");
  if (
    (!direct && !pooler) ||
    (direct && PGUSER !== "postgres") ||
    (pooler && PGUSER !== `postgres.${project}`) ||
    PGPORT !== "5432" ||
    PGDATABASE !== "postgres"
  ) {
    throw new Error(
      "Configure the exact AurAlign production direct or Session pooler PG variables.",
    );
  }
  if (!PGPASSWORD && !PGPASSFILE) throw new Error("Configure PGPASSWORD or a private PGPASSFILE.");
  if (PGPASSWORD && /[\r\n]/.test(PGPASSWORD))
    throw new Error("Use a password file for a password containing a line break.");

  const dockerEnv = {
    PGHOST,
    PGPORT,
    PGDATABASE,
    PGUSER,
    PGSSLMODE: "verify-full",
    PGSSLROOTCERT: PGSSLROOTCERT && PGSSLROOTCERT !== "system" ? "/run/server-ca.pem" : "system",
    PGCONNECT_TIMEOUT: "10",
    PGOPTIONS: "-c default_transaction_read_only=on -c timezone=UTC -c search_path=",
  };
  const mounts = [];
  if (dockerEnv.PGSSLROOTCERT === "/run/server-ca.pem")
    mounts.push(...mount(path.resolve(PGSSLROOTCERT), "/run/server-ca.pem", true));
  if (!PGPASSWORD) mounts.push(...mount(path.resolve(PGPASSFILE), "/run/source.pgpass", true));

  return { dockerEnv, mounts, password: PGPASSWORD };
}

function production(step, connection, directory, command, args, input = "") {
  const { dockerEnv, mounts, password } = connection;
  const entry = password
    ? 'IFS= read -r PGPASSWORD && export PGPASSWORD && exec "$@"'
    : 'umask 077; cp /run/source.pgpass /tmp/auralign.pgpass && export PGPASSFILE=/tmp/auralign.pgpass && exec "$@"';
  return docker(
    step,
    [
      "run",
      "--rm",
      "--pull",
      "never",
      "-i",
      "--user",
      "0",
      "--entrypoint",
      "sh",
      ...Object.entries(dockerEnv).flatMap(([key, value]) => ["--env", `${key}=${value}`]),
      ...mounts,
      ...mount(directory, "/backup"),
      image,
      "-c",
      entry,
      "auralign",
      command,
      ...args,
    ],
    { input: password ? `${password}\n${input}` : input, env: localEnvironment() },
  );
}

async function artifactDirectory(parent) {
  const candidate = path.resolve(parent);
  const activeRoot = await realpath(root);
  const isInside = (absolute) => {
    const relative = path.relative(activeRoot, absolute);
    return (
      relative === "" ||
      (!path.isAbsolute(relative) && relative !== ".." && !relative.startsWith(`..${path.sep}`))
    );
  };
  if (isInside(candidate)) throw new Error("Backup storage must be outside the project.");
  await mkdir(candidate, { recursive: true });
  const resolved = await realpath(candidate);
  if (isInside(resolved)) throw new Error("Backup storage resolves inside the project.");
  for (let ancestor = resolved; ; ancestor = path.dirname(ancestor)) {
    try {
      await stat(path.join(ancestor, ".git"));
      throw new Error("Backup storage resolves inside a Git working tree.");
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
    if (path.dirname(ancestor) === ancestor) break;
  }
  return resolved;
}

async function fileEvidence(directory, name) {
  const file = path.join(directory, name);
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return { file: name, bytes: (await stat(file)).size, sha256: hash.digest("hex") };
}

function verifyScope(info) {
  assert.deepEqual(info.migrations, baseline, "Unexpected migration history.");
  assert.equal(Object.keys(info.row_counts).length, 32, "Unexpected public catalog.");
  assert.equal(Object.keys(info.rls).length, 32, "Unexpected RLS catalog.");
  assert.ok(Object.values(info.rls).every(Boolean), "A public table is missing RLS.");
  assert.deepEqual(
    Object.keys(info.palm_fingerprints).sort(),
    [...knowledge].sort(),
    "Knowledge table missing.",
  );
  assert.ok(
    Object.values(info.palm_fingerprints).every((value) => /^[a-f0-9]{32}$/.test(value)),
    "Knowledge fingerprint missing.",
  );
  assert.ok(
    info.constraints.every((constraint) => constraint.validated),
    "Unvalidated constraint.",
  );
  // Managed schemas are rebuilt by Supabase. Stop if application data in those schemas needs recovery.
  for (const scope of [
    "auth_users",
    "storage_buckets",
    "storage_objects",
    "managed_schema_policies",
    "managed_app_triggers",
    "large_objects",
  ])
    assert.equal(info[scope], 0, `Additional backup scope required for ${scope}.`);
}

function compare(expected, actual) {
  const { server_version: _source, ...source } = expected;
  const { server_version: _target, ...target } = actual;
  assert.deepEqual(target, source, "Catalog, row counts or knowledge fingerprints differ.");
}

function localSql(container, step, query) {
  return docker(
    step,
    [
      "exec",
      "-i",
      "--env",
      "PGOPTIONS=-c timezone=UTC -c search_path=",
      container,
      "psql",
      "-X",
      "-qAt",
      "--no-password",
      "-v",
      "ON_ERROR_STOP=1",
      "-U",
      "postgres",
      "-d",
      "postgres",
    ],
    { input: query, env: localEnvironment() },
  );
}

async function disposable(label, work) {
  const id = `auralign-2f-${randomUUID().slice(0, 12)}`;
  const directory = await mkdtemp(path.join(os.tmpdir(), `${id}-`));
  const configDir = path.join(directory, "supabase");
  await mkdir(configDir);
  const port = label === "fixture" ? 55436 : 55432;
  await writeFile(
    path.join(configDir, "config.toml"),
    [
      `project_id = "${id}"`,
      "[db]",
      `port = ${port}`,
      `shadow_port = ${port + 1}`,
      "major_version = 17",
      "[db.seed]",
      "enabled = false",
      "",
    ].join("\n"),
  );
  try {
    cli(`start disposable ${label} database`, ["db", "start"], directory);
    return await work(`supabase_db_${id}`, configDir);
  } finally {
    cli(`remove disposable ${label} stack`, ["stop", "--project-id", id, "--no-backup"], directory);
  }
}

async function restore(directory, expected) {
  const artifact = await fileEvidence(directory, snapshot);
  assert.deepEqual(artifact, expected.archive, "Archive hash or size changed.");
  return disposable("restore", async (container) => {
    localSql(
      container,
      "confirm empty disposable restore schemas",
      `
      do $$
      begin
        if exists (select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
                   where n.nspname='public' and c.relkind in ('r','p')) then
          raise exception 'public is not empty';
        end if;
        if to_regclass('supabase_migrations.schema_migrations') is not null then
          if exists (select 1 from supabase_migrations.schema_migrations) then
            raise exception 'ledger is not empty';
          end if;
          drop table supabase_migrations.schema_migrations;
        end if;
        drop schema if exists supabase_migrations;
        -- pg_dump recreates the public schema when explicitly selected.
        drop schema public;
      end $$;
    `,
    );
    docker("copy backup into disposable container", [
      "cp",
      path.join(directory, snapshot),
      `${container}:/tmp/auralign.dump`,
    ]);
    docker(
      "pg_restore --single-transaction --exit-on-error as local supabase_admin",
      [
        "exec",
        container,
        "pg_restore",
        "--single-transaction",
        "--exit-on-error",
        "--no-password",
        "-U",
        "supabase_admin",
        "-d",
        "postgres",
        "/tmp/auralign.dump",
      ],
      {
        syntheticDiagnostics: expected.scope === "synthetic-only" && process.argv[2] === "rehearse",
      },
    );
    const restored = JSON.parse(localSql(container, "compare restored catalog and counts", sql));
    verifyScope(restored);
    compare(expected.source, restored);
    docker("pg_dump portable palm data from the restored snapshot", [
      "exec",
      container,
      "pg_dump",
      "--data-only",
      "--column-inserts",
      "--no-owner",
      "--no-privileges",
      "--no-password",
      "-U",
      "postgres",
      "-d",
      "postgres",
      ...knowledge.flatMap((table) => ["--table", `public.${table}`]),
      "--file=/tmp/auralign-palm.sql",
    ]);
    docker("copy portable export to private output directory", [
      "cp",
      `${container}:/tmp/auralign-palm.sql`,
      path.join(directory, portable),
    ]);
    return { restored, portable: await fileEvidence(directory, portable) };
  });
}

async function create(directory, mode) {
  const backupStartedAt = new Date().toISOString();
  let source;
  if (mode === "backup") {
    const connection = productionConnection();
    const psql = ["-X", "-qAt", "--no-password", "-v", "ON_ERROR_STOP=1"];
    source = JSON.parse(
      production(
        "production read-only inventory before dump",
        connection,
        directory,
        "psql",
        psql,
        sql,
      ),
    );
    verifyScope(source);
    production(
      "production pg_dump: public and migration ledger",
      connection,
      directory,
      "pg_dump",
      [...appDump, "--no-password", "--lock-wait-timeout=5s", `--file=/backup/${snapshot}`],
    );
    const after = JSON.parse(
      production(
        "production read-only inventory after dump",
        connection,
        directory,
        "psql",
        psql,
        sql,
      ),
    );
    compare(source, after);
  } else {
    source = await disposable("fixture", async (container) => {
      for (const version of baseline) {
        const file = (await readdir(path.join(root, "supabase", "migrations"))).find((entry) =>
          entry.startsWith(version),
        );
        const migration = await readFile(path.join(root, "supabase", "migrations", file), "utf8");
        localSql(container, `apply synthetic baseline ${version}`, migration);
      }
      localSql(
        container,
        "seed synthetic knowledge and migration ledger",
        `
        create schema if not exists supabase_migrations;
        create table if not exists supabase_migrations.schema_migrations(version text primary key);
        insert into supabase_migrations.schema_migrations(version)
          values ${baseline.map((version) => `('${version}')`).join(",")};
        insert into public.palm_rule_sets(name,version,status) values ('Synthetic restore fixture',1,'draft');
        insert into public.palm_features(feature_code,category,palm_region,feature_name)
          values ('synthetic','line','palm','Synthetic feature');
        insert into public.palm_rules(rule_code,rule_set_id,feature_id,category,title,interpretation)
          select 'synthetic',r.id,f.id,'line','Synthetic rule','Test only'
          from public.palm_rule_sets r cross join public.palm_features f;
      `,
      );
      const info = JSON.parse(localSql(container, "record synthetic source catalog", sql));
      docker("pg_dump synthetic fixture", [
        "exec",
        container,
        "pg_dump",
        ...appDump,
        "-U",
        "postgres",
        "-d",
        "postgres",
        "--file=/tmp/auralign-fixture.dump",
      ]);
      docker("copy synthetic backup", [
        "cp",
        `${container}:/tmp/auralign-fixture.dump`,
        path.join(directory, snapshot),
      ]);
      return info;
    });
  }
  verifyScope(source);
  const expected = {
    scope: mode === "backup" ? "production-app" : "synthetic-only",
    backupStartedAt,
    source,
    archive: await fileEvidence(directory, snapshot),
  };
  await writeFile(path.join(directory, metadataFile), JSON.stringify(expected, null, 2));
  return expected;
}

try {
  const [mode, configuredPath] = process.argv.slice(2);
  if (!["backup", "rehearse", "restore"].includes(mode) || (mode === "restore" && !configuredPath))
    throw new Error(
      "Usage: node scripts/phase2f-backup.mjs backup|rehearse|restore [outside-project directory]",
    );
  if (mode === "backup") productionConnection();
  const parent = await artifactDirectory(
    configuredPath ?? path.join(process.env.LOCALAPPDATA ?? os.tmpdir(), "AurAlign", "Backups"),
  );
  const directory =
    mode === "restore" ? parent : await mkdtemp(path.join(parent, `phase2f-${mode}-`));
  const expected =
    mode === "restore"
      ? JSON.parse(await readFile(path.join(directory, metadataFile), "utf8"))
      : await create(directory, mode);
  const { restored, portable: exportEvidence } = await restore(directory, expected);
  const evidence = {
    scope: expected.scope,
    backupStartedAt: expected.backupStartedAt,
    verifiedAt: new Date().toISOString(),
    sourceVersion: expected.source.server_version,
    restoreVersion: restored.server_version,
    migrations: restored.migrations,
    publicTableCount: Object.keys(restored.row_counts).length,
    rowCounts: restored.row_counts,
    knowledgeTablesMatched: knowledge.length,
    constraintsMatched: restored.constraints.length,
    foreignKeysMatched: restored.constraints.filter((constraint) => constraint.type === "f").length,
    archive: expected.archive,
    portable: exportEvidence,
  };
  await writeFile(
    path.join(directory, "restore-verification.json"),
    JSON.stringify(evidence, null, 2),
  );
  console.log(JSON.stringify(evidence, null, 2));
  console.log(`Private artifacts: ${directory}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : "Backup verification failed.");
  process.exitCode = 1;
}
