# Roadmap

## Phase 2: transactional backend and security

- [x] Implement the 31 approved transactional business functions and grants in versioned local migrations; preserve the two-stage migration order after the four existing production versions.
- [x] Add verified server identity using Supabase `getClaims`, `getUser`, and the signed `(user_id, session_id)` association in `auth.sessions` through a narrow service-only RPC. No direct Auth schema table grants.
- [x] Add optional/required identity and application-session middleware, ownership/entitlement helpers, secure cookie lifecycle, registration rotation, and local sign-out handling.
- [x] Protect palm endpoints; add separate consent, anonymous 24-hour temporary results, session-bound retrieval, one-time transactionally consistent attachment, and no persistent anonymous image payload.
- [x] Add History-to-Aura source mapping without changing source for resumed conversations.
- [x] Add hourly Supabase Cron cleanup migration using existing log retention rules; the named job is idempotent and restricted to `postgres`.
- [x] Add local database guard, local Auth integration script, 22 PostgreSQL scenarios, Auth/session tests, and generated database TypeScript types.
- [x] Independently rehearsed four baseline migrations followed by three pending migrations on a clean disposable stack. Verified 34 RLS-enabled public tables and 34 named Phase 2 functions on the guarded integration target.
- [x] Added a development-only `/dev/auth-test` route and Playwright harness using existing Supabase Auth/session middleware, local-only synthetic identities, cookies, temporary palm results, rotation/replay, expiry/revocation, and Origin checks. Production build output scan confirms route/action markers are absent.
- [x] Current Phase 2D unit verification: 75 Vitest tests passed; TypeScript validation, production build, production-route exclusion scan, and changed-file ESLint passed.
- [x] Independently reran all five local Playwright scenarios successfully, including browser refresh, cookie clearing, and cross-origin rejection. Production Secure cookie behavior remains unit-tested.
- [ ] Repository-wide lint still reports 63 errors and 6 warnings in pre-existing prototype/UI code. The Phase 2D and security-focused lint set passes.
- [x] Refresh transactional completion, database validation, deployment readiness and Phase 2D authentication/cleanup reports.
- [ ] Refresh production's read-only schema, migration, grant, index-precondition and extension checks before a deployment window. Previous verified snapshot reported 32 existing public tables, all RLS-enabled, and four applied migrations; it was not re-queried during Phase 2D.
- [ ] Wire birth/onboarding, Aura, prediction, palm image-retention, logging and real History backend handlers as those application flows are implemented. Do not expose generic RPC proxies.
- [ ] Complete production auth integration, full route guards, and History entitlement checks. Resolve anonymous paid-analysis abuse protection and Git index secret-file hygiene before release.
- [ ] Production deployment remains **NOT DEPLOYED** and requires explicit approval. Pending order: `20261122140100_phase2_core_sessions_birth_palm.sql`, `20261122140200_phase2_entitlements_aura_predictions.sql`, then `20261123090000_phase2d_auth_cleanup.sql`.

## Phase 2E: production preflight and repository security

- [x] Remove sensitive env and generated local state from the Git index without changing working copies. Inspect local Git objects for commits and scan available archives.
- [x] Fix the React Hooks lint violation and verify changed-file lint. Repository-wide lint has 62 unrelated formatting errors and six UI warnings.
- [x] Disable paid anonymous palm submission at the authenticated RPC boundary. Preserve authorized temporary-result lookup and attachment.
- [x] Rerun the isolated verification suites, including 75 unit tests, 22 PostgreSQL scenarios, six browser scenarios, scheduled Cron and both migration rehearsals.
- [x] Read-only production preflight verified four applied migrations, 32 RLS tables, zero relevant predicate duplicates, and available but uninstalled pg_cron.
- [ ] **Production NO-GO.** Establish and rehearse an approved recovery point. Reconfirm the deployer and managed Cron permissions and obtain explicit approval before any production change.
- [ ] Approve and implement trusted gateway abuse limits before reopening paid anonymous palm analysis. Full application launch, production OAuth, real History guards and Stripe remain pending.

See the [production preflight](docs/reports/phase2e-production-preflight.md) and [deployment runbook](docs/reports/phase2e-production-deployment-runbook.md).

## Existing screen work

- [x] Aura: assume 10 questions already used; block Send/Enter and show a Profile renewal error before answering.
- [x] History page: remove the "AURA" label and the "X messages" line from each entry.
- [x] History page: remove the "Sample conversations" label.
- [x] History page: confirm no console/hydration errors after the edits.
- [x] Rename "History" to "Aura Chat History" (page heading + bottom menu label).
- [x] Birth details: middle section scrollable, "Create my chart" pinned to the bottom.
- [x] Birth details: validate the three details when the user forgets to fill one in.
- [x] Birth details: swap the order of the Time of birth and Place of birth sections.
- [x] Birth details: time of birth in HH : MM : SS.
- [x] Birth details: type the date and time without typing the / and : separators yourself.
- [x] Birth details: "Create my chart" leads to the Cosmic screen.
- [x] Cosmic: middle section scrollable, headline and bottom menu stay fixed.
- [x] Today: middle section scrollable, headline and bottom menu stay fixed, date shown as a gold pill at the top.
- [x] AURA: "Ask Aura" pill at the top like the Cosmic label; logo icon and large AURA title removed.
- [x] History: "Aura History" pill at the top like the Cosmic label; AURALIGN eyebrow removed, heading renamed to Aura History.
- [x] Aura Pro package screen: $4.99 introductory price (50% off $9.99), limited-time banner, included services list, pinned "Get Aura Pro" button.
- [x] Aura Packages: radio-style package picker (ready for more packages), "Subscribe" button, pill renamed "Aura Packages", headline "Your whole sky.", limited-time banner removed.
- [x] Payment screen: order summary with $0 due today, Card (Stripe) / PayPal / Apple Pay / Google Pay options, card form, pinned "Start free trial" button; Subscribe leads here.

