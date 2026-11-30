# Polar go-live checklist

Code readiness is separate from activation. Do not switch a running deployment
until the owner completes and reviews this checklist. No live purchase or
production deployment was performed by this update.

Owner-confirmed pricing: **$4.99/month, $31.99/year**, about $2.67/month and 47%
less than twelve monthly payments. All UI values come from `config/plans.js`.

1. In the **live** Polar organization, create Knozo Pro Monthly and Knozo Pro
   Yearly with those recurring prices. Sandbox records do not carry over.
   Use an accurate description at least 30 characters long. Only advertise
   features after their later implementation parts have been verified.
2. Set the live IDs in `POLAR_PRODUCT_ID_MONTHLY` and `POLAR_PRODUCT_ID_YEARLY`.
3. Create a live organization token and set `POLAR_ACCESS_TOKEN` privately.
   Current calls require `checkouts:write`, `customer_sessions:write`, and
   `subscriptions:read` for canonical reconciliation of order/checkout events.
   Additional order/customer write scopes are not used by this implementation.
4. Create a live webhook at `https://YOUR_DOMAIN/api/v1/webhooks/polar`, using
   API version `2026-10`. Subscribe to `checkout.updated`, `order.paid`,
   `subscription.created`, `subscription.updated`, `subscription.active`,
   `subscription.canceled`, `subscription.uncanceled`, `subscription.revoked`
   and `subscription.past_due`. Set its secret in `POLAR_WEBHOOK_SECRET`.
5. Set `POLAR_ENVIRONMENT=production`, `POLAR_RETURN_URL=https://YOUR_DOMAIN/web/`
   and the matching `WEB_ORIGIN`. Restart after changing environment variables.
   Production rejects HTTP localhost return URLs. Invalid billing config disables
   billing without stopping unrelated capture or library routes.
6. Verify public `/`, `/pricing`, `/privacy`, `/terms` without login on the real
   domain. Review and complete the legal drafts before launch, including entity,
   contact details, rights, retention and applicable terms. Set `SUPPORT_EMAIL`
   to the real support mailbox and verify it yourself. Code cannot verify inbox
   ownership or Polar's approval. Complete Polar's review requirements.
7. Upgrade the production runtime to Node 24+ if needed. With an approved backup
   and the intended database configured, run `node scripts/migratePlanFields.js`.
   It backfills normalized URLs and creates quota/duplicate indexes; it never
   generates or counts summaries for historical articles. The script is rerunnable.
8. First rehearse checkout, webhook delivery, portal, scheduled cancellation and
   expiry in Sandbox. Check that production never recognizes Sandbox entitlements.
9. The owner must make one real lowest-price purchase with a real card in live,
   confirm verified Pro activation, then cancel and confirm access remains until
   period end. No real card or payment is processed by the agent.

New environment variable: `SUPPORT_EMAIL` only. Existing Polar variables are
reused. Secrets stay in the local/deployment environment, never source control.

## Plan behavior

Free: 10 successful summaries per UTC calendar month, 5 Ask AI questions per UTC
day. Pro: unlimited summaries without a summary counter, 100 Ask AI per UTC day.
Semantic retrieval and enforcement are implemented (Free 5/UTC week; Pro 200/UTC day).
Weeks start Monday 00:00 UTC. Activate the Atlas Automated Embedding index and
source backfill using [the meaning-search guide](atlas-semantic-search.md).

Reservations prevent concurrent requests from exceeding limits. Only a saved
successful summary increments usage, in the same MongoDB transaction as the
article marker. Failed/empty output is free. A 120-second reservation expires;
late work cannot commit against it. Summary calls are bounded to 20 seconds.
New failed summaries receive up to three background retries. Provider APIs here
create copies; late retry recovery is stored in the dashboard without duplicating
existing Notion/TickTick exports. Legacy articles are not resummarized.

Read plan data through authenticated `/api/v1/billing/plan` (also `/api/billing/plan`)
or the session-protected `/web/api/billing/plan`. Server ownership and CSRF checks
remain in force. No internal provider IDs or tokens are included.
