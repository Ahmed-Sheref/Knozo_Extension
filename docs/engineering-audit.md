# Knozo engineering audit — 2026-11-27

## Baseline (before implementation)

Branch: `develop`, 10 commits ahead of `origin/develop`. Many pre-existing
modified and untracked files; staged removal of `repomix-output.xml` preserved.
No reset, stash, branch switch, production connection or deployment performed.

Architecture: Express 5 entry `Server.js` → `index.js`; Mongoose/Atlas content,
identities, encrypted connected accounts, OAuth state and web sessions; independent
TickTick and Notion services; best-effort in-process post-commit dispatch; MV3
detached popup; same-origin web library, search, pagination and Ask views.

Confirmed findings:

- Content re-save expires pending claims after three minutes and can clear the
  Notion state or reset TickTick to queued. This can duplicate external writes.
- TickTick logs raw provider responses and treats every 4xx as definitive,
  including request timeouts. Missing task acknowledgement must stay blocked.
- The destination validator rejects an omitted TickTick list despite the worker
  already supporting Inbox without listing projects.
- Notion specially exempts HTTP 529 from write uncertainty; ambiguous 4xx and
  malformed rejection bodies need conservative treatment.
- Detached popup ID is memory-only, and concurrent opens are not serialized.
- AI configuration throws during module import, disabling non-AI web features.
- OAuth response mocks lack Express `type`/`send`; older assertions reject
  intentional, validated failure redirects. Popup test expects a Side Panel.
- Generic error logging includes full error objects; content read errors disclose
  exception messages. Web font is absent from the CSP font allowlist.
- Default test discovery runs copied tests in `knozo-review-fixes/changed-files`.
- Root contains generated XML, obsolete patch installers, patches and README.txt
  instructions for an old installer. Backup versions differ and need preservation.

Initial `npm test`: 480 tests, 456 passed, 20 failed, 4 skipped. Includes copied
tests, missing AI key, obsolete expectations/mocks, local network restrictions,
Swagger route omissions, and a disposable MongoDB startup failure.

Potential risks requiring focused verification: transaction/read races during
re-save, partial Notion block/image recovery, conflicting destinations, concurrent
popup lifecycle events, UI navigation/history and explicit destination filtering.
No exactly-once guarantee is possible across independent external systems without
provider idempotency or reconciliation; uncertain work must stay quarantined.

Production checks: installed Mongoose 9.2.4 and MongoDB driver 7.1.0 require
Node >=20.19.0. Current tests run on Node 22.16.0; Node 20 itself is unverified.
The dispatcher is not a durable queue. Interrupted queued work needs an explicit
retry. A durable MongoDB outbox would require a separate migration/worker design;
Redis is not required or introduced. Review rate-limit opt-in and extension API
origin before deployment. No environment values are included in this report.

Atomic-claim design reference:
https://www.mongodb.com/docs/manual/core/write-operations-atomicity/

## Implemented fixes

- Content re-save never expires, releases or resets a pending, uncertain or partial
  provider operation. The transaction re-reads the owned record before changing it;
  a concurrent claim or newer record rejects the save. Content now uses Mongoose
  optimistic concurrency (`__v`); provider claims condition on the content version
  without being invalidated by independent provider metadata updates. Existing
  fields/records are retained; no data migration was run.
- TickTick rejects malformed synced acknowledgements; ambiguous HTTP responses,
  transport errors, malformed success and acknowledgement persistence failure
  keep the durable claim. Only recognized rejection codes for a limited set of
  statuses permit explicit retry. Unknown rejection formats are conservatively
  blocked. Inbox accepts omitted/null/empty project IDs and skips project listing.
- Notion validates structured rejection codes, preserves partial page identity and
  acknowledged block progress, and quarantines unrecognized/malformed writes.
  Hash, workspace and destination conflicts persist `NOTION_SYNC_CONFLICT`, disable
  the retry affordance and stay blocked pending reconciliation. A documented
  `529/service_overload` rejection is distinguished from an unrecognized 529.
  Reference: https://developers.notion.com/reference/status-codes
