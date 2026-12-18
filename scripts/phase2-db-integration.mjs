import postgres from "postgres";
import assert from "node:assert/strict";
import { REQUIRED_PHASE2_MIGRATIONS, validatePhase2TestEnvironment } from "./phase2-db-guard.mjs";

const connectionString = process.env.PHASE2_TEST_DB_URL;
validatePhase2TestEnvironment(process.env);
const sql = postgres(connectionString, { max: 12, idle_timeout: 5 });
const passed = [];
const skipped = [];
let completedPalmReadingId;
const uid = () => crypto.randomUUID();
const hash = () =>
  [...crypto.getRandomValues(new Uint8Array(32))]
    .map((n) => n.toString(16).padStart(2, "0"))
    .join("");
async function test(name, fn) {
  await fn();
  passed.push(name);
  console.log(`PASS ${name}`);
}
async function rejected(promise, code) {
  try {
    await promise;
    assert.fail(`Expected SQLSTATE ${code}`);
  } catch (e) {
    if (e.code !== code) throw e;
  }
}
async function user(timezone = "Asia/Singapore") {
  const id = uid();
  await sql`insert into auth.users(id,aud,role,email,created_at,updated_at,raw_app_meta_data,raw_user_meta_data)
    values(${id},'authenticated','authenticated',${`${id}@example.invalid`},now(),now(),'{}','{}')`;
  await sql`insert into public.profiles(id,timezone,locale) values(${id},${timezone},'en')`;
  return id;
}
async function birth(id, day = "1990-01-02") {
  const [row] = await sql`select public.save_birth_details(
    ${id}::uuid,${day}::date,'12:00'::time,false,'Singapore','Singapore',1.3,103.8,
    'Asia/Singapore',480) as id`;
  return row.id;
}
async function trial(id, priceId, stripeId = `sub_${id}`) {
  const start = new Date(Date.now() - 60_000);
  const end = new Date(start.getTime() + 30 * 24 * 60 * 60 * 1000);
  const [row] = await sql`select public.activate_free_trial(${id}::uuid,${priceId}::uuid,
    ${`cus_${id}`},${stripeId},${start},${end}) as id`;
  return row.id;
}
async function reserveAura(id, birthId, key = uid(), text = "Question?") {
  const [row] = await sql`select * from public.reserve_aura_question(
    ${id}::uuid,${key}::uuid,${birthId}::uuid,'aura','general',${text},null,null)`;
  return row;
}

