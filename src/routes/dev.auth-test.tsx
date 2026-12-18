import { createFileRoute, notFound } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { getRequest } from "@tanstack/react-start/server";
import {
  optionalSupabaseIdentity,
  requireSupabaseAuth,
  requireSupabaseIdentity,
} from "@/integrations/supabase/auth-middleware";
import { supabase } from "@/integrations/supabase/client";
import {
  establishAuthenticatedApplicationSession,
  signOutApplicationSession,
} from "@/auth.functions";
import {
  ensureAnonymousApplicationSession,
  readApplicationCredential,
  hashApplicationCredential,
  validateApplicationSession,
} from "@/server/phase2/session.server";
import { getTemporaryPalmAnalysis } from "@/server/phase2/temporary-palm.server";
import { AppError } from "@/server/phase2/errors";

function assertLocalHarness() {
  const url = new URL(process.env["SUPABASE_URL"] ?? "");
  if (
    import.meta.env.PROD ||
    process.env["NODE_ENV"] !== "development" ||
    process.env["AURALIGN_DEV_AUTH_TEST_ALLOWED"] !== "local-only" ||
    url.protocol !== "http:" ||
    url.hostname !== "127.0.0.1" ||
    url.port !== "54321"
  ) {
    throw new AppError("forbidden", "Development authentication harness is unavailable.");
  }
}

const anonymousSession = createServerFn({ method: "POST" }).handler(async () => {
  assertLocalHarness();
  const result = await ensureAnonymousApplicationSession();
  return { available: true, created: result.created };
});

const protectedProbe = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    assertLocalHarness();
    return {
      authenticated: true,
      sessionValid: true,
      expiresAt: context.appSession?.expires_at ?? null,
    };
  });

const sessionStatus = createServerFn({ method: "GET" })
  .middleware([optionalSupabaseIdentity])
  .handler(async ({ context }) => {
    assertLocalHarness();
    if (!readApplicationCredential())
      return {
        hasApplicationSession: false,
        authenticated: Boolean(context.identity),
        valid: false,
      };
    try {
      const [session] = await validateApplicationSession(
        context.identity?.userId ?? null,
        context.identity?.authSessionId ?? null,
      );
      return {
        hasApplicationSession: true,
        authenticated: Boolean(context.identity),
        valid: Boolean(session),
        expiresAt: session?.expires_at ?? null,
      };
    } catch {
      return {
        hasApplicationSession: true,
        authenticated: Boolean(context.identity),
        valid: false,
      };
    }
  });

const expireSession = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    assertLocalHarness();
    const dbUrl = new URL(process.env["PHASE2_TEST_DB_URL"] ?? "");
    if (
      dbUrl.hostname !== "127.0.0.1" ||
      dbUrl.port !== "54322" ||
      dbUrl.username !== "postgres" ||
      dbUrl.pathname !== "/postgres"
    )
      throw new AppError("forbidden", "Local test database is unavailable.");
    const credential = readApplicationCredential();
    if (!credential) throw new AppError("unauthorized", "Sign in to continue.");
    const { default: postgres } = await import("postgres");
    const sql = postgres(dbUrl.toString(), { max: 1 });
    try {
      const updated = await sql`
        update public.user_sessions
        set created_at = now() - interval '2 minutes',
            last_activity_at = now() - interval '90 seconds',
            expires_at = now() - interval '1 minute'
        where session_token_hash = ${await hashApplicationCredential(credential)}
      `;
      if (updated.count !== 1)
        throw new AppError("expired_session", "The local test session could not be found.");
    } finally {
      await sql.end();
    }
    return { expired: true };
  });

const readSyntheticPalm = createServerFn({ method: "POST" })
  .middleware([optionalSupabaseIdentity])
  .validator((v: unknown) => {
    if (
      !v ||
      typeof v !== "object" ||
      typeof (v as { id?: unknown }).id !== "string" ||
      typeof (v as { analysisHash?: unknown }).analysisHash !== "string"
    )
      throw new AppError("validation_error", "Temporary result is unavailable.");
    return v as { id: string; analysisHash: string };
  })
  .handler(async ({ context, data }) => {
    assertLocalHarness();
    const result = await getTemporaryPalmAnalysis(context.identity, data.id, data.analysisHash);
    return { available: Boolean(result) };
  });