- Stale pending status reads show uncertainty after three minutes, while leaving
  durable state/claim intact so a late acknowledgement can still complete safely.
- Local persistence still commits before independent best-effort provider dispatch.
  Selected tags replace removed tags. Original text and existing provider copies
  remain protected. No Redis, durable queue or additional server process was added.
- Detached popup opens are serialized, IDs persist in session/local storage, and
  recovery validates extension URL and window type before focusing. Open windows
  can also be discovered after storage loss. Closing, stale IDs, worker restart,
  browser restart, extension reload and failed creation have regression coverage.
- Optional AI initializes lazily; missing configuration cannot prevent local save
  or web startup. Provider, generic error, database startup and email failure logs
  no longer emit full error payloads. Generic error HTTP statuses now work with
  operational errors and Mongoose errors independently of development mode.
- OAuth mocks implement chained `type`/`send`; tests verify sanitized HTML fallback
  and intentional validated 302 failure redirects. Correct production callback
  behavior was preserved. Google login still uses state, nonce and PKCE, and web
  sessions retain owner checks, expiration and HttpOnly/SameSite cookies.
- Web reload and history respect `#library`, including history entries with null
  state. Font CSP allows the existing local font. Ask stops before AI generation
  if retrieved search records disappear; sources contain only retrieved records.
- Compatible dependency fixes refreshed the lockfile (including Axios 1.21.1,
  Mongoose 9.13.1 and MongoDB driver 7.9.1). Removed unused Nodemailer, the old
  Google generative AI SDK and the `path` shim after reference checks; moved
  nodemon to development dependencies. No forced major upgrades were applied.

## Telegram retirement (explicitly requested during this audit)

Removed startup, webhook registration, weekly quiz scheduler, Telegram settings
endpoint, popup controls/handlers, API documentation and the Telegram SDK. Removed
149 SDK/transitive packages. Email delivery and optional locally generated quizzes
remain supported. Legacy MongoDB schema fields remain for compatibility; new
captures are not marked eligible for Telegram and new users default to delivery
disabled. No existing stored preferences, polls or content were deleted.

Removed from the active repository and preserved under `.tmp/retired-telegram/`:

| File | Reason |
| --- | --- |
| `jobs/telegramBot.js` | Retired bot client, registration and handlers |
| `jobs/weeklyQuiz.js` | Retired Telegram scheduler and poll listener |
| `services/weeklyQuizService.js` | Retired Telegram delivery/poll handling |
| `services/telegramWebhookService.js` | Retired webhook processing |
| `Routes/telegramRoute.js` | Retired public webhook route |
| `swagger/UI/telegram.docs.js` | Removed endpoint contract |
| `Models/QuizPoll.js` | No remaining runtime consumer; database collection untouched |

## Cleanup and preserved recovery material

The generated root `repomix-output.xml` was removed from disk; its already-staged
Git deletion was preserved. `.gitignore` now targets `/repomix-output*.xml`.

These root files were removed from the active tree and archived under
`.tmp/audit-recovery/` rather than permanently discarded:

| Files | Reason |
| --- | --- |
| `apply-knozo-final-audit.mjs`, `apply-knozo-fixes.mjs`, `apply-knozo-phase4.mjs`, `apply-knozo-round11.mjs`, `knozo-fixes.mjs`, `fix-knozo-extension-auth-tests.mjs` | Unreferenced one-time patch installers for older snapshots |
| `check-groq.mjs` | Unreferenced one-time diagnostic; not application/CI/test code |
| `knozo-dashboard-fixes.patch`, `knozo-dashboard-fixes-verified.patch`, `ticktick-5xx-fix.patch` | Old standalone patches; no patch applied |
| `knozo-review-fixes/` | Old patch bundle and copied tests; not an independent runnable project |
| `README.txt` | Only instructions for the archived old installer; no unique product/deployment information to merge |
| `.knozo-final-audit-backup/`, `.knozo-round11-backup/` | All 11 backup files differ from active versions; preserve unique recovery content |
| `extension.zip` | Old generated distribution; load current `extension/` instead |
| `test-run.log` | Historical generated test output |

