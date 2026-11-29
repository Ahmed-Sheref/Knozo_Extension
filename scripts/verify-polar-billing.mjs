// Real local session/CSRF routes and fake hosted billing. Never loads operator secrets.
import assert from "node:assert/strict";
import { chromium } from "playwright";
import { webFixture, startWebFixture } from "../tests/helpers/webFixture.js";
import { planFixture } from "../tests/helpers/planFixture.js";
let state = {}, fail = false;
const calls = [];
const f = webFixture({ secure: false, billingService: {
    getPlan: async () => { if (fail) throw new Error("private provider error"); const plan=planFixture(state);if(state.usage)plan.usage=state.usage;return plan; },
    reconcile:async userId=>{calls.push({userId,reconcile:true});if(state.providerConfirmed){state={proActive:true,status:'active',currentPeriodEnd:'2027-01-01T00:00:00Z'};return{reconciled:1};}return{reconciled:0};},
    getStatus: async () => state,
    checkout: async (userId, body) => { calls.push({ userId, plan: body.plan }); return { url: `https://sandbox.polar.sh/checkout/${body.plan}` }; },
    portal: async userId => { calls.push({ userId, portal: true }); return { url: "https://sandbox.polar.sh/purchases" }; }
} });
const http = await startWebFixture(f);
let browser;
try {
    browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe" });
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    await context.route("**/*", route => {
        const url = new URL(route.request().url());
        return url.origin === http.origin ? route.continue() : url.origin === "https://sandbox.polar.sh" ? route.fulfill({ contentType: "text/html", body: "<h1>Hosted test fixture</h1>" }) : route.abort();
    });
    const token = await f.sessionService.create("owner-a");
    await context.addCookies([{ name: f.settings.sessionCookie, value: token, url: http.origin, httpOnly: true, sameSite: "Lax" }]);
    const page = await context.newPage(); page.setDefaultTimeout(6000);
    const errors = []; page.on("pageerror", e => errors.push(e.message));
    const panel = page.locator("#billing-web-panel");
    await page.goto(http.origin + "/web/?billing=return");
    await page.getByText("We are confirming your payment", { exact: true }).waitFor();
    state = { providerConfirmed:true };
    await panel.getByRole("button", { name: "Refresh status", exact: true }).click();
    await page.getByText("Thanks, you are Pro now", { exact: true }).waitFor();
    assert.equal(await panel.getByRole("button", { name: "Manage plan", exact: true }).isEnabled(), true);
    assert.ok(calls.some(call=>call.reconcile&&call.userId==='owner-a'));
    console.log("PASS verified checkout return and real plan data");
    state.cancelAtPeriodEnd = true;
    await panel.getByRole("button", { name: "Refresh status", exact: true }).click();
    await panel.locator(".billing-status").filter({ hasText: /Cancellation scheduled/ }).waitFor();
    console.log("PASS scheduled cancellation keeps verified Pro");
    fail = true;
    await panel.getByRole("button", { name: "Refresh status", exact: true }).click();
    await panel.locator('.billing-status[data-state="error"]').waitFor();
    assert.equal(await panel.getByRole("button", { name: "Refresh status", exact: true }).isEnabled(), true);
    fail = false; state = {};
    await panel.getByRole("button", { name: "Refresh status", exact: true }).click();
    await panel.locator('.billing-status[data-state="free"]').waitFor();
    console.log("PASS recoverable subscription errors");
    assert.equal(await page.locator('.home-usage-note').textContent(),'Ask AI: 0 of 5 used today');
    state.usage={ask:{used:2,limit:5},summaries:{used:1,limit:10},semantic:{used:3,limit:5,window:'week'}};
    await panel.getByRole('button',{name:'Refresh status',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('.home-usage-note').textContent==='Ask AI: 2 of 5 used today');
    assert.match(await page.locator('.sidebar-plan .plan-usage').textContent(),/2 of 5 used today/);
    assert.doesNotMatch(await page.locator('.home-usage-note').textContent(),/left|remaining/);
    for (const interval of ["monthly", "yearly"]) {
        await page.getByRole("button", { name: interval === "monthly" ? "Monthly" : "Yearly", exact: true }).click();
        await panel.getByRole("button", { name: interval === "monthly" ? "Upgrade to Monthly" : "Upgrade to Yearly", exact: true }).click();
        await page.waitForURL(`https://sandbox.polar.sh/checkout/${interval}`);
        assert.deepEqual(calls.at(-1), { userId: "owner-a", plan: interval });
        await page.goto(http.origin + "/web/#plan");
        await panel.locator('.billing-status[data-state="free"]').waitFor();
    }
    console.log("PASS monthly/yearly checkout uses authenticated session and CSRF");
    state = { proActive: true, status: "active" };
    await panel.getByRole("button", { name: "Refresh status", exact: true }).click();
    await panel.getByRole("button", { name: "Manage plan", exact: true }).click();
    await page.waitForURL("https://sandbox.polar.sh/purchases");
    assert.deepEqual(calls.at(-1), { userId: "owner-a", portal: true });
    console.log("PASS owner-scoped customer portal");
    state={billingAvailable:false};await page.goto(http.origin+'/web/#plan');
    const unavailable=panel.getByRole('button',{name:'Subscriptions coming soon',exact:true});await unavailable.waitFor();
    assert.equal(await unavailable.isDisabled(),true);
    assert.match(await panel.locator('.billing-status').textContent(),/not available yet/);
    assert.match(await page.locator('.home-usage-note').textContent(),/0 of 5 used today/);
    console.log('PASS unavailable Live subscriptions keep usage visible and checkout disabled');
    assert.deepEqual(errors, []);
} finally { await browser?.close(); await http.close(); }
