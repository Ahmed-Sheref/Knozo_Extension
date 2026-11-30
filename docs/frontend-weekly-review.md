# Frontend detail review and Pro weekly reading email

## Fixed capture layout

The restricted-page recovery message shared a flex row with the preview and Edit
button. Its intrinsic width squeezed the preview into roughly one-character lines:
the reproduced preview was 694px high and the row 714px high. The article row now
uses a two-column grid, the recovery message occupies its own space, and long
previews clamp to four lines. The reproduced restricted-page row is now 62px.
The complete original text remains in the editor; preview truncation never alters
the saved article. Editing has explicit Done/Cancel, keyboard cancellation, bounded
textarea height and stable footer geometry. Collapsible cards expose their target
through aria-controls and keep their expanded state synchronized.

The subscription summary has one plan heading, one useful renewal/cancellation
line, aligned usage rows, a primary dashboard action and secondary Refresh. Removed
the repeated Your plan heading and dashboard explanation. Weekly email settings is
directly linked from the extension card. Settings group subtitles that duplicated
their card content are hidden. Changes to extension styles are in `p13.css` only.

Review references: [WCAG reflow](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html)
and [target size](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html).
These informed the review; this is not a claim of a complete WCAG certification.

## Weekly read

- Dashboard Settings → Your weekly read has an opt-in toggle, timezone, a Pro test
  email button, and a Free upgrade action. Weekly picks shows three for Pro and a
  one-pick Free preview. The extension links to these settings.
- Picks are deterministic, owner-scoped, unread, at least three days old, summarized
  and not excluded from weekly email. Oldest first, tag overlap, then shorter read
  and stable ID tie-breaking. Displayed reasons are derived from actual data.
- The same picks service powers dashboard recommendations and the email. Opening
  the dashboard reader marks the article opened. An emailed article is not picked
  again for 14 days. Read minutes use 220 words/minute.
- Scheduled delivery requires Pro, explicit opt-in and a verified email address.
  Email verification comes only from the server's verified Google session; editing
  an arbitrary address never grants verification. Sign in again with Google if the
  existing session has no verified email, then enable the preference.
- Delivery is Sunday 09:00 in the user's saved IANA timezone (default UTC). Cron
  checks every 15 minutes to cover timezones with :30/:45 UTC offsets and requires
  local minute 00. Atomic claims and a six-day spacing prevent duplicate sends.
  A test email uses the same code and one-minute spacing; it also counts as a
  recent delivery for the scheduled job.
- Empty libraries/pick sets and unverified emails do not receive mail. Every email
  includes escaped HTML, a plain-text alternative, inline table layout (560px),
  the dashboard links and a signed, expiring, no-login unsubscribe URL.
- Ambiguous transport failure keeps the delivery claimed for operator review,
  rather than automatically risking another email. An operator must inspect the
  provider before clearing `weeklyEmailClaim` after an uncertain delivery.

## Owner setup (not executed against production)

Existing SendGrid transport is reused. Configure `SENDGRID_API_KEY`,
`SENDGRID_FROM_EMAIL`, and optionally `SENDGRID_FROM_NAME`; the sender/domain must
be verified in SendGrid. Configure the real HTTPS `WEB_ORIGIN` and existing
`JWT_SECRET`. These variable names are in `.env.example`, without values.
No operator `.env`, production credentials or real inboxes were used by testing.
No real email, deployment, commit or push was performed.

Existing records need no bulk update for the new nullable openedAt/lastPickedAt,
verifiedEmail, lastWeeklyEmailAt and weeklyEmailClaim fields. Missing timezone is
treated as UTC; a saved preference supplies the browser timezone. Existing email
addresses are not retroactively treated as verified. Existing articles remain intact.

## Validation

- Full Node suite: `.tmp/frontend-email-tests.log`.
- Local MongoDB: `tests/weeklyEmailMongo.integration.test.js` tests Pro/Free,
  verified recipients, concurrent claims, cadence, unsubscribe, escaping and reads.
- Browser: `KNOZO_UI_PART=3` with `scripts/verify-extension-ui.mjs` checks 320,
  360 and 560px in both themes, restricted/long text, Done/Cancel, collapse,
  settings navigation, Free/Pro/canceled billing and footer visibility.
- `scripts/verify-weekly-email.mjs` exercises real local sessions and CSRF, Pro
  preference/test actions with a fake sender, Free preview, mobile and HTML preview.
- Existing dashboard, library and billing browser harnesses cover navigation,
  reader/history, filters, account isolation and hosted payment fixtures.

Artifacts: `.tmp/knowvia-ui/review-*.png`, `.tmp/weekly-ui/*.png`, and
`.tmp/calm-design/*.png`. Browser HTML preview does not substitute for a real
Gmail/Outlook inbox rendering check after the owner configures delivery.

## Files in this update

`extension/p13-layout.js`, `extension/p13.css`, `extension/billing.js`,
`scripts/verify-extension-ui.mjs`, `Models/User.js`, `Models/Content.js`,
`services/webSessionService.js`, `services/picksService.js`,
`services/weeklyPreferencesService.js`, `services/weeklyEmailService.js`,
`mail/email.js`, `mail/emailTemplate.js`, `jobs/weeklyEmail.js`,
`Routes/weeklyRoute.js`, `Routes/webRoute.js`, `index.js`, `web/index.html`,
`web/app.js`, `web/styles.css`, `web/weekly.js`, `.env.example`,
`tests/helpers/webFixture.js`, `tests/weeklyEmailMongo.integration.test.js`,
`scripts/verify-weekly-email.mjs`, `docs/frontend-weekly-review.md`.

Backend formatting also normalized previously added plan/billing modules without
changing their behavior. The meaning-search/Atlas vector-search implementation
from Part 4 remains separate and is not implemented by this frontend/email update.
