# Part 3 and second frontend review

Implemented switchable Polar environments, environment-scoped subscription and
customer reads, signed raw webhooks with canonical order/checkout reconciliation,
plan/usage endpoints, atomic reservation-based quotas, automatic shared summaries,
three background retries, normalized duplicate warnings, read-only extension
billing, real usage displays, pricing selection, pending checkout polling,
early-access configuration, and public product/legal draft pages.

The owner confirmed $31.99/year during this part; that overrides the $39.99 value
in the original attachment. Monthly remains $4.99. The existing sandbox product
still requires manual verification against these configured prices.

Second frontend review preserves the current grouped Settings and full-width
create-list form. Fixed Save sizing at 44px/full width, recoverable initial billing
errors, page-specific breadcrumb icons, source filters leaking into non-library
pages, outside-click navigation dismissal, readable secondary settings text,
usage progress rendering, and stale summary-limit notices across account changes.
All extension styling changes remain in `extension/p13.css`.

## Files changed or added in this part

- `.env.example`
- `Server.js`, `index.js`
- `config/plans.js`, `config/earlyAccess.js`
- `Models/Content.js`, `Models/Subscription.js`, `Models/PolarCustomer.js`, `Models/PolarWebhookEvent.js`, `Models/UsageCounter.js`
- `integrations/polar/polarClient.js`, `integrations/notion/notionContentBlocks.js`
- `services/billingService.js`, `services/subscriptionAccessService.js`, `services/polarWebhookService.js`, `services/planUsageService.js`, `services/contentSummaryService.js`, `services/contentService.js`, `services/ticktickContentService.js`, `services/webAskService.js`, `services/webContentService.js`
- `jobs/summaryRetry.js`
- `Controllers/billingControl.js`, `Controllers/polarWebhookControl.js`, `Controllers/contentControl.js`
- `Routes/billingRoute.js`, `Routes/webRoute.js`, `Routes/publicRoute.js`
- `validators/contentDestinations.js`, `utils/normalizedSavedUrl.js`
- `web/index.html`, `web/styles.css`, `web/app.js`, `web/billing-web.js`, `web/about.html`, `web/pricing.html`, `web/privacy.html`, `web/terms.html`, `web/public.js`
- `extension/popup.html`, `extension/popup.js`, `extension/p13-layout.js`, `extension/p13.css`, `extension/billing.js`, `extension/billing-extension.js`
- `swagger/UI/billing.docs.js`
- `scripts/migratePlanFields.js`, `scripts/verify-calm-design.mjs`, `scripts/verify-extension-ui.mjs`, `scripts/verify-polar-billing.mjs`
- `tests/contentSaving.test.js`, `tests/explicitDestinations.test.js`, `tests/notionContent.test.js`, `tests/polarBilling.test.js`, `tests/polarBillingMongo.integration.test.js`, `tests/webAsk.test.js`, `tests/planUsageMongo.integration.test.js`, `tests/helpers/planFixture.js`
- `docs/GO_LIVE_POLAR.md`, `docs/part3-progress.md`

All files remain at their original paths; new modules have one canonical path.
No real `.env` was inspected or modified. No commit, push, production release,
live purchase, real email, or Atlas migration was performed.

## Remaining owner actions and later parts

Follow `docs/GO_LIVE_POLAR.md` for live products, token, endpoint/secret, real HTTPS
return URL, support verification, legal review, migration and a real purchase test.
New environment variable: `SUPPORT_EMAIL` (existing Polar variables are reused).
Run `node scripts/migratePlanFields.js` only against the intended database after
reviewing a backup; old URL variants need this backfill for duplicate matching.

Update 2026-11-28: Parts 4–6 are now implemented and locally tested. Atlas meaning
search requires owner activation/index creation/backfill; the live metadata check
found no search indexes. See `docs/atlas-semantic-search.md`. Picks and Pro weekly
email are covered in `docs/frontend-weekly-review.md`. SendGrid's read-only check
returned zero credit allocation; real email delivery and a live Atlas relevance
test remain owner activation checks. No production deployment was performed.

Optional database suites remain explicitly skipped by the ordinary test command.
Quota and webhook transaction suites run on a disposable local replica set, using
only fixtures. Browser scenarios check light/dark, 360/480px extension and
360/1440px dashboard, actual navigation, settings Back, picker search, verified
Free/Pro state, hosted fixture checkout, cancellation and portal opening.
