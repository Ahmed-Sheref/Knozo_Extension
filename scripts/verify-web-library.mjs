// Browser acceptance harness: in-memory accounts/content and simulated Google only.
// Does not load dotenv, start Server.js, contact Google, or connect to MongoDB.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright";
import { webFixture, startWebFixture } from "../tests/helpers/webFixture.js";

const output = new URL("../.tmp/web-library/", import.meta.url);
await mkdir(output, { recursive: true });
const f = webFixture({ secure: false });
const http = await startWebFixture(f);
let browser;
let checks = 0;
const check = async (name, action) => { await action(); checks++; console.log(`PASS ${name}`); };

// Simulate the provider redirect, while exercising the real web OAuth callback,
// browser-bound state, server session, cookies and owner-filtered content route.
f.app.get("/fixture/google", (req, res) => {
    res.redirect(`/web/auth/google/callback?code=fixture-code&state=${encodeURIComponent(f.lastGoogle.state)}`);
});

try
{
    // Use Playwright's installed Chromium instead of a Windows-specific Chrome path.
    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    page.setDefaultTimeout(6000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    const responses = [];
    page.on("response", response => responses.push({ path: new URL(response.url()).pathname, status: response.status() }));
    await context.route("**/*", route => new URL(route.request().url()).origin === http.origin ? route.continue() : route.abort());
    await check("signed-out visitor sees Google sign-in and cannot read the library", async () => {
        await page.goto(`${http.origin}/web/`);
        await page.locator("#welcome").waitFor({ state: "visible" });
        assert.equal(await page.locator("#library").isVisible(), false);
        assert.equal((await context.request.get(`${http.origin}/web/api/contents`)).status(), 401);
        await page.screenshot({ path: new URL("welcome-desktop.png", output).pathname.replace(/^\/(\w:)/, "$1"), fullPage: true });
    });
    f.records.push(
        { _id: "000000000000000000000001", userId: "owner-a", title: "Understanding Node.js: the event loop", url: "https://nodejs.org/en/learn/asynchronous-work/event-loop-timers-and-nexttick", createdAt: new Date("2026-11-22T09:00:00Z"), rawText: "The event loop is what allows Node.js to perform non-blocking operations.\n\nEach phase has its own queue of callbacks. Understanding when those callbacks run makes asynchronous code easier to reason about.\n\nMy notes\nKeep CPU-intensive work away from the event loop. Use asynchronous operations when waiting for I/O, and measure before optimizing.", summary: "A practical introduction to how Node.js schedules asynchronous work.", tags: ["Node.js", "Backend", "Learning"] },
        { _id: "000000000000000000000002", userId: "owner-a", title: "Designing better systems, one boundary at a time", url: "https://example.test/systems", createdAt: new Date("2026-11-21T08:00:00Z") },
        { _id: "000000000000000000000003", userId: "owner-a", title: "ملاحظات عن بناء التطبيقات وحفظ المحتوى", url: "https://example.test/notes", createdAt: new Date("2026-11-20T08:00:00Z") },
        { _id: "000000000000000000000004", userId: "owner-b", title: "Account B private article", url: "https://example.test/private", createdAt: new Date() }
    );
    await check("Google callback signs into the existing account and renders its actual fixture records", async () => {
        await page.getByRole("link", { name: "Sign in with Google" }).click();
        await page.locator("#home").waitFor({ state: "visible" });
        await page.locator("#all-saves").click();
        try { await page.locator("#items li.saved-item").first().waitFor(); }
        catch (error) {
            console.log(JSON.stringify({ responses, path: new URL(page.url()).pathname, sessions: f.sessions.size, states: f.states.size, errors }));
            throw error;
        }
        assert.equal(await page.locator("#items li.saved-item").count(), 3);
        assert.equal(await page.getByText("Account B private article").count(), 0);
        assert.match(await page.locator("#items time").first().getAttribute("datetime"), /^2026-11-22/);
        assert.equal(await page.locator("#items .saved-item .source-link").first().getAttribute("href"), f.records[0].url);
        assert.ok(await page.locator("#items .group-label").count() > 0);
        assert.equal(await page.locator("#items .saved-item .item-summary").first().textContent(), f.records[0].summary);
        assert.match(await page.locator("#items .saved-item .card-source-meta").first().textContent(), /1 min read/);
        assert.equal(page.url(), `${http.origin}/web/#library`);
        const cookies = await context.cookies();
        const session = cookies.find(cookie => cookie.name === f.settings.sessionCookie);
        assert.ok(session.httpOnly);
        assert.equal(session.sameSite, "Lax");
        assert.ok(session.expires > Date.now() / 1000 + 13 * 24 * 60 * 60);
        assert.equal(await page.evaluate(() => localStorage.length), 0);
        assert.equal(await page.evaluate(() => document.cookie.includes("knowvia_web_dev=")), false);
        await page.locator("#items .item-title button").first().click();
        await page.locator("#reader-body").waitFor({ state: "visible" });
        assert.match(await page.locator("#reader-text").textContent(), /event loop/);
        assert.equal(await page.locator("#reader-tags .reader-tag").count(), 3);
        await page.screenshot({ path: new URL("library-desktop.png", output).pathname.replace(/^\/(\w:)/, "$1"), fullPage: true });
    });
    await check("search and source filters operate on loaded records and can be cleared", async () => {
        await page.getByRole("searchbox", { name: "Search library" }).fill("Node.js");
        await page.waitForFunction(() => document.querySelectorAll("#items li.saved-item").length === 1 && document.getElementById("loading").hidden);
        assert.equal(await page.locator("#items li.saved-item").count(), 1);
        await page.getByRole("searchbox", { name: "Search library" }).fill("no-such-article");
        await page.locator("#no-results").waitFor({ state: "visible" });
        await page.getByRole("button", { name: "Clear filters" }).click();
        await page.waitForFunction(() => document.querySelectorAll("#items li.saved-item").length === 3 && document.getElementById("loading").hidden);
        assert.equal(await page.locator("#items li.saved-item").count(), 3);
        await page.locator("#sources-toggle").click();
        await page.locator('.source-button[data-source="nodejs.org"]').click();
        assert.equal(await page.locator("#items li.saved-item").count(), 1);
        await page.locator("#all-saves").click();
        assert.equal(await page.locator("#items li.saved-item").count(), 3);
    });
    await check("sort and grid/list views update the same owner-scoped records", async () => {
        await page.getByLabel("Sort this page").selectOption("oldest");
        assert.match(await page.locator("#items li.saved-item").first().textContent(), /ملاحظات/);
        await page.getByLabel("Sort this page").selectOption("newest");
        await page.getByRole("button", { name: "List view", exact: true }).click();
        assert.equal(await page.locator("#items").evaluate(node => node.classList.contains("list-view")), true);
        await page.getByRole("button", { name: "Grid view", exact: true }).click();
    });
    await check("saved text opens in the reading panel and dark mode uses extension theme tokens", async () => {
        await page.locator("#items .item-title button").first().click();
        await page.locator("#reader-body").waitFor({ state: "visible" });
        await page.getByRole("button", { name: "Switch to dark theme" }).click();
        assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "dark");
        await page.screenshot({ path: new URL("library-dark.png", output).pathname.replace(/^\/(\w:)/, "$1"), fullPage: true });
        await page.getByRole("button", { name: "Switch to light theme" }).click();
    });
    await check("mobile library fits the viewport and keeps titles, links, dates and logout accessible", async () => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.getByRole("button", { name: "Close reading panel" }).click();
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
        assert.equal(await page.getByRole("button", { name: "Sign out" }).isVisible(), true);
        assert.equal(await page.locator("#items time").count(), 3);
        await page.screenshot({ path: new URL("library-mobile.png", output).pathname.replace(/^\/(\w:)/, "$1"), fullPage: true });
    });
    await check("mobile reader traps focus, closes with Escape, and restores navigation", async () => {
        await page.locator("#items .item-title button").first().click();
        await page.locator("#reader-body").waitFor({ state: "visible" });
        assert.equal(await page.locator("#reader").getAttribute("aria-modal"), "true");
        await page.getByRole("button", { name: "Close reading panel" }).focus();
        await page.keyboard.press("Shift+Tab");
        assert.equal(await page.evaluate(() => document.activeElement.id), "reader-source");
        await page.screenshot({ path: new URL("reader-mobile.png", output).pathname.replace(/^\/(\w:)/, "$1"), fullPage: true });
        await page.keyboard.press("Escape");
        assert.equal(await page.locator("#reader").isVisible(), false);
        assert.equal(await page.getByRole("button", { name: "Sign out" }).isEnabled(), true);
    });
    await check("narrow phone and tablet layouts do not overflow", async () => {
        for (const width of [320, 768]) {
            await page.setViewportSize({ width, height: 900 });
            assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
        }
        await page.setViewportSize({ width: 390, height: 844 });
    });
    await check("late content responses cannot replace a different selected save", async () => {
        let pending;
        const delayed = "**/web/api/contents/000000000000000000000001";
        await context.route(delayed, async route => { pending = route; });
        const firstRequest = page.waitForRequest(request => request.url().endsWith("/contents/000000000000000000000001"));
        await page.locator("#items .item-title button").first().click();
        await firstRequest;
        await page.getByRole("button", { name: "Close reading panel" }).click();
        await page.locator("#items .item-title button").nth(1).click();
        await page.locator("#reader-body").waitFor({ state: "visible" });
        assert.match(await page.locator("#reader-title").textContent(), /Designing better systems/);
        if (pending) await pending.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ status: "success", data: { id: "000000000000000000000001", title: "Stale result", rawText: "Must not replace the reader" } }) }).catch(() => {});
        await context.unroute(delayed);
        assert.match(await page.locator("#reader-title").textContent(), /Designing better systems/);
        await page.keyboard.press("Escape");
    });
    await check("titles are inert text and dangerous source URLs never become links", async () => {
        f.records.unshift({ _id: "000000000000000000000005", userId: "owner-a", title: "<img src=x onerror=alert(1)>", url: "javascript:alert(1)", createdAt: new Date("2026-11-23T09:00:00Z") });
        await page.reload();
        await page.locator("#items li.saved-item").first().waitFor();
        const unsafeCard = page.locator('#items .saved-item[data-content-id="000000000000000000000005"]');
        await unsafeCard.waitFor({ state: "visible" });
        assert.equal(await unsafeCard.locator(".item-title button").textContent(), "<img src=x onerror=alert(1)>");
        assert.equal(await unsafeCard.locator("img, a, [onerror]").count(), 0);
        assert.equal(await page.locator('#items a[href^="javascript:"]').count(), 0);
        await unsafeCard.locator(".item-title button").click();
        await page.locator("#reader-body").waitFor({ state: "visible" });
        assert.equal(await page.locator("#reader-title").textContent(), "<img src=x onerror=alert(1)>");
        assert.equal(await page.locator("#reader-title img").count(), 0);
        assert.equal(await page.locator("#reader-source").isVisible(), false);
        assert.equal(await page.locator("#reader-source").getAttribute("href"), null);
        await page.keyboard.press("Escape");
    });
    await check("read failures show retry without inventing content or changing authentication", async () => {
        await context.route("**/web/api/library?*", route => route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ status: "error" }) }));
        await page.reload();
        await page.locator("#retry").waitFor({ state: "visible" });
        assert.equal(await page.locator("#items li.saved-item").count(), 0);
        await context.unroute("**/web/api/library?*");
        await page.getByRole("button", { name: "Try again" }).click();
        await page.locator("#items li.saved-item").first().waitFor();
    });
    await check("logout revokes the cookie and server session; reload stays signed out", async () => {
        await page.getByRole("button", { name: "Sign out" }).click();
        await page.locator("#welcome").waitFor({ state: "visible" });
        assert.equal(f.sessions.size, 0);
        assert.equal((await context.request.get(`${http.origin}/web/api/contents`)).status(), 401);
        await page.reload();
        await page.locator("#welcome").waitFor({ state: "visible" });
    });
    await check("empty library is shown only after an authenticated successful read", async () => {
        f.setSubject("google-b");
        f.records.splice(0);
        await page.getByRole("link", { name: "Sign in with Google" }).click();
        await page.locator("#home").waitFor({ state: "visible" });
        await page.locator("#nav-menu").click();
        await page.locator("#all-saves").click();
        await page.locator("#empty").waitFor({ state: "visible" });
        assert.equal(await page.locator("#items li.saved-item").count(), 0);
        assert.equal(await page.locator("#page-note").isVisible(), false);
    });
    assert.deepEqual(errors, []);
    console.log(`Browser checks: ${checks} passed, 0 failed. Simulated Google and in-memory data only.`);
}
finally
{
    await browser?.close();
    await http.close();
}
