import test from "node:test";
import assert from "node:assert/strict";
import { webFixture, startWebFixture } from "./helpers/webFixture.js";

async function library(t)
{
    const fixture = webFixture();
    const http = await startWebFixture(fixture);
    t.after(http.close);
    const token = await fixture.sessionService.create("owner-a");
    const headers = { cookie: `${fixture.settings.sessionCookie}=${token}` };
    return Object.assign(fixture, http, { headers });
}

function seed(f, owner, count, offset = 0)
{
    for (let i = 0; i < count; i++) f.records.push({
        _id: (i + offset + 1).toString(16).padStart(24, "0"), userId: owner,
        title: `${owner} saved ${i}`, url: `https://example.test/${i}`,
        // Several items deliberately share each timestamp.
        createdAt: new Date(Date.UTC(2026, 10, 1 + Math.floor(i / 7))), rawText: "Private body", integrations: { secret: true }
    });
}


test("home returns a snapshot scoped to the authenticated account", async t => {
    const f = await library(t);
    seed(f, "owner-a", 5);
    seed(f, "owner-b", 2, 100);
    const response = await f.get("/web/api/home", { headers: f.headers });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    const body = await response.json();
    assert.equal(body.status, "success");
    assert.equal(body.data.total, 5);
    assert.equal(body.data.recent.length, 3);
    assert.equal(body.data.revisit.length, 2);
    assert.ok([...body.data.recent, ...body.data.revisit].every(item => item.title.startsWith("owner-a")));
    assert.ok(Array.isArray(body.data.tags));
});

test("home database failures return a safe 503 rather than an empty snapshot", async t => {
    const f = await library(t);
    t.mock.method(console, "error", () => {});
    t.mock.method(f.contentService, "homeSnapshot", async () => { throw new Error("private database diagnostics"); });
    const response = await f.get("/web/api/home", { headers: f.headers });
    assert.equal(response.status, 503);
    const body = await response.json();
    assert.equal(body.status, "error");
    assert.equal(body.data, undefined);
    assert.doesNotMatch(JSON.stringify(body), /private database diagnostics/);
});

test("redesigned home and library expose saved tags and summaries without private fields", async t => {
    const f = await library(t);
    seed(f, "owner-a", 7);
    seed(f, "owner-b", 2, 100);
    for (const record of f.records) {
        record.tags = record.userId === "owner-a" ? ["reading", { private: "not a tag" }] : ["other-account"];
        record.summary = record.userId === "owner-a" ? "A saved summary." : "Other account summary.";
    }
    const home = (await (await f.get("/web/api/home", { headers: f.headers })).json()).data;
    assert.equal(home.revisit.length, 3);
    for (const item of [...home.recent, ...home.revisit]) {
        assert.deepEqual(item.tags, ["reading"]);
        assert.equal(item.summary, "A saved summary.");
        assert.equal(item.rawText, undefined);
        assert.equal(item.integrations, undefined);
    }
    const page = (await (await f.get("/web/api/library", { headers: f.headers })).json()).data;
    assert.equal(page.items.length, 7);
    assert.ok(page.items.every(item => item.tags.length === 1 && item.tags[0] === "reading"));
    assert.ok(page.items.every(item => !Object.hasOwn(item, "rawText") && !Object.hasOwn(item, "integrations")));
    assert.ok(page.items.every(item => item.readingMinutes === 1 && item.synced.notion === false && item.synced.ticktick === false));
});

test("library page returns bounded summary, reading time and integration status without raw text", async t => {
    const f = await library(t);
    seed(f, "owner-a", 1);
    const record = f.records[0];
    record.rawText = Array.from({ length: 441 }, () => "article").join(" ");
    record.summary = "  A useful summary.  ";
    record.integrations = { notion: { status: "synced" }, ticktick: { status: "pending" } };

    const response = await f.get("/web/api/library", { headers: f.headers });
    assert.equal(response.status, 200);
    const [item] = (await response.json()).data.items;

    assert.equal(item.readingMinutes, 3);
    assert.equal(item.summary, "A useful summary.");
    assert.deepEqual(item.synced, { notion: true, ticktick: false });
    assert.equal(Object.hasOwn(item, "rawText"), false);
    assert.equal(Object.hasOwn(item, "integrations"), false);
});

test("pagination returns all pages once, newest first with deterministic ID tie-breaking", async t => {
    const f = await library(t);
    seed(f, "owner-a", 47);
    seed(f, "owner-b", 8, 100);
    const seen = [];
    for (let page = 1; page <= 3; page++) {
        const response = await f.get(`/web/api/library?page=${page}&limit=20`, { headers: f.headers });
        assert.equal(response.status, 200);
        assert.equal(response.headers.get("cache-control"), "no-store");
        const data = (await response.json()).data;
        assert.deepEqual(Object.keys(data), ["items", "total", "page", "pages"]);
        assert.equal(data.total, 47);
        assert.equal(data.pages, 3);
        assert.equal(data.page, page);
        assert.equal(data.items.length, page === 3 ? 7 : 20);
        assert.ok(data.items.every(item => item.title.startsWith("owner-a")));
        assert.deepEqual(Object.keys(data.items[0]), ["id", "title", "url", "createdAt", "tags", "summary", "readingMinutes", "synced"]);
        seen.push(...data.items);
    }
    const expected = f.records.filter(record => record.userId === "owner-a")
        .sort((a, b) => b.createdAt - a.createdAt || b._id.localeCompare(a._id)).map(record => record._id);
    assert.deepEqual(seen.map(item => item.id), expected);
    assert.equal(new Set(seen.map(item => item.id)).size, 47);
    assert.deepEqual(f.calls.skips, [0, 20, 40]);
    assert.ok(f.calls.sorts.every(sort => sort.createdAt === -1 && sort._id === -1));
    assert.ok(f.calls.finds.every(filter => filter.userId === "owner-a" && Object.keys(filter).length === 1));
    assert.deepEqual(f.calls.counts, f.calls.finds);
});

