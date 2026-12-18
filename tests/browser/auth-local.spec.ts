import { test, expect, type Page, type BrowserContext } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { validatePhase2TestEnvironment } from "../../scripts/phase2-db-guard.mjs";

const url = process.env["SUPABASE_URL"]!;
const key = process.env["SUPABASE_SERVICE_ROLE_KEY"]!;
const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const users: Array<{ id: string; email: string }> = [];
const password = `Test-${randomUUID()}-9!Aa`;
let fixtureRuleSetId: string | undefined;

function localDatabase() {
  validatePhase2TestEnvironment(process.env);
  return postgres(process.env["PHASE2_TEST_DB_URL"]!, { max: 1 });
}

test.beforeAll(async () => {
  const sql = localDatabase();
  try {
    const [fixture] = await sql<{ id: string }[]>`
      insert into public.palm_rule_sets(name, version, status)
      select 'Browser authentication fixture', 1, 'published'
      where not exists (select 1 from public.palm_rule_sets)
      returning id
    `;
    fixtureRuleSetId = fixture?.id;
  } finally {
    await sql.end();
  }
  for (let i = 0; i < 2; i++) {
    const email = `auralign-auth-${randomUUID()}@example.invalid`;
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });
    if (error || !data.user) throw new Error("Unable to create synthetic local Auth user.");
    users.push({ id: data.user.id, email });
  }
});
test.afterAll(async () => {
  for (const user of users) await admin.auth.admin.deleteUser(user.id);
  if (fixtureRuleSetId) {
    const sql = localDatabase();
    try {
      await sql`delete from public.palm_rule_sets where id = ${fixtureRuleSetId}`;
    } finally {
      await sql.end();
    }
  }
});

async function login(page: Page, index = 0) {
  await page.getByLabel("Local test email").fill(users[index]!.email);
  await page.getByLabel("Local test password").fill(password);
  await page.getByRole("button", { name: "Sign in with local test account" }).click();
  await expect(page.getByRole("status")).toContainText(
    "Signed in; application session established",
  );
}
async function open(context: BrowserContext) {
  const page = await context.newPage();
  await page.goto(process.env["PLAYWRIGHT_BASE_URL"]!);
  await expect(page.getByRole("button", { name: "Create anonymous session" })).toBeEnabled();
  return page;
}

async function createAnonymousSession(page: Page) {
  await page.getByRole("button", { name: "Create anonymous session" }).click();
  await expect(page.getByRole("status")).toContainText("Anonymous application session created");
}

