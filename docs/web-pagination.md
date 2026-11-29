# Phase two: paginated library and real totals

## Audit before changes

The existing web UI, Google login, opaque two-week sessions, owner-scoped reading
panel, cards/list view, themes and extension brand assets were already implemented
and reused. `firstPage()` selected the latest 20 rows, sorted by `createdAt DESC,
_id DESC`, without counting the collection. Main counters represented only the
loaded page's length. There was no next/previous navigation.

Existing local title/source filtering and per-page sorting were retained and
relabeled to explicitly apply to the current page. This phase adds no search
service/API, AI generation, duplicate detection, paid service or deployment.

`requireWebSession` supplies the authenticated `userId`. Extension Bearer/JWT auth
and all OAuth, save and provider sync code remain unchanged. `Content` already
has an owner/date index `{ userId: 1, createdAt: -1 }` plus owner, list, tag and text
indexes. No schema, index, migration or credential changes were needed or made.
The existing index covers the owner/date prefix; a full `_id` tie-break index was
not added. Actual query plans/performance on large databases remain unmeasured.

## API

```text
GET /web/api/library?page=1&limit=20
```

Requires the existing web session. The success envelope contains `data` with
`items`, `total`, `page`, and `pages`.

- Defaults: page 1, limit 20. Maximum limit: 50. Excess limits return 400, rather
  than silently clamping.
- Supplied values must be canonical positive decimal integer strings, within
  JavaScript's safe-integer range. Zero, negatives, fractions, whitespace, blank
  values, leading zeros, repeated values, arrays, nested operators, unknown keys
  and unsafe skip offsets return 400 before a content read or count.
- The service derives `{ userId }` from server authentication and passes that same
  filter to both `Content.find` and `Content.countDocuments`. Client owner IDs are
  rejected. List items expose only id, title, URL and saved date.
- Items use `sort({ createdAt: -1, _id: -1 })`, `skip((page-1)*limit)` and `limit`.
  Pages are `ceil(total/limit)`, including zero pages for an empty library.
- Out-of-range requests return 200 with an empty items array and the requested
  page, true total and actual page count. The UI distinguishes this from a truly
  empty library and offers a first-page recovery action.
- Failures return a safe 503 without fabricating an empty library or zero total.
- `/web/api/contents`, saved-item details and all extension endpoints keep their
  existing contracts. The web UI alone switches to the new list endpoint.

This is offset pagination over live data, not a snapshot. The `_id` tie-break
prevents nondeterministic ordering of equal timestamps in an unchanged dataset.
Concurrent insertions/deletions can shift page boundaries. List/count operations
also run independently, so a concurrent write between them can briefly produce
different views. Snapshot/cursor pagination is outside this requested phase.

## UI

Both primary counters now use the server's `total`; the separate Page items badge
reflects the displayed page/filter. Previous/next controls show current and total
pages, disable at boundaries and during requests, and preserve the requested page
for retry after an error. Loading clears stale rows and hides unconfirmed counts.
An empty library shows zero and disables both directions; an out-of-range page
keeps the real total and offers Back to first page. Existing themes, reading-panel
ownership and responsive layout remain in place. No placeholder records or counts
are shipped in the UI.

## Files changed in this phase

| File | Change |
| --- | --- |
| `services/webContentService.js` | Paginated owner-scoped read and real count |
| `Routes/webRoute.js` | New authenticated library endpoint |
| `validators/libraryPagination.js` | Strict page/limit validation |
| `web/app.js` | Page state, true totals, navigation, loading/error/empty recovery |
| `web/index.html` | Controls, true-total labels and page-specific wording |
| `web/styles.css` | Pagination layout |
| `tests/helpers/webFixture.js` | Isolated count/skip test model support |
| `tests/webPagination.test.js` | Contract, ordering, bounds, isolation and failures |
| `tests/contentSaving.test.js` | Extension save appears in owner's paginated library |
| `scripts/verify-web-pagination.mjs` | Browser acceptance of navigation and totals |
| `scripts/verify-web-library.mjs` | Existing screen checks use paginated request |
| `docs/web-library.md` | Updated contract and link to this report |
| `docs/web-pagination.md` | This report |

Prior uncommitted phase-one web files remain intact. No commit, push, server
startup against live data, production write or deployment was performed in this
phase. Tests do not load `.env` or use production MongoDB.

## Verification actually run

- Focused web/API tests: **27 passed, 0 failed**, including eight pagination cases.
- Final full suite: **496 tests, 492 passed, 4 skipped, 0 failed**. This includes
  the regression that calls the original authenticated extension save route,
  commits to the test store, then reads that capture through the web library
  endpoint under the same owner. A body-supplied owner cannot change ownership.
- New browser suite: **7 checks passed**, using real routes/services with isolated
  in-memory models: 45 owner-A saves across three pages (20/20/5), another owner's
  excluded records, stable IDs/no repeats for equal timestamps, true total on all
  pages, disabled loading controls, same-page error retry, 320px layout,
  out-of-range recovery after a test-store deletion, and an actually empty library.
- Existing library browser suite: **13 checks passed**, including simulated
  Google login, reading, themes, existing page-local controls, security and logout.
- Screenshots of desktop page two and mobile last page were visually inspected.

All model/provider fixtures and sample records are confined to tests/harnesses.
These results verify application behavior, not live MongoDB query plans or a live
Google/provider deployment. Four existing optional dedicated-MongoDB integration
tests were explicitly disabled for the full run; their missing evidence is not
reported as a pass.

## Manual acceptance still required

1. On the configured local environment, sign in with the existing Google account
   and compare Total saves with your expected library size.
2. If there are more than 20 actual saves, move next/previous and check the titles,
   page indicator and constant total. Check the final partial page.
3. Save an article through the actual Chrome extension, refresh the first page,
   and confirm the new save and updated total appear for that same account.
4. Optionally test a second real account for isolation. The automated two-account
   checks used isolated model fixtures, not your account data.
5. Live MongoDB index use/performance, actual Google reauthentication and live
   Notion/TickTick delivery were not exercised by this phase's tests.
