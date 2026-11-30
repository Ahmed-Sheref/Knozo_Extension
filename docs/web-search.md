# Phase three: keyword search

Historical keyword-search implementation notes below. The current implementation
also supports Atlas Automated Embedding, hybrid ranking and semantic quotas;
see [current activation and verification](atlas-semantic-search.md). Typing now
waits 300ms, and responses include search mode, optional semantic usage/reset note
and hybrid match types. Word search remains the fallback when disabled/unavailable.

## Existing implementation reused

Before edits, inspected the live working-tree files: Content schema/indexes,
extension routes/controllers and Bearer middleware, web-session resolution,
web routes/services, and the library's client-side filter/pagination state.
The prior search input only filtered the currently loaded page's title/URL.
The paginated library, total count, detail reader and login were already working
and were reused rather than rebuilt.

`Content.schema.indexes()` confirmed this declared compound index:

```js
{ userId: 1, title: "text", rawText: "text" }
```

It has no explicit language options. The new real-Mongo test created the same
schema indexes only in a new disposable database, inspected the resulting index
(`default_language: english`, `textIndexVersion: 3`), and verified through an
actual query plan that the text query used this index. No production index was
read, created, rebuilt or changed. No schema/model changes were made.

## API and semantics

```text
GET /web/api/search?q=React&limit=20
```

This route is separate from `/web/api/contents/:contentId` and all existing
endpoints retain their contracts. It uses the existing `requireWebSession`, then
passes only the verified session `userId` to `webSearchService`.

Validation accepts only `q` and `limit`. `q` must be one string, with whitespace
collapsed and trimmed, containing at least a Unicode letter/number word. It is
limited to 200 Unicode code points after normalization, with a raw-input guard
of 4096 UTF-16 units; invalid controls, empty values, arrays, objects, repeated
values and unknown options return 400. Limit defaults to 20 and accepts integers
1–50. No client-provided user ID or Mongo query object is accepted.

Keywords are extracted from letters/numbers/combining marks and joined by spaces.
Punctuation separates keywords; quotes and minus signs do not enable Mongo
phrase/negation operators in this UI. The application passes:

```js
{ userId: authenticatedUserId, $text: { $search: keywordText } }
```

Equality on the non-text `userId` prefix is required by this existing index.
MongoDB supplies word matching and its existing English stemming/stop-word
behavior. Multiple keywords follow MongoDB `$text` OR semantics. This is not
substring/prefix matching, semantic search or natural-language question answering.
Search covers title and original rawText, not URL, tags or AI summary.

Results sort by textScore descending, then createdAt descending and `_id`
descending. Query execution has a five-second maxTimeMS. The response is:

```text
{ status: "success", data: { q, items, hasMore } }
```

Each item exposes only `id`, `title`, `url`, `createdAt`, `excerpt`. The service
reads at most limit+1 matches to detect truncation, and returns at most limit.
`hasMore` is not a fabricated total. The original library total remains separate.

Excerpts use only the matching owner's stored original text. Whitespace is
collapsed; a window near the first literal keyword occurrence is selected, or
the beginning if no literal occurrence is present (for example a title-only or
stemmed match). The excerpt is bounded to 240 Unicode code points including
ellipses, without splitting surrogate pairs. No AI, HTML interpretation, external
fetching or answer generation is used. All displayed text uses textContent.

Search failures return a fixed safe 503 instead of pretending to have no results.
Routes do not log query text, exceptions, cookies, tokens or provider payloads.
The existing app logger uses the request path rather than its query string.

## Library behavior

The existing top search box now searches all of the authenticated owner's saved
titles/content on the server, including articles outside the visible page. Results
reuse library cards and source/date/read controls and include the saved excerpt.
The input waits 250ms after typing; pending requests are aborted. A shared view
epoch invalidates older library/search responses **immediately on input change**,
including during the debounce interval, not only when the next request starts.

Search mode has loading, validation-error, service-error/retry and genuine empty
states. Source filters operate on returned matches. Search preserves MongoDB's
relevance order; the existing per-page sort control is replaced by a relevance
label during search. Results are capped and truncation asks users to refine
keywords instead of implying that all matches have been counted.

Pagination and its saved page number are kept separate from search results.
Clearing the input or pressing Clear search cancels the search, invalidates late
responses, and reloads the previous library page and its true database total.
The total-saves counters are never replaced with the result count. Logout clears
private results and cancels pending work. Search creates no content and does not
call Groq, embeddings, Notion, TickTick, or another external service.

## Arabic: actual observations

Executed on **MongoDB 8.3.4**, text index version 3 with its existing English
default, using independent synthetic Arabic documents in a disposable local DB.
These observations apply to this tested setup; they are not a general Arabic
language analyzer guarantee.

