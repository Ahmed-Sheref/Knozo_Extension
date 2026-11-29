import test from "node:test";
import assert from "node:assert/strict";
import Content from "../Models/Content.js";
import { createTickTickContentService } from "../services/ticktickContentService.js";
import { searchMongoBinary, startDisposableSearchMongo } from "./helpers/disposableSearchMongo.js";

test("local MongoDB arbitrates TickTick claims and content version conflicts", { skip: !searchMongoBinary(), timeout: 60000 }, async t => {
    const mongo = await startDisposableSearchMongo();
    t.after(mongo.close);
    const Contents = mongo.connection.model("ClaimContent", Content.schema.clone());
    await Contents.init();
    const make = () => Contents.create({ userId: "owner", title: "Original", rawText: "Original text",
        destinations: { ticktick: { enabled: true, options: { tags: [] } } },
        integrations: { ticktick: { status: "queued" } } });
    const doc = await make();
    let writes = 0;
    const service = createTickTickContentService({ ContentModel: Contents, getToken: async () => "test-only-token",
        getProjects: async () => { throw new Error("Inbox must not enumerate projects"); },
        createTask: async () => { writes++; return { id: "one-task" }; } });
    const input = { userId: "owner", contentId: String(doc._id) };
    const results = await Promise.allSettled(Array.from({ length: 10 }, () => service.syncContent(input)));
    assert.ok(results.some(result => result.status === "fulfilled"));
    assert.equal(writes, 1);
    await service.syncContent(input);
    assert.equal(writes, 1);
    await assert.rejects(service.syncContent({ ...input, userId: "other-owner" }), { code: "CONTENT_NOT_FOUND" });

    const newer = await make();
    const model = {
        findOne: filter => Contents.findOne(filter),
        findOneAndUpdate: (filter, update, options) => ({ select: async projection => {
            const current = await Contents.findById(newer._id);
            current.rawText = "A concurrently saved revision";
            await current.save();
            return Contents.findOneAndUpdate(filter, update, options).select(projection);
        } })
    };
    const stale = createTickTickContentService({ ContentModel: model, getToken: async () => "test-only-token",
        createTask: async () => { throw new Error("Must not dispatch stale content"); } });
    await assert.rejects(stale.syncContent({ userId: "owner", contentId: String(newer._id) }), { code: "TICKTICK_SYNC_IN_PROGRESS" });
    const saved = await Contents.findById(newer._id);
    assert.equal(saved.rawText, "A concurrently saved revision");
    assert.equal(saved.__v, 1);
    assert.equal(saved.integrations.ticktick.status, "queued");
});
