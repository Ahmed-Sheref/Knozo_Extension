# Web library

The independent browser UI is served by Express at `/web/` on the API origin.
It signs into an **existing** Knowvia Google identity and reads captures in pages
of 20, with their title, source URL, saved date and real owner-scoped database
total. The library uses
the extension's approved wordmark, shared header artwork and navy/teal theme
tokens, with light/dark modes and responsive desktop/mobile layouts. Cards and
list view retain source filtering and page-local sorting. The top search input
now performs owner-scoped server keyword search across saved titles and rawText,
using the existing MongoDB text index. It returns deterministic excerpts without
AI. Clearing search restores the previous library page and true total.
A read-only panel opens the original saved text, existing summary
and tags through an independently owner-scoped endpoint. There are no provider
writes, new-user registration, account merges, capture edits, image downloads or
editing features in this phase. Previous/next navigation uses the new paginated
library endpoint; the old first-page route is retained for compatibility.

## Configuration

Set these values through your normal deployment secret/config management:

```text
WEB_ORIGIN=https://<api-host>
GOOGLE_WEB_REDIRECT_URI=https://<api-host>/web/auth/google/callback
```

`WEB_ORIGIN` must be the exact origin without a trailing slash or path. The
callback must match the path above on that same origin. The application never
derives OAuth redirects from `Host` or forwarded headers. Missing/invalid web
configuration disables web authentication with a safe 503; it does not disable
the existing extension routes.

Reuse the existing `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` only if their
Google OAuth client is configured as a **Web application**. In Google Cloud,
add the exact web callback to its Authorized redirect URIs. Keep the existing
extension backend callback and `GOOGLE_REDIRECT_URI` unchanged. This server-side
redirect flow does not use Google Identity Services JavaScript or require a new
JavaScript-origin entry. Existing consent-screen/testing restrictions still apply.
The only requested scopes remain `openid email profile`.

The active `API_BASE` in both `extension/popup.js` and `extension/background.js`
is currently `http://localhost:3000/api/v1`. To match that local setup, configure:

```text
WEB_ORIGIN=http://localhost:3000
GOOGLE_WEB_REDIRECT_URI=http://localhost:3000/web/auth/google/callback
```

Register that exact local callback in Google Cloud too. Once configured and the
backend is running, open `http://localhost:3000/web/` on the same computer. The
commented historical hosting URLs in extension source are not verified deployments.
`localhost` on a phone refers to the phone itself, not this computer.

For local development only, `http://localhost:<port>` or `http://127.0.0.1:<port>`
is allowed when `NODE_ENV` is not `production`; register that exact callback
separately in Google. Use a dedicated development database, never production for
tests. Do not start `Server.js` against production as a preview: it also starts
the existing Telegram/email/quiz/cleanup workers. Existing deployment startup
is unchanged by this feature.

No CORS is added: UI and `/web/api/*` are same-origin. If a reverse proxy exposes
the app, it must forward `/web/` and `/web/*` to this Express app, preserve
Set-Cookie/no-store/security headers, and must not cache authenticated responses.
HTTPS is mandatory outside local development. Avoid query-string logging on the
OAuth callback at the proxy, because the standard callback carries a short-lived
Google authorization code and state. Neither Google tokens nor app/session
tokens are placed in URLs. The callback immediately redirects to a clean page;
only fixed non-sensitive error labels can appear in its URL.

## Authentication and ownership

`/web/auth/google` creates a ten-minute server-side OAuth state bound to an
HttpOnly browser cookie, with a nonce and PKCE S256 verifier. The callback
atomically consumes the matching, unexpired state and verifies the Google ID
token using the existing Google helper. The verifier is hidden by default in
Mongoose queries; browser/state capabilities are stored as SHA-256 hashes.

Identity lookup uses `AuthIdentity { provider: 'google', providerSubject: sub }`
and then the linked `User.userId`. Email is not used to merge or claim accounts.
Unlinked accounts receive a sign-in explanation without creating a user. Existing
Google-backed users therefore see the same Content rows as their extension.
Historical users without a matching Google identity are not migrated here.

Web login uses an opaque, random 256-bit session capability and a **fixed fourteen
day** absolute expiry, with no sliding renewal. Only its SHA-256 hash and owner
are stored in the new `WebSession` collection. The browser receives a host-only
`__Host-knowvia_web` cookie: HttpOnly, Secure, SameSite=Lax, Path=/, no Domain,
Max-Age=1209600. Local HTTP development uses a distinct unprefixed cookie name.
Each request checks expiry and that the user still exists; TTL indexes only
remove old records asynchronously. Successful login replaces the browser's old
web session. No app JWT is generated and no token is stored in localStorage.

The web cookie is accepted **only** by `requireWebSession` under `/web/api/*`.
The existing Bearer/JWT middleware, JWT lifetime, extension OAuth exchange and
provider sync remain unchanged. Signing out revokes the current web session
server-side and expires its cookie; it does not sign the extension or Google out.

## Routes and files