test("each account's items and total are isolated by authenticated identity", async t => {
    const f = await library(t);
    seed(f, "owner-a", 28);
    seed(f, "owner-b", 3, 100);
    const b = await f.sessionService.create("owner-b");
    const response = await f.get("/web/api/library", { headers: { cookie: `${f.settings.sessionCookie}=${b}` } });
    const data = (await response.json()).data;
    assert.equal(response.status, 200);
    assert.equal(data.total, 3);
    assert.equal(data.pages, 1);
    assert.equal(data.page, 1);
    assert.equal(data.items.length, 3);
    assert.ok(data.items.every(item => item.title.startsWith("owner-b")));
    assert.deepEqual(f.calls.finds, [{ userId: "owner-b" }]);
    assert.deepEqual(f.calls.counts, [{ userId: "owner-b" }]);
});

test("empty libraries and pages beyond the end retain valid metadata", async t => {
    const f = await library(t);
    let response = await f.get("/web/api/library?page=2&limit=10", { headers: f.headers });
    assert.deepEqual((await response.json()).data, { items: [], total: 0, page: 2, pages: 0 });
    seed(f, "owner-a", 21);
    response = await f.get("/web/api/library?page=4&limit=10", { headers: f.headers });
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).data, { items: [], total: 21, page: 4, pages: 3 });
});

test("default and maximum limits are accepted; exact multiples have no phantom page", async t => {
    const f = await library(t);
    seed(f, "owner-a", 60);
    const defaults = (await (await f.get("/web/api/library", { headers: f.headers })).json()).data;
    assert.equal(defaults.items.length, 20);
    assert.equal(defaults.pages, 3);
    const maximum = (await (await f.get("/web/api/library?page=1&limit=50", { headers: f.headers })).json()).data;
    assert.equal(maximum.items.length, 50);
    assert.equal(maximum.pages, 2);
    const end = (await (await f.get("/web/api/library?page=4&limit=20", { headers: f.headers })).json()).data;
    assert.equal(end.items.length, 0);
    assert.equal(end.pages, 3);
});

test("invalid pagination, injected owners and unknown options fail before any database reads", async t => {
    const f = await library(t);
    const queries = [
        "page=0", "page=-1", "page=1.5", "page=abc", "page=", "page=%20", "page=01", "page=1e2", "page=Infinity", "page=NaN",
        "page=1&page=2", "page[]=1", "page[$gt]=1", "page=9007199254740992", "page=9007199254740991&limit=50",
        "limit=0", "limit=-1", "limit=1.5", "limit=51", "limit=1000", "limit=", "limit=20&limit=30", "limit[]=20",
        "userId=owner-b", "userId[$ne]=owner-a", "sort=title", "search=anything"
    ];
    for (const query of queries) {
        const response = await f.get(`/web/api/library?${query}`, { headers: f.headers });
        assert.equal(response.status, 400, query);
        assert.equal((await response.json()).status, "error");
    }
    assert.equal(f.calls.finds.length, 0);
    assert.equal(f.calls.counts.length, 0);
    await assert.rejects(f.contentService.page(null, {}), /Authenticated owner/);
});

test("anonymous and invalid sessions cannot list or count a library", async t => {
    const f = await library(t);
    for (const headers of [{}, { authorization: "Bearer invalid" }, { cookie: `${f.settings.sessionCookie}=invalid` }]) {
        const response = await f.get("/web/api/library?page=1&limit=20", { headers });
        assert.equal(response.status, 401);
        const body = await response.json();
        assert.equal(body.data, undefined);
        assert.equal(body.total, undefined);
    }
    assert.equal(f.calls.finds.length, 0);
    assert.equal(f.calls.counts.length, 0);
});

test("database failures return a safe error rather than a fabricated empty library or count", async t => {
    const f = await library(t);
    t.mock.method(f.contentService, "page", async () => { throw new Error("private database diagnostics"); });
    const response = await f.get("/web/api/library", { headers: f.headers });
    assert.equal(response.status, 503);
    const body = await response.json();
    assert.equal(body.data, undefined);
    assert.doesNotMatch(JSON.stringify(body), /private database/);
});

test("the old first-page route remains unchanged alongside the new pagination endpoint", async t => {
    const f = await library(t);
    seed(f, "owner-a", 23);
    const legacy = await f.get("/web/api/contents", { headers: f.headers });
    assert.equal(legacy.status, 200);
    const body = await legacy.json();
    assert.ok(Array.isArray(body.data));
    assert.equal(body.data.length, 20);
    assert.equal((await f.get("/web/api/contents?page=2", { headers: f.headers })).status, 400);
});