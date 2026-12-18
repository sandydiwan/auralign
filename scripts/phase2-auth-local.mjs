import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";

const url = process.env.SUPABASE_LOCAL_URL;
const anonKey = process.env.SUPABASE_LOCAL_ANON_KEY;
const serviceKey = process.env.SUPABASE_LOCAL_SERVICE_ROLE_KEY;
if (!url || !anonKey || !serviceKey)
  throw new Error("Local Supabase URL and keys are required for Auth integration tests.");
const parsed = new URL(url);
if (
  parsed.protocol !== "http:" ||
  !["localhost", "127.0.0.1", "::1"].includes(parsed.hostname.replace(/^\[|\]$/g, "")) ||
  parsed.port !== "54321"
) {
  throw new Error(
    "Refusing Auth integration tests unless SUPABASE_LOCAL_URL is the isolated local API on port 54321.",
  );
}

const admin = createClient(url, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const browser = createClient(url, anonKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const email = `phase2d-${crypto.randomUUID()}@example.invalid`;
const password = `${crypto.randomUUID()}!Aa9`;
let userId;
let accessToken;
let sessionId;
let passed = 0;
function pass(message) {
  passed += 1;
  console.log(`PASS ${message}`);
}

try {
  const created = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { fixture: "synthetic-phase2d" },
  });
  if (created.error || !created.data.user) throw new Error("Local synthetic user creation failed.");
  userId = created.data.user.id;
  const signedIn = await browser.auth.signInWithPassword({ email, password });
  if (signedIn.error || !signedIn.data.session) throw new Error("Local synthetic sign-in failed.");
  accessToken = signedIn.data.session.access_token;
  pass("isolated local synthetic Auth sign-in");

  const claimsResult = await browser.auth.getClaims(accessToken);
  const claims = claimsResult.data?.claims;
  assert.equal(claimsResult.error, null);
  assert.equal(claims?.sub, userId);
  assert.equal(typeof claims?.session_id, "string");
  assert.equal(typeof claims?.exp, "number");
  sessionId = claims.session_id;
  pass("Supabase getClaims verifies user, session ID and expiry claims");

  const liveUser = await browser.auth.getUser(accessToken);
  assert.equal(liveUser.error, null);
  assert.equal(liveUser.data.user?.id, userId);
  pass("Supabase getUser confirms the current Auth user");

  const active = await admin.rpc("is_authenticated_session_active", {
    p_user_id: userId,
    p_auth_session_id: sessionId,
  });
  assert.equal(active.error, null);
  assert.equal(active.data, true);
  pass("server-only lookup confirms the signed Auth session belongs to that user");

  const signedOut = await browser.auth.signOut({ scope: "local" });
  assert.equal(signedOut.error, null);
  const revoked = await admin.rpc("is_authenticated_session_active", {
    p_user_id: userId,
    p_auth_session_id: sessionId,
  });
  assert.equal(revoked.error, null);
  assert.equal(revoked.data, false);
  pass("local sign-out removes active-session association; stale session ID is rejected");
} finally {
  if (userId) await admin.auth.admin.deleteUser(userId);
  await browser.auth.signOut({ scope: "local" }).catch(() => ({ error: null }));
}

console.log(`RESULT ${passed} local Auth integration assertions passed; 0 failed.`);
