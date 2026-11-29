# Backend architecture

This describes the implemented backend. It is not a production-readiness assessment.
Capitalized `Models/`, `Routes/`, `Controllers/`, and `Server.js` are intentional;
avoid case-only renames on Windows.

## Folder responsibilities

Backend JavaScript uses four spaces for indentation and opening braces on their
own line for functions and control-flow blocks. Keep imports and small objects or
destructured parameters on one line when they fit comfortably. Expand long
objects and queries, use explicit blocks for conditions, and prefer `if`/`else`
over nested ternaries. Keep short, readable expressions concise and separate
logical steps with a single blank line.

Run `npm run format:backend` to apply these conventions or
`npm run format:backend:check` to check them. The formatter checks the JavaScript
syntax tree before writing each file, allowing only layout changes, control-flow
braces, and explicit returns for arrow functions that return objects. Browser
extension files, generated bundles, and test fixtures are outside its scope.

| Location | Responsibility | Keep out |
| --- | --- | --- |
| `Server.js` | Connect MongoDB, start workers, listen for HTTP | Request handling and provider operations |
| `index.js` | Express parsing, logging, Swagger, optional limiting, router mounts, errors | Business logic and worker startup |
| `Routes/` | Paths, methods, authentication, input validation, response mapping | Model queries and provider clients |
| `Controllers/` | Content HTTP handlers and compatibility error mapping | Provider protocols and background scheduling |
| `services/` | Application operations, ownership, transactions, linking and sync orchestration | Express router registration |
| `Models/` | Mongoose schemas, indexes and persistence models | HTTP responses and external API calls |
| `integrations/notion/`, `integrations/ticktick/` | Provider API/OAuth clients, provider-specific mapping and errors | Application ownership policy |
| `auth/` | App JWTs, Google OAuth client, provider-token encryption | Router registration and application persistence |
| `jobs/` | Worker startup, scheduling and Telegram bot event handlers | HTTP endpoints |
| `mail/` | Mail delivery adapter and templates | Content persistence and cron registration |
| `ai/` | AI client, prompt and response parsing | Overwriting original captures or choosing owners |
| `middleware/` | Authentication, optional limits, request logging and HTTP errors | Domain workflows |
| `validators/` | Input and destination validation | Network calls and database writes |
| `utils/` | Small shared helpers: IDs, tags, parsing and error handling | Provider clients, jobs and feature services |
| `config/` | Shared configuration modules | Request handlers |
| `swagger/` | Maintained API contract and Swagger UI | Business logic |
| `tests/`, `scripts/` | Automated checks, fixtures and maintenance tooling | Runtime application features |
| `extension/` | Browser extension client | Backend services and secrets |
| `docs/` | Design notes and implementation reports | Executable runtime code |

### Validation boundaries

`validators/contentValidator.js`, `validators/imageValidator.js`, and
`validators/notionValidator.js` check input shape and local value constraints.
Invalid input throws an error carrying its existing HTTP status and message;
services call these validators directly. Notion ID and URL helpers return a
normalized value or `null` for callers that need to filter optional metadata.

`integrations/notion/notionDestinationValidation.js` checks provider search and
resource responses, validates destination schemas, and normalizes provider
metadata. It performs no network or database operations.

Services retain checks that depend on application state: ownership, connected
accounts, changed destinations, quotas, and atomic image claims. These checks
stay alongside their lookups and transactions so their ordering remains explicit.

## Saving content

1. `Server.js` imports the app from `index.js`. Once MongoDB connects, it starts
   workers and listens. `index.js` mounts `/api/v1/content` behind `requireAuth`.
   Authentication verifies the JWT and resolves its application user.
2. `Routes/contentRoute.js` maps `POST /` to
   `Controllers/contentControl.js:createContent`, wrapped in `asyncHandler`.
   The controller overwrites any body `userId` with `req.user.userId`.
3. `services/contentService.js` starts a session, validates content, loads the
   owner, validates destination intent, verifies selected Notion configuration
   and TickTick credentials, parses user tags/list input, and optionally obtains
   AI tags, summary and quiz. It validates any generated quiz. Explicit destination
   intent suppresses primary summary/tag AI; provider services retain their own
   delivery preparation. Original `rawText` is stored independently of AI output.
4. After preparation, the service starts a transaction, creates `Content` with
   destination intent and initial integration state, attaches owned image assets
   inside the transaction when requested, saves image metadata, and commits.
   Failures before commit abort the active transaction; session cleanup runs in
   `finally`.
5. After commit, `postContentCreationService.runPostCreationTasks` independently
   dispatches selected TickTick and Notion operations through promises with
   separate error handlers. A provider failure does not roll back or delete the
   saved capture. The controller returns 201 with the existing content, AI and
   initial sync-status payload.
