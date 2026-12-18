const REQUIRED_APPROVAL = "isolated-local-supabase-only";

export function validatePhase2TestEnvironment(env) {
  if (env.PHASE2_TEST_DATABASE_APPROVED !== REQUIRED_APPROVAL) {
    throw new Error(
      "Phase 2 DB tests require PHASE2_TEST_DATABASE_APPROVED=isolated-local-supabase-only.",
    );
  }
  if (!env.PHASE2_TEST_DB_URL) throw new Error("PHASE2_TEST_DB_URL is required.");
  let url;
  try {
    url = new URL(env.PHASE2_TEST_DB_URL);
  } catch {
    throw new Error(
      "PHASE2_TEST_DB_URL must be a PostgreSQL URL for the isolated local Supabase stack.",
    );
  }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!new Set(["127.0.0.1", "localhost", "::1"]).has(host)) {
    throw new Error("Refusing database tests: host is not an approved loopback address.");
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:")
    throw new Error("Refusing database tests: PostgreSQL protocol required.");
  if (url.username !== "postgres" || url.password !== "postgres")
    throw new Error(
      "Refusing database tests: credentials do not match the isolated local Supabase defaults.",
    );
  if (url.port !== "54322" || url.pathname !== "/postgres" || url.search || url.hash) {
    throw new Error(
      "Refusing database tests: database, port, or URL options are not the approved isolated local defaults.",
    );
  }
  return true;
}

export const REQUIRED_PHASE2_MIGRATIONS = [
  "20261121090022",
  "20261121140610",
  "20261122094635",
  "20261122100157",
  "20261122140100",
  "20261122140200",
  "20261123090000",
];