| Route | Behavior |
| --- | --- |
| `GET /web/` | Public sign-in/library shell with no embedded personal data |
| `GET /web/auth/google` | Rate-limited OAuth start |
| `GET /web/auth/google/callback` | Rate-limited web-only callback |
| `GET /web/api/session` | Requires web session; returns a logout CSRF token only |
| `GET /web/api/contents` | Requires web session; latest 20 records, no query options |
| `GET /web/api/library?page=1&limit=20` | Requires web session; returns items, total, page, pages; limit 1–50 |
| `GET /web/api/search?q=React&limit=20` | Requires web session; keyword matches and plain excerpts from owned title/rawText; limit 1–50 |
| `GET /web/api/contents/:contentId` | Requires web session; owned saved text, existing summary and tags; 404 for invalid/missing/other-owner IDs |
| `POST /web/api/logout` | Requires session, exact configured Origin and CSRF header |

Content reads use the session owner exclusively; clients cannot supply user IDs,
or arbitrary filters. The paginated endpoint accepts validated page/limit only.
Sort is `createdAt DESC, _id DESC`. List items are limited
to `id`, `title`, `url`, `createdAt`, with no rawText, AI, images or integration
state. The reading endpoint explicitly selects and returns only the same metadata
plus rawText, summary and tags, never image storage or integration credentials.
It queries by both content ID and session owner and does not run AI or write data.
The existing Content model and legacy read endpoint are unchanged.

See [phase-two pagination report](web-pagination.md) for the current contract,
scope, changed files, verification results and manual acceptance checks.
See [phase-three keyword search](web-search.md) for the search contract, actual
Arabic observations, latest verification results and current manual checks.

`GET /web/assets/:filename` serves only five allowlisted public brand assets from
`extension/assets/`; extension scripts, manifests and other files are not exposed.
The assets are reused directly, without duplicating or modifying extension files.
Reading-panel responses have no-store; closing the panel, logout and page history
clear private text and cancel pending requests. Selection epochs reject stale
responses. On small screens the panel traps focus, makes background controls
inert and supports Escape; on desktop it remains alongside the collection.

`Routes/webRoute.js` wires HTTP/cookies and serves the three files in `web/`.
`services/webAuthService.js`, `webSessionService.js` and `webContentService.js`
own authentication, sessions and reads. `auth/webSecurity.js` handles explicit
configuration, cookie capabilities and CSRF helpers. `Models/WebSession.js` and
`Models/WebOAuthState.js` create independent indexed collections.

Responses use no-store, no-referrer, nosniff and a CSP disallowing inline scripts,
third-party requests, framing and base-URL injection. Titles are inserted as text;
only absolute HTTP(S) source URLs without embedded credentials become links.
Google credentials and session capabilities are never logged by these routes.

## Verification commands

```text
node --test tests/web.test.js
node --test tests/webSearch.test.js tests/webSearchMongo.integration.test.js
node scripts/verify-web-library.mjs
node scripts/verify-web-search.mjs
npm test
```

Web tests use in-memory model fixtures and a simulated Google provider; browser
checks use installed Playwright and Chrome. The browser harness starts its own
temporary loopback server and never imports Server.js or dotenv. Its sample data
and simulated provider exist only in `tests/` and the verification script, not in
the shipped web UI. Screenshots are written under ignored `.tmp/web-library/`.

Optional existing MongoDB integration suites must only be enabled with dedicated
test database URIs. Passing fixtures/browser checks does not establish live Google
configuration, MongoDB indexes/TTL, reverse-proxy delivery or production acceptance.
Actual Google login and real saved-content retrieval require the operator's
configuration and a separate authorized acceptance check.

## Verification performed for this implementation

- Final full `npm test` after the library redesign: **487 tests, 483 passed, 4 skipped, 0 failed**.
  Dedicated MongoDB integration URI variables were explicitly disabled for this
  run. No `.env` file or production database was used.
- The 19 focused web tests cover two-account isolation, rejection without login,
  owner/filter injection, fixed fourteen-day expiry, revoked sessions, browser-bound
  single-use OAuth state, PKCE/nonce handoff, unlinked identities, minimal response
  fields, safe cookies, CSRF/logout, and the real Express application's separation
  of web-cookie and extension-Bearer authentication, owner-scoped saved-content
  reads, and an explicit allowlist of shared extension brand assets.
- Chrome browser verification: **13 checks passed** using a fully local simulated
  provider and in-memory records, with external browser requests blocked. Checked
  sign-in, owner-scoped rendering, search/source filters, sort/grid/list controls,
  saved text and tags, light/dark themes, desktop/mobile layout, focus trapping,
  320px/768px overflow, stale-response protection, inert titles/dangerous source
  URLs, retry, logout/reload and the empty-library state. Desktop, mobile, dark
  and welcome screenshots were visually inspected.
- Backend formatting check: **87 files checked, 0 need formatting**. The formatter
  modified the two updated web backend files in the redesign; it verifies allowed
  AST changes. JavaScript syntax and scoped `git diff --check` passed.
- Live Google authentication, real saved-content retrieval, live MongoDB session
  indexes/TTL and deployed proxy behavior remain **unverified**. No deployment or
  backend restart was performed.