test("shows Welcome without a session and guards a direct Today visit", async ({ page }) => {
  const destination = new URL("/", process.env["PLAYWRIGHT_BASE_URL"]).href;
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto(destination);
  const scan = page.getByRole("link", { name: "Scan My Palm" });
  await expect(scan).toBeVisible();
  await expect(scan).toHaveAttribute("href", "/palm-scan");
  await expect(page.getByRole("link", { name: "Already have an account? Sign In" })).toBeVisible();
  await expect(page.locator("#welcome .horizon-traveler")).toHaveCSS("animation-name", "none");
  await page.getByRole("link", { name: "Already have an account? Sign In" }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.goBack();
  await expect(scan).toBeVisible();
  await page.goto(new URL("/today", destination).href);
  await expect(page).toHaveURL(destination);
  await expect(scan).toBeVisible();
  await page.reload();
  await expect(scan).toBeVisible();
});

test("resumes saved birth and entitlement state across contexts and handles lookup failure", async ({
  browser,
  context,
}) => {
  const root = new URL("/", process.env["PLAYWRIGHT_BASE_URL"]);
  const user = users[0]!;
  const sql = localDatabase();
  const priceId = randomUUID();
  const subscriptionId = randomUUID();
  const otherContext = await browser.newContext();
  try {
    await sql`insert into public.profiles(id,timezone,locale) values(${user.id},'Asia/Singapore','en')`;
    await sql`select public.save_birth_details(
      ${user.id}::uuid,'1990-01-02','12:00',false,'Singapore','Singapore',1.3,103.8,
      'Asia/Singapore',480)`;
    const page = await open(context);
    await login(page);
    await page.goto(root.href);
    await expect(page).toHaveURL(/\/cosmic$/);
    await expect(page.getByRole("heading", { name: "Your natal chart" })).toBeVisible();
    await expect(page.getByText("Enter your birth time to calculate your natal chart and houses.")).toBeVisible();
    await expect(page.getByRole("link", { name: "Edit birth details" })).toBeVisible();

    await sql`insert into public.plan_prices(id,plan_id,currency,amount_minor,billing_interval,stripe_price_id)
      select ${priceId},id,'USD',499,'month',${priceId} from public.plans where code='aura_pro'`;
    await sql`insert into public.subscriptions(
      id,user_id,plan_price_id,stripe_customer_id,stripe_subscription_id,status,trial_start,trial_end)
      values(${subscriptionId},${user.id},${priceId},${priceId},${subscriptionId},
        'trialing',now()-interval '1 day',now()+interval '29 days')`;

    const returning = await open(otherContext);
    await login(returning);
    await otherContext.clearCookies();
    const entryRequests: string[] = [];
    const recordEntry = (request: import("@playwright/test").Request) => {
      if (new URL(request.url()).pathname.startsWith("/_serverFn/")) {
        entryRequests.push(request.url());
      }
    };
    returning.on("request", recordEntry);
    await returning.goto(root.href);
    await expect(returning).toHaveURL(/\/today$/);
    await expect(returning.locator("#today")).toBeVisible();
    returning.off("request", recordEntry);
    expect(entryRequests).toHaveLength(1);
    expect((await otherContext.cookies()).some(({ name }) => name === "auralign_app_session")).toBe(
      true,
    );
    await returning.reload();
    await expect(returning.locator("#today")).toBeVisible();

    await sql`update public.subscriptions set status='active',current_period_start=now()-interval '1 day',
      current_period_end=now()+interval '29 days' where id=${subscriptionId}`;
    await sql`update public.birth_details set is_current=false where user_id=${user.id}`;
    await returning.reload();
    await expect(returning).toHaveURL(/\/birth-details$/);
    await sql`update public.birth_details set is_current=true where user_id=${user.id}`;
    await returning.goto(root.href);
    await expect(returning.locator("#today")).toBeVisible();

    await sql`update public.subscriptions set current_period_start=now()-interval '31 days',
      current_period_end=now()-interval '1 day' where id=${subscriptionId}`;
    await returning.reload();
    await expect(returning).toHaveURL(/\/cosmic$/);

    await page.route("**/_serverFn/**", (route) => route.abort());
    await page.goto(root.href);
    await expect(page.getByRole("alert")).toContainText("couldn’t load your account");
    await page.unroute("**/_serverFn/**");
    await page.getByRole("button", { name: "Try again" }).click();
    await expect(page).toHaveURL(/\/cosmic$/);

    const unrelated = await open(await browser.newContext());
    try {
      await login(unrelated, 1);
      await sql`select public.reserve_palm_scan(${users[1]!.id}::uuid,'left',false,null)`;
      await unrelated.goto(root.href);
      await expect(unrelated.getByRole("link", { name: "Scan My Palm" })).toBeVisible();
    } finally {
      await unrelated.context().close();
    }
  } finally {
    await otherContext.close();
    await sql`delete from public.subscriptions where id=${subscriptionId}`;
    await sql`delete from public.plan_prices where id=${priceId}`;
    await sql`delete from public.birth_details where user_id=${user.id}`;
    await sql`delete from public.profiles where id=${user.id}`;
    await sql.end();
  }
});

test("rejects paid palm analysis from an anonymous session", async ({ context }) => {
  const page = await open(context);
  await createAnonymousSession(page);
  const result = await page.evaluate(async (modulePath) => {
    const { submitPalm } = await import(modulePath);
    try {
      await submitPalm({
        data: {
          image: "data:image/jpeg;base64,c3ludGhldGlj",
          hand: "left",
          consent: true,
          temporaryConsent: true,
        },
      });
      return "unexpected success";
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  }, "/src/palm/palm.functions.ts");
  expect(result).toBe("Sign in to continue.");
});

test("creates anonymous session and verifies browser cookie attributes", async ({ context }) => {
  const page = await open(context);
  await createAnonymousSession(page);
  const cookie = (await context.cookies()).find((c) => c.name === "auralign_app_session");
  expect(cookie).toBeDefined();
  expect(cookie?.httpOnly).toBe(true);
  expect(cookie?.secure).toBe(false); // Local HTTP only; production Secure is unit-tested.
  expect(cookie?.sameSite).toBe("Lax");
  expect(cookie?.path).toBe("/");
  expect(cookie!.expires).toBeGreaterThan(Date.now() / 1000 + 60 * 60 * 23);
  expect(await page.locator("body").innerText()).not.toContain(cookie!.value);
});

test("sign-in, protected endpoint, rotation invalidates old credential and sign-out revokes", async ({
  context,
}) => {
  const page = await open(context);
  await createAnonymousSession(page);
  const old = (await context.cookies()).find((c) => c.name === "auralign_app_session")!;
  await login(page);
  await page.reload();
  await page.getByRole("button", { name: "Call protected endpoint" }).click();
  await expect(page.getByRole("status")).toContainText("Protected endpoint passed");
  const rotated = (await context.cookies()).find((c) => c.name === "auralign_app_session")!;
  expect(rotated.value).not.toBe(old.value);
  await context.addCookies([old]);
  await page.getByRole("button", { name: "Call protected endpoint" }).click();
  await expect(page.getByRole("status")).toContainText("Protected endpoint denied");
  await context.addCookies([rotated]);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("status")).toContainText("Signed out");
  expect((await context.cookies()).some((cookie) => cookie.name === "auralign_app_session")).toBe(
    false,
  );
  await page.getByRole("button", { name: "Call protected endpoint" }).click();
  await expect(page.getByRole("status")).toContainText("Protected endpoint denied");
});

test("enforces authenticated ownership of temporary synthetic palm analysis", async ({
  context,
}) => {
  const page = await open(context);
  await createAnonymousSession(page);
  await page.getByRole("button", { name: "Create synthetic temporary palm observation" }).click();
  await expect(page.getByRole("status")).toContainText("Synthetic temporary analysis created");
  await login(page, 0);
  await page.getByRole("button", { name: "Read temporary palm analysis" }).click();
  await expect(page.getByRole("status")).toContainText("Temporary palm analysis is accessible");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("status")).toContainText("Signed out");
  await login(page, 1);
  await page.getByRole("button", { name: "Read temporary palm analysis" }).click();
  await expect(page.getByRole("status")).toContainText("Temporary palm analysis unavailable");
});