6. The extension polls `GET /api/v1/content/:contentId/sync-status`.
   `contentIntegrationControl.getSyncStatus` calls `contentSyncStatusService`
   with the authenticated owner and content ID. It sets `Cache-Control: no-store`,
   preserves 400/404 errors, and maps other failures to the existing 503 fallback.
7. User retries use `POST /api/v1/content/:contentId/sync/ticktick` and
   `POST /api/v1/integrations/notion/sync/:contentId`. Both reject provider options
   in the request body. Provider services enforce ownership and their existing
   claim/retry rules. Polling projects both providers' persisted integration state.

Project list/create requests use `contentIntegrationControl` and the injectable
`ticktickProjectService`. Credential resolution still prefers encrypted linked
accounts and retains the existing legacy-user fallback.

## Authentication and integration linking

Google login routes call `googleAuthService`. `GoogleOAuthState` stores hashed,
expiring, single-use state, the extension challenge and Google's nonce/PKCE
verifier. The callback consumes state, exchanges and verifies the Google identity,
resolves `AuthIdentity` and `User`, and creates an expiring `OAuthExchange`.
The extension exchanges that one-use code and its verifier for an application JWT.
Router factories retain their existing injectable interface and default export.

Provider linking is separate from login. Authenticated
`POST /api/v1/integrations/{ticktick|notion}/link` delegates to the matching link
service, requires a Google-backed app identity, validates an allowlisted extension
redirect and client nonce, and stores hashed state in `TickTickLinkState` or
`NotionLinkState`. Callbacks consume state atomically, recheck the user and redirect,
exchange provider credentials, enforce provider ownership, and upsert that user's
`ConnectedAccount`. `auth/providerTokenEncryption.js` encrypts linked tokens with
user/provider/token-type context. Callbacks redirect with link outcome and nonce,
without returning provider tokens to the extension. Credentials services own token
reading, decryption and Notion refresh behavior.

Legacy `/api/v1/ticktick` login remains available through `ticktickAuthService` and
its original `OAuthState`/`OAuthExchange` flow. Its historical user token fields and
credential fallback remain compatibility behavior; the cleanup does not migrate
legacy tokens to encrypted `ConnectedAccount` rows.

## Background startup

After MongoDB connects, `Server.js` preserves this order:

1. Await `startTelegramBot()` from `jobs/telegramBot.js` (webhook setup and handlers).
2. Call `startImageCleanupCron()` from `jobs/imageCleanup.js` (initial cleanup and
   recurring cleanup at a 15-minute cadence).
3. Call `startWeeklyEmailCron()` from `jobs/weeklyEmail.js`.
4. Call `startWeeklyQuizCron()` from `jobs/weeklyQuiz.js`.
5. Listen on the configured port and `0.0.0.0`.

Weekly email and quiz scheduling uses `0 0 * * 0` with the scheduler's default
timezone. The quiz module also registers its existing `poll_answer` listener on
import. Telegram HTTP webhook validation/processing uses `telegramWebhookService`;
bot startup remains in `Server.js`.

## Contributor rules and limitations

- Keep routes thin; application operations belong in services. New services should
  expose a dependency-injectable factory and a default instance. OAuth services
  currently return compatibility outcomes containing status/body or redirect URL;
  routes translate those outcomes to Express responses. Existing content read
  handlers still query `Content` in their controller, and `contentService` still
  uses direct imports; this cleanup does not convert every existing service.
- For authenticated operations, derive `userId` from the verified token. Never use
  body ownership fields. OAuth callbacks derive ownership from consumed server-side
  state or verified identity, not arbitrary request user IDs.
- Preserve original content independently of derived AI data. External sync
  failures must never delete saved content. Preserve existing API contracts,
  exports, authentication checks, redirects and cache policy when refactoring.
- Never log provider tokens, keys, JWTs or credential-bearing provider payloads.
- Post-commit dispatch is **best-effort, not a durable queue**, as stated in
  `postContentCreationService.js`. A process restart between commit and dispatch
  can lose the automatic attempt until the user retries. A durable dispatch/outbox
  mechanism is not implemented by this cleanup.
- `RATE_LIMIT_ENABLED=true` opts into process-local general and OAuth budgets;
  limiting is otherwise off. Sync-status GET polling is exempt. See
  `PRODUCTION_SETUP.md` for limits and deployment constraints.
- Automated provider tests use fixtures/mocks. Four disposable-MongoDB integration
  tests skip without their configured URIs; this is not evidence of a verified live
  provider deployment. See `docs/backend-cleanup-report.md` for this run's results.