The recovery manifest records 35 files with SHA-256 hashes and byte sizes.
`.tmp/` is ignored, so archived code/patches are neither deployed nor discovered as
tests. `npm test` now explicitly targets `tests/*.test.js`. Local dependencies were
not wiped. Existing branding/assets and historical documentation were retained
unless their removal was directly needed for Telegram retirement. Useful
`docs/web-library.md`, `docs/web-pagination.md`, `docs/web-search.md` and their
verification scripts remain. Unknown/unreferenced-looking assets were preserved
when removal was not proven safe. `.env` was never read, printed or modified.

## Files changed by this audit

This list describes audit edits, not ownership of all pre-existing working changes.

- Backend behavior: `Controllers/contentControl.js`, `Models/Content.js`,
  `Models/User.js`, `Server.js`, `index.js`, `Routes/userRoute.js`,
  `Routes/webRoute.js`, `services/contentService.js`,
  `services/contentSyncStatusService.js`, `services/ticktickContentService.js`,
  `services/notionContentService.js`, `services/userSettingsService.js`,
  `services/ticktickAuthService.js`, `services/weeklyEmailService.js`,
  `services/webAskService.js`, `integrations/notion/notionApi.js`,
  `validators/contentDestinations.js`, `ai/generativeAI.js`, `auth/jwt.js`,
  `utils/errorHandler.js`, `mail/email.js`.
- Extension/web: `extension/background.js`, `extension/popup.js`,
  `extension/popup.html`, `extension/manifest.json`, `web/app.js`.
- Contract/documentation/configuration: `.gitignore`, `package.json`,
  `package-lock.json`, `api-docs.js`, `swagger/UI/content.docs.js`,
  `swagger/UI/user.docs.js`, `swagger/UI/schemas.js`, `swagger/UI/swagger-ui.js`,
  `README.md`, `PRODUCTION_SETUP.md`, this report.
- Tests: `tests/contentSaving.test.js`, `tests/explicitDestinations.test.js`,
  `tests/extensionCaptureWindow.test.js`, `tests/extensionAuthUI.test.js`,
  `tests/notionContent.test.js`, `tests/notionLinking.test.js`,
  `tests/ticktickLinking.test.js`, `tests/routeCharacterization.test.js`,
  `tests/swaggerQuality.test.js`, `tests/imageMongo.integration.test.js`,
  `tests/auditSecurity.test.js`, `tests/providerClaims.integration.test.js`,
  `tests/webAsk.test.js`, `tests/helpers/disposableSearchMongo.js`,
  `tests/helpers/webFixture.js`.
- Verification: `scripts/verify-isolated-mongo.mjs`,
  `scripts/verify-web-library.mjs`, `scripts/verify-web-pagination.mjs`,
  `scripts/verify-web-search.mjs`, `scripts/verify-extension-ui.mjs`,
  `scripts/verify-fidelity-native.mjs`.
- Existing backend formatter normalized 20 files initially; changes in web auth,
  web session, link services, link routes, validators and post-creation dispatcher
  outside the behavior listed above were formatting only. Trailing whitespace in
  existing changed source (including `extension/v2-layout.js`) was cleaned.

## Actual verification results

| Check | Result |
| --- | --- |
| `npm test` | 555 tests: 551 passed, 0 failed, 4 optional database cases skipped |
| `npm run test:mongo` | All 4 skipped database cases separately passed on a fresh isolated loopback replica set |
| Real MongoDB TickTick claim/version test | Passed inside `npm test`; 10 concurrent requests create one mocked external task |
| `node scripts/verify-web-library.mjs` | 13 Chrome checks passed |
| `node scripts/verify-web-pagination.mjs` | 8 Chrome checks passed, including reload, Back/Forward and mobile |
| `node scripts/verify-web-search.mjs` | 10 Chrome checks passed against real isolated MongoDB, including actual destination filtering |
| Focused current extension Chrome smoke | Capture preserved raw text, respected disabled destinations, settings loaded with no Telegram or JavaScript errors |
| Syntax | 157 active JS/MJS files parsed; 50 changed tracked JS files passed `node --check` |
| `npm run format:backend:check` | 86 backend files, zero formatting changes needed |
| `git diff --check` | Passed; Windows line-ending conversion warnings are informational |
| `npm audit --omit=dev` | 0 production advisories after updates and Telegram removal (initially 21) |

