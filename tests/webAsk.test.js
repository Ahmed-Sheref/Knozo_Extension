import test from "node:test";
import assert from "node:assert/strict";
import { createWebAskService } from "../services/webAskService.js";
import { webFixture, startWebFixture } from './helpers/webFixture.js';

test("exhausted Ask quota stops retrieval and AI with a plain 402 response", async () => {
    const service = createWebAskService({ usage: { reserve: async () => null },
        searchService: { search: async () => { assert.fail("No retrieval after quota exhaustion"); } },
        answer: async () => assert.fail("No AI after quota exhaustion") });
    await assert.rejects(service.ask("owner", { question: "What did I save?" }), { code: "ASK_LIMIT_REACHED", statusCode: 402 });
});

function fixture({ missing = false, failure = false } = {}) {
    const record = { _id: "saved", title: "React notes", rawText: "Original captured text", summary: "A saved summary" };
    const calls = [];
    const service = createWebAskService({
        usage: { reserve: async () => ({ id: "test-lease" }), complete: async () => true, release: async () => {} },
        searchService: { search: async (userId, query, options) => { assert.equal(userId, "owner"); assert.equal(query.limit, "6"); assert.deepEqual(options, { semanticQuota: false }); return { items: [{ id: "saved", title: record.title, url: null }] }; } },
        Contents: { find: filter => { assert.deepEqual(filter, { userId: "owner", _id: { $in: ["saved"] } }); return { select() { return this; }, lean: async () => missing ? [] : [record] }; } },
        answer: async (question, contexts) => { calls.push({ question, contexts }); if (failure) throw new Error("AI unavailable"); return "A fixture answer"; }
    });
    return { service, record, calls };
}
test("Ask uses only owner-scoped saved context without changing the original", async () => {
    const f = fixture(); const before = structuredClone(f.record);
    const result = await f.service.ask("owner", { question: "What is React?" });
    assert.equal(result.answer, "A fixture answer");
    assert.deepEqual(f.calls[0].contexts, [{ title: "React notes", text: "A saved summary\n\nOriginal captured text" }]);
    assert.deepEqual(f.record, before);
});
test("Ask does not generate an answer from search records removed before retrieval", async () => {
    const f = fixture({ missing: true });
    assert.deepEqual(await f.service.ask("owner", { question: "React?" }), { answer: null, sources: [] });
    assert.equal(f.calls.length, 0);
});
test("failed Ask leaves saved captures intact", async () => {
    const f = fixture({ failure: true }); const before = structuredClone(f.record);
    await assert.rejects(f.service.ask("owner", { question: "React?" }), /AI unavailable/);
    assert.deepEqual(f.record, before);
});
test("Ask rejects injected owner and unsupported input before retrieval", async () => {
    const f = fixture();
    for (const body of [{ question: "React?", userId: "other" }, { question: "" }, { question: {} }])
        await assert.rejects(f.service.ask("owner", body), { statusCode: 400 });
    assert.equal(f.calls.length, 0);
});

test('Ask completes only usable answers; provider failure and empty retrieval always release quota', async () => {
    for (const mode of ['success', 'failure', 'empty']) {
        const calls = { complete: 0, release: 0 };
        const service = createWebAskService({ usage: { reserve: async () => ({ id: 'lease' }), complete: async () => { calls.complete++; return true; }, release: async () => { calls.release++; } },
            searchService: { search: async () => ({ items: mode === 'empty' ? [] : [{ id: 'saved' }] }) },
            Contents: { find: () => ({ select() { return this; }, lean: async () => [{ _id: 'saved', rawText: 'Owner text' }] }) },
            answer: async () => { if (mode === 'failure') throw new Error('Provider failed'); return 'Useful answer'; } });
        if (mode === 'failure') await assert.rejects(service.ask('owner', { question: 'What did I save?' }));
        else await service.ask('owner', { question: 'What did I save?' });
        assert.equal(calls.complete, mode === 'success' ? 1 : 0); assert.equal(calls.release, 1);
    }
});

test('empty word-only retrieval reports unavailable, not absence, and releases the Ask allowance', async () => {
    let released=0;
    const service=createWebAskService({
        usage:{reserve:async()=>({id:'lease'}),complete:async()=>assert.fail('No answer to charge'),release:async()=>released++},
        searchService:{search:async()=>({items:[],searchMode:'word'})},
        answer:async()=>assert.fail('No retrieved context')
    });
    await assert.rejects(service.ask('owner',{question:'هل عندي حاجة تخص بوابة الدفع؟'}),{code:'ASK_RETRIEVAL_UNAVAILABLE',statusCode:503});
    assert.equal(released,1);
});

test('completed meaning search can report an empty library without claiming a service outage', async () => {
    const service=createWebAskService({
        usage:{reserve:async()=>({id:'lease'}),complete:async()=>assert.fail('No answer to charge'),release:async()=>{}},
        searchService:{search:async()=>({items:[],searchMode:'hybrid'})}
    });
    assert.deepEqual(await service.ask('owner',{question:'هل عندي حاجة تخص بوابة الدفع؟'}),{answer:null,sources:[]});
});

test('Ask route returns a fixed retryable code without leaking provider details',async t=>{
    const f=webFixture({secure:false,askService:{ask:async()=>{throw Object.assign(new Error('private-provider-error'),{code:'ASK_RETRIEVAL_UNAVAILABLE'});}}});
    const http=await startWebFixture(f);t.after(http.close);
    const token=await f.sessionService.create('owner-a');
    const session=await fetch(http.origin+'/web/api/session',{headers:{Cookie:`${f.settings.sessionCookie}=${token}`}});
    const {data}=await session.json();
    const response=await fetch(http.origin+'/web/api/ask',{method:'POST',headers:{Cookie:`${f.settings.sessionCookie}=${token}`,Origin:http.origin,'X-CSRF-Token':data.csrfToken,'Content-Type':'application/json'},body:JSON.stringify({question:'هل عندي حاجة تخص بوابة الدفع؟'})});
    assert.equal(response.status,503);
    const result=await response.json();assert.equal(result.code,'ASK_RETRIEVAL_UNAVAILABLE');assert.doesNotMatch(JSON.stringify(result),/private-provider/);
});
