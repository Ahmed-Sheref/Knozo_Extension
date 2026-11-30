# Part 2: calm dashboard and extension

The attached approved designs guide the solid Cedar cards, typography, spacing,
navigation and responsive layouts. This part preserves the existing capture,
search, account, provider and Sandbox billing behavior.

## Implemented

- Home uses the authenticated account's first name and browser-local daypart.
  Search and Ask AI share one bar, with independent inputs and existing handlers.
- Library defaults to a list. Grid, sorting, source and destination filters,
  pagination, reader, tags and source links remain available. Search results show
  Word match; Meaning match is supported when a future response supplies it.
- Existing home recommendations appear above recent saves, up to three. Saved
  summaries and tags are projected explicitly from owner-scoped records. Displayed
  reason chips use supplied reasons or the actual saved date.
- Navigation includes Home, Library, Weekly picks, Plan and Settings. Narrow
  screens use a menu button; closed navigation is inert and cannot receive focus.
  Hash routes, reload and browser history preserve the selected page.
- Existing checkout, portal and status actions live in Plan. The sidebar and
  header show verified subscription status. Existing extension checkout controls
  remain in Settings until the explicit replacement in Part 3.
- The extension uses separate solid cards, article preview with existing editing,
  dashed AI suggestion chips and hint, and the actual image count inside Add
  images. The header and footer link to the dashboard Plan page. A bounded content
  scroll area keeps Save to Knozo and plan status visible.
- New extension CSS is exclusively in `extension/p13.css`. Neither `popup.css`
  nor `v2.css` is changed by this part. Both existing wordmark SVG variants remain
  in use, without a separate mark.
- Light/dark backgrounds are solid. Dark primary buttons retain Cedar with white
  text for contrast. Focus rings remain visible. No OS shortcut hint is added.

## Deliberate dependencies on subsequent parts

No usage values are fabricated. Part 3 supplies real plan counters, the final
pricing toggle/feature cards, production configuration and the extension's
read-only billing replacement. Existing Sandbox prices remain until that change.
The Words + meaning capability and quotas depend on Part 4. Part 5 replaces the
existing home recommendation selection with deterministic unopened-article picks;
this part does not label existing recommendations as unopened without evidence.
Part 6 adds weekly email preferences and delivery to Weekly picks and Settings.
No production release, payment, email, database migration or index creation runs
as part of this design change. No environment variables are added.

## Verification

Browser harnesses use isolated fixture accounts, local sessions and mock provider
pages. The search harness uses a disposable local MongoDB, never Atlas.

```powershell
$env:KNOZO_UI_PART='1'; node scripts/verify-extension-ui.mjs
$env:KNOZO_UI_PART='2'; node scripts/verify-extension-ui.mjs
node scripts/verify-calm-design.mjs
node scripts/verify-web-library.mjs
node scripts/verify-web-pagination.mjs
node scripts/verify-web-search.mjs
node scripts/verify-polar-billing.mjs
npm test
```

Visual artifacts are written under `.tmp/calm-design/` and `.tmp/knowvia-ui/`.
The focused capture harness checks a visible 44px save button, scrolling without
moving the footer, image count, search-in-list, settings/back navigation and
verified Free/Pro states at 360px and 480px in both themes. The dashboard harness
checks all five views at 360px and 1440px in both themes, search/Ask switching,
reader access, plan-route reload, settings, theme changes and sign-out privacy.
