import test from "node:test";
import assert from "node:assert/strict";
import { contentSearch } from "../validators/contentSearch.js";
import { contentExcerpt } from "../services/webSearchService.js";
import { webFixture, startWebFixture } from "./helpers/webFixture.js";

async function searchFixture(t)
{
    const f = webFixture();
    const http = await startWebFixture(f);
    t.after(http.close);
    const token = await f.sessionService.create("owner-a");
    return Object.assign(f, http, { headers: { cookie: `${f.settings.sessionCookie}=${token}` } });
}

test("search input normalizes whitespace and accepts bounded Unicode keywords", () => {
    assert.deepEqual(contentSearch({ q: "  React \n hooks  ", limit: "5" }), { q: "React hooks", words: ["React", "hooks"], searchText: "React hooks", limit: 5 });
    assert.equal(contentSearch({ q: "البرمجة" }).searchText, "البرمجة");
    assert.equal(contentSearch({ q: "مَكْتَبَة" }).searchText, "مَكْتَبَة");
    assert.equal(contentSearch({ q: "-React \"hooks\"" }).searchText, "React hooks");
});

test("invalid search input is rejected without passing Mongo operators or client identity", () => {
    for (const query of [{}, null, [], { q: [] }, { q: {} }, { q: 4 }, { q: "" }, { q: " \n " }, { q: "***" },
        { q: "\u0000React" }, { q: "a".repeat(201) }, { q: "React", userId: "other" }, { q: "React", $where: "code" },
        { q: "React", limit: "0" }, { q: "React", limit: "51" }, { q: "React", limit: "1.5" }, { q: "React", limit: [] }]) {
        assert.throws(() => contentSearch(query), error => error.statusCode === 400);
    }
});

test("excerpts are deterministic, whitespace normalized and bounded without generated content", () => {
    const raw = "Beginning words. ".repeat(30) + "React hooks are useful. " + "End words. ".repeat(50);
    const excerpt = contentExcerpt(raw, ["React"]);
    assert.ok(excerpt.includes("React hooks"));
    assert.ok(Array.from(excerpt).length <= 240);
    assert.equal(contentExcerpt("  One\n two.  ", ["absent"]), "One two.");
    assert.equal(contentExcerpt(null, ["React"]), "");
    assert.ok(Array.from(contentExcerpt("😀".repeat(300), ["absent"])).length <= 240);
});

test("search returns title/body matches, safe excerpts, and never other-owner content", async t => {
    const f = await searchFixture(t);
    f.records.push(
        { _id: "000000000000000000000001", userId: "owner-a", title: "React guide", rawText: "Useful saved original", createdAt: new Date(), integrations: { secret: true }, tags: ["learning", { private: true }] },
        { _id: "000000000000000000000002", userId: "owner-a", title: "Hooks", rawText: "React state and effects", createdAt: new Date() },
        { _id: "000000000000000000000003", userId: "owner-b", title: "React private", rawText: "React secretotherowner", createdAt: new Date() }
    );
    const response = await f.get("/web/api/search?q=React", { headers: f.headers });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const data = (await response.json()).data;
    assert.equal(data.items.length, 2);
    assert.deepEqual(Object.keys(data.items[0]), ["id", "title", "url", "createdAt", "excerpt", "tags"]);
    assert.deepEqual(data.items.find(item => item.title === "React guide").tags, ["learning"]);
    assert.ok(data.items.every(item => !JSON.stringify(item).includes("secretotherowner")));
    assert.equal(data.hasMore, false);
    assert.deepEqual(f.calls.finds[0], { userId: "owner-a", $text: { $search: "React" } });
    const absent = (await (await f.get("/web/api/search?q=secretotherowner", { headers: f.headers })).json()).data;
    assert.deepEqual(absent.items, []);
    assert.equal(absent.hasMore, false);
});

test("search rejects anonymous access and malformed query before any content lookup", async t => {
    const f = await searchFixture(t);
    assert.equal((await f.get("/web/api/search?q=React")).status, 401);
    for (const query of ["q=", "q=%20%20", "q[]=React", "q=React&q=Vue", "q[$ne]=React", "q=React&userId=owner-b", "q=React&limit=51"])
        assert.equal((await f.get(`/web/api/search?${query}`, { headers: f.headers })).status, 400, query);
    assert.equal(f.calls.finds.length, 0);
});

test("limit caps results honestly and database failures are not presented as no matches", async t => {
    const f = await searchFixture(t);
    for (let i = 0; i < 3; i++) f.records.push({ _id: String(i), userId: "owner-a", title: "React notes", rawText: "Saved text" });
    const limited = (await (await f.get("/web/api/search?q=React&limit=1", { headers: f.headers })).json()).data;
    assert.equal(limited.items.length, 1);
    assert.equal(limited.hasMore, true);
    t.mock.method(f.searchService, "search", async () => { throw new Error("private credentials must not leak"); });
    const response = await f.get("/web/api/search?q=React", { headers: f.headers });
    assert.equal(response.status, 503);
    const body = await response.json();
    assert.equal(body.data, undefined);
    assert.doesNotMatch(JSON.stringify(body), /private credentials/);
});
