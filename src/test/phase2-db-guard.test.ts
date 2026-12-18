import { describe, expect, it } from "vitest";
import { validatePhase2TestEnvironment } from "../../scripts/phase2-db-guard.mjs";

const allowed = {
  PHASE2_TEST_DATABASE_APPROVED: "isolated-local-supabase-only",
  PHASE2_TEST_DB_URL: "postgresql://postgres:postgres@127.0.0.1:54322/postgres",
};

describe("Phase 2 database test safety guard", () => {
  it("allows only explicitly approved local Supabase defaults", () => {
    expect(validatePhase2TestEnvironment(allowed)).toBe(true);
    expect(
      validatePhase2TestEnvironment({
        ...allowed,
        PHASE2_TEST_DB_URL: "postgres://postgres:postgres@[::1]:54322/postgres",
      }),
    ).toBe(true);
  });

  it.each([
    { ...allowed, PHASE2_TEST_DATABASE_APPROVED: undefined },
    { ...allowed, PHASE2_TEST_DB_URL: "postgres://postgres:secret@127.0.0.1:54322/postgres" },
    {
      ...allowed,
      PHASE2_TEST_DB_URL: "postgres://postgres:postgres@db.production.supabase.co:5432/postgres",
    },
    { ...allowed, PHASE2_TEST_DB_URL: "postgres://postgres:postgres@localhost:5432/postgres" },
    { ...allowed, PHASE2_TEST_DB_URL: "postgres://postgres:postgres@localhost:54322/other" },
    {
      ...allowed,
      PHASE2_TEST_DB_URL: "postgres://postgres:postgres@localhost:54322/postgres?sslmode=require",
    },
  ])("rejects unsafe or unrecognized environment configuration", (environment) => {
    expect(() => validatePhase2TestEnvironment(environment)).toThrow();
  });
});