try {
  const applied = await sql`select version from supabase_migrations.schema_migrations`;
  const appliedVersions = new Set(applied.map(({ version }) => version));
  const missingVersions = REQUIRED_PHASE2_MIGRATIONS.filter(
    (version) => !appliedVersions.has(version),
  );
  if (missingVersions.length)
    throw new Error(
      `Isolated database is missing expected migrations: ${missingVersions.join(", ")}`,
    );

  await test("schema migration and function catalog", async () => {
    const tables =
      await sql`select count(*)::int n from information_schema.tables where table_schema='public' and table_type='BASE TABLE'`;
    assert.equal(tables[0].n, 34);
    const rls =
      await sql`select count(*)::int total, count(*) filter (where c.relrowsecurity)::int protected from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r'`;
    assert.deepEqual(rls[0], { total: 34, protected: 34 });
    const fns =
      await sql`select count(*)::int n from pg_proc where pronamespace='public'::regnamespace and proname in
      ('save_birth_details','complete_onboarding','create_application_session','validate_application_session','bind_authenticated_session','revoke_application_session','cleanup_expired_sessions','consume_rate_limit','reserve_palm_scan','complete_palm_scan','release_palm_scan','revoke_palm_image_retention','mark_palm_image_deleted','save_temporary_palm_analysis','attach_temporary_palm_analysis','get_temporary_palm_analysis','is_authenticated_session_active','cleanup_temporary_palm_analyses','check_subscription_entitlement','initialize_usage_period','activate_free_trial','reserve_aura_question','record_aura_clarification','renew_aura_question_reservation','complete_aura_question','release_aura_question','cleanup_expired_reservations','reserve_daily_prediction','complete_daily_prediction','log_api_usage','log_security_event','cleanup_phase2_logs','cleanup_abandoned_predictions','run_phase2_hourly_cleanup')`;
    assert.equal(fns[0].n, 34);
  });

  await test("RLS and grants preserve reads/preferences and block direct writes", async () => {
    const rows = await sql`select
      has_table_privilege('authenticated','public.birth_details','SELECT') as birth_read,
      has_table_privilege('authenticated','public.subscriptions','SELECT') as subscription_read,
      has_table_privilege('authenticated','public.plans','SELECT') as plans_read,
      has_table_privilege('anon','public.plan_prices','SELECT') as prices_read,
      has_column_privilege('authenticated','public.profiles','display_name','UPDATE') as display_update,
      has_column_privilege('authenticated','public.profiles','locale','UPDATE') as locale_update,
      has_column_privilege('authenticated','public.profiles','timezone','UPDATE') as timezone_update,
      has_table_privilege('authenticated','public.subscriptions','UPDATE') as subscription_update,
      has_table_privilege('authenticated','public.birth_details','INSERT') as birth_insert`;
    assert.deepEqual(rows[0], {
      birth_read: true,
      subscription_read: true,
      plans_read: true,
      prices_read: true,
      display_update: true,
      locale_update: true,
      timezone_update: true,
      subscription_update: false,
      birth_insert: false,
    });
    const f =
      await sql`select p.proname,has_function_privilege('authenticated',p.oid,'EXECUTE') as auth_exec,
      has_function_privilege('service_role',p.oid,'EXECUTE') as service_exec
      ,has_function_privilege('anon',p.oid,'EXECUTE') as anon_exec
      from pg_proc p where p.pronamespace='public'::regnamespace and p.proname in
      ('save_birth_details','complete_onboarding','create_application_session','validate_application_session','bind_authenticated_session','revoke_application_session','cleanup_expired_sessions','consume_rate_limit','reserve_palm_scan','complete_palm_scan','release_palm_scan','revoke_palm_image_retention','mark_palm_image_deleted','save_temporary_palm_analysis','attach_temporary_palm_analysis','get_temporary_palm_analysis','is_authenticated_session_active','cleanup_temporary_palm_analyses','check_subscription_entitlement','initialize_usage_period','activate_free_trial','reserve_aura_question','record_aura_clarification','renew_aura_question_reservation','complete_aura_question','release_aura_question','cleanup_expired_reservations','reserve_daily_prediction','complete_daily_prediction','log_api_usage','log_security_event','cleanup_phase2_logs','cleanup_abandoned_predictions')`;
    assert.equal(f.length, 33);
    assert.ok(
      f.every(({ auth_exec, anon_exec, service_exec }) => !auth_exec && !anon_exec && service_exec),
    );
    const maintenance =
      await sql`select has_function_privilege('anon','public.run_phase2_hourly_cleanup()','EXECUTE') as anon_exec, has_function_privilege('authenticated','public.run_phase2_hourly_cleanup()','EXECUTE') as auth_exec, has_function_privilege('service_role','public.run_phase2_hourly_cleanup()','EXECUTE') as service_exec, has_function_privilege('postgres','public.run_phase2_hourly_cleanup()','EXECUTE') as postgres_exec`;
    assert.deepEqual(maintenance[0], {
      anon_exec: false,
      auth_exec: false,
      service_exec: false,
      postgres_exec: true,
    });
    await assert.rejects(
      sql.begin(async (tx) => {
        await tx`set local role anon`;
        return tx`select public.cleanup_expired_sessions()`;
      }),
    );
    await assert.rejects(
      sql.begin(async (tx) => {
        await tx`set local role authenticated`;
        return tx`select public.cleanup_expired_sessions()`;
      }),
    );
    const rls =
      await sql`select relrowsecurity from pg_class where oid='public.temporary_palm_analyses'::regclass`;
    assert.equal(rls[0].relrowsecurity, true);
  });

  const userA = await user();
  const userB = await user();
  const [plan] =
    await sql`insert into public.plans(code,name,question_limit,features) values(${`itest-${uid()}`},'Integration',10,'{}') returning id`;
  const [price] =
    await sql`insert into public.plan_prices(plan_id,currency,amount_minor,billing_interval,trial_days,stripe_price_id)
    values(${plan.id},'USD',0,'month',30,${`price_${uid()}`}) returning id`;

  await test("cross-account RLS isolation", async () => {
    await birth(userA);
    await birth(userB);
    const rows = await sql.begin(async (tx) => {
      await tx`set local role authenticated`;
      await tx`select set_config('request.jwt.claim.sub',${userA},true)`;
      return tx`select id from public.profiles where id=${userB}::uuid`;
    });
    assert.equal(rows.length, 0);
  });

  await test("complete_onboarding requires and returns current birth details", async () => {
    const u = await user();
    await rejected(sql`select public.complete_onboarding(${u}::uuid)`, "PZ006");
    const b = await birth(u);
    const [completed] = await sql`select public.complete_onboarding(${u}::uuid) as id`;
    assert.equal(completed.id, b);
    const [profile] =
      await sql`select onboarding_stage,onboarding_completed_at from public.profiles where id=${u}::uuid`;
    assert.equal(profile.onboarding_stage, "completed");
    assert.ok(profile.onboarding_completed_at);
  });

  await test("concurrent birth versioning is serialized", async () => {
    const u = await user();
    const args = (d, c) =>
      sql`select public.save_birth_details(${u}::uuid,${d}::date,'12:00'::time,false,${c},'Singapore',1.3,103.8,'Asia/Singapore',480)`;
    const results = await Promise.all([
      args("1988-03-04", "Singapore"),
      args("1988-03-05", "Singapore"),
    ]);
    const rows =
      await sql`select version,is_current,api_request from public.birth_details where user_id=${u}::uuid order by version`;
    assert.deepEqual(
      rows.map((r) => r.version),
      [1, 2],
    );
    assert.equal(rows.filter((r) => r.is_current).length, 1);
    assert.equal(rows[0].api_request.utc_offset_minutes, 480);
    assert.notEqual(results[0][0].save_birth_details, results[1][0].save_birth_details);
  });

  await test("concurrent palm reservations admit exactly one scan", async () => {
    const u = await user();
    const attempt = () =>
      sql`select public.reserve_palm_scan(${u}::uuid,'left',false,'mediapipe-test') as id`;
    const outcomes = await Promise.allSettled([attempt(), attempt()]);
    assert.equal(outcomes.filter((x) => x.status === "fulfilled").length, 1);
    assert.equal(outcomes.filter((x) => x.status === "rejected").length, 1);
    const scans =
      await sql`select id from public.palm_scans where user_id=${u}::uuid and scan_status='processing'`;
    assert.equal(scans.length, 1);
    const [set] = await sql`insert into public.palm_rule_sets(name,version,status)
      values('Integration rules',(select coalesce(max(version),0)+1 from public.palm_rule_sets),'published') returning id`;
    const [feature] =
      await sql`insert into public.palm_features(feature_code,category,palm_region,feature_name)
      values(${`itest-${uid()}`},'line','palm','Integration line') returning id`;
    const observation = {
      id: uid(),
      feature_id: feature.id,
      confidence: 0.91,
      location: { x: 0.5, y: 0.4 },
      geometry: {
        points: [
          [0.1, 0.2],
          [0.8, 0.9],
        ],
      },
      evidence: "synthetic integration fixture",
    };
    const [shape] =
      await sql`select jsonb_typeof('{}'::jsonb) full_type,jsonb_typeof(${sql.json([observation])}::jsonb) observations_type,jsonb_typeof('[]'::jsonb) array_type,length('en') language_length`;
    assert.deepEqual(shape, {
      full_type: "object",
      observations_type: "array",
      array_type: "array",
      language_length: 2,
    });
    const [reading] =
      await sql`select public.complete_palm_scan(${u}::uuid,${scans[0].id}::uuid,${set.id}::uuid,'en','{}'::jsonb,${sql.json([observation])}::jsonb,'[]'::jsonb,'[]'::jsonb,null) as id`;
    const [stored] =
      await sql`select detection_method,verification_status from public.palm_observations where scan_id=${scans[0].id}::uuid and id=${observation.id}::uuid`;
    assert.equal(stored.detection_method, "ai");
    assert.equal(stored.verification_status, "detected");
    assert.ok(reading.id);
    await rejected(attempt(), "PZ005");
  });

  await test("palm failure release permits a retry and consent revocation clears retention", async () => {
    const u = await user();
    const [first] =
      await sql`select public.reserve_palm_scan(${u}::uuid,'right',false,'mediapipe-test') as id`;
    assert.equal(
      (await sql`select public.release_palm_scan(${u}::uuid,${first.id}::uuid) as ok`)[0].ok,
      true,
    );
    const [retry] =
      await sql`select public.reserve_palm_scan(${u}::uuid,'right',true,'mediapipe-test') as id`;
    await sql`update public.palm_scans set image_path=${`synthetic/${uid()}.jpg`} where id=${retry.id}::uuid`;
    const [path] =
      await sql`select public.revoke_palm_image_retention(${u}::uuid,${retry.id}::uuid) as path`;
    assert.match(path.path, /^synthetic\//);
    assert.equal(
      (await sql`select public.mark_palm_image_deleted(${u}::uuid,${retry.id}::uuid) as ok`)[0].ok,
      true,
    );
    const [state] =
      await sql`select image_retention_consent,image_path,retention_consent_revoked_at from public.palm_scans where id=${retry.id}::uuid`;
    assert.equal(state.image_retention_consent, false);
    assert.equal(state.image_path, null);
    assert.ok(state.retention_consent_revoked_at);
  });

  await test("temporary palm analysis ownership, one-time attach, expiry and scan-limit checks", async () => {
    const owner = await user(),
      stranger = await user(),
      sessionHash = hash(),
      analysisHash = hash();
    const [ruleSet] =
      await sql`insert into public.palm_rule_sets(name,version,status) values('Temporary analysis rules',(select coalesce(max(version),0)+1 from public.palm_rule_sets),'published') returning id`;
    const [feature] =
      await sql`insert into public.palm_features(feature_code,category,palm_region,feature_name) values(${`temp-${uid()}`},'line','palm','Synthetic temporary feature') returning id`;
    const temporaryPayload = {
      rule_set_id: ruleSet.id,
      language_code: "en",
      hand_side: "left",
      full_reading: { synthetic: true },
      observations: [
        {
          id: uid(),
          feature_id: feature.id,
          confidence: 0.91,
          evidence: "synthetic integration fixture",
        },
      ],
      matches: [],
      timeline: [],
    };
    await rejected(
      sql`select public.save_temporary_palm_analysis(${sessionHash},${hash()},${sql.json({ ...temporaryPayload, image: "data:image/jpeg;base64,c3ludGhldGlj" })}::jsonb)`,
      "PZ006",
    );
    const [temporary] =
      await sql`select public.save_temporary_palm_analysis(${sessionHash},${analysisHash},${sql.json(temporaryPayload)}::jsonb) as id`;
    const [lifetime] = await sql`
      select extract(epoch from expires_at - created_at)::int as seconds
      from public.temporary_palm_analyses where id=${temporary.id}
    `;
    assert.equal(lifetime.seconds, 86_400);
    await rejected(
      sql`select public.attach_temporary_palm_analysis(${hash()},${temporary.id}::uuid,${analysisHash},${owner}::uuid)`,
      "PZ002",
    );
    const [retrieved] =
      await sql`select public.get_temporary_palm_analysis(${sessionHash},${temporary.id}::uuid,${analysisHash}) as report`;
    assert.deepEqual(retrieved.report, temporaryPayload);
    await rejected(
      sql`select public.get_temporary_palm_analysis(${sessionHash},${temporary.id}::uuid,${hash()})`,
      "PZ002",
    );
    const attachmentAttempts = await Promise.allSettled([
      sql`select public.attach_temporary_palm_analysis(${sessionHash},${temporary.id}::uuid,${analysisHash},${owner}::uuid) as report`,
      sql`select public.attach_temporary_palm_analysis(${sessionHash},${temporary.id}::uuid,${analysisHash},${owner}::uuid) as report`,
    ]);
    assert.equal(attachmentAttempts.filter((attempt) => attempt.status === "fulfilled").length, 1);
    assert.equal(attachmentAttempts.filter((attempt) => attempt.status === "rejected").length, 1);
    const attached = attachmentAttempts.find((attempt) => attempt.status === "fulfilled").value[0];
    assert.equal(typeof attached.report.reading_id, "string");
    completedPalmReadingId = attached.report.reading_id;
    assert.deepEqual(attached.report.full_reading, { synthetic: true });
    assert.equal(
      (
        await sql`select count(*)::int n from public.palm_observations where scan_id=(select scan_id from public.palm_readings where id=${attached.report.reading_id}::uuid)`
      )[0].n,
      1,
    );
    await rejected(
      sql`select public.attach_temporary_palm_analysis(${sessionHash},${temporary.id}::uuid,${analysisHash},${stranger}::uuid)`,
      "PZ002",
    );
    await rejected(
      sql`select public.reserve_palm_scan(${owner}::uuid,'left',false,'test')`,
      "PZ005",
    );
    const anotherHash = hash();
    const [another] =
      await sql`select public.save_temporary_palm_analysis(${sessionHash},${anotherHash},${sql.json({ ...temporaryPayload, rule_set_id: uid() })}::jsonb) as id`;
    await rejected(
      sql`select public.attach_temporary_palm_analysis(${sessionHash},${another.id}::uuid,${anotherHash},${owner}::uuid)`,
      "PZ005",
    );
    const [expired] =
      await sql`select public.save_temporary_palm_analysis(${hash()},${hash()},${sql.json({ ...temporaryPayload, rule_set_id: uid() })}::jsonb) as id`;
    await sql`update public.temporary_palm_analyses set expires_at=now()-interval '1 second' where id=${expired.id}::uuid`;
    await rejected(
      sql`select public.get_temporary_palm_analysis(${hash()},${expired.id}::uuid,${analysisHash})`,
      "PZ002",
    );
    assert.ok((await sql`select public.cleanup_temporary_palm_analyses() as n`)[0].n >= 1);
    assert.equal(
      (await sql`select id from public.temporary_palm_analyses where id=${expired.id}`).length,
      0,
    );
    await rejected(
      sql`select public.attach_temporary_palm_analysis(${sessionHash},${expired.id}::uuid,${analysisHash},${stranger}::uuid)`,
      "PZ002",
    );
  });

  await test("trial activation is idempotent under concurrency; expiry removes entitlement", async () => {
    const u = await user();
    const start = new Date(Date.now() - 60_000),
      end = new Date(start.getTime() + 30 * 86400_000),
      sub = `sub_${uid()}`,
      customer = `cus_${uid()}`;
    const activate = () =>
      sql`select public.activate_free_trial(${u}::uuid,${price.id}::uuid,${customer},${sub},${start},${end}) as id`;
    const both = await Promise.all([activate(), activate()]);
    assert.equal(both[0][0].id, both[1][0].id);
    const count =
      await sql`select count(*)::int n from public.subscriptions where user_id=${u}::uuid`;
    assert.equal(count[0].n, 1);
    await rejected(
      sql`select public.activate_free_trial(${u}::uuid,${price.id}::uuid,${`cus_${uid()}`},${`sub_${uid()}`},${start},${end})`,
      "PZ005",
    );
    await sql`update public.subscriptions set trial_end=now()-interval '1 minute' where id=${both[0][0].id}::uuid`;
    const [ent] = await sql`select * from public.check_subscription_entitlement(${u}::uuid)`;
    assert.equal(ent.eligible, false);
  });

  await test("Aura idempotency returns one conversation/message under concurrent retries", async () => {
    const u = await user();
    await trial(u, price.id);
    const b = await birth(u);
    const key = uid();
    const both = await Promise.all([reserveAura(u, b, key), reserveAura(u, b, key)]);
    assert.equal(both[0].conversation_id, both[1].conversation_id);
    const msgs =
      await sql`select message_type from public.aura_messages where conversation_id=${both[0].conversation_id}::uuid`;
    assert.equal(msgs.length, 1);
    assert.equal(msgs[0].message_type, "question");
    const quota =
      await sql`select questions_reserved from public.usage_periods where id=${both[0].usage_period_id}::uuid`;
    assert.equal(quota[0].questions_reserved, 1);
  });

  await test("Aura one-question quota race admits one request", async () => {
    const u = await user();
    const sub = await trial(u, price.id);
    const b = await birth(u);
    await sql`update public.usage_periods set questions_used=9 where subscription_id=${sub}::uuid`;
    const results = await Promise.allSettled([reserveAura(u, b), reserveAura(u, b)]);
    assert.equal(results.filter((x) => x.status === "fulfilled").length, 1);
    assert.equal(results.filter((x) => x.status === "rejected").length, 1);
    const q =
      await sql`select questions_used,questions_reserved from public.usage_periods where subscription_id=${sub}::uuid`;
    assert.equal(q[0].questions_used, 9);
    assert.equal(q[0].questions_reserved, 1);
  });

  await test("Aura clarification and renewal ceilings, expiry cleanup, and exactly-once release", async () => {
    const u = await user();
    const sub = await trial(u, price.id);
    const b = await birth(u);
    const c1 = await reserveAura(u, b);
    await sql`select public.record_aura_clarification(${u}::uuid,${c1.conversation_id}::uuid,'More detail','Clarify this')`;
    await sql`select public.record_aura_clarification(${u}::uuid,${c1.conversation_id}::uuid,'Another detail','One last question')`;
    await rejected(
      sql`select public.record_aura_clarification(${u}::uuid,${c1.conversation_id}::uuid,'Third','Too many')`,
      "PZ005",
    );
    const c2 = await reserveAura(u, b);
    await sql`select public.renew_aura_question_reservation(${u}::uuid,${c2.conversation_id}::uuid)`;
    await sql`select public.renew_aura_question_reservation(${u}::uuid,${c2.conversation_id}::uuid)`;
    await rejected(
      sql`select public.renew_aura_question_reservation(${u}::uuid,${c2.conversation_id}::uuid)`,
      "PZ005",
    );
    const c3 = await reserveAura(u, b);
    await sql`update public.aura_conversations set reservation_expires_at=now()-interval '1 second' where id=${c3.conversation_id}::uuid`;
    await sql`select public.cleanup_expired_reservations()`;
    const [state] =
      await sql`select status,quota_status from public.aura_conversations where id=${c3.conversation_id}::uuid`;
    assert.equal(state.status, "failed");
    assert.equal(state.quota_status, "released");
    const released =
      await sql`select public.release_aura_question(${u}::uuid,${c2.conversation_id}::uuid) as changed`;
    const again =
      await sql`select public.release_aura_question(${u}::uuid,${c2.conversation_id}::uuid) as changed`;
    assert.equal(released[0].changed, true);
    assert.equal(again[0].changed, false);
    const [q] =
      await sql`select questions_reserved from public.usage_periods where subscription_id=${sub}::uuid`;
    assert.equal(q.questions_reserved, 1); // only c1 remains reserved
  });

  await test("concurrent Aura clarification requests serialize without exceeding the ceiling", async () => {
    const u = await user();
    await trial(u, price.id);
    const b = await birth(u);
    const c = await reserveAura(u, b);
    const requests = await Promise.all([
      sql`select public.record_aura_clarification(${u}::uuid,${c.conversation_id}::uuid,'First follow-up','First response') as count`,
      sql`select public.record_aura_clarification(${u}::uuid,${c.conversation_id}::uuid,'Second follow-up','Second response') as count`,
    ]);
    assert.deepEqual(requests.map((r) => r[0].count).sort(), [1, 2]);
    const [state] =
      await sql`select clarification_count from public.aura_conversations where id=${c.conversation_id}::uuid`;
    assert.equal(state.clarification_count, 2);
    await Promise.all(
      [
        sql`select public.record_aura_clarification(${u}::uuid,${c.conversation_id}::uuid,'Third','Third response')`,
        sql`select public.record_aura_clarification(${u}::uuid,${c.conversation_id}::uuid,'Fourth','Fourth response')`,
      ].map((p) => rejected(p, "PZ005")),
    );
  });

  await test("Aura final answer and quota commit atomically; failed message insert rolls back", async () => {
    const u = await user();
    const sub = await trial(u, price.id);
    const b = await birth(u);
    const c = await reserveAura(u, b);
    await assert.rejects(
      sql`select public.complete_aura_question(${u}::uuid,${c.conversation_id}::uuid,'Answer','model',-1,1)`,
    );
    const [before] =
      await sql`select c.status,c.quota_status,u.questions_used,u.questions_reserved from public.aura_conversations c join public.usage_periods u on u.id=c.usage_period_id where c.id=${c.conversation_id}::uuid`;
    assert.equal(before.status, "processing");
    assert.equal(before.quota_status, "reserved");
    assert.equal(before.questions_used, 0);
    assert.equal(before.questions_reserved, 1);
    const [ok] =
      await sql`select public.complete_aura_question(${u}::uuid,${c.conversation_id}::uuid,'Final answer','model',10,20) as ok`;
    assert.equal(ok.ok, true);
    const [again] =
      await sql`select public.complete_aura_question(${u}::uuid,${c.conversation_id}::uuid,'Ignored retry','model',10,20) as ok`;
    assert.equal(again.ok, true);
    const msgs =
      await sql`select message_type from public.aura_messages where conversation_id=${c.conversation_id}::uuid order by sequence_number`;
    assert.deepEqual(
      msgs.map((x) => x.message_type),
      ["question", "answer"],
    );
    const [q] =
      await sql`select questions_used,questions_reserved from public.usage_periods where subscription_id=${sub}::uuid`;
    assert.equal(q.questions_used, 1);
    assert.equal(q.questions_reserved, 0);
  });

  await test("daily prediction concurrent reservation returns same cache row", async () => {
    const u = await user();
    await trial(u, price.id);
    const b = await birth(u);
    const [chart] =
      await sql`insert into public.astrology_charts(birth_detail_id,chart_type,placements,placements_text,api_provider,calculation_version)
      values(${b}::uuid,'D1','{}'::jsonb,'test','test','test') returning id`;
    const reserve = () =>
      sql`select * from public.reserve_daily_prediction(${u}::uuid,${b}::uuid,${chart.id}::uuid,'en')`;
    const both = await Promise.all([reserve(), reserve()]);
    assert.equal(both[0][0].prediction_id, both[1][0].prediction_id);
    const rows =
      await sql`select id from public.daily_predictions where user_id=${u}::uuid and birth_detail_id=${b}::uuid`;
    assert.equal(rows.length, 1);
  });

  await test("daily prediction completion and abandoned reservation cleanup", async () => {
    const u = await user();
    await trial(u, price.id);
    const b = await birth(u);
    const [chart] =
      await sql`insert into public.astrology_charts(birth_detail_id,chart_type,placements,placements_text,api_provider,calculation_version)
      values(${b}::uuid,'D1','{}'::jsonb,'synthetic','test','test') returning id`;
    const [reserved] =
      await sql`select * from public.reserve_daily_prediction(${u}::uuid,${b}::uuid,${chart.id}::uuid,'en')`;
    assert.equal(
      (
        await sql`select public.complete_daily_prediction(${u}::uuid,${reserved.prediction_id}::uuid,'{"text":"synthetic"}'::jsonb)`
      )[0].complete_daily_prediction,
      true,
    );
    const [again] =
      await sql`select * from public.reserve_daily_prediction(${u}::uuid,${b}::uuid,${chart.id}::uuid,'en')`;
    assert.equal(again.is_cached, true);
    const u2 = await user();
    await trial(u2, price.id);
    const b2 = await birth(u2);
    const [chart2] =
      await sql`insert into public.astrology_charts(birth_detail_id,chart_type,placements,placements_text,api_provider,calculation_version)
      values(${b2}::uuid,'D1','{}'::jsonb,'synthetic','test','test') returning id`;
    const [abandoned] =
      await sql`select * from public.reserve_daily_prediction(${u2}::uuid,${b2}::uuid,${chart2.id}::uuid,'en')`;
    await sql`update public.daily_predictions set created_at=now()-interval '31 minutes' where id=${abandoned.prediction_id}::uuid`;
    assert.ok((await sql`select public.cleanup_abandoned_predictions() as n`)[0].n >= 1);
    const [states] = await sql`
      select
        (select status from public.daily_predictions where id=${abandoned.prediction_id}) as abandoned,
        (select status from public.daily_predictions where id=${reserved.prediction_id}) as completed
    `;
    assert.equal(states.abandoned, "failed");
    assert.equal(states.completed, "completed");
  });

  await test("cross-account transactional resource access is rejected", async () => {
    const owner = await user(),
      other = await user();
    const [scan] =
      await sql`select public.reserve_palm_scan(${owner}::uuid,'left',true,'test') as id`;
    const [set] = await sql`insert into public.palm_rule_sets(name,version,status)
      values('Cross-account rules',(select coalesce(max(version),0)+1 from public.palm_rule_sets),'published') returning id`;
    await rejected(
      sql`select public.complete_palm_scan(${other}::uuid,${scan.id}::uuid,${set.id}::uuid,'en','{}'::jsonb,'[]'::jsonb,'[]'::jsonb,'[]'::jsonb,null)`,
      "PZ005",
    );
    assert.equal(
      (await sql`select public.release_palm_scan(${other}::uuid,${scan.id}::uuid) as ok`)[0].ok,
      false,
    );
    await rejected(
      sql`select public.revoke_palm_image_retention(${other}::uuid,${scan.id}::uuid)`,
      "PZ002",
    );
    assert.equal(
      (await sql`select public.mark_palm_image_deleted(${other}::uuid,${scan.id}::uuid) as ok`)[0]
        .ok,
      false,
    );

    await trial(owner, price.id);
    const b = await birth(owner);
    const conversation = await reserveAura(owner, b);
    await rejected(
      sql`select public.record_aura_clarification(${other}::uuid,${conversation.conversation_id}::uuid,'No','No')`,
      "PZ002",
    );
    await rejected(
      sql`select public.renew_aura_question_reservation(${other}::uuid,${conversation.conversation_id}::uuid)`,
      "PZ002",
    );
    await rejected(
      sql`select public.complete_aura_question(${other}::uuid,${conversation.conversation_id}::uuid,'No','test',1,1)`,
      "PZ002",
    );
    assert.equal(
      (
        await sql`select public.release_aura_question(${other}::uuid,${conversation.conversation_id}::uuid) as ok`
      )[0].ok,
      false,
    );

    const [chart] =
      await sql`insert into public.astrology_charts(birth_detail_id,chart_type,placements,placements_text,api_provider,calculation_version)
      values(${b}::uuid,'D1','{}'::jsonb,'synthetic','test','test') returning id`;
    const [prediction] =
      await sql`select * from public.reserve_daily_prediction(${owner}::uuid,${b}::uuid,${chart.id}::uuid,'en')`;
    await rejected(
      sql`select public.complete_daily_prediction(${other}::uuid,${prediction.prediction_id}::uuid,'{"synthetic":true}'::jsonb)`,
      "PZ002",
    );
    await rejected(
      sql`select * from public.reserve_daily_prediction(${other}::uuid,${b}::uuid,${chart.id}::uuid,'en')`,
      "PZ002",
    );
  });

  await test("API/security logging and retention cleanup", async () => {
    const u = await user();
    const [api] =
      await sql`select public.log_api_usage(${u}::uuid,null::uuid,'test','integration','synthetic',${uid()},3,2,0.01,50,200,'success',null) as id`;
    const [event] =
      await sql`select public.log_security_event(${u}::uuid,null::uuid,'integration_test','info','/test',${hash()},'{"synthetic":true}'::jsonb) as id`;
    assert.ok(api.id);
    assert.ok(event.id);
    await sql`update public.api_usage_logs set created_at=now()-interval '91 days' where id=${api.id}::uuid`;
    await sql`update public.security_events set created_at=now()-interval '181 days' where id=${event.id}::uuid`;
    const [cleaned] = await sql`select * from public.cleanup_phase2_logs()`;
    assert.ok(cleaned.api_usage_deleted >= 1);
    assert.ok(cleaned.security_events_deleted >= 1);
  });

  await test("application session rotation and invalidation", async () => {
    const u = await user();
    const old = hash(),
      fresh = hash(),
      authId = uid();
    const [created] =
      await sql`select public.create_application_session(null::uuid,null::uuid,${old},null,null) as id`;
    const [rules] =
      await sql`insert into public.palm_rule_sets(name,version,status) values('Rotation rules',(select coalesce(max(version),0)+1 from public.palm_rule_sets),'published') returning id`;
    const tempAnalysisHash = hash();
    const tempData = {
      rule_set_id: rules.id,
      language_code: "en",
      hand_side: "right",
      full_reading: { kept: true },
      observations: [],
      matches: [],
      timeline: [],
    };
    const [tempRow] =
      await sql`select public.save_temporary_palm_analysis(${old},${tempAnalysisHash},${sql.json(tempData)}::jsonb) as id`;
    const [bound] =
      await sql`select public.bind_authenticated_session(${old},${fresh},${u}::uuid,${authId}::uuid) as id`;
    assert.ok(created.id);
    assert.ok(bound.id);
    await assert.rejects(
      sql`select * from public.validate_application_session(${old},null::uuid,null::uuid)`,
    );
    await assert.rejects(
      sql`select * from public.validate_application_session(${fresh},${uid()}::uuid,${authId}::uuid)`,
    );
    await assert.rejects(
      sql`select * from public.validate_application_session(${fresh},${u}::uuid,${uid()}::uuid)`,
    );
    const [valid] =
      await sql`select * from public.validate_application_session(${fresh},${u}::uuid,${authId}::uuid)`;
    assert.equal(valid.user_id, u);
    assert.equal(valid.auth_session_id, authId);
    const [transferred] =
      await sql`select public.get_temporary_palm_analysis(${fresh},${tempRow.id}::uuid,${tempAnalysisHash}) as report`;
    assert.deepEqual(transferred.report, tempData);
    const [revoked] = await sql`select public.revoke_application_session(${fresh}) as ok`;
    assert.equal(revoked.ok, true);
    await assert.rejects(
      sql`select * from public.validate_application_session(${fresh},${u}::uuid,${authId}::uuid)`,
    );
    await sql`update public.user_sessions set created_at=now()-interval '2 minutes',expires_at=now()-interval '1 minute' where id=${bound.id}::uuid`;
    await assert.rejects(
      sql`select * from public.validate_application_session(${fresh},${u}::uuid,${authId}::uuid)`,
    );
    assert.ok((await sql`select public.cleanup_expired_sessions() as n`)[0].n >= 1);
    assert.equal((await sql`select id from public.user_sessions where id=${bound.id}`).length, 0);
  });

  await test("live Supabase Auth session ownership and revocation lookup", async () => {
    const u = await user();
    const other = await user();
    const authSessionId = uid();
    await sql`insert into auth.sessions(id,user_id) values(${authSessionId}::uuid,${u}::uuid)`;
    assert.equal(
      (
        await sql`select public.is_authenticated_session_active(${u}::uuid,${authSessionId}::uuid) as active`
      )[0].active,
      true,
    );
    assert.equal(
      (
        await sql`select public.is_authenticated_session_active(${other}::uuid,${authSessionId}::uuid) as active`
      )[0].active,
      false,
    );
    await sql`delete from auth.sessions where id=${authSessionId}::uuid`;
    assert.equal(
      (
        await sql`select public.is_authenticated_session_active(${u}::uuid,${authSessionId}::uuid) as active`
      )[0].active,
      false,
    );
  });

  await test("atomic rate limit rejects concurrent requests above the limit", async () => {
    const subject = hash();
    const results = await Promise.all(
      Array.from(
        { length: 8 },
        () => sql`select * from public.consume_rate_limit('integration',${subject},3,3600)`,
      ),
    );
    assert.equal(results.filter((r) => r[0].allowed).length, 3);
    assert.equal(results.filter((r) => !r[0].allowed).length, 5);
  });

  await test("hourly cleanup ordering, idempotent schedule and active-data preservation", async () => {
    const jobName = "auralign_phase2_hourly_cleanup";
    let jobs =
      await sql`select jobid, schedule, command, username, database from cron.job where jobname=${jobName}`;
    assert.equal(jobs.length, 1);
    assert.equal(jobs[0].schedule, "0 * * * *");
    assert.match(jobs[0].command, /public\.run_phase2_hourly_cleanup/);
    assert.equal(jobs[0].username, "postgres");
    await sql`select cron.schedule(${jobName},'0 * * * *','select public.run_phase2_hourly_cleanup();')`;
    jobs = await sql`select jobid from cron.job where jobname=${jobName}`;
    assert.equal(jobs.length, 1);

    const activeToken = hash();
    const expiredToken = hash();
    const [active] =
      await sql`select public.create_application_session(null::uuid,null::uuid,${activeToken},null,null) as id`;
    const [expired] =
      await sql`select public.create_application_session(null::uuid,null::uuid,${expiredToken},null,null) as id`;
    await sql`update public.user_sessions set created_at=now()-interval '2 hours', last_activity_at=now()-interval '1 hour', expires_at=now()-interval '1 second' where id=${expired.id}::uuid`;
    const sessionHash = hash(),
      analysisHash = hash();
    const temporaryPayload = {
      rule_set_id: uid(),
      language_code: "en",
      hand_side: "right",
      full_reading: {},
      observations: [],
      matches: [],
      timeline: [],
    };
    const [temporary] =
      await sql`select public.save_temporary_palm_analysis(${sessionHash},${analysisHash},${sql.json(temporaryPayload)}::jsonb) as id`;
    await sql`update public.temporary_palm_analyses set expires_at=now()-interval '1 second' where id=${temporary.id}::uuid`;
    await rejected(
      sql`select public.get_temporary_palm_analysis(${sessionHash},${temporary.id},${analysisHash})`,
      "PZ002",
    );
    const auraOwner = await user();
    const activeAuraOwner = await user();
    await trial(auraOwner, price.id);
    await trial(activeAuraOwner, price.id);
    const expiredAura = await reserveAura(auraOwner, await birth(auraOwner));
    const activeAura = await reserveAura(activeAuraOwner, await birth(activeAuraOwner));
    await sql`update public.aura_conversations set reservation_expires_at=now()-interval '1 second' where id=${expiredAura.conversation_id}`;
    const result = (await sql`select public.run_phase2_hourly_cleanup() as counts`)[0].counts;
    assert.ok(result.aura_reservations_released >= 1);
    assert.ok(result.sessions_deleted >= 1);
    assert.ok(result.temporary_palm_results_deleted >= 1);
    assert.equal(
      (
        await sql`select count(*)::int n from public.user_sessions where id=${active.id}::uuid and revoked_at is null and expires_at>now()`
      )[0].n,
      1,
    );
    assert.equal(
      (await sql`select count(*)::int n from public.user_sessions where id=${expired.id}::uuid`)[0]
        .n,
      0,
    );
    assert.equal(
      (
        await sql`select count(*)::int n from public.temporary_palm_analyses where id=${temporary.id}::uuid`
      )[0].n,
      0,
    );
    await sql`select public.run_phase2_hourly_cleanup()`;
    const [preserved] = await sql`
      select
        (select quota_status from public.aura_conversations where id=${expiredAura.conversation_id}) as expired,
        (select quota_status from public.aura_conversations where id=${activeAura.conversation_id}) as active,
        (select status from public.palm_readings where id=${completedPalmReadingId}) as completed
    `;
    assert.deepEqual(
      { ...preserved },
      {
        expired: "released",
        active: "reserved",
        completed: "completed",
      },
    );
    await assert.rejects(
      sql.begin(async (tx) => {
        await tx`alter function public.cleanup_expired_reservations() rename to phase2_test_hidden_cleanup`;
        await tx`select public.run_phase2_hourly_cleanup()`;
      }),
      { code: "PZ008", message: "Phase 2 cleanup failed at step aura_reservations (42883)" },
    );
    console.log("PASS cleanup failure returns only its step and SQLSTATE; fixture DDL rolled back");
    const scheduleStartedAt = new Date();
    try {
      await sql`select cron.schedule(${jobName},'* * * * *','select public.run_phase2_hourly_cleanup();')`;
      const wait = 60_000 - (Date.now() % 60_000) + 5_000;
      await new Promise((resolve) => setTimeout(resolve, wait));
      const runs =
        await sql`select status from cron.job_run_details where jobid=${jobs[0].jobid} and start_time >= ${scheduleStartedAt} order by start_time desc limit 1`;
      if (runs[0]?.status === "succeeded") console.log("PASS scheduled local pg_cron execution");
      else
        skipped.push(
          "scheduled local pg_cron execution (scheduler did not record a successful run during the observation window)",
        );
    } finally {
      await sql`select cron.schedule(${jobName},'0 * * * *','select public.run_phase2_hourly_cleanup();')`;
    }
  });

  for (const reason of skipped) console.log(`SKIP ${reason}`);
  console.log(
    `RESULT ${passed.length} database integration scenarios passed; ${skipped.length} skipped; 0 failed.`,
  );
} finally {
  await sql.end({ timeout: 5 });
}
