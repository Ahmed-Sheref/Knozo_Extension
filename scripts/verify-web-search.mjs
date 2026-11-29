// Real local MongoDB + real web routes, with isolated session/auth fixtures.
// Never loads .env, contacts Google or uses an operator-provided database URI.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import Content from "../Models/Content.js";
import { startDisposableSearchMongo } from "../tests/helpers/disposableSearchMongo.js";
import { webFixture, startWebFixture } from "../tests/helpers/webFixture.js";

const output = new URL("../.tmp/web-search/", import.meta.url);
await mkdir(output, { recursive: true });
const mongo = await startDisposableSearchMongo();
let http;
let browser;
let checks = 0;
const check = async (name, action) => { await action(); checks++; console.log(`PASS ${name}`); };

try
{
    const Contents = mongo.connection.model("Content", Content.schema.clone());
    await Contents.createIndexes();
    const records = Array.from({ length: 45 }, (_, index) => ({
        userId: "owner-a", title: `Saved article ${index + 1}`, rawText: "Original saved notes for later reading.",
        url: `https://example.test/articles/${index + 1}`, createdAt: new Date(Date.UTC(2026, 0, index + 1))
    }));
    records[0].title = "React component patterns";
    records[0].rawText = "React components organize a user interface into reusable pieces.";
    records[1].title = "React rendering explained";
    records[2].title = "Stateful views";
    records[2].rawText = "Useful notes. ".repeat(30) + "React hooks simplify state and effects. " + "More saved notes. ".repeat(20);
    records[3].title = "دليل البرمجة";
    records[3].rawText = "نتعلم البرمجة وتطوير التطبيقات خطوة بخطوة.";
    records[4].title = "Vue component guide";
    records[0].integrations = { ticktick: { status: "synced", taskId: "fixture-task" } };
    records[1].integrations = { notion: { status: "synced", pageId: "11111111-1111-4111-8111-111111111111", pageUrl: "https://www.notion.so/fixture" } };
    await Contents.create([...records, { userId: "owner-b", title: "React private owner", rawText: "confidentialotheraccount" }]);
    const f = webFixture({ secure: false, contentsModel: Contents, integrationsConnected: true });
    http = await startWebFixture(f);
    browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe" });
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    await context.route("**/*", route => new URL(route.request().url()).origin === http.origin ? route.continue() : route.abort());
    const token = await f.sessionService.create("owner-a");
    await context.addCookies([{ name: f.settings.sessionCookie, value: token, url: http.origin, httpOnly: true, sameSite: "Lax" }]);
    const page = await context.newPage();
    page.setDefaultTimeout(7000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    const input = page.getByRole("searchbox", { name: "Search library" });
    const waitSearch = (q, count) => page.waitForFunction(({ q, count }) =>
        document.getElementById("loading").hidden && document.getElementById("collection-note").textContent === `Words: “${q}”` &&
        document.querySelectorAll("#items li").length === count, { q, count });
    let secondPageIds;

    await check("destination buttons filter actual synchronized MongoDB records", async () => {
        await page.goto(`${http.origin}/web/`);
        const destinations = page.locator("#destinations-list");
        await destinations.getByRole("button", { name: /TickTick/ }).click();
        await page.waitForFunction(() => document.querySelectorAll("#items li").length === 1 && document.getElementById("loading").hidden);
        assert.match(await page.locator("#items").textContent(), /React component patterns/);
        await destinations.getByRole("button", { name: /Notion/ }).click();
        await page.waitForFunction(() => document.getElementById("items").textContent.includes("React rendering explained") && document.getElementById("loading").hidden);
        assert.equal(await page.locator("#items li").count(), 1);
        assert.equal(await page.getByText("React private owner", { exact: true }).count(), 0);
        await page.locator("#all-saves").click();
        await page.waitForFunction(() => document.getElementById("page-status").textContent === "Page 1 of 3");
    });

    await check("real database library total and second page are available before searching", async () => {
        await page.goto(`${http.origin}/web/#library`);
        await page.waitForFunction(() => document.getElementById("page-status").textContent === "Page 1 of 3");
        await page.locator("#next-page").click();
        await page.waitForFunction(() => document.getElementById("page-status").textContent === "Page 2 of 3");
        secondPageIds = await page.locator("#items li").evaluateAll(rows => rows.map(row => row.dataset.contentId));
        assert.equal(await page.locator("#loaded-count").textContent(), "45");
    });
    await check("React searches title and body across the library, including items outside the displayed page", async () => {
        await input.fill("React");
        await waitSearch("React", 3);
        assert.equal(await page.locator("#pagination").isVisible(), false);
        assert.equal(await page.locator("#loaded-count").textContent(), "45");
        assert.equal(await page.getByText("React private owner", { exact: true }).count(), 0);
        assert.ok(await page.locator(".item-excerpt").count() === 3);
        assert.match(await page.locator("#items").textContent(), /React hooks/);
        await page.screenshot({ path: fileURLToPath(new URL("english-desktop.png", output)), fullPage: true });
    });
    await check("clearing search restores the previous page, IDs, totals and navigation", async () => {
        await page.getByRole("button", { name: "Clear search", exact: true }).click();
        await page.waitForFunction(() => document.getElementById("page-status").textContent === "Page 2 of 3" && document.querySelectorAll("#items li").length === 20);
        assert.deepEqual(await page.locator("#items li").evaluateAll(rows => rows.map(row => row.dataset.contentId)), secondPageIds);
        assert.equal(await page.locator("#next-page").isEnabled(), true);
        assert.equal(await page.locator("#previous-page").isEnabled(), true);
    });
    await check("no matches and other-owner-only words show the genuine empty-result state", async () => {
        for (const q of ["absentkeywordxyz", "confidentialotheraccount"]) {
            await input.fill(q);
            await waitSearch(q, 0);
            assert.equal(await page.locator("#no-results").isVisible(), true);
            assert.equal(await page.locator("#empty").isVisible(), false);
        }
    });
    await check("Arabic keywords are actually searched in MongoDB and fit the mobile cards", async () => {
        await input.fill("البرمجة");
        await waitSearch("البرمجة", 1);
        assert.match(await page.locator(".item-excerpt").textContent(), /نتعلم البرمجة/);
        await page.setViewportSize({ width: 390, height: 844 });
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
        await page.screenshot({ path: fileURLToPath(new URL("arabic-mobile.png", output)), fullPage: true });
        await page.setViewportSize({ width: 1440, height: 1000 });
    });
    await check("a slow old response cannot overwrite a newer query even when network cancellation is ignored", async () => {
        await page.evaluate(() => {
            const original = window.fetch;
            window.fetch = (input, options) => original(input, String(input).includes("/web/api/search?") ? { ...options, signal: undefined } : options);
        });
        let delayed;
        const pattern = "**/web/api/search?q=React&limit=20";
        await context.route(pattern, route => { delayed = route; });
        const started = page.waitForRequest(request => request.url().endsWith("search?q=React&limit=20"));
        await input.fill("React");
        await started;
        await input.fill("Vue");
        await waitSearch("Vue", 1);
        const oldResponse = page.waitForResponse(response => response.url().endsWith("search?q=React&limit=20"));
        await delayed.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ status: "success", data: { q: "React", items: [{ id: "old", title: "Stale forbidden result", excerpt: "Old content" }], hasMore: false } }) });
        await oldResponse;
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        assert.match(await page.locator("#items").textContent(), /Vue component guide/);
        assert.equal(await page.getByText("Stale forbidden result", { exact: true }).count(), 0);
        await context.unroute(pattern);
    });
    await check("clearing an in-flight search cannot resurrect its results over pagination", async () => {
        let delayed;
        const pattern = "**/web/api/search?q=React&limit=20";
        await context.route(pattern, route => { delayed = route; });
        const started = page.waitForRequest(request => request.url().endsWith("search?q=React&limit=20"));
        await input.fill("React");
        await started;
        await page.getByRole("button", { name: "Clear search", exact: true }).click();
        await page.waitForFunction(() => document.getElementById("page-status").textContent === "Page 2 of 3" && document.querySelectorAll("#items li").length === 20);
        const oldResponse = page.waitForResponse(response => response.url().endsWith("search?q=React&limit=20"));
        await delayed.fulfill({ status: 200, contentType: "application/json", body: '{"status":"success","data":{"q":"React","items":[],"hasMore":false}}' });
        await oldResponse;
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        assert.equal(await page.locator("#pagination").isVisible(), true);
        assert.equal(await page.locator("#items li").count(), 20);
        await context.unroute(pattern);
    });
    await check("invalid and failed searches show errors; retry repeats the search", async () => {
        await input.fill("***");
        await page.locator("#retry").waitFor({ state: "visible" });
        assert.match(await page.locator("#feedback").textContent(), /word or number/);
        const pattern = "**/web/api/search?q=React&limit=20";
        await context.route(pattern, route => route.fulfill({ status: 503, contentType: "application/json", body: '{"status":"error"}' }));
        await input.fill("React");
        await page.waitForFunction(() => document.getElementById("feedback").textContent === "Search is unavailable. Please try again.");
        assert.equal(await page.locator("#no-results").isVisible(), false);
        await context.unroute(pattern);
        await page.locator("#retry").click();
        await waitSearch("React", 3);
    });
    await check("logout clears search results and authenticated search is rejected afterward", async () => {
        await page.getByRole("button", { name: "Sign out" }).click();
        await page.locator("#welcome").waitFor({ state: "visible" });
        assert.equal(await page.locator("#items li").count(), 0);
        assert.equal((await context.request.get(`${http.origin}/web/api/search?q=React`)).status(), 401);
    });
    assert.deepEqual(errors, []);
    console.log(`Real-Mongo search browser checks: ${checks} passed, 0 failed.`);
}
finally
{
    await browser?.close();
    await http?.close();
    await mongo.close();
}