| Test | Observed result |
| --- | --- |
| `البرمجة` in title and rawText | Both matching owner documents returned |
| `برمجة` when only `البرمجة` was stored | No match; no automatic Arabic article stripping |
| `مكتبة` and `مَكْتَبَة` in separate documents | Both queries returned both documents; these diacritics did not prevent matching |
| `مكتبات` vs document containing only `مكتبة` | Did not match the singular-only document |
| `مكتب` vs stored `مكتبة`/`مكتبات` | No match; no Arabic root expansion |
| `إيمان` vs `ايمان` | Matched their respective documents only |
| `أحمد` vs `احمد` | Matched their respective documents only |
| `على` vs `علي` | Matched their respective documents only |
| `تطوير` vs `تطو` | Full word matched; the prefix did not |

Arabic isn't listed among the legacy text-index stemming languages. No language
option, index rebuild, normalization migration or additional analyzer was added.
Official references: [languages](https://www.mongodb.com/docs/manual/reference/text-search-languages/),
[language defaults](https://www.mongodb.com/docs/manual/core/indexes/index-types/index-text/specify-text-index-language/),
[compound text restrictions](https://www.mongodb.com/docs/manual/core/indexes/index-types/index-text/text-index-restrictions/).

## Files changed in this phase

| Files | Change |
| --- | --- |
| `validators/contentSearch.js` | Query/limit validation and literal keyword extraction |
| `services/webSearchService.js` | Owner-scoped text search, relevance order and deterministic excerpts |
| `Routes/webRoute.js` | New web search route; existing routes unchanged |
| `web/app.js`, `web/index.html`, `web/styles.css` | Server-search UI, excerpts, cancellation/epochs, error and clear/restore behavior |
| `tests/webSearch.test.js` | Validator, excerpt, HTTP access/isolation and failure checks |
| `tests/webSearchMongo.integration.test.js` | Real text-index matching/query plan and Arabic observations |
| `tests/helpers/disposableSearchMongo.js` | Dedicated local test mongod startup/teardown, fresh temp dbpath/port/database |
| `tests/helpers/webFixture.js` | Isolated search fixtures and optional real test Content model injection |
| `tests/contentSaving.test.js` | Existing extension save regression also verifies search visibility |
| `scripts/verify-web-search.mjs` | Browser acceptance against real MongoDB with fixture-only auth |
| `scripts/verify-web-library.mjs` | Existing screen checks updated for asynchronous server search |
| `docs/web-library.md`, `docs/web-search.md` | Current contract and this phase report |

Prior uncommitted web work is preserved. No JWT/session lifetime, provider login,
content ownership policy, save/sync logic, package dependency, schema or index
definition changed in this phase. No commit, push or deployment was performed.

## Verification actually run

- Focused web/search/pagination suites: **39 passed, zero failed**, including
  real local MongoDB searches. The unit model fixtures are explicitly distinguished
  from the actual MongoDB word-matching tests.
- Final full `npm test`: **508 tests, 504 passed, 4 skipped, 0 failed**. The four
  existing optional external-MongoDB integration URIs were disabled. The new
  local search integration was executed, not skipped. The extension save → web
  pagination → search regression passed using the original app routes with
  isolated persistence/provider fixtures.
- New browser suite: **9 checks passed** against actual local MongoDB and real
  web routes/services: cross-page title/body search, owner isolation, excerpts,
  Arabic/mobile, clearing back to page two with unchanged IDs/total, late-response
  ordering even when AbortController is deliberately ignored, in-flight clearing,
  invalid/service errors/retry, logout and post-logout rejection.
- Existing library browser suite: **13 checks passed**. Existing pagination
  browser suite: **7 checks passed**.
- Backend formatting: **90 files checked, zero need formatting**. Syntax and
  scoped diff checks passed. Desktop English and mobile Arabic search screenshots
  were visually inspected.

The first sandboxed real-Mongo attempt failed to start the dedicated mongod.
It was rerun outside that sandbox with approval and passed. All final runs above
completed with no unresolved test failures; the startup failure was not hidden
or reclassified as a passing test.

The Mongo test helper starts an installed mongod on loopback with a new random
port and empty temp dbpath/database, creates only the unchanged schema indexes
there, and stops the child after testing. It never loads `.env`, uses production
URIs/data or changes an installed MongoDB service. Temp test directories remain
for inspection. On systems without the known local binary, the integration test
reports a skip; it must not be counted as passed there.

## Manual acceptance remaining

On your configured local app, search a known word such as React from your actual
saved articles; test a word you know is absent, then clear the search while on a
later library page. Check that its page indicator and total return. Save a new
article using the real Chrome extension and search for a distinctive word in it.
Try Arabic spelling variants with the limitations above in mind.

Your live database's actual index existence, live Google reauthentication,
real extension/provider traffic and large-collection performance were not tested.
If the expected index is absent on that database, search returns a safe error;
this phase does not silently create or rebuild production indexes.
