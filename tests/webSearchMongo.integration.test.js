import test from "node:test";
import assert from "node:assert/strict";
import Content from "../Models/Content.js";
import { createWebSearchService } from "../services/webSearchService.js";
import { searchMongoBinary, startDisposableSearchMongo } from "./helpers/disposableSearchMongo.js";

test("real local MongoDB text search: English, Arabic and ownership", { skip: !searchMongoBinary(), timeout: 60000 }, async t => {
    const mongo = await startDisposableSearchMongo();
    t.after(mongo.close);
    const Contents = mongo.connection.model("Content", Content.schema.clone());
    const build = await mongo.connection.db.admin().command({ buildInfo: 1 });
    console.log("SEARCH_TEST_MONGO_VERSION " + build.version);
    await Contents.createIndexes();
    const indexes = await Contents.collection.indexes();
    const index = indexes.find(item => item.weights?.title && item.weights?.rawText);
    assert.ok(index);
    assert.equal(index.key.userId, 1);
    assert.equal(index.default_language, "english");
    assert.equal(index.textIndexVersion, 3);
    const service = createWebSearchService({ Contents });
    const docs = await Contents.create([
        { userId: "owner-a", title: "React component basics", rawText: "Build interfaces with components.", url: "https://example.test/react" },
        { userId: "owner-a", title: "Browser notes", rawText: "An introduction. ".repeat(30) + "React hooks simplify state handling. " + "More reading. ".repeat(30) },
        { userId: "owner-a", title: "دليل البرمجة", rawText: "نتعلم تطوير التطبيقات وكتابة البرامج." },
        { userId: "owner-a", title: "ملاحظات عربية", rawText: "تعلم البرمجة خطوة بخطوة. أساسيات ومبادئ." },
        { userId: "owner-a", title: "Arabic form A", rawText: "مكتبة إيمان أحمد على" },
        { userId: "owner-b", title: "React private owner", rawText: "React confidentialword لايظهرللآخرين" },
        { userId: "owner-a", title: "Arabic form B", rawText: "مَكْتَبَة مكتبات ايمان احمد علي" }
    ]);
    await t.test("React matches title and rawText and uses the compound index", async () => {
        const result = await service.search("owner-a", { q: " React " });
        assert.deepEqual(new Set(result.items.map(item => item.id)), new Set(docs.slice(0, 2).map(item => String(item._id))));
        assert.ok(result.items.find(item => item.id === String(docs[1]._id)).excerpt.includes("React hooks"));
        assert.ok(result.items.every(item => Array.from(item.excerpt).length <= 240));
        const plan = await Contents.find({ userId: "owner-a", $text: { $search: "React" } }).explain("queryPlanner");
        assert.ok(JSON.stringify(plan.queryPlanner.winningPlan).includes(index.name));
    });
    await t.test("missing words are empty; another owner cannot leak a title or excerpt", async () => {
        for (const q of ["notpresentxyz", "confidentialword", "لايظهرللآخرين"]) assert.equal((await service.search("owner-a", { q })).items.length, 0);
        const result = await service.search("owner-b", { q: "React" });
        assert.equal(result.items.length, 1);
        assert.equal(result.items[0].id, String(docs[5]._id));
    });
    await t.test("Arabic words in titles and body are actually matched", async () => {
        const result = await service.search("owner-a", { q: "البرمجة" });
        assert.deepEqual(new Set(result.items.map(item => item.id)), new Set(docs.slice(2, 4).map(item => String(item._id))));
        assert.equal((await service.search("owner-a", { q: "برمجة" })).items.length, 0);
    });
    await t.test("record actual Arabic normalization limits without adding a language analyzer", async () => {
        const observations = {};
        for (const q of ["مكتبة", "مَكْتَبَة", "مكتبات", "مكتب", "إيمان", "ايمان", "أحمد", "احمد", "على", "علي", "تطوير", "تطو"]) {
            observations[q] = (await service.search("owner-a", { q })).items.map(item => item.title);
        }
        // Public synthetic test phrases only; no user content or query logs.
        console.log("ARABIC_SEARCH_OBSERVATIONS " + JSON.stringify(observations));
        assert.equal(observations["مكتب"].length, 0);
        assert.equal(observations["تطو"].length, 0);
        assert.deepEqual(new Set(observations["مكتبة"]), new Set(["Arabic form A", "Arabic form B"]));
        assert.deepEqual(new Set(observations["مَكْتَبَة"]), new Set(["Arabic form A", "Arabic form B"]));
        assert.deepEqual(observations["مكتبات"], ["Arabic form B"]);
        assert.deepEqual(observations["إيمان"], ["Arabic form A"]);
        assert.deepEqual(observations["ايمان"], ["Arabic form B"]);
        assert.deepEqual(observations["أحمد"], ["Arabic form A"]);
        assert.deepEqual(observations["احمد"], ["Arabic form B"]);
        assert.deepEqual(observations["على"], ["Arabic form A"]);
        assert.deepEqual(observations["علي"], ["Arabic form B"]);
    });
    await t.test("more than the limit is capped with hasMore", async () => {
        const result = await service.search("owner-a", { q: "React", limit: "1" });
        assert.equal(result.items.length, 1);
        assert.equal(result.hasMore, true);
        assert.equal((await service.search("owner-a", { q: "React", limit: "2" })).hasMore, false);
    });
});
