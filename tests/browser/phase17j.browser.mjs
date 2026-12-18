import assert from "node:assert/strict";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
import sharp from "sharp";

const mediaPipeUrl =
  "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/vision_bundle.mjs";
const fakeHand = `
export const FilesetResolver={ forVisionTasks:async()=>({}) };
export const HandLandmarker={ createFromOptions:async()=>({
 detect:()=>({
  landmarks:[Array.from({length:21},(_,i)=>({x:.2+(i%5)*.15,y:.2+Math.floor(i/5)*.14,z:0}))],
  handedness:[[{categoryName:"Right",score:.99}]],
 }),
 close(){},
}) };
`;

export async function runPhase17jBrowser({
  accounts,
  browserOrigin,
  restOrigin,
  output,
  sql,
  publishableKey,
  mockCount,
  mockMode,
}) {
  assert.equal(browserOrigin, "http://127.0.0.1:55429");
  assert.equal(restOrigin, "http://127.0.0.1:55421");
  const [target] =
    await sql`select shobj_description(oid,'pg_database') marker from pg_database where datname=current_database()`;
  assert.equal(target.marker, "auralign_phase17j_disposable");
  const image = await sharp({
    create: { width: 640, height: 720, channels: 3, background: "#d2a47d" },
  })
    .jpeg()
    .toBuffer();
  const browser = await chromium.launch({ headless: true });
  const payloads = [];
  let stage = "browser setup";
  try {
    const open = async () => {
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        serviceWorkers: "block",
      });
      await context.route("**/*", (route) => {
        const url = new URL(route.request().url());
        if (url.href === mediaPipeUrl)
          return route.fulfill({
            contentType: "application/javascript",
            headers: { "Access-Control-Allow-Origin": "*" },
            body: fakeHand,
          });
        if ([browserOrigin, restOrigin].includes(url.origin)) return route.continue();
        return route.abort();
      });
      const page = await context.newPage();
      page.on("response", (response) => {
        const address = new URL(response.url());
        if (address.origin === browserOrigin && address.pathname.includes("serverFn")) {
          const job = response.text().catch(() => "");
          payloads.push(job);
        }
      });
      return { context, page };
    };
    const waitReading = async (page) => {
      await page.waitForURL("**/palm-analysis", { timeout: 25000 });
      await page.getByRole("heading", { name: "Palm coverage" }).waitFor({ timeout: 20000 });
      assert.equal(await page.getByRole("heading", { name: "Symbolic life stage" }).count(), 1);
      assert.equal(await page.getByRole("heading", { name: "Finance" }).count(), 0);
      const rendered = await page.locator("[data-palm-results]").innerText();
      assert.ok(
        !/observationRef|source_snapshot|maximumOriginalConfidence|diagnostics/.test(rendered),
      );
      return rendered;
    };
    const passwordSession = async (page, account) => {
      const authenticated = await page.evaluate(
        async ({ email, password }) => {
          const module = await import("/src/integrations/supabase/client.ts");
          const { data, error } = await module.supabase.auth.signInWithPassword({
            email,
            password,
          });
          return Boolean(data.session && !error);
        },
        { email: account.email, password: account.password },
      );
      assert.ok(authenticated, "Actual disposable Auth email sign-in");
    };
    const magicLinkSession = async (page, account) => {
      const redirect = browserOrigin + "/auth/callback";
      const sent = await page.evaluate(
        async ({ email, redirect }) => {
          const { supabase } = await import("/src/integrations/supabase/client.ts");
          const { error } = await supabase.auth.signInWithOtp({
            email,
            options: { shouldCreateUser: false, emailRedirectTo: redirect },
          });
          return !error;
        },
        { email: account.email, redirect },
      );
      assert.ok(sent, "Disposable Auth magic link request failed");
      const mailOrigin = "http://127.0.0.1:55424";
      for (let attempt = 0; attempt < 25; attempt++) {
        const listed = await (await fetch(mailOrigin + "/api/v1/messages")).json();
        const message = listed.messages?.find((item) =>
          item.To?.some((recipient) => recipient.Address === account.email),
        );
        if (message) {
          const body = await (
            await fetch(mailOrigin + "/api/v1/message/" + encodeURIComponent(message.ID))
          ).json();
          const link = body.Text?.match(/https?:\/\/[^\s<>]+/g)
            ?.map((value) => value.replace(/\]$|\)$/, ""))
            .map((value) => new URL(value))
            .find((url) => url.pathname === "/auth/v1/verify");
          if (
            link &&
            link.origin === restOrigin &&
            link.searchParams.get("redirect_to") === redirect
          ) {
            const callback = page.waitForRequest((request) => {
              const url = new URL(request.url());
              return (
                url.origin === browserOrigin &&
                url.pathname === "/auth/callback" &&
                url.searchParams.has("code")
              );
            });
            await page.goto(link.href, { waitUntil: "domcontentloaded" });
            await callback;
            return;
          }
        }
        await delay(250);
      }
      throw Error("Disposable Mailpit did not deliver a matching Auth verification link");
    };
    const scan = async (page) => {
      const file = page.locator("input[data-palm-camera]");
      for (let attempt = 0; attempt < 10; attempt++) {
        await file.setInputFiles({ name: "synthetic.jpg", mimeType: "image/jpeg", buffer: image });
        try {
          await page
            .getByText("Selected: synthetic.jpg", { exact: true })
            .waitFor({ timeout: 1000 });
          break;
        } catch {
          if (attempt === 9) throw Error("Palm Scan file handler did not mount");
        }
      }
      await page.locator("[data-palm-consent]").check();
      await page.locator("[data-palm-submit]").click();
    };
    const row = async (account) =>
      (
        await sql`select r.id,r.full_reading,r.engine_version,s.image_path,s.hand_side
      from public.palm_readings r join public.palm_scans s on s.id=r.scan_id
      where r.user_id=${account.id} and r.status='completed'`
      )[0];
    const report = (name) => console.log("BROWSER PASS " + name);

    stage = "signed lifecycle";
    const signed = await open();
    await signed.page.goto(browserOrigin + "/");
    await signed.page.getByRole("link", { name: "Scan My Palm", exact: true }).waitFor();
    await passwordSession(signed.page, accounts.signed);
    await signed.page.goto(browserOrigin + "/");
    await signed.page.getByRole("link", { name: "Scan My Palm", exact: true }).click();
    mockMode("partial");
    const before = mockCount();
    await scan(signed.page);
    const rendering = await waitReading(signed.page);
    assert.match(rendering, /Outside the synthetic crop|Synthetic partial crop/);
    const saved = await row(accounts.signed);
    assert.equal(saved.engine_version, "palm-v5");
    assert.equal(saved.image_path, null);
    assert.equal(saved.hand_side, "right");
    assert.equal(saved.full_reading.internal.assessment.observations.length, 4);
    assert.equal(mockCount() - before, 1);
    await signed.page
      .locator("#palm-analysis .app-screen")
      .screenshot({ path: join(output, "palm-analysis-mobile.png") });
    await signed.page.setViewportSize({ width: 1440, height: 1000 });
    await signed.page.screenshot({
      path: join(output, "palm-analysis-desktop.png"),
      fullPage: true,
    });
    await signed.page.reload();
    await waitReading(signed.page);
    await signed.page.goto(browserOrigin + "/palm-scan");
    await signed.page.goto(browserOrigin + "/palm-analysis");
    await waitReading(signed.page);
    await signed.page.goto(browserOrigin + "/profile");
    await signed.page.locator("[data-sign-out]").click();
    await signed.page.waitForURL(browserOrigin + "/");
    await signed.page.getByRole("link", { name: "Scan My Palm", exact: true }).waitFor();
    await passwordSession(signed.page, accounts.signed);
    await signed.page.goto(browserOrigin + "/");
    await waitReading(signed.page);
    assert.equal((await row(accounts.signed)).id, saved.id);
    assert.equal(mockCount() - before, 1);
    report("signed-in scan, refresh, navigation, logout and reuse after email sign-in");

    stage = "owner REST boundary";
    const signedJwt = await signed.page.evaluate(async () => {
      const { supabase } = await import("/src/integrations/supabase/client.ts");
      return (await supabase.auth.getSession()).data.session?.access_token;
    });
    const denied = await fetch(restOrigin + "/rest/v1/palm_readings?select=full_reading", {
      headers: { apikey: publishableKey, Authorization: "Bearer " + signedJwt },
    });
    assert.ok([401, 403].includes(denied.status));
    report("real signed-in owner receives no direct evidence rows from the Data API");

    stage = "guest scan";
    const guest = await open();
    await guest.page.goto(browserOrigin + "/");
    await guest.page.getByRole("link", { name: "Scan My Palm", exact: true }).click();
    mockMode("eligible");
    const guestBefore = mockCount();
    await scan(guest.page);
    await waitReading(guest.page);
    const pending = await guest.page.evaluate(() =>
      JSON.parse(sessionStorage.getItem("auralign_pending_palm_attachment")),
    );
    assert.match(pending.analysisHash, /^[a-f0-9]{64}$/);
    const cookies = await guest.context.cookies();
    assert.ok(cookies.some((cookie) => cookie.httpOnly && cookie.name.includes("auralign")));
    const [temp] =
      await sql`select id,attached_user_id,extract(epoch from expires_at-created_at)::int lifetime
      from public.temporary_palm_analyses where id=${pending.id}`;
    assert.equal(temp.id, pending.id);
    assert.equal(temp.attached_user_id, null);
    assert.equal(temp.lifetime, 86400);
    assert.equal(mockCount() - guestBefore, 1);
    const stranger = await open();
    await stranger.page.goto(browserOrigin + "/");
    const wrongSession = await stranger.page.evaluate(
      async (reference) => {
        const { startGuestPalmSession, getTemporaryPalm } =
          await import("/src/palm/palm.functions.ts");
        await startGuestPalmSession();
        return getTemporaryPalm({ data: reference });
      },
      { id: pending.id, analysisHash: pending.analysisHash },
    );
    assert.deepEqual(wrongSession, { expired: true });
    const wrongSecret = await guest.page.evaluate(async (id) => {
      const { getTemporaryPalm } = await import("/src/palm/palm.functions.ts");
      return getTemporaryPalm({ data: { id, analysisHash: "e".repeat(64) } });
    }, pending.id);
    assert.deepEqual(wrongSecret, { expired: true });

    stage = "guest email attachment";
    await magicLinkSession(guest.page, accounts.guest);
    await waitReading(guest.page);
    const guestSaved = await row(accounts.guest);
    assert.ok(guestSaved);
    assert.equal(
      (
        await sql`select count(*)::int n from public.temporary_palm_analyses where id=${pending.id}`
      )[0].n,
      0,
    );
    await guest.page.reload();
    await waitReading(guest.page);
    assert.equal((await row(accounts.guest)).id, guestSaved.id);
    assert.equal(mockCount() - guestBefore, 1);
    assert.ok(!JSON.stringify(guestSaved.full_reading).includes(pending.analysisHash));
    const replay = await guest.page.evaluate(
      async (reference) => {
        const { supabase } = await import("/src/integrations/supabase/client.ts");
        const { attachTemporaryPalm } = await import("/src/palm/palm.functions.ts");
        const token = (await supabase.auth.getSession()).data.session.access_token;
        return attachTemporaryPalm({
          headers: { Authorization: "Bearer " + token },
          data: reference,
        });
      },
      { id: pending.id, analysisHash: pending.analysisHash },
    );
    assert.equal(replay.ok, false);
    report(
      "guest cookie, separate credential, 24-hour expiry, real email PKCE callback, attachment and saved reuse",
    );
    report("server functions reject a wrong guest session, incorrect attachment secret and replay");

    stage = "browser failures and recovery";
    const failure = await open();
    await failure.page.goto(browserOrigin + "/");
    await passwordSession(failure.page, accounts.failure);
    await failure.page.goto(browserOrigin + "/palm-scan");
    for (const scenario of ["ineligible", "invalid-response", "rate", "refusal", "before-commit"]) {
      stage = "browser failure " + scenario;
      mockMode(scenario);
      const count = mockCount();
      await scan(failure.page);
      const status = failure.page.locator("[data-palm-status]");
      await failure.page.waitForFunction(
        () => !document.querySelector("[data-palm-submit]").disabled,
      );
      assert.equal(mockCount() - count, 1, "Expected one provider request for " + scenario);
      assert.equal(await row(accounts.failure), undefined);
      const message = await status.innerText();
      assert.match(
        message,
        /evidence|invalid assessment|busy|could not process|could not be saved/i,
      );
      assert.doesNotMatch(message, /stack|PZ006|full_reading|apiKey/i);
    }
    report(
      "ineligible evidence, malformed vision, provider rate limit/refusal and pre-commit error",
    );

    stage = "lost actual HTTP completion response";
    const racer = await open();
    await racer.page.goto(browserOrigin + "/");
    await passwordSession(racer.page, accounts.racer);
    await racer.page.goto(browserOrigin + "/palm-scan");
    mockMode("lost-response");
    const alone = mockCount();
    await scan(racer.page);
    await waitReading(racer.page);
    assert.ok(await row(accounts.racer));
    assert.equal(mockCount() - alone, 1);
    report(
      "authoritative recovery after an actual completion transaction committed and HTTP response was dropped",
    );

    stage = "concurrent browser scans";
    const concurrent = await open();
    await concurrent.page.goto(browserOrigin + "/");
    await passwordSession(concurrent.page, accounts.concurrent);
    const rival = await concurrent.context.newPage();
    await Promise.all([
      concurrent.page.goto(browserOrigin + "/palm-scan"),
      rival.goto(browserOrigin + "/palm-scan"),
    ]);
    mockMode("race");
    const racing = mockCount();
    await Promise.all([scan(concurrent.page), scan(rival)]);
    await Promise.any([waitReading(concurrent.page), waitReading(rival)]);
    await delay(900);
    assert.equal(mockCount() - racing, 1);
    assert.ok(await row(accounts.concurrent));
    report("two concurrent scan submissions create one reading and one provider request");

    stage = "unresolved completion";
    const unknown = await open();
    await unknown.page.goto(browserOrigin + "/");
    await passwordSession(unknown.page, accounts.unknown);
    await unknown.page.goto(browserOrigin + "/palm-scan");
    mockMode("unresolved");
    const awaiting = mockCount();
    await scan(unknown.page);
    await unknown.page.getByText(/reading could not be saved/i).waitFor();
    const scans =
      await sql`select scan_status from public.palm_scans where user_id=${accounts.unknown.id}`;
    assert.deepEqual(
      scans.map((entry) => entry.scan_status),
      ["processing"],
    );
    assert.equal(await row(accounts.unknown), undefined);
    assert.equal(mockCount() - awaiting, 1);
    report(
      "unresolved HTTP completion keeps the processing reservation and does not retry the provider",
    );

    stage = "invalid server upload and provider timeout";
    const timeout = await open();
    await timeout.page.goto(browserOrigin + "/");
    await passwordSession(timeout.page, accounts.timeout);
    await timeout.page.goto(browserOrigin + "/palm-scan");
    const invalidBefore = mockCount();
    const invalid = await timeout.page.evaluate(async () => {
      const { supabase } = await import("/src/integrations/supabase/client.ts");
      const { establishAuthenticatedApplicationSession } = await import("/src/auth.functions.ts");
      const { submitPalm } = await import("/src/palm/palm.functions.ts");
      const token = (await supabase.auth.getSession()).data.session.access_token;
      const headers = { Authorization: "Bearer " + token };
      await establishAuthenticatedApplicationSession({ headers });
      return submitPalm({
        headers,
        data: { consent: true, hand: "right", image: "data:image/jpeg;base64,YQ==" },
      });
    });
    assert.equal(invalid.ok, false);
    assert.equal(invalid.code, "validation_error");
    assert.equal(mockCount(), invalidBefore);
    mockMode("timeout");
    await scan(timeout.page);
    await timeout.page.getByText(/Palm vision took too long/i).waitFor();
    assert.equal(mockCount() - invalidBefore, 1);
    assert.equal(await row(accounts.timeout), undefined);
    report(
      "server rejects invalid image bytes before inference and handles an aborted provider timeout",
    );

    stage = "moderate compound and optional stage";
    const moderate = await open();
    await moderate.page.goto(browserOrigin + "/");
    await passwordSession(moderate.page, accounts.moderate);
    await moderate.page.goto(browserOrigin + "/palm-scan");
    mockMode("moderate");
    await scan(moderate.page);
    await moderate.page.waitForURL("**/palm-analysis");
    await moderate.page.getByRole("heading", { name: "Palm coverage" }).waitFor();
    assert.match(
      await moderate.page.locator("[data-palm-results]").innerText(),
      /moderating the strongly practical orientation/,
    );
    assert.equal(
      await moderate.page.getByRole("heading", { name: "Symbolic life stage" }).count(),
      0,
    );
    report("actual browser renders moderate qualification and omits a missing symbolic stage");

    stage = "legacy and nullable saved reading";
    const canonicalRuleSet = "5913ebb7-edf2-4ceb-bd44-7c933528c369";
    const legacy = await open();
    const legacyPayload = {
      matches: [
        {
          rule: {
            title: "Synthetic legacy title",
            interpretation: "<img src=x onerror=alert(1)>",
            rule_code: "head.synthetic",
          },
          observations: [{ confidence: 0.9 }],
        },
      ],
      compounds: [],
      timeline: [],
    };
    const [legacyScan] =
      await sql`select public.reserve_palm_scan(${accounts.legacy.id},'right',false,'phase17j-legacy') id`;
    await sql`select public.complete_palm_scan(${accounts.legacy.id},${legacyScan.id},${canonicalRuleSet},'en',${sql.json(legacyPayload)})`;
    const legacyBefore = mockCount();
    await legacy.page.goto(browserOrigin + "/");
    await passwordSession(legacy.page, accounts.legacy);
    await legacy.page.goto(browserOrigin + "/");
    await legacy.page.waitForURL("**/palm-analysis");
    await legacy.page.getByRole("heading", { name: "Synthetic legacy title" }).first().waitFor();
    assert.match(
      await legacy.page.locator("[data-palm-results]").innerText(),
      /<img src=x onerror=alert\(1\)>/,
    );
    assert.equal(await legacy.page.locator("[data-palm-results] img").count(), 0);
    assert.equal((await row(accounts.legacy)).engine_version, "phase2-v1");
    await assert.rejects(
      () =>
        sql`select public.reserve_palm_scan(${accounts.legacy.id},'right',false,'phase17j-legacy')`,
      (e) => e.code === "PZ005",
    );
    const nullable = await open();
    const example = JSON.parse(
      readFileSync(
        new URL("../../docs/reports/phase17i-storage-example.json", import.meta.url),
        "utf8",
      ),
    );
    // Use new synthetic observation identities for repeated runs of the disposable browser suite.
    const text = JSON.stringify(example);
    const { randomUUID } = await import("node:crypto");
    const updates = new Map(
      example.internal.assessment.observations.map(({ id }) => [id, randomUUID()]),
    );
    const envelope = JSON.parse(
      [...updates].reduce((json, [id, replacement]) => json.replaceAll(id, replacement), text),
    );
    envelope.presentation.headline = null;
    envelope.internal.reading.headline = null;
    const [nullableScan] =
      await sql`select public.reserve_palm_scan(${accounts.nullable.id},'right',false,'phase17j') id`;
    await sql`select public.complete_palm_scan_v5(${accounts.nullable.id},${nullableScan.id},${sql.json(envelope)})`;
    await nullable.page.goto(browserOrigin + "/");
    await passwordSession(nullable.page, accounts.nullable);
    await nullable.page.goto(browserOrigin + "/");
    await waitReading(nullable.page);
    assert.equal(
      await nullable.page.locator("[data-palm-summary-title]").innerText(),
      "Palm reading",
    );
    const [nullableRow] =
      await sql`select id from public.palm_readings where user_id=${accounts.nullable.id}`;
    await sql`update public.palm_readings set engine_version='synthetic-unsupported' where id=${nullableRow.id}`;
    await nullable.page.reload();
    await nullable.page.getByRole("button", { name: "Try again" }).waitFor();
    await sql`update public.palm_readings set engine_version='palm-v5',full_reading='{}'::jsonb where id=${nullableRow.id}`;
    await nullable.page.reload();
    await nullable.page.getByRole("button", { name: "Try again" }).waitFor();
    assert.equal(mockCount(), legacyBefore);
    report(
      "legacy entitlement and safe text, null v5 headline, corrupt and unknown saved formats without inference",
    );

    stage = "actual network response privacy";
    const sealed = await Promise.all(payloads);
    const publicResponses = sealed.filter((body) => body.includes("palm-v5"));
    assert.ok(publicResponses.length > 0, "Missing saved-reading server-function response");
    for (const body of publicResponses) {
      assert.ok(
        !/observationRef|acceptedPositiveIds|maximumOriginalConfidence|synthesisPolicyVersion|full_reading|sb_secret_|data:image/.test(
          body,
        ),
      );
    }
    for (const account of [accounts.signed, accounts.guest, accounts.racer])
      assert.ok(!JSON.stringify((await row(account)).full_reading).includes("data:image"));
    report("browser response projection excludes raw evidence, diagnostics and image data");
  } catch (error) {
    // Avoid surfacing addresses, credentials, private responses or screenshots in exception output.
    console.error(
      "BROWSER FAILED",
      stage,
      error?.name ?? "Error",
      String(error?.message ?? "").split("\n")[0],
    );
    throw Error("Phase 17J browser verification failed at " + stage);
  } finally {
    await browser.close();
  }
}