Initial sandbox loopback/Chrome/Mongo failures were rerun with permission outside
the sandbox and passed. No tests loaded `.env`, used Atlas or wrote to real
TickTick/Notion accounts. Local MongoDB processes were shut down; temporary data
directories were retained for inspection. Browser screenshots remain under
`.tmp/web-library/`, `.tmp/web-pagination/`, `.tmp/web-search/` and `.tmp/knowvia-ui/`.

**Remaining failed optional check:** `scripts/verify-extension-ui.mjs` was run,
but its full legacy scenario set failed. It assumes the capture editor is initially
expanded, attempts to fill the now-readonly list combobox/hidden text area, expects
old Knowvia labels and rejects Inbox. It also reached a filechooser timeout. Some
draft/receipt expectations remain unverified by that broad harness. Its assertions
were not weakened or deleted to produce a green report; only missing current API
fixtures and retired Telegram selectors were adjusted. Current focused capture,
settings, authentication and window tests passed. Updating the full legacy browser
suite to current interactions remains follow-up work. `verify-fidelity-native.mjs`
was updated for absent Telegram elements but was not run; it requires an external
reference prototype. Live Chrome worker suspension in a real installed extension
was simulated in VM tests, not exercised by killing a real user's browser worker.

## Deployment limitations and recommendations

1. **Node.js 20 blocker:** the existing `google-auth-library@11.3.1` and locked
   `gaxios@8.3.1`, `gcp-metadata@9.2.2`, `google-logging-utils@2.1.0` declare
   Node >=22. Local tests used Node 22.16.0, matching current CI. Do not deploy this
   tree to Node 20 as-is. Choose a supported Node 22+ runtime or separately validate
   a Node-20-compatible Google auth dependency set. No VM/runtime changes were made.
2. Uncertain writes intentionally stay blocked. No automatic reconciliation or
   operator reconciliation endpoint was introduced; confirm provider state and
   destination/identity/progress before any controlled repair. Never clear claims
   or reset state merely to force a retry. This is duplicate prevention, not a
   promise of exactly-once delivery across MongoDB and two external systems.
3. Confirm the extension API origin before packaging: current shared configuration
   targets localhost. Production credentials, Nginx, VM settings and environment
   variables were deliberately unchanged. Rate limiting remains explicitly opt-in
   (`RATE_LIMIT_ENABLED=true`); web login and Ask have their own existing limits.
4. The post-commit dispatcher is best effort. A crash can leave queued work needing
   explicit dispatch. A future MongoDB outbox requires atomic insertion with the
   content transaction, a bounded worker, observability and reconciliation rules.
5. Broad legacy extension browser verification still needs modernization. Real
   provider OAuth and writes were mocked; no claim of live provider revalidation
   or production deployment is made. Existing user edits remain uncommitted.

## Commands to run next

From the repository on the supported runtime:

```powershell
node --version
npm test
npm run test:mongo
npm run format:backend:check
git diff --check
npm audit --omit=dev
node scripts/verify-web-library.mjs
node scripts/verify-web-pagination.mjs
node scripts/verify-web-search.mjs
git status --short --branch
```

`test:mongo` needs a local mongod binary (supported Windows install paths or
`/usr/bin/mongod`/`/usr/local/bin/mongod`); it creates its own isolated replica set.
Browser scripts need Playwright and Chrome; Playwright was already available from
the parent development workspace and was not added as a production dependency.
Review the working diff before committing. No deployment, push, production
database mutation or server configuration change was performed.
