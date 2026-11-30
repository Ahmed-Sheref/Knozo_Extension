// Local UI acceptance checks. No operator environment, live providers or database.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { webFixture, startWebFixture } from "../tests/helpers/webFixture.js";
import { planFixture } from "../tests/helpers/planFixture.js";

const output = new URL("../.tmp/calm-design/", import.meta.url);
await mkdir(output, { recursive: true });
let proPlan = false;
const f = webFixture({ secure: false, billingService: {
    getPlan: async () => planFixture({proActive:proPlan}),
    getStatus: async () => ({ plan: proPlan ? 'pro' : 'free', status: proPlan ? 'active' : 'free', proActive: proPlan }),
    checkout: async () => { throw new Error("Not part of this visual fixture"); },
    portal: async () => { throw new Error("Not part of this visual fixture"); }
} });
f.users.set("owner-a", { userId: "owner-a", name: "Ahmed Sherif", email: "reader@example.test" });
f.records.push(...Array.from({ length: 8 }, (_, i) => ({
    _id: (i + 1).toString(16).padStart(24, "0"), userId: "owner-a",
    title: ["How to do great work", "Why sleep rewires memory", "The reading habit that stuck", "Designing calm payment flows"][i % 4],
    url: `https://example.test/article-${i}`, createdAt: new Date(Date.UTC(2026, 10, 22 - i)),
    tags: ["reading", "focus"], rawText: "A saved article about reading with attention.", summary: "Make room for the ideas you want to keep."
})));
const http = await startWebFixture(f);
let browser;
let checks = 0;
try {
    browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe" });
    for (const width of [1440, 360]) for (const theme of ["light", "dark"]) {
        proPlan = false;
        const context = await browser.newContext({ viewport: { width, height: 1000 }, colorScheme: theme });
        await context.route("**/*", route => new URL(route.request().url()).origin === http.origin ? route.continue() : route.abort());
        const token = await f.sessionService.create("owner-a", { name: "Ahmed Sherif", email: "reader@example.test" });
        await context.addCookies([{ name: f.settings.sessionCookie, value: token, url: http.origin, httpOnly: true, sameSite: "Lax" }]);
        const page = await context.newPage();
        const errors = [];
        page.on("pageerror", error => errors.push(error.message));
        page.setDefaultTimeout(6000);
        const navigate = async view => {
            if (width <= 650) await page.locator("#nav-menu").click();
            await page.locator(view === "library" ? "#all-saves" : "#nav-" + view).click();
        };
        const shot = async name => {
            assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${name}: no horizontal overflow`);
            await page.screenshot({ path: fileURLToPath(new URL(`${name}-${theme}-${width}.png`, output)), fullPage: true });
        };
        await page.goto(http.origin + "/web/");
        await page.locator("#home-recent .saved-item").first().waitFor();
        if (await page.evaluate(() => document.documentElement.dataset.theme !== "dark" && matchMedia("(prefers-color-scheme: dark)").matches)) await page.locator("#theme-toggle").click();
        await page.waitForFunction(() => document.getElementById("home-title").textContent.includes("Ahmed"));
        assert.equal(await page.locator("#home-search").isVisible(), true);
        assert.equal(await page.locator("#home-ask").isVisible(), false);
        await page.locator("#home-mode-ask").click();
        assert.equal(await page.locator("#home-ask").isVisible(), true);
        assert.equal(await page.locator("#home-search").isVisible(), false);
        await page.route("**/web/api/ask", route => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ status: "success", data: { answer: "Give your reading a little space.", sources: [] } }) }));
        await page.locator("#home-ask").fill("How can I read with more attention?");
        await page.locator("#home-ask-send").click();
        await page.getByText("Give your reading a little space.").waitFor();
        await page.locator("#home-mode-search").click();
        await shot("home");
        assert.equal(await page.evaluate(() => getComputedStyle(document.body, "::before").display), "none");
        await navigate("library");
        await page.locator("#items .saved-item").first().waitFor();
        assert.equal(await page.locator("#items").evaluate(n => n.classList.contains("list-view")), true);
        assert.equal(await page.getByText("SAVED CAPTURE", { exact: true }).count(), 0);
        await page.locator("#grid-view").click();
        assert.equal(await page.locator("#items").evaluate(n => n.classList.contains("list-view")), false);
        await page.locator("#list-view").click();
        await shot("library");
        await page.locator("#items .item-title button").first().click();
        await page.locator("#reader-body").waitFor({ state: "visible" });
        assert.equal(await page.locator("#reader-source").isVisible(), true);
        await page.locator("#reader-close").click();
        await navigate("picks");
        await page.locator("#weekly-picks-list .revisit-card").first().waitFor();
        await shot("picks");
        await navigate("plan");
        await page.locator("#billing-web-panel .billing-status[data-state=free]").waitFor();
        assert.equal(await page.locator(".topbar #billing-account").count(), 0);
        await shot("plan");
        await page.reload();
        await page.locator("#plan-page").waitFor({ state: "visible" });
        await navigate("settings");
        await page.waitForFunction(() => document.getElementById("settings-account-name").textContent.includes("Ahmed"));
        assert.equal(await page.locator('#settings-avatar').textContent(),'A');
        assert.equal(await page.locator('#settings-account-email').textContent(),'reader@example.test');
        assert.equal(await page.locator('#settings-plan-badge').isVisible(),false);
        assert.deepEqual(await page.locator('#settings-page .settings-stack > .s-card > .s-head h2').allTextContents(),['Your account','Preferences','Notifications','Connected apps','Privacy & data']);
        assert.equal(await page.locator('#settings-theme').count(),0);
        assert.equal(await page.locator('#reading-preferences-save').evaluate(node=>node.classList.contains('button-primary')),true);
        await page.locator('#ai-output-language').selectOption('ar');
        await page.getByText('AI language saved.', { exact: true }).waitFor();
        await page.locator('#settings-library').click();
        await page.getByText('Notion: no destination selected. TickTick: not connected.', { exact: true }).waitFor();
        assert.equal(await page.locator('#settings-notion-pill').isVisible(),false);
        assert.equal(await page.locator('#settings-ticktick-pill').isVisible(),false);
        await page.route('**/web/api/home',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({status:'error'})}));
        await page.locator('#settings-library').click();
        await page.getByText('Connection status unavailable. Open extension Settings to refresh your connections.',{exact:true}).waitFor();
        assert.equal(await page.locator('#settings-notion-pill').isVisible(),false);
        await page.route('**/web/api/home',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({status:'success',data:{destinations:{notion:{connected:true},ticktick:{connected:true}}}})}));
        await page.locator('#settings-library').click();
        await page.getByText('Notion: destination selected. TickTick: connected.',{exact:true}).waitFor();
        assert.equal(await page.locator('#settings-notion-pill').isVisible(),true);
        assert.equal(await page.locator('#settings-ticktick-pill').isVisible(),true);
        proPlan = true;
        await page.evaluate(()=>window.dispatchEvent(new Event('knozo:plan-refresh')));
        await page.locator('#settings-plan-badge').waitFor({state:'visible'});
        proPlan = false;
        await page.evaluate(()=>window.dispatchEvent(new Event('knozo:plan-refresh')));
        await page.locator('#settings-plan-badge').waitFor({state:'hidden'});
        assert.equal(await page.locator('#settings-page').isVisible(), true);
        assert.equal(await page.locator('#library').isVisible(), false);
        await shot("settings");
        const oldTheme = await page.evaluate(() => document.documentElement.dataset.theme);
        await page.locator("#theme-toggle").click();
        assert.notEqual(await page.evaluate(() => document.documentElement.dataset.theme), oldTheme);
        await page.locator("#settings-signout").click();
        await page.locator("#welcome").waitFor({ state: "visible" });
        assert.equal(await page.locator("#settings-page").isVisible(), false);
        assert.equal(await page.locator("#sidebar-plan").isVisible(), false);
        assert.deepEqual(errors, []);
        console.log(`PASS dashboard design and navigation: ${theme}, ${width}px`);
        checks++;
        await context.close();
    }
    console.log(`${checks} design scenarios passed. Screenshots: ${fileURLToPath(output)}`);
} finally { await browser?.close(); await http.close(); }