## Today prediction integration

- [x] Inspect the local Today schema and published daily prompt. Confirm all 187 palmistry knowledge records.
- [x] Implement and test server-clock timezone conversion, weekday lords, documented Dasha normalization and structured prediction validation.
- [x] Approve and apply the Today reservation and persistence migration locally. Publish the corrected daily prompt as version 2 with the configured Luna model.
- [x] Wire Today to its authenticated server workflow and replace the sample cards. Cover cached results, the reservation handoff, and priority rendering with mocked dependencies.
- [ ] Run isolated database scenarios for SQL concurrency, date rollover, timezone-change limits and retry behavior.
- [x] Verify approved live local generation and persistence. Confirm three browser-rendered priorities, local deeper reading, and zero additional provider calls after refresh.

See the [Today implementation checkpoint](docs/reports/today-implementation-checkpoint.md).

## Phase 17: Palmistry v5

- [x] 17B ? Require explicit v5 selection, restrict draft access to the approved local development target, and validate the paginated catalogue before consuming analysis quota. Retain existing paid-inference rate limits.
- [x] Read-only local REST verification loaded draft v5 with 194 eligible features, 194 active individual rules, four active compounds, ten conditions, one symbolic stage rule, and zero numerical scales. The repository still contains 550 knowledge rows, and all six result tables are empty.
- [x] Phase 17B verification passed with 83 tests across 13 files, TypeScript no-emit, and ESLint on the changed TypeScript files. Verification made no paid API calls.
- [x] 17C ? Implement bounded Sharp decoding and catalogue-driven v5 visual assessment on the approved local development stack. The preview returns evidence without creating readings, temporary analyses, or image records.
- [x] Phase 17C verification passed with 121 tests across 15 files, TypeScript no-emit, and ESLint on changed TypeScript. Read-only verification confirmed 550 knowledge records and six empty result tables. No paid calls were made.
- [x] 17C.1 ? Compact the model catalogue without changing its 194 feature codes or criteria. Add the hand-relative anatomical glossary, observation scope, and structural line-instance and visibility checks. Regenerate the review request.
- [x] Phase 17C.1 verification passed with 127 tests across 15 files, TypeScript no-emit, ESLint on changed code, and the Windows ARM64 Sharp smoke test. The local catalogue remained at 550 records and all six result tables remained empty.
- [ ] Require the Sharp smoke test inside the final Linux amd64 image before any future Cloud Run deployment.
- [ ] Validate real-image accuracy on independently labelled examples after the v5 interpretation pipeline is complete. Native decoder deployment compatibility remains unverified.
- [x] 17D ? Validate all 194 reviewed feature scopes before matching, with deterministic confidence, visibility, duplicate, conflict, and overlap decisions in the local preview. Export the validation policy and feature audit.
- [x] Phase 17D verification passed with 165 tests across 16 files, TypeScript no-emit, changed-file ESLint, and the Sharp smoke test. Read-only verification confirmed 550 knowledge records, six empty result tables, and an unchanged provider request.
- [x] 17E ? Match accepted positive evidence to exact active rule UUIDs in the local preview. Preserve source text, support, original confidence, duplicate provenance, and overlap without ranking or persistence.
- [x] Phase 17E verification passed with 373 tests across 17 files, TypeScript no-emit, changed-file ESLint, and the Sharp smoke test. Independently exercised all 194 live rules with synthetic observations. Read-only verification confirmed 550 knowledge records and six empty result tables.
- [x] 17F ? Evaluate active compound conditions from original accepted evidence after individual matching. Preserve original source text, condition diagnostics, priority and synthesis type, supporting UUIDs, and subset and overlap relationships.
- [x] Phase 17F verification passed with 408 tests across 18 files, TypeScript no-emit, changed-file ESLint, and the Sharp smoke test. Independently exercised four live compounds and ten missing-condition cases. The local catalogue remained at 550 records and all six result tables remained empty.
- [x] 17G ? Match the active symbolic stage to exact accepted feature and individual-rule evidence. Preserve source content and provenance with zero numerical scales and no timeline persistence.
- [x] Phase 17G verification passed with 433 tests across 19 files, TypeScript no-emit, changed-file ESLint, and the Sharp smoke test. Live synthetic checks verified the active stage, excluded both disabled rules, and confirmed 550 knowledge records and six empty result tables.
- [x] 17H: Synthesize reviewed source content for the local preview with explicit field decisions, evidence provenance, regional coverage, and optional symbolic stages. See the [Phase 17H report](docs/reports/phase17h-reading-synthesis.md).
- [x] 17I: Apply the approved local migration and integrate the versioned storage codec, signed-in and guest workflows, legacy retrieval, and Palm Analysis. The local persistence flag defaults off. See the [Phase 17I integration report](docs/reports/phase17i-persistence-integration.md).
- [x] 17J: Verify the integrated v5 experience with disposable Chromium, Auth, gateway and PostgreSQL regression tests. See the [Phase 17J review and remaining manual verification](docs/reports/phase17j-end-to-end-regression.md).
