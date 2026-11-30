import test from "node:test";
import assert from "node:assert/strict";
import UsageCounter from "../Models/UsageCounter.js";
import Content from "../Models/Content.js";
import { createPlanUsageService, usagePeriod } from "../services/planUsageService.js";
import { createContentSummaryService } from "../services/contentSummaryService.js";
import { mapNotionContent } from "../integrations/notion/notionContentBlocks.js";
import { buildTickTickNoteContent } from "../services/ticktickContentService.js";
import { normalizedSavedUrl } from "../utils/normalizedSavedUrl.js";
import { startDisposableSearchMongo, searchMongoBinary } from "./helpers/disposableSearchMongo.js";

test("UTC daily, monthly and Monday weekly boundaries", () => {
    assert.equal(usagePeriod("week", new Date("2026-11-29T23:59:59Z")).key, "week:2026-11-23");
    assert.equal(usagePeriod("week", new Date("2026-11-30T00:00:00Z")).key, "week:2026-11-30");
    assert.equal(usagePeriod("month", new Date("2026-12-31")).resetsAt.toISOString(), "2027-01-01T00:00:00.000Z");
});
test("duplicate URLs remove tracking without discarding meaningful query parameters", () => {
    assert.equal(normalizedSavedUrl("https://EXAMPLE.com/read/?utm_source=mail&topic=ai#part"), "https://example.com/read?topic=ai");
    assert.notEqual(normalizedSavedUrl("https://example.com/read?topic=a"), normalizedSavedUrl("https://example.com/read?topic=b"));
    assert.equal(normalizedSavedUrl("javascript:alert(1)"), null);
});
test("atomic plan quotas and summary persistence on an isolated replica set", { skip: !searchMongoBinary(), timeout: 60000 }, async t => {
    const mongo = await startDisposableSearchMongo({ replicaSet: true }); t.after(mongo.close);
    const Counters = mongo.connection.model("QuotaCounter", UsageCounter.schema.clone());
    const Contents = mongo.connection.model("QuotaContent", Content.schema.clone());
    await Promise.all([Counters.createIndexes(), Contents.createIndexes()]);
    let clock = new Date("2026-11-28T10:00:00Z"), environment = "sandbox";
    const access = { getStatus: async userId => ({ proActive: userId === "pro", status: "active", currentPeriodEnd: new Date("2027-01-01") }) };
    const usage = createPlanUsageService({ Counters, access, now: () => clock, environment: () => environment });
    const make = analyze => createContentSummaryService({ Contents, counters: usage, analyze, startSession: () => mongo.connection.startSession() });
    let calls = 0;
    const summary = make(async () => { calls++; return { summary: "A recap.\n\n" + "Long text ".repeat(250) }; });
    const save = async (userId, service = summary) => {
        const prepared = await service.prepare({ userId, rawText: "Complete original article" });
        const session = await mongo.connection.startSession();
        let article;
        try { await session.withTransaction(async () => {
            [article] = await Contents.create([{ userId, title: "Article", rawText: "Complete original article", summary: prepared.summary }], { session });
            await service.finish(prepared, article, session);
        }); } finally { await session.endSession(); await service.release(prepared); }
        return { article, prepared };
    };
    await t.test("first ten summaries succeed; eleventh still saves the original", async () => {
        for (let i = 0; i < 10; i++) {
            const { article } = await save("free");
            const mapped = mapNotionContent(article);
            const heading = mapped.blocks.findIndex(b => b.heading_2?.rich_text[0].text.content === "AI Summary");
            assert.ok(heading > mapped.blocks.findIndex(b => b.paragraph?.rich_text[0].text.content === article.rawText));
            assert.ok(mapped.blocks.slice(heading + 1).every(b => b.paragraph.rich_text.every(r => r.text.content.length <= 2000)));
            assert.ok(buildTickTickNoteContent(article.rawText, article.summary).startsWith(article.rawText + "\n\nAI Summary\n"));
        }
        const { article, prepared } = await save("free");
        assert.equal(article.summary, null); assert.equal(prepared.limited, true); assert.equal(calls, 10);
        assert.equal(await Contents.countDocuments({ userId: "free" }), 11);
        assert.equal((await usage.getPlan("free")).usage.summaries.used, 10);
    });
    await t.test("parallel requests cannot reserve past remaining quota", async () => {
        const leases = await Promise.all(Array.from({ length: 25 }, () => usage.reserve("parallel", "summaries")));
        assert.equal(leases.filter(Boolean).length, 10);
        await Promise.all(leases.filter(Boolean).map(lease => usage.complete(lease)));
        assert.equal((await usage.getPlan("parallel")).usage.summaries.used, 10);
    });
    await t.test("failed and empty AI outputs do not count; retry counts once", async () => {
        const { article } = await save("retry", make(async () => { throw new Error("simulated provider failure"); }));
        assert.equal((await usage.getPlan("retry")).usage.summaries.used, 0);
        await Promise.all([summary.retry({ userId: "retry", contentId: article._id }), summary.retry({ userId: "retry", contentId: article._id })]);
        assert.equal((await usage.getPlan("retry")).usage.summaries.used, 1);
        assert.ok((await Contents.findById(article._id)).summaryCountedAt);
        await save("empty", make(async () => ({ summary: " " })));
        assert.equal((await usage.getPlan("empty")).usage.summaries.used, 0);
    });
    await t.test("Pro skips summary counters, existing saves never generate or count again", async () => {
        for (let i = 0; i < 12; i++) assert.ok((await save("pro")).article.summary);
        assert.equal(await Counters.countDocuments({ userId: "pro", kind: "summaries" }), 0);
        const existing = await Contents.findOne({ userId: "free", summary: { $ne: null } });
        const before = calls; assert.equal((await summary.prepare({ userId: "free", rawText: existing.rawText, existing })).summary, existing.summary);
        assert.equal(calls, before);
    });
    await t.test("Ask caps atomically, resets at UTC midnight; environments are isolated", async () => {
        const results = await Promise.all(Array.from({ length: 15 }, () => usage.consume("questions", "ask")));
        assert.equal(results.filter(Boolean).length, 5);
        environment = "production"; assert.equal((await usage.getPlan("questions")).usage.ask.used, 0);
        environment = "sandbox"; clock = new Date("2026-11-29T00:00:00Z"); assert.equal(await usage.consume("questions", "ask"), true);
        const data = await usage.getPlan("pro"); assert.equal(data.earlyAccess, true); assert.deepEqual(data.earlyAccessFeatures, []);
    });
});
