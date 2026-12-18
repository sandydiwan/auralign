import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const migration = (name: string) =>
  readFileSync(resolve(process.cwd(), "supabase", "migrations", name), "utf8").toLowerCase();

describe("Phase 2 migration security contract", () => {
  it("keeps functions invoker-scoped and grants only explicit RPCs", () => {
    const core = migration("20261122140100_phase2_core_sessions_birth_palm.sql");
    const entitlements = migration("20261122140200_phase2_entitlements_aura_predictions.sql");
    expect(core).toContain("security invoker");
    expect(entitlements).toContain("security invoker");
    expect(core + entitlements).not.toContain("security definer");
    expect(core + entitlements).not.toMatch(/grant\s+execute\s+on\s+all\s+functions/);
    expect(entitlements).toContain(
      "revoke insert, update, delete on table public.%i from public, anon, authenticated",
    );
    expect(entitlements).toContain(
      "grant update (display_name, locale, timezone) on table public.profiles to authenticated",
    );
    expect(entitlements).not.toContain("revoke select");
    expect(entitlements).not.toContain("stripe_customer_id drop not null");
    expect(entitlements).toContain(
      "p_stripe_subscription_id text,p_trial_start timestamptz,p_trial_end timestamptz",
    );
    expect(entitlements).toContain("grant execute on function public.complete_aura_question");
  });

  it("keeps authenticated and anonymous database execution revoked", () => {
    const sql = migration("20261122140200_phase2_entitlements_aura_predictions.sql");
    const core = migration("20261122140100_phase2_core_sessions_birth_palm.sql");
    expect(sql).toContain("from public,anon,authenticated");
    expect(sql).toContain("to service_role");
    expect(sql).not.toContain("cron.schedule");
    const messageInserts = [...sql.matchAll(/insert into public\.aura_messages\(([^)]*)\)/g)];
    expect(messageInserts.length).toBeGreaterThan(0);
    expect(messageInserts.every((match) => !match[1]?.includes("user_id"))).toBe(true);
    expect(sql).toContain("reservation_renewals>=2");
    expect(sql).toContain(
      "on conflict (user_id,birth_detail_id,prediction_date,locale) do nothing",
    );
    expect(sql).toContain("'reserved','processing',0");
    expect(sql).toContain("'user','question',p_user_message");
    expect(sql).toContain("'assistant','answer',p_final_answer");
    expect(sql).toContain("status='failed',reservation_expires_at=null");
    expect(sql).not.toContain("status='expired'");
    expect(sql).not.toContain("status<>'active'");
    expect(core).toContain("'ai','detected',now()");
    expect(core).toContain("s.auth_session_id is not distinct from p_expected_auth_session_id");
    expect(core).toContain("drop constraint if exists palm_scans_user_id_key");
    expect(core).toContain("drop constraint if exists palm_readings_user_id_key");
    expect(sql).toContain("p_source_screen not in ('today','aura','cosmic')");
    expect(core).toContain(
      "latitude, longitude, api_request, version, is_current, birth_timezone, utc_offset_minutes",
    );
    expect(core).not.toContain("birth_details_one_current_per_user_idx");
  });

  it("uses a narrow Auth session lookup and installs one trusted hourly cleanup job", () => {
    const phase2d = migration("20261123090000_phase2d_auth_cleanup.sql");
    expect(phase2d).toContain("security definer");
    expect(phase2d).toContain(
      "from auth.sessions s where s.id = p_auth_session_id and s.user_id = p_user_id",
    );
    expect(phase2d).toContain(
      "revoke all on function public.is_authenticated_session_active(uuid,uuid) from public,anon,authenticated,service_role",
    );
    expect(phase2d).toContain(
      "grant execute on function public.is_authenticated_session_active(uuid,uuid) to service_role",
    );
    expect(phase2d).toContain("'auralign_phase2_hourly_cleanup'");
    expect(phase2d).toContain("'0 * * * *'");
    expect(phase2d).toContain(
      "grant execute on function public.run_phase2_hourly_cleanup() to postgres",
    );
    expect(phase2d).not.toContain("grant select on auth.sessions");
  });
});
