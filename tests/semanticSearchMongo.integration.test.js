import test from "node:test";
import assert from "node:assert/strict";
import Content from "../Models/Content.js";
import UsageCounter from "../Models/UsageCounter.js";
import { createPlanUsageService } from "../services/planUsageService.js";
import { createWebSearchService } from "../services/webSearchService.js";
import { backfillEmbeddings } from "../services/embeddingBackfillService.js";
import { embeddingText } from "../utils/embeddingText.js";
import { searchMongoBinary, startDisposableSearchMongo } from "./helpers/disposableSearchMongo.js";

test("hybrid search, atomic semantic quota and source backfill on isolated MongoDB", { skip: !searchMongoBinary(), timeout: 60000 }, async t => {
    const mongo = await startDisposableSearchMongo(); t.after(mongo.close);
    const Contents = mongo.connection.model("SemanticContent", Content.schema.clone());
    const Counters = mongo.connection.model("SemanticCounter", UsageCounter.schema.clone());
    await Promise.all([Contents.createIndexes(), Counters.createIndexes()]);
    const usage = createPlanUsageService({ Counters, access: { getStatus: async id => ({ proActive: id === "pro" }) }, now: () => new Date("2026-11-28T12:00:00Z"), environment: () => "sandbox" });
    const [word, meaning, other] = await Contents.create([
        { userId: "free", title: "Ways to focus", rawText: "Focus ideas", tags: ["reading"] },
        { userId: "free", title: "Concentration habits", rawText: "Deep work techniques" },
        { userId: "other", title: "Private focus", rawText: "Other owner's secrets" }
    ]);
    let vectorCalls = 0, fail = false;
    const embedding = { enabled: () => true, available: async () => true, search: async owner => {
        vectorCalls++; if (fail) return null;
        return Contents.find({ userId: owner, _id: meaning._id }).select("title rawText tags createdAt").lean();
    } };
    const service = createWebSearchService({ Contents, usage, embedding });
    await t.test("five searches under concurrency count once each; remaining requests use words", async () => {
        const results = await Promise.all(Array.from({ length: 12 }, () => service.search("free", { q: "ways to focus" })));
        assert.equal(results.filter(r => r.searchMode === "hybrid").length, 5);
        assert.equal(vectorCalls, 5); assert.equal((await usage.getUsage("free", "semantic")).used, 5);
        assert.ok(results.every(r => r.items.some(i => i.id === String(word._id))));
        assert.ok(results.every(r => r.items.every(i => i.id !== String(other._id))));
        const hybrid = results.find(r => r.searchMode === "hybrid");
        assert.equal(hybrid.items.find(i => i.id === String(meaning._id)).matchType, "meaning");
    });
    await t.test("provider failure and Ask retrieval never increase semantic counter", async () => {
        fail = true;
        await service.search("retry", { q: "focus" });
        assert.equal((await usage.getUsage("retry", "semantic")).used, 0);
        fail = false;
        await service.search("ask", { q: "focus" }, { semanticQuota: false });
        assert.equal((await usage.getUsage("ask", "semantic")).used, 0);
        assert.equal((await service.search("free", { q: "focus" }, { semanticQuota: false })).searchMode, "hybrid");
        assert.equal((await usage.getUsage("free", "semantic")).used, 5);
    });
    await t.test("Pro has 200 semantic requests per UTC day", async () => {
        const leases = await Promise.all(Array.from({ length: 205 }, () => usage.reserve("pro", "semantic")));
        assert.equal(leases.filter(Boolean).length, 200);
        await Promise.all(leases.filter(Boolean).map(lease => usage.complete(lease)));
        const state = await usage.getUsage("pro", "semantic");
        assert.equal(state.used, 200); assert.equal(state.window, "day"); assert.equal(state.resetsAt.toISOString(), "2026-11-29T00:00:00.000Z");
    });
    await t.test("source text updates atomically on save, remains excluded from API projections", async () => {
        word.title = "Updated focus title"; word.tags = ["attention"]; await word.save();
        const full = await Contents.findById(word._id).select("+semanticText").lean();
        assert.equal(full.semanticText, embeddingText(full));
        assert.equal((await Contents.findById(word._id).lean()).semanticText, undefined);
    });
    await t.test("backfill batches 50, dry-runs safely, retries, reruns without touching timestamps", async () => {
        // Raw inserts simulate legacy documents predating the source field.
        const oldDate = new Date("2025-01-01");
        await Contents.collection.insertMany(Array.from({ length: 55 }, (_, i) => ({ userId: "legacy", title: `Title ${i}`, rawText: "Old article", updatedAt: oldDate })));
        let batches = 0;
        const dry = await backfillEmbeddings(Contents, { progress: () => batches++ });
        assert.equal(dry.changed, 55); assert.equal(batches, 2);
        assert.equal(await Contents.countDocuments({ userId: "legacy", semanticText: { $exists: true } }), 0);
        let attempts = 0;
        const model = { find: (...args) => Contents.find(...args), bulkWrite: (...args) => { if (++attempts === 1) throw new Error("Transient network failure"); return Contents.bulkWrite(...args); } };
        const result = await backfillEmbeddings(model, { apply: true, pause: async () => {} });
        assert.equal(result.changed, 55); assert.ok(attempts >= 3);
        assert.equal((await backfillEmbeddings(Contents, { apply: true })).changed, 0);
        assert.equal(await Contents.countDocuments({ userId: "legacy", updatedAt: oldDate, semanticText: { $exists: true } }), 55);
    });
    await t.test("backfill cannot overwrite source text prepared by a concurrent article edit", async () => {
        const inserted = await Contents.collection.insertOne({ userId: "race", title: "Old title", rawText: "Saved content", updatedAt: new Date("2025-01-01") });
        let edited = false;
        const model = { find: (...args) => Contents.find(...args), bulkWrite: async (...args) => {
            if (!edited) {
                edited = true;
                const article = await Contents.findById(inserted.insertedId); article.title = "New title"; await article.save();
            }
            return Contents.bulkWrite(...args);
        } };
        const result = await backfillEmbeddings(model, { apply: true });
        assert.equal(result.concurrent, 1);
        const current = await Contents.findById(inserted.insertedId).select("+semanticText").lean();
        assert.ok(current.semanticText.startsWith("New title"));
        assert.equal((await backfillEmbeddings(Contents, { apply: true })).changed, 0);
    });
});
