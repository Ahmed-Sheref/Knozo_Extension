import test from "node:test";
import assert from "node:assert/strict";
import { embeddingText } from "../utils/embeddingText.js";
import { createEmbeddingService } from "../services/embeddingService.js";
import { createWebSearchService, reciprocalRankFusion } from "../services/webSearchService.js";
import { VECTOR_INDEX, vectorIndexDefinition } from "../config/vectorSearch.js";

test("embedding source strips HTML and excludes images; captured text is capped at 2000", () => {
    const input = { title: "<b>Title</b>", summary: "<p>Summary &amp; notes</p>", tags: ["reading"], rawText: "<script>SECRET</script><img src='private'>" + "a".repeat(3000), images: ["private image"] };
    assert.equal(embeddingText(input), "Title\nSummary & notes\nreading\n" + "a".repeat(2000));
    assert.doesNotMatch(embeddingText(input), /SECRET|private|<|>/);
});

test("reciprocal rank fusion deduplicates IDs and prioritizes combined evidence", () => {
    const ranked = reciprocalRankFusion([{ _id: "a" }, { _id: "b" }], [{ _id: "b" }, { _id: "c" }, { _id: "c" }]);
    assert.deepEqual(ranked.map(r => [r.record._id, r.matchType]), [["b", "both"], ["a", "word"], ["c", "meaning"]]);
    assert.equal(ranked[0].rank, 1 / 62 + 1 / 61);
});

test("Atlas pipeline uses textual query, indexed owner filter, threshold and explicit projection", async () => {
    let pipeline, options;
    const service = createEmbeddingService({ enabled: () => true, Contents: { aggregate: stages => {
        pipeline = stages; return { option: async opts => { options = opts; return [
            { _id: "own", userId: "owner", semanticScore: 0.7 },
            { _id: "weak", userId: "owner", semanticScore: 0.2 },
            { _id: "private", userId: "other", semanticScore: 0.99 }
        ]; } };
    } } });
    assert.deepEqual((await service.search("owner", "remember reading")).map(r => r._id), ["own"]);
    assert.deepEqual(pipeline[0].$vectorSearch, { index: VECTOR_INDEX, path: "semanticText", query: { text: "remember reading" }, filter: { userId: "owner" }, numCandidates: 400, limit: 20 });
    assert.equal(pipeline[1].$project.semanticText, undefined);
    assert.deepEqual(options, { maxTimeMS: 8000 });
});

test("readiness requires a queryable auto-embedding index and coalesces concurrent metadata checks", async () => {
    let queries = 0, time = 0;
    let index = { name: VECTOR_INDEX, type: "vectorSearch", status: "READY", queryable: true, latestDefinition: vectorIndexDefinition() };
    const service = createEmbeddingService({ now: () => time, enabled: () => true, Contents: { collection: { listSearchIndexes: () => ({ toArray: async () => { queries++; return index ? [index] : []; } }) } } });
    assert.deepEqual(await Promise.all([service.available(), service.available()]), [true, true]); assert.equal(queries, 1);
    time = 30001; index = null; assert.equal(await service.available(), false);
    time = 60002; index = { name: VECTOR_INDEX, type: "vectorSearch", status: "BUILDING", queryable: false }; assert.equal(await service.available(), false);
});

test('a ready vector index using another embedding model never enables semantic search', async () => {
    const definition = vectorIndexDefinition(); definition.fields[0].model = 'other-model';
    const service = createEmbeddingService({ enabled: () => true, log: () => {}, Contents: { collection: { listSearchIndexes: () => ({ toArray: async () => [{ name: VECTOR_INDEX, type: 'vectorSearch', status: 'READY', queryable: true, latestDefinition: definition }] }) } } });
    assert.equal(await service.available(), false);
});

function fixture({ failed = false, ready = true, exhausted = false, used = 0, window = "week" } = {}) {
    const calls = { reserves: 0, complete: 0, release: 0, vector: 0 };
    const semantic = () => ({ used, limit: window === "week" ? 5 : 200, window, resetsAt: "2026-11-30T00:00:00Z" });
    const word = { _id: "word", title: "Reading", rawText: "Original reading text", tags: [] };
    const meaning = { _id: "meaning", title: "Memory and sleep", rawText: "Memory consolidation" };
    const query = { select() { return this; }, sort() { return this; }, limit() { return this; }, maxTimeMS() { return this; }, lean: async () => [word] };
    const service = createWebSearchService({ Contents: { find: f => { assert.equal(f.userId, "owner"); return query; } },
        embedding: { enabled: () => true, available: async () => ready, search: async () => { calls.vector++; return failed ? null : [meaning, word]; } },
        usage: { reserve: async (id, kind) => { assert.equal(id, "owner"); assert.equal(kind, "semantic"); calls.reserves++; return exhausted ? null : { id: "lease" }; }, complete: async () => { used++; calls.complete++; return true; }, release: async () => { calls.release++; }, getUsage: async () => semantic() } });
    return { service, calls };
}

test("a hybrid request consumes once regardless of result count and returns safe match metadata", async () => {
    const f = fixture(); const result = await f.service.search("owner", { q: "remember reading" });
    assert.deepEqual(result.items.map(r => r.matchType), ["both", "meaning"]);
    assert.equal(result.searchMode, "hybrid"); assert.equal(result.usage.semantic.used, 1);
    assert.equal(f.calls.reserves, 1); assert.equal(f.calls.complete, 1);
    assert.ok(result.items.every(r => !Object.hasOwn(r, "rawText") && !Object.hasOwn(r, "semanticScore")));
});

test("vector failure releases reservation and retains unlimited word results", async () => {
    const f = fixture({ failed: true }); const result = await f.service.search("owner", { q: "reading" });
    assert.equal(result.searchMode, "word"); assert.equal(result.items[0].id, "word");
    assert.equal(f.calls.complete, 0); assert.equal(f.calls.release, 1);
});

test("missing/unready Atlas index never reserves or consumes a query", async () => {
    const f = fixture({ ready: false }); const result = await f.service.search("owner", { q: "reading" });
    assert.equal(result.searchMode, "word"); assert.equal(f.calls.reserves, 0); assert.equal(f.calls.vector, 0);
});

test("Atlas failures expose only a fixed diagnostic code", async () => {
    const messages = [];
    const service = createEmbeddingService({ enabled: () => true, log: reason => messages.push(reason), Contents: { aggregate: () => ({ option: async () => { throw new Error("provider secret payload"); } }) } });
    assert.equal(await service.search("owner", "focus"), null);
    assert.deepEqual(messages, ["VECTOR_QUERY_FAILED"]);
});

test("exhausted Free and Pro quotas keep word search with appropriate reset copy", async () => {
    for (const window of ["week", "day"]) {
        const f = fixture({ exhausted: true, window }); const result = await f.service.search("owner", { q: "reading" });
        assert.equal(result.searchMode, "word"); assert.match(result.note, window === "week" ? /reset on Monday/ : /resets tomorrow/);
        assert.equal(f.calls.vector, 0); assert.equal(f.calls.complete, 0);
    }
});

test("Ask retrieval uses meaning independently of the separate semantic allowance", async () => {
    for (const used of [0, 5]) {
        const f = fixture({ used }); const result = await f.service.search("owner", { q: "reading", limit: "6" }, { semanticQuota: false });
        assert.equal(result.searchMode, "hybrid"); assert.equal(f.calls.vector, 1); assert.equal(f.calls.reserves, 0); assert.equal(f.calls.complete, 0);
    }
});
