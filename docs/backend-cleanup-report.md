# Backend cleanup report

Date: 2026-10-30 (Africa/Cairo). Work was performed on the existing `develop`
branch, with unrelated working-tree changes preserved.

## Test results

Every row is an actual full `npm test` run (`node --test`). Phase-specific raw
output is retained locally in the ignored `.tmp/cleanup-*.log` files. All counts
include the pre-existing untracked scheduler test present at baseline.

| Stage | Total | Passed | Failed | Skipped | Passed vs baseline |
| --- | ---: | ---: | ---: | ---: | ---: |
| Baseline, sandbox | 457 | 452 | 1 | 4 | — |
| Baseline, unrestricted | 457 | 453 | 0 | 4 | 0 |
| Phase 1 | 457 | 453 | 0 | 4 | 0 |
| Phase 2 | 459 | 455 | 0 | 4 | +2 |
| Phase 3 | 463 | 459 | 0 | 4 | +6 |
| Phase 4 | 463 | 459 | 0 | 4 | +6 |
| Phase 5 | 466 | 462 | 0 | 4 | +9 |
| Phase 6 | 466 | 462 | 0 | 4 | +9 |

The sandbox baseline's failure was `Swagger HTTP endpoints serve the maintained
contract without database startup` (`fetch failed` against localhost). It passed
outside the sandbox; subsequent full suites used that same unrestricted context.
No phase introduced an unresolved test failure. Swagger quality tests passed.

Four integration tests remained skipped throughout:

- `tests/imageMongo.integration.test.js`: requires `IMAGE_TEST_MONGODB_URI`.
- `tests/notionContent.integration.test.js`: requires `NOTION_LINK_TEST_MONGODB_URI`.
- `tests/notionLinking.integration.test.js`: requires `NOTION_LINK_TEST_MONGODB_URI`.
- `tests/ticktickCredentialIndex.integration.test.js`: requires `TICKTICK_LINK_TEST_MONGODB_URI`.

No live MongoDB transaction/index, R2 upload, Google login, Notion or TickTick
provider exchange was exercised. Passing mocked tests do not establish those
external integrations work in a deployed environment.

## Phase 0: inspection

Inspected actual routes, controllers, services, startup, tests and helper imports.
Searched references across source, tests, scripts, Swagger, extension, documentation
and the generated repository snapshot before removal/moves. The flow found was
`Server.js -> index.js -> Routes`, with content saves through
`Controllers/contentControl.js -> contentService -> Models`, followed by independent
post-commit dispatch. OAuth, settings and Telegram previously handled application
operations inline. The final flow is documented in `ARCHITECTURE.md`.

## Phase 1: dead code

Edited `Controllers/contentControl.js`, `Routes/contentRoute.js`, and
`utils/ticktick.js` (subsequently moved). Removed `getAllContents`, the empty
`getAllProject` stub, the unused export/commented route and the obsolete commented
controller implementation. Removed commented TickTick project helper implementations.
No live caller existed; other dead-handler references were in `repomix-output.xml`,
which was already modified and is retained as a historical generated snapshot.

Active content save, authenticated-user equality checks, content reads and tag
sorting were retained. Exported helper APIs outside the explicitly removed dead
handler were preserved. No other uncertain helper/export was deleted. In particular,
`utils/errorHandler.js` remains because middleware imports it; exported strict/API
limiters remain available even though they are not mounted.

## Phase 2: content routes

Edited `Routes/contentRoute.js`; added `Controllers/contentIntegrationControl.js`,
`services/ticktickProjectService.js` and `tests/contentRouteCharacterization.test.js`.
The route now wires controller functions through `asyncHandler` without Model,
provider utility or service imports. The project service has injectable dependencies
and a default instance; the controller retains exact validation and HTTP mapping.

The two characterization tests passed before and after extraction. They cover
project validation before lookup, token-owner lookup, 401/400/201 and success bodies,
provider errors, non-string name failure, no-options sync validation, owner arguments,
no-store headers, known error codes and 503 fallbacks. Service results distinguish
missing credentials from successful provider data, including null/empty payloads.

## Phase 3: remaining target routes

Each route was committed separately:

- `Routes/googleAuthRoute.js` -> new `services/googleAuthService.js`.
  Existing `createGoogleAuthRouter` and default exports remain. Related Google,
  auth-identity and connected-account checks: **55 passed, 0 failed, 0 skipped**.
- `Routes/ticktickRoute.js` -> new `services/ticktickAuthService.js`.
  Existing default router remains; an injectable router factory was added.
  Related characterization/linking/credential checks: **40 passed, 0 failed,
  0 skipped**. Raw callback exception/stack logging was replaced with a fixed
  classification message to avoid logging provider credentials; HTTP error bodies
  retain their prior behavior.
- `Routes/userRoute.js` -> new `services/userSettingsService.js`.
  Validation and response mapping remain in the route. Model operations and
  preference projection moved into an injectable service. Characterization run:
  **4 passed, 0 failed, 0 skipped** (shared route test file).
- `Routes/telegramRoute.js` -> new `services/telegramWebhookService.js`.
  Timing-safe secret checks and update processing return status outcomes to the
  route. Bot identity/startup are unchanged. Characterization run:
  **4 passed, 0 failed, 0 skipped** (same shared file).

Added `tests/routeCharacterization.test.js` before these extractions; the combined
pre-extraction Google/linking/characterization run had **73 passed, 0 failed,
0 skipped**. Coverage includes authenticated settings ownership, original upsert
options and defaults, validation before writes, Telegram missing/wrong/matching
secrets and processing errors, and legacy OAuth parameter/consumed-state rejection.
Existing tests cover the OAuth identity, nonce, PKCE, redirect and linking cases.
All four target routes were extracted; no partial extraction was necessary.
OAuth service outcomes retain status/body/redirect metadata for compatibility.

## Phase 4: helper organization

All **17** moves used `git mv`. Contents were preserved apart from import-path
updates. Capitalized directories and `Server.js` retained their names.

| Old path | New path |
| --- | --- |
| `utils/notionApi.js` | `integrations/notion/notionApi.js` |
| `utils/notionContentBlocks.js` | `integrations/notion/notionContentBlocks.js` |
| `utils/notionErrors.js` | `integrations/notion/notionErrors.js` |
| `utils/notionLinkOAuth.js` | `integrations/notion/notionLinkOAuth.js` |
| `utils/ticktick.js` | `integrations/ticktick/ticktick.js` |
| `utils/ticktickLinkOAuth.js` | `integrations/ticktick/ticktickLinkOAuth.js` |
| `utils/ticktickCredentialFingerprint.js` | `integrations/ticktick/ticktickCredentialFingerprint.js` |
| `utils/weeklyEmail.js` | `jobs/weeklyEmail.js` |
| `utils/weeklyQuiz.js` | `jobs/weeklyQuiz.js` |
| `utils/imageCleanup.js` | `jobs/imageCleanup.js` |
| `utils/telegramBot.js` | `jobs/telegramBot.js` |
| `utils/jwt.js` | `auth/jwt.js` |
| `utils/googleOAuth.js` | `auth/googleOAuth.js` |
| `utils/providerTokenEncryption.js` | `auth/providerTokenEncryption.js` |
| `utils/email.js` | `mail/email.js` |
| `utils/emailTemplate.js` | `mail/emailTemplate.js` |
| `utils/generativeAI.js` | `ai/generativeAI.js` |

Import/reference updates outside the moved files:

- `Server.js`
- `Routes/notionContentRoute.js`
- `services/contentService.js`
- `services/googleAuthService.js`
- `services/notionContentService.js`
- `services/notionCredentials.js`
- `services/notionDestinationService.js`
- `services/notionImageService.js`
- `services/notionLinkService.js`
- `services/postContentCreationService.js`
- `services/telegramWebhookService.js`
- `services/ticktickAuthService.js`
- `services/ticktickContentService.js`
- `services/ticktickCredentials.js`
- `services/ticktickLinkService.js`
- `services/ticktickProjectService.js`
- `services/weeklyEmailService.js`
- `services/weeklyQuizService.js`
- `validators/notionValidator.js`
- `tests/contentSaving.test.js`
- `tests/googleAuth.test.js`
- `tests/imageCleanupScheduler.test.js`
- `tests/notionContent.integration.test.js`
- `tests/notionContent.test.js`
- `tests/notionImageApi.test.js`
- `tests/notionImages.test.js`
- `tests/notionLinking.test.js`
- `tests/providerTokenEncryption.test.js`
- `tests/routeCharacterization.test.js`
- `tests/ticktickCredentialFingerprint.test.js`
- `tests/ticktickLinking.test.js`
- `tests/helpers/notionContentFixture.js`
- `scripts/format-content.py`

The scheduler test above was already untracked; only its import path was updated,
and it remains untracked. Pre-existing edits to `utils/imageCleanup.js` were carried
to `jobs/imageCleanup.js` and left **unstaged**, outside the move commit. The move
commit preserves its original tracked content. Worker startup call order remains
Telegram -> image cleanup -> weekly email -> weekly quiz -> HTTP listen.

No circular import or failing mock required skipping a move. Generic helpers remain
in `utils/`. Historical docs and `repomix-output.xml` retain old paths; they are not
live module imports. `middleware/requireAuth.js` needed no edit: it imports the
`jsonwebtoken` package directly. No extension or Swagger source was edited.

## Phase 5: opt-in limiting

Edited `middleware/rateLimiter.js`, `index.js`, and `PRODUCTION_SETUP.md`; added
`tests/rateLimiter.test.js`. `RATE_LIMIT_ENABLED=true` is evaluated at application
setup; unset/other values leave limiting off. General budget: 100 requests per IP
per 15 minutes. OAuth budget: 30 per IP per 15 minutes, shared across Google/legacy
TickTick auth and both providers' link/callback paths. Provider status/destination/
content operations use the general budget. Strict/API exports are retained unused.

Real localhost HTTP tests prove default-off behavior, general/auth 429 responses,
shared OAuth limits, and that 120 consecutive sync-status polls consume no general
budget. Polling still succeeds after general exhaustion, including Express's case
and trailing-slash variations. Authentication is unchanged. Tests exercise the same
installer used by `index.js` with fixture response handlers; they do not call live
providers or authenticate a real extension session. Counters are process-local;
proxy trust and distributed limit storage were not changed.

## Phase 6: architecture and final verification

Added `ARCHITECTURE.md` and this report. Final diff review also normalized the
trailing blank line in `Controllers/contentControl.js` and indentation in
`services/ticktickAuthService.js` (whitespace only), followed by a full-suite rerun.
The guide covers folder boundaries, save
transactions and image attachment, independent post-commit provider dispatch,
polling/retries, Google login versus integration linking, encrypted tokens and legacy
compatibility, startup order and contributor rules.

## Verified versus inspected; remaining uncertainty

- **Test-verified:** the full results above, Swagger route-contract checks, existing
  ownership/linking/sync tests, the new characterization checks and localhost limiter
  behavior. The new tests passed before their respective handler extractions.
- **Inspected:** startup order and scheduling module contents, unchanged model files
  and Swagger content, export preservation, import resolution, and the absence of
  live callers for removed code. No real server startup was performed because it
  would connect MongoDB and start external workers.
- **Not established:** live provider behavior, production credentials/deployment,
  skipped MongoDB integration scenarios, or an exhaustive proof of identical behavior
  for every possible input. No response behavior difference was identified by the
  checks performed. Limiter behavior changes only when explicitly enabled; the
  legacy TickTick callback's safer logging is an intentional non-HTTP change.
- Post-commit sync remains best-effort rather than a durable queue. A restart between
  commit and dispatch can lose an automatic attempt until a user retries. An outbox/
  durable dispatch mechanism was not added.
- Existing `contentService` and several older services still use direct imports;
  converting every service to factories was outside this cleanup. Existing content
  read controller queries also remain. Exported APIs of moved modules are preserved
  at their new paths; all live repository imports were updated.
- Unrelated frontend, UI verification scripts, existing documentation and generated
  snapshot changes were left uncommitted. Scheduler edits remain unstaged at their
  new location. No schemas/indexes, extension files, or Swagger content were changed
  by this task. No uncertain dead exports were removed.

## Commits

- `f09512c` refactor: remove unused content handlers and obsolete code
- `06e7ce3` refactor: extract content integration handlers and project service
- `f477438` refactor: extract injectable Google OAuth operations
- `d854024` refactor: extract injectable legacy TickTick OAuth operations
- `845799b` refactor: extract injectable user settings persistence
- `f793787` refactor: extract Telegram webhook validation and processing
- `f2bc768` refactor: group integrations auth jobs mail and AI modules
- `2019736` feat: add opt-in rate limits with sync polling exemption

The documentation commit follows these phase commits.
