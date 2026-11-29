// Browser-only semantic states use fixtures; never contacts Atlas or an AI model.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { webFixture, startWebFixture } from "../tests/helpers/webFixture.js";
import { planFixture } from "../tests/helpers/planFixture.js";

const output = new URL("../.tmp/semantic-ui/", import.meta.url); await mkdir(output, { recursive: true });
const plan = planFixture(); plan.semanticEnabled = true;
const f = webFixture({ secure: false, billingService: { getPlan: async () => plan, getStatus: async () => ({ plan: "free", status: "free" }) } });
const id = "000000000000000000000001";
f.records.push({ _id: id, userId: "owner-a", title: "Concentration habits", rawText: "Deep work techniques", tags: ["focus"], createdAt: new Date() });
let requests = 0;
f.searchService.search = async (_owner, { q }) => {
    requests++;
    const exhausted = q === "exhausted";
    return { q, items: [{ id, title: "Concentration habits", url: null, createdAt: new Date(), tags: ["focus"], excerpt: "Deep work techniques", matchType: exhausted ? "word" : "meaning" }], hasMore: false, searchMode: exhausted ? "word" : "hybrid", usage: { semantic: { used: exhausted ? 5 : 1, limit: 5, window: "week", resetsAt: "2026-11-30T00:00:00Z" } }, ...(exhausted ? { note: "You used your 5 meaning searches this week. They reset on Monday. Word search still works." } : {}) };
};
const http = await startWebFixture(f); let browser;
try {
    browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe" });
    for (const width of [360, 1440]) for (const theme of ["light", "dark"]) {
        const context = await browser.newContext({ viewport: { width, height: 1000 }, colorScheme: theme });
        await context.route("**/*", route => new URL(route.request().url()).origin === http.origin ? route.continue() : route.abort());
        const token = await f.sessionService.create("owner-a");
        await context.addCookies([{ name: f.settings.sessionCookie, value: token, url: http.origin }]);
        const page = await context.newPage(); const errors = []; page.on("pageerror", error => errors.push(error.message));
        await page.goto(http.origin + "/web/#library");
        await page.locator("#search-mode-badge").waitFor({ state: "visible" });
        const before = requests;
        const input = page.locator("#search");
        await input.fill("ways"); await input.fill("ways to"); await input.fill("ways to focus");
        await page.waitForFunction(() => document.querySelector("#collection-note").textContent.startsWith("Words + meaning:"));
        assert.equal(requests - before, 1, "300ms debounce sends one request");
        assert.match(await page.locator("#items").textContent(), /Meaning match/);
        assert.match(await page.locator("#semantic-status").textContent(), /this week: 1 of 5/);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
        await page.screenshot({ path: fileURLToPath(new URL(`hybrid-${width}-${theme}.png`, output)), fullPage: true });
        await input.fill("exhausted");
        const link = page.locator("#semantic-status a"); await link.waitFor({ state: "visible" });
        assert.match(await page.locator("#items").textContent(), /Word match/);
        assert.equal(await page.locator("#search-mode-badge").isVisible(), false);
        assert.equal(await link.getAttribute("href"), "#plan");
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
        await page.screenshot({ path: fileURLToPath(new URL(`quota-${width}-${theme}.png`, output)), fullPage: true });
        await link.click(); await page.locator("#plan-page").waitFor({ state: "visible" });
        await page.locator("#logout").click();
        await page.waitForFunction(() => !document.getElementById("welcome").hidden);
        assert.equal(await page.locator("#search-mode-badge").isVisible(), false);
        assert.equal(await page.locator("#semantic-status").textContent(), "");
        assert.deepEqual(errors, []); await context.close();
        console.log(`PASS hybrid badges, quota fallback, plan link, debounce and no overflow: ${width} ${theme}`);
    }
} finally { await browser?.close(); await http.close(); }
