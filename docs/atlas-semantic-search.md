# Meaning search activation

Implementation uses Atlas Automated Embedding with Voyage `voyage-4`.
Atlas embeds the saved source text and each natural-language query, and updates
vectors asynchronously. A separate embedding API key or vector database is not required.

## What was checked on 2026-11-28

- Read-only SendGrid credit API accepted the configured key and returned remaining
  0, used 0 and total 0. This does not prove delivery; review the Email API plan
  and verified sender, then use Settings → Weekly email → Send me a test email
  and verify Email Activity shows Delivered. No real message was sent by the agent.
- Read-only Atlas metadata connection succeeded. `listSearchIndexes` returned
  an empty list for the configured Content collection. No vector index was created.
- No real Atlas data was backfilled, no paid inference was triggered and no
  deployment was published. Local tests cannot prove live model relevance.

## Owner setup

1. In Atlas, open the project and cluster referenced by the server's existing
   `DATABASE`, then open Search & Vector Search. Automated Embedding is enabled
   by creating the `autoEmbed` vector index below; a separate enable toggle is
   not required. Atlas docs
   currently list support for Free, Flex and Dedicated clusters; M10+ also needs
   storage auto-scaling. Review Atlas embedding usage/billing in your account.
2. Keep `ATLAS_AUTOMATED_EMBEDDING_ENABLED=false` while preparing the index.
   Make sure `DATABASE` targets the intended database. The app already uses it;
   do not paste the URI or API keys into chat.
3. From the repository directory, inspect the exact new index definition:

   ```powershell
   node scripts/createVectorIndex.js --print
   ```

   Index name: `content_embedding_index`, type: `vectorSearch`, fields:

   ```json
   {
     "fields": [
       { "type": "autoEmbed", "modality": "text", "path": "semanticText", "model": "voyage-4" },
       { "type": "filter", "path": "userId" }
     ]
   }
   ```

4. Create it on the existing Content collection (normally `contents`). The
   database user needs Search Index Management permissions. This command creates
   a new index and refuses to replace a different existing definition:

   ```powershell
   node scripts/createVectorIndex.js --apply
   ```

   Alternatively paste the inner definition into Atlas Vector Search's JSON
   editor for `contents`, using the exact name/type above.
5. Prepare legacy documents. First command is read-only. The second writes only
   combined source text in batches of 50; it preserves timestamps, skips unchanged
   data and retries three times. Re-run after concurrent edits to reconcile skips.

   ```powershell
   node scripts/backfillEmbeddings.js
   node scripts/backfillEmbeddings.js --apply
   node scripts/check-vector-search.js
   ```

6. Wait until Atlas reports `READY` and `queryable: true` and has indexed the
   backfilled documents. Set the **only new variable**
   `ATLAS_AUTOMATED_EMBEDDING_ENABLED=true` in the server environment, then restart
   `npm run dev` (or restart the deployed service). This does not require an
   extension rebuild. Readiness is cached for 30 seconds.
7. Save two articles under the same test account: one about concentration with
   no literal `focus`, another containing `focus`. Search `ways to focus`.
   Confirm Word match and Meaning match, one usage increment, and no results
   from a second account. Semantic scores/relevance depend on real saved content.
8. Free: five meaning searches per Monday-based UTC week. Pro: 200 per UTC day.
   After quota exhaustion, words still work and a reset note appears. Ask AI can
   use the same meaning retrieval without spending semantic quota; it consumes
   only Ask quota and uses words if semantic allowance is exhausted.

No other field migration is needed for this feature. Existing URL/plan migration
instructions remain in `GO_LIVE_POLAR.md`. Disable the flag to return to word-only
search; source text/index may stay in place. Removing the index is an owner action.

## Implementation and verification

- Source is title + summary + tags + first 2,000 text characters, with HTML,
  script/style content and images removed. Model save middleware stores source
  atomically; recovered summaries update it in their existing transaction.
  Atlas performs the expensive embedding only after committed writes become visible.
- Source is hidden from normal reads and JSON responses. No numeric embedding
  field is needed; Atlas owns vector storage and inference.
- Keyword and semantic retrieval run concurrently. Top 20 candidates from each
  feed Reciprocal Rank Fusion (`1/(60+rank)`). Similarity floor is 0.35 in
  `config/vectorSearch.js`. Duplicate IDs merge; combined evidence gets `both`.
- Tenant filter is indexed `userId`, repeated after vector search and checked in
  application code. HTTP callers cannot supply it or bypass semantic quotas.
- Atomic expiring quota reservations prevent overspend under concurrency. Failed
  vectors/missing index/keyword failures release reservations. Readiness includes
  the required field definitions so an absent index's silent empty response is
  never charged. A valid query with no relevant matches still counts once.
- UI waits 300ms, ignores stale responses, displays match badges, Words + meaning
  chip, usage and calm quota notes. Destination/source/tag filters keep working.
- Tests: `tests/semanticSearch.test.js`, `tests/semanticSearchMongo.integration.test.js`,
  `tests/webAsk.test.js`, `scripts/verify-semantic-search.mjs`.
- Final full suite: 619 passed, 0 failed, 4 optional tests skipped (623 total).
  Browser verification: four semantic states (360/1440, light/dark) plus ten
  real local MongoDB word-search/regression scenarios. Backend formatting passes.

Sources: [Atlas Automated Embedding](https://www.mongodb.com/docs/vector-search/crud-embeddings/automated-embedding/),
[cluster configuration](https://www.mongodb.com/docs/vector-search/crud-embeddings/automated-embedding/management/),
[`$vectorSearch` textual query syntax](https://www.mongodb.com/docs/vector-search/query/aggregation-stages/vector-search-stage/).

## Files for this change

New: `config/vectorSearch.js`, `utils/embeddingText.js`,
`services/embeddingService.js`, `services/embeddingBackfillService.js`,
`scripts/createVectorIndex.js`, `scripts/backfillEmbeddings.js`,
`scripts/check-vector-search.js`, `scripts/check-sendgrid.js`,
`tests/semanticSearch.test.js`, `tests/semanticSearchMongo.integration.test.js`,
`scripts/verify-semantic-search.mjs`, this guide.

Updated: `Models/Content.js`, `services/contentSummaryService.js`,
`services/planUsageService.js`, `services/webSearchService.js`,
`services/webAskService.js`, `tests/webAsk.test.js`, `.env.example`,
`web/index.html`, `web/app.js`, `web/billing-web.js`, `web/styles.css`,
`docs/GO_LIVE_POLAR.md`, `docs/web-search.md`, `docs/part3-progress.md`.
