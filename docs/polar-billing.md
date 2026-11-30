# Polar Sandbox billing for Knozo

Implemented in the existing working tree on 2026-11-27. No deployment, commit,
push, account provisioning, live payment, production database change or real
`.env` access was performed. Existing local changes are preserved.

## Runtime and official SDK

Pinned SDK: **`@polar-sh/sdk@1.3.3`**. Selected API: **`2026-10`**.
Use `createPolar` and snake_case request/response fields, not the old SDK's
`new Polar`/camelCase syntax or deprecated Express adapters.

The installed current SDK declares **Node >=24**, newer than the Node 22
requirement in the original task. `package.json`, the lockfile and CI now declare
Node 24. Tests used an isolated **Node 24.22.3** executable under
`.tmp/polar-node24/`; the system Node installation was unchanged. Azure Node
20.20.2 and the former CI Node 22 cannot run this SDK as a supported configuration.
Upgrade the VM runtime through a separately reviewed deployment change; no SSH,
VM, Nginx, firewall, DNS or production environment changes were made here.

Official sources:

- [SDK and versioning](https://polar.sh/docs/integrate/sdk/typescript)
- [Checkout creation](https://polar.sh/docs/api-reference/2026-10/checkouts/create-checkout-session)
- [Customer session creation](https://polar.sh/docs/api-reference/2026-10/customer-sessions/create-customer-session)
- [Webhook verification and redelivery](https://polar.sh/docs/integrate/webhooks/delivery)
- [Integration guide](https://github.com/polarsource/agent-toolkit/tree/main/skills/polar-integration)

## Environment configuration

`.env.example` has placeholders only. Configure these locally yourself; never
commit secrets or put them into extension/browser code or logs.

| Variable | Configuration |
| --- | --- |
| `POLAR_ENVIRONMENT` | `sandbox`; omission also safely defaults to sandbox; all other values are rejected |
| `POLAR_ACCESS_TOKEN` | Existing Sandbox organization token; only `checkouts:write` and `customer_sessions:write` are used |
| `POLAR_PRODUCT_ID_MONTHLY` | Existing Knozo Pro Monthly Sandbox UUID, $4.99 USD/month |
| `POLAR_PRODUCT_ID_YEARLY` | Existing Knozo Pro Yearly Sandbox UUID, $31.99 USD/year |
| `POLAR_WEBHOOK_SECRET` | Signing secret for the Sandbox webhook endpoint or local listener |
| `POLAR_RETURN_URL` | Configured application URL ending in `/web/`, e.g. `http://localhost:3000/web/` locally |
| `WEB_ORIGIN` | Existing web origin; when set, the return URL must use the same origin |

Copy the two existing product IDs supplied in the task from Sandbox into the
server variables; do not create replacement products. They are not exposed to
clients. Neither the token nor webhook secret is required at application import
or startup. Missing billing configuration produces a safe 503 only when its
affected operation is called. The webhook does not require an API access token.

Return URLs reject credentials, query strings and fragments. HTTPS is required
except for development loopback HTTP. Request Host/forwarded headers are never
used as trusted redirects. Success adds `?billing=return`, a UI hint only.

## Architecture and endpoints

The server-only `integrations/polar/polarClient.js` lazily creates and caches the
official SDK client with `environment: "sandbox"`. Existing Google OAuth,
JWT (`req.user.userId`), web sessions, Mongoose/Atlas connection and popup
architecture are reused. Routes, controllers, services and validators are separate.

| Endpoint | Authentication and response |
| --- | --- |
| `POST /api/v1/billing/checkout` | Existing Bearer JWT; body exactly `{ "plan": "monthly" }` or `{ "plan": "yearly" }`; returns `{status:"success",data:{checkoutId,url}}` |
| `POST /api/v1/billing/portal` | Existing Bearer JWT; empty body/`{}`; returns a hosted URL only |
| `GET /api/v1/billing/status` | Existing Bearer JWT; safe application subscription fields only |
| `POST /api/v1/webhooks/polar` | Public endpoint authenticated by official webhook signature; no JWT |
| `/web/api/billing/checkout`, `/portal`, `/status` | Same services using the existing HttpOnly web session; POST additionally requires matching Origin and existing `X-CSRF-Token` |

Billing mutation routes are always rate-limited (15 requests per IP per 15 minutes
per router), independent of the older global limiter's opt-in. Responses use
`Cache-Control: no-store`. Authenticated routes reject query parameters. Errors
use controlled application codes/messages without provider response bodies.

### Checkout and portal flows

Checkout validates the sole plan field, loads the existing authenticated user,
maps the plan to one configured product, and calls `polar.checkouts.create` with
`external_customer_id=userId`, existing email when available, server-generated
user/plan/environment metadata, and configured success/return URLs. No arbitrary
product, price, customer or user ID is accepted. Only checkout ID and hosted HTTPS
Sandbox URL are returned; `client_secret` is withheld. Creating checkout grants
no Pro access and does not create another User. Active/past-due customers are
directed to Manage Subscription rather than a second checkout.

The portal requires a verified owned customer mapping. It calls
`polar.customerSessions.create({external_customer_id:userId,return_url})`, checks
the response's customer binding, and returns only `customer_portal_url`, never the
separate `token`, customer details or full response. The authenticated hosted URL
is sensitive and is not logged or stored locally. Missing mapping returns 409
with instructions to complete checkout and refresh. Clients cannot select another
customer. No additional token scopes or customer/subscription read API calls are
needed.

## Additive persistence in the existing database

All models use the existing default Mongoose connection established by `DATABASE`.
There is no second application database, identity system, destructive migration or
existing-record update. Tests use their own isolated disposable local database.

| Model | Indexes and purpose |
| --- | --- |
| `Subscription` | Unique `{environment,polarSubscriptionId}`; history index `{environment,userId,resourceModifiedAt:-1}` |
| `PolarCustomer` | Unique `{environment,userId}` and `{environment,polarCustomerId}` prevent account reassignment |
| `PolarWebhookEvent` | Unique `{environment,deliveryId}` deduplicates the `webhook-id`; `{status,createdAt}` supports failed delivery inspection |

Subscription history stores customer/subscription/product IDs, plan/status,
amount/currency/interval, paid/trial periods, cancellation/ending timestamps and
last processed event/resource times. Multiple historical subscriptions are retained.
The existing User schema and unrelated fields are untouched.

Inbox records contain only normalized subscription facts and a body SHA-256,
not raw customer addresses, email, signatures, tokens or payment details. Snapshot
and hash fields are excluded from default projections. The service explicitly
initializes indexes on these **three new collections only**, even if `autoIndex`
is disabled, before processing any event. No existing collection's indexes are
rebuilt. Atlas replica sets support the transaction used here.

## Verified webhook processing

The public webhook router is mounted before the general JSON parser. It uses
`express.raw({type:"application/json",limit:"256kb",inflate:false})` and passes
the exact Buffer plus `webhook-id`, `webhook-timestamp`, `webhook-signature` to
`webhooks.validateEvent`. The SDK validates signatures and the five-minute
delivery timestamp window. No custom HMAC is used in production code. Tests
generate synthetic signatures to exercise the real SDK verifier.

Supported events:

- `subscription.created`
- `subscription.active`
- `subscription.updated`
- `subscription.canceled`
- `subscription.uncanceled`
- `subscription.revoked`
- `subscription.past_due`

The documented payload fields are validated. Ownership comes from
`data.customer.external_id` and matching `customer_id`, with an existing User
and one of the two configured products. Email is never an ownership credential.
Other products and irrelevant signed events are ignored. Unknown SDK types are
acknowledged only after signature verification.

Processing lifecycle:

1. Verify first, then insert the uniquely identified persistent inbox delivery.
2. Already processed deliveries return success without repeating business effects.
   A reused delivery ID with a different body hash is rejected. Retry attempt
   timestamps may change; deduplication uses persistent `webhook-id`, not the
   subscription resource ID or attempt timestamp.
3. One MongoDB transaction serializes processing through the inbox, validates
   immutable customer/user binding, upserts a newer subscription state and marks
   that inbox record processed.
4. Resource `modified_at` (or creation time) outranks event timestamp; conservative
   status priority resolves exact ties. Older events cannot overwrite newer state.
   A revoked/ended subscription cannot be resurrected by delayed active events.
5. Failure rolls back business changes and leaves the delivery received/failed.
   Return 503 so Polar retries. A crash after commit is safe because a redelivery
   finds processed state. No AI, email or external API calls occur in the
   transaction. Transaction retry time is bounded to six seconds.

Successful processing returns 200; signed unsupported SDK event types may return
202. Missing/bad/expired signatures return 403, malformed payloads 400, oversized
bodies 413 and missing configuration/processing failures 503. Polar redelivery is
the retry mechanism. No Redis, new worker or timer loop is introduced. Fix failed
delivery causes and redeliver; do not edit subscription state to fabricate payment.

## Entitlements and existing UI

`subscriptionAccessService.js` provides `getStatus` and reusable `hasPro`.

| State | Pro access |
| --- | --- |
| No subscription | Free |
| Incomplete/incomplete expired | No |
| Active with valid paid period | Yes |
| Eligible trialing with valid trial and current period | Yes |
| Scheduled cancellation while still active | Yes until the valid period/ending time |
| Past due | No invented grace period |
| Revoked, canceled, ended, paused, unpaid or expired | No |

Time is evaluated on every read, so access expires even if a final webhook is
delayed. Newer incomplete history does not hide a separately valid paid subscription.
The status API returns only plan, status, Pro eligibility, interval, period/trial
dates, cancellation flag and ending dates. No Free/Pro feature limits were invented;
existing functionality remains unrestricted until a separate entitlement matrix
is defined.

One shared component (`extension/billing.js` and `billing.css`) renders the
extension's account/settings card and the web header's Subscription disclosure.
It lists $4.99/month and $31.99/year, both upgrade actions, Manage Subscription,
refresh, pending/active/cancellation/past-due/expired states, and focus refresh.
The extension uses existing `apiFetch` and `chrome.tabs.create` with no new
permissions. The web adapter uses existing session/CSRF and same-origin routes.
Account changes reset the component; stale responses cannot replace another user's
state. Checkout return triggers a confirmation check and stays pending until the
authenticated backend confirms `proActive=true`. Query parameters never grant Pro.
Subscription data and hosted session URLs are not persisted in browser storage.

## Exact Polar Sandbox setup steps to perform manually

1. Select the **existing Sandbox organization**, not production. Keep the existing
   Knozo Pro Monthly $4.99/month and Yearly $31.99/year recurring products.
2. Configure the server variables above yourself with the existing two-scope
   Sandbox token, exact product IDs from the task/dashboard, and matching
   `WEB_ORIGIN`/`POLAR_RETURN_URL`. Do not put secrets in `.env.example`.
3. Start the existing application on Node 24+ with its existing configuration.
4. In Sandbox **Settings → Webhooks**, add a reachable HTTPS URL ending in
   `/api/v1/webhooks/polar`. Do not configure a production endpoint. For local
   testing, use Polar's official CLI webhook listener or an HTTPS tunnel forwarding
   to `http://localhost:3000/api/v1/webhooks/polar`; preserve body and headers and
   avoid login pages/redirects.
5. Select **API version `2026-10`**, subscribe to the seven events above, and put
   the endpoint/listener's signing secret into local `POLAR_WEBHOOK_SECRET`.
   Listener and dashboard signing secrets can differ.

   If using the official CLI locally, run these yourself in separate terminals:

   ```powershell
   polar auth login --sandbox
   polar webhook listen http://localhost:3000/api/v1/webhooks/polar
   ```

   Copy the displayed listener secret into your local environment without sharing
   it. The listener uses the selected organization's environment. Random generated
   sample subscription events are not account proof and may correctly fail because
   their customer/product IDs do not map to your existing test account/catalog.
6. Sign in to Knozo with the existing account. Choose Monthly in Settings → Knozo
   Pro or web Subscription. Verify the hosted Sandbox product/price and complete a
   test checkout with Polar's documented Sandbox test payment method.
7. Expect pending on return until a webhook is processed. Refresh status and
   confirm Pro/current period. Check successful 200 deliveries in the Sandbox log.
   Do not manually update MongoDB to activate Pro.
8. Use Manage Subscription and Sandbox tools to test scheduled cancellation,
   uncancel, past due and revocation. Redeliver a processed event and an older
   event; neither should duplicate history or regress state. Test yearly on another
   test account or after ending the first subscription, because active subscribers
   are intentionally routed through the portal.

No real Sandbox endpoint, checkout or payment was created by the agent, because
credentials were deliberately not read. These manual end-to-end steps remain
necessary to validate your account/catalog and public webhook delivery path.

## Verification

On Node 24+, from the repository:

```powershell
node --version
node --test tests/polarBilling.test.js tests/polarBillingMongo.integration.test.js
npm test
npm run test:mongo
npm run format:backend:check
node scripts/verify-polar-billing.mjs
node scripts/verify-web-library.mjs
node scripts/verify-web-pagination.mjs
node scripts/verify-web-search.mjs
git diff --check
```

Mongo tests start an empty loopback-only local replica set, with the real model
schemas and mocked provider operations. They do not load `.env` or connect to
Atlas. Browser scripts use the existing Playwright installation and Chrome
(`CHROME_PATH` can override its path). Screenshots: `.tmp/polar-browser/`.
Actual verification on Node 24.22.3:

| Check | Actual result |
| --- | --- |
| Billing unit/API and real MongoDB transaction tests | 36 passed, including official SDK Sandbox request/version serialization, raw signature verification, duplicate concurrency, out-of-order events, failure rollback/retry, customer ownership and unchanged existing User/content records |
| Full `npm test` | 591 tests: 587 passed, 0 failed, 4 existing optional database tests skipped by their opt-in configuration |
| Existing isolated MongoDB runner (`npm run test:mongo`) | All 4 optional cases separately passed on a fresh local replica set |
| `scripts/verify-polar-billing.mjs` | 8 Chrome checks passed, including payment-return pending, both plans, portal, failed status retry, cancellation/past-due/expiry, mobile/dark appearance and extension adapter/account reset |
| Existing library/pagination/search browser scripts | 13 + 8 + 10 checks passed |
| Backend formatting | 98 files checked, 0 need formatting |
| JavaScript syntax | 23 new/billing-modified JS/MJS files passed `node --check`; 176 active repository JS/MJS files also parsed successfully |
| Whitespace and package metadata | `git diff --check` passed; exact SDK/engine metadata agrees between package and lockfile |

The temporary local HTTP/browser/Mongo test processes required permission to run
outside the network sandbox; all data/providers remained isolated or mocked.
No payment tests used Atlas or real Polar customers. The existing broad legacy
extension visual harness described in `engineering-audit.md` was not rerun or
claimed fixed by this billing work; the current billing adapter was exercised in
Chrome. Real Sandbox checkout, configured organization products and publicly
delivered webhooks still require the manual steps above. No claim of a live
payment or production readiness on the existing Node 20 VM is made.

## Files added and modified

Added:

- `integrations/polar/polarClient.js`
- `Models/Subscription.js`, `Models/PolarCustomer.js`, `Models/PolarWebhookEvent.js`
- `validators/billingValidator.js`
- `services/billingService.js`, `services/subscriptionAccessService.js`, `services/polarWebhookService.js`
- `Controllers/billingControl.js`, `Controllers/polarWebhookControl.js`
- `Routes/billingRoute.js`, `Routes/polarWebhookRoute.js`
- `extension/billing.js`, `extension/billing.css`, `extension/billing-extension.js`
- `web/billing-web.js`, `swagger/UI/billing.docs.js`
- `tests/polarBilling.test.js`, `tests/polarBillingMongo.integration.test.js`
- `scripts/verify-polar-billing.mjs`, `.env.example`, this document

Modified:

- `index.js`: mount raw webhook before JSON and JWT billing routes
- `Routes/webRoute.js`: session/CSRF adapter and shared asset routes
- `extension/popup.html`, `web/index.html`: shared account component
- `package.json`, `package-lock.json`, `.github/workflows/ci.yml`: SDK and Node 24
- `README.md`, `PRODUCTION_SETUP.md`: current billing/runtime instructions
- `swagger/UI/swagger-ui.js`, `tests/swaggerQuality.test.js`: API contract coverage
- `tests/helpers/webFixture.js`: safe injectable billing fixtures

Billing does not modify the existing User schema, OAuth behavior, TickTick/Notion
services, content business logic, production connection or background jobs.

## Production migration requirements — not performed

Upgrade to a supported Node 24+ runtime first. Production enablement is blocked
in code and requires a future reviewed change: distinct production products,
token and signing secret, production hosted URL validation, the same test suite,
and a matching-version production webhook. Never promote Sandbox entitlement
records into production; environment is part of every unique key.

Monitor failed webhook deliveries and keep clocks synchronized. Configuration,
index creation or database outages may cause retries; fix their cause and redeliver
from Polar. There is no subscription-read API reconciliation with this deliberately
limited token. No deployment automation was triggered or expanded.