test("attaches a synthetic anonymous palm result after sign-in without external AI", async ({
  context,
}) => {
  const page = await open(context);
  await createAnonymousSession(page);
  await page.getByRole("button", { name: "Create synthetic temporary palm observation" }).click();
  await expect(page.getByRole("status")).toContainText("Synthetic temporary analysis created");
  await login(page, 0);
  await page.getByRole("button", { name: "Attach temporary analysis to account" }).click();
  await expect(page.getByRole("status")).toContainText(
    "Temporary analysis attached to signed-in account",
  );
  const sql = localDatabase();
  try {
    await sql`update public.palm_readings set full_reading='{"matches":[],"compounds":[],"timeline":[]}'
      where user_id=${users[0]!.id}`;
  } finally {
    await sql.end();
  }
  await page.goto(new URL("/", process.env["PLAYWRIGHT_BASE_URL"]).href);
  await expect(page).toHaveURL(/\/palm-analysis$/);
  await expect(page.getByText("No age-based themes were matched in this scan.")).toBeVisible();
});

test("expires app session and validates Origin protection on server functions", async ({
  context,
}) => {
  const page = await open(context);
  const anonymousRequest = page.waitForRequest(
    (request) =>
      request.method() === "POST" && new URL(request.url()).pathname.startsWith("/_serverFn/"),
  );
  await createAnonymousSession(page);
  const request = await anonymousRequest;
  const csrf = await page.request.post(request.url(), {
    headers: {
      origin: "https://attacker.invalid",
      "x-tsr-serverfn": "true",
      "content-type": "application/json",
    },
    data: {},
  });
  expect(csrf.status()).toBe(403);
  await login(page);
  await page.getByRole("button", { name: "Expire current session" }).click();
  await expect(page.getByRole("status")).toContainText("Session expired");
  await page.getByRole("button", { name: "Call protected endpoint" }).click();
  await expect(page.getByRole("status")).toContainText("Protected endpoint denied");
});