function Harness() {
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState("Ready");
  const [temporary, setTemporary] = useState<{ id: string; analysisHash: string } | null>(null);
  const report = (message: string) => setStatus(message);
  const signIn = async () => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) return report("Sign-in failed");
    try {
      await establishAuthenticatedApplicationSession();
      report("Signed in; application session established");
    } catch {
      report("Signed in; session setup failed");
    }
  };
  return (
    <main className="min-h-screen bg-[#0c0a13] px-6 py-12 text-[#f1e9df]">
      <section className="mx-auto max-w-xl rounded-2xl border border-[#b59b6a]/30 bg-[#17131e] p-8 shadow-2xl">
        <p className="text-xs uppercase tracking-[.3em] text-[#c9ab70]">Local development only</p>
        <h1 className="mt-3 font-serif text-4xl">Authentication test harness</h1>
        <p className="mt-3 text-sm text-white/65">
          Uses the isolated local Supabase stack. No AI or external service calls.
        </p>
        <fieldset disabled={!hydrated} className="mt-7 grid min-w-0 gap-3">
          <button
            className="rounded-lg border border-[#b59b6a]/40 p-3"
            onClick={async () => {
              try {
                await anonymousSession();
                report("Anonymous application session created");
              } catch {
                report("Anonymous session failed");
              }
            }}
          >
            Create anonymous session
          </button>
          <label className="grid gap-2 text-sm">
            Local test email
            <input
              className="rounded border border-white/20 bg-black/20 p-2"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label className="grid gap-2 text-sm">
            Local test password
            <input
              type="password"
              className="rounded border border-white/20 bg-black/20 p-2"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <button className="rounded-lg bg-[#b59b6a] p-3 text-black" onClick={signIn}>
            Sign in with local test account
          </button>
          <button
            className="rounded-lg border border-white/20 p-3"
            onClick={async () => {
              try {
                const v = await sessionStatus();
                report(
                  `Session: ${v.valid ? "valid" : "invalid"}; ${v.authenticated ? "authenticated" : "anonymous"}`,
                );
              } catch {
                report("Session status unavailable");
              }
            }}
          >
            Inspect session status
          </button>
          <button
            className="rounded-lg border border-white/20 p-3"
            onClick={async () => {
              try {
                const v = await protectedProbe();
                report(
                  `Protected endpoint passed; expires ${v.expiresAt ? new Date(v.expiresAt).toLocaleString() : "unknown"}`,
                );
              } catch {
                report("Protected endpoint denied");
              }
            }}
          >
            Call protected endpoint
          </button>
          <button
            className="rounded-lg border border-white/20 p-3"
            onClick={async () => {
              try {
                await establishAuthenticatedApplicationSession();
                report("Session rotation completed");
              } catch {
                report("Session rotation requires sign-in");
              }
            }}
          >
            Rotate session
          </button>
          <button
            className="rounded-lg border border-white/20 p-3"
            onClick={async () => {
              try {
                await expireSession();
                report("Session expired; call protected endpoint to verify denial");
              } catch {
                report("Could not expire current session");
              }
            }}
          >
            Expire current session
          </button>
          <button
            className="rounded-lg border border-white/20 p-3"
            onClick={async () => {
              try {
                await signOutApplicationSession();
                await supabase.auth.signOut({ scope: "local" });
                report("Signed out; application and Auth sessions revoked");
              } catch {
                report("Sign-out failed");
              }
            }}
          >
            Sign out
          </button>
        </fieldset>
        <p role="status" className="mt-6 text-sm text-[#c9ab70]">
          {status}
        </p>
      </section>
    </main>
  );
}

export const Route = createFileRoute("/dev/auth-test")({
  beforeLoad: () => {
    if (!import.meta.env.DEV) throw notFound();
  },
  component: Harness,
});
