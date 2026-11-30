// Local browser checks against the real routes/services with in-memory test models.
// No dotenv, production MongoDB, real OAuth provider or external network requests.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { webFixture, startWebFixture } from "../tests/helpers/webFixture.js";

const f = webFixture({ secure: false });
const http = await startWebFixture(f);
const output = new URL("../.tmp/web-pagination/", import.meta.url);
await mkdir(output, { recursive: true });
for (const [owner, count, base] of [["owner-a", 45, 0], ["owner-b", 7, 100]])
    for (let i = 1; i <= count; i++) f.records.push({
        _id: (base + i).toString(16).padStart(24, "0"), userId: owner,
        title: `${owner} saved article ${i}`, rawText: `Saved text for article ${i}`,
        url: `https://example.test/articles/${i}`, createdAt: new Date("2026-11-22T10:00:00Z")
    });
let browser;
let checks = 0;
const check = async (name, action) => { await action(); checks++; console.log(`PASS ${name}`); };

try
{
    browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe" });
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    await context.route("**/*", route => new URL(route.request().url()).origin === http.origin ? route.continue() : route.abort());
    const token = await f.sessionService.create("owner-a");
    await context.addCookies([{ name: f.settings.sessionCookie, value: token, url: http.origin, httpOnly: true, sameSite: "Lax" }]);
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    const waitPage = number => page.waitForFunction(value => document.getElementById("page-status").textContent === `Page ${value} of 3`, number);
    const ids = () => page.locator("#items > li").evaluateAll(rows => rows.map(row => row.dataset.contentId));
    let first, second, third;

    await check("first page shows twenty saves but the true account total is forty-five", async () => {
        await page.goto(`${http.origin}/web/#library`);
        await waitPage(1);
        first = await ids();
        assert.equal(first.length, 20);
        assert.equal(await page.locator("#loaded-count").textContent(), "45");
        assert.equal(await page.locator("#nav-count").textContent(), "45");
        assert.equal(await page.locator("#previous-page").isDisabled(), true);
        assert.equal(await page.locator("#next-page").isEnabled(), true);
        assert.match(await page.locator("#page-note").textContent(), /1–20 of 45/);
    });
    await check("library reload and Back/Forward preserve the selected view", async () => {
        await page.reload(); await waitPage(1);
        assert.equal(await page.locator("#library").isVisible(), true);
        await page.locator("#nav-home").click();
        await page.locator("#home").waitFor({ state: "visible" });
        await page.goBack();
        await page.locator("#library").waitFor({ state: "visible" });
        await page.goForward();
        await page.locator("#home").waitFor({ state: "visible" });
        await page.goBack();
        await page.locator("#library").waitFor({ state: "visible" });
        await waitPage(1);
    });
    await check("navigation disables both buttons while the next page is loading", async () => {
        let delayed;
        const pattern = "**/web/api/library?page=2&limit=20";
        await context.route(pattern, route => { delayed = route; });
        const requested = page.waitForRequest(request => request.url().endsWith("library?page=2&limit=20"));
        await page.locator("#next-page").click();
        await requested;
        assert.equal(await page.locator("#previous-page").isDisabled(), true);
        assert.equal(await page.locator("#next-page").isDisabled(), true);
        assert.equal(await page.locator("#loading").isVisible(), true);
        assert.equal(await page.locator("#items li").count(), 0);
        await delayed.continue();
        await context.unroute(pattern);
        await waitPage(2);
        second = await ids();
        assert.equal(second.length, 20);
        assert.equal(await page.locator("#nav-count").textContent(), "45");
    });
    await check("last page and previous navigation preserve stable ordering without duplicates", async () => {
        await page.locator("#next-page").click();
        await waitPage(3);
        third = await ids();
        assert.equal(third.length, 5);
        assert.equal(new Set([...first, ...second, ...third]).size, 45);
        assert.equal(await page.locator("#next-page").isDisabled(), true);
        assert.equal(await page.locator("#previous-page").isEnabled(), true);
        assert.match(await page.locator("#page-note").textContent(), /41–45 of 45/);
        await page.locator("#previous-page").click();
        await waitPage(2);
        assert.deepEqual(await ids(), second);
        await page.locator("#reader-body").waitFor({ state: "visible" });
        await page.screenshot({ path: fileURLToPath(new URL("page-two-desktop.png", output)), fullPage: true });
    });
    await check("a failed page request shows an error and retry requests that same page", async () => {
        const pattern = "**/web/api/library?page=3&limit=20";
        await context.route(pattern, route => route.fulfill({ status: 503, contentType: "application/json", body: '{"status":"error"}' }));
        await page.locator("#next-page").click();
        await page.locator("#retry").waitFor({ state: "visible" });
        assert.equal(await page.locator("#empty").isVisible(), false);
        assert.equal(await page.locator("#loaded-count").textContent(), "—");
        assert.equal(await page.locator("#next-page").isDisabled(), true);
        await context.unroute(pattern);
        await page.locator("#retry").click();
        await waitPage(3);
        assert.deepEqual(await ids(), third);
    });
    await check("the pagination controls remain usable on narrow mobile screens", async () => {
        await page.setViewportSize({ width: 320, height: 800 });
        if (await page.locator("#reader").isVisible()) await page.locator("#reader-close").click();
        await page.locator("#page-status").scrollIntoViewIfNeeded();
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
        assert.equal(await page.locator("#previous-page").isVisible(), true);
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.screenshot({ path: fileURLToPath(new URL("last-page-mobile.png", output)), fullPage: true });
        await page.setViewportSize({ width: 1440, height: 1000 });
    });
    await check("an out-of-range response keeps the real total and offers recovery", async () => {
        await page.locator("#previous-page").click();
        await waitPage(2);
        f.records.splice(0, f.records.length, ...f.records.filter(record => record.userId !== "owner-a" || Number.parseInt(record._id, 16) <= 20));
        await page.locator("#next-page").click();
        await page.locator("#out-of-range").waitFor({ state: "visible" });
        assert.equal(await page.locator("#items li").count(), 0);
        assert.equal(await page.locator("#loaded-count").textContent(), "20");
        assert.equal(await page.locator("#next-page").isDisabled(), true);
        await page.locator("#first-page").click();
        await page.waitForFunction(() => document.getElementById("page-status").textContent === "Page 1 of 1");
        assert.equal(await page.locator("#items li").count(), 20);
    });
    await check("an actually empty library shows zero saves and disables both directions", async () => {
        f.records.splice(0, f.records.length, ...f.records.filter(record => record.userId !== "owner-a"));
        await page.locator("#refresh").click();
        await page.locator("#empty").waitFor({ state: "visible" });
        assert.equal(await page.locator("#loaded-count").textContent(), "0");
        assert.equal(await page.locator("#nav-count").textContent(), "0");
        assert.equal(await page.locator("#page-status").textContent(), "No pages");
        assert.equal(await page.locator("#previous-page").isDisabled(), true);
        assert.equal(await page.locator("#next-page").isDisabled(), true);
        assert.equal(await page.getByText("owner-b saved article", { exact: false }).count(), 0);
    });
    assert.deepEqual(errors, []);
    console.log(`Pagination browser checks: ${checks} passed, 0 failed. In-memory test data only.`);
}
finally
{
    await browser?.close();
    await http.close();
}
