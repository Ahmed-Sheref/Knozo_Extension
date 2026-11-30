import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import express from "express";
import { createServer } from "node:http";
import { createBillingService } from "../services/billingService.js";
import { createBillingRouter } from "../Routes/billingRoute.js";
import { createPolarWebhookRouter } from "../Routes/polarWebhookRoute.js";
import { getPolarConfig, getPolarClient, hostedPolarUrl } from "../integrations/polar/polarClient.js";
import { subscriptionHasPro, safeSubscriptionStatus, createSubscriptionAccessService } from "../services/subscriptionAccessService.js";
import { isNewerSubscriptionEvent } from "../services/polarWebhookService.js";
import { createWebRouter } from "../Routes/webRoute.js";
import { webCsrfToken } from "../auth/webSecurity.js";

const monthly = "b203828a-0654-4b7f-8077-1f173bd7a6a5";
test('unconfigured Live billing preserves owner plan and usage while checkout fails closed', async t => {
    env(t,{POLAR_ENVIRONMENT:'production',POLAR_ACCESS_TOKEN:undefined,POLAR_WEBHOOK_SECRET:undefined});
    let checkoutCalls=0;
    const service=createBillingService({
        Users:{findOne:()=>({select:async()=>({userId:'owner'})})},
        usage:{getPlan:async()=>({plan:'free',usage:{ask:{used:1,limit:5}}})},
        access:{getStatus:async()=>({status:'free',proActive:false})},
        getClient:()=>{checkoutCalls++;assert.fail('No provider call without Live configuration');}
    });
    const plan=await service.getPlan('owner');assert.equal(plan.plan,'free');assert.equal(plan.usage.ask.used,1);assert.equal(plan.billingAvailable,false);
    assert.equal((await service.getStatus('owner')).proActive,false);
    await assert.rejects(service.checkout('owner',{plan:'monthly'}),{code:'BILLING_UNAVAILABLE'});assert.equal(checkoutCalls,0);
});
test("production entitlement reads cannot see Sandbox subscriptions", async () => {
    const filters = [];
    const access = createSubscriptionAccessService({ environment: () => "production", Subscriptions: {
        find: filter => { filters.push(filter); return { sort() { return this; }, lean: async () => [] }; }
    } });
    assert.equal((await access.getStatus("owner")).proActive, false);
    assert.deepEqual(filters, [{ userId: "owner", environment: "production" }]);
});
const yearly = "94ea2d87-5e15-431c-a797-23060c5ae2c1";
const customer = "11111111-1111-4111-8111-111111111111";
const checkoutId = "22222222-2222-4222-8222-222222222222";
const secret = "whsec_" + Buffer.from("test-webhook-secret-not-a-real-secret").toString("base64");

function env(t, values = {})
{
    for (const [key, value] of Object.entries({ POLAR_ENVIRONMENT: "sandbox", POLAR_PRODUCT_ID_MONTHLY: monthly,
        POLAR_PRODUCT_ID_YEARLY: yearly, POLAR_RETURN_URL: "http://localhost:3000/web/", POLAR_WEBHOOK_SECRET: secret,
        POLAR_ACCESS_TOKEN: "test-only-token", WEB_ORIGIN: "http://localhost:3000", NODE_ENV: "test", ...values }))
    {
        const previous = process.env[key];
        if (value === undefined) delete process.env[key]; else process.env[key] = value;
        t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
    }
}
function fixture(t, options = {})
{
    env(t);
    const calls = [];
    const users = [];
    const service = createBillingService({
        Users: { findOne: filter => ({ select: async () => { users.push(filter); return options.noUser ? null : { userId: filter.userId, ...(options.noEmail ? {} : { email: "reader@example.test" }) }; } }) },
        Customers: { findOne: filter => ({ lean: async () => { calls.push({ mapping: filter }); return options.noMapping ? null : { userId: filter.userId, polarCustomerId: customer }; } }) },
        access: { getStatus: async () => options.active ? { proActive: true, status: "active" } : { proActive: false, status: "free" } },
        getClient: () => ({ checkouts: { create: async body => {
            calls.push({ checkout: body });
            if (options.failure) throw Object.assign(new Error("private-access-token private-response"), { response: { token: "private-session" } });
            return { id: checkoutId, url: options.unsafe ? "https://evil.test/checkout/123" : "https://sandbox.polar.sh/checkout/test", client_secret: "private-checkout-secret" };
        } }, customerSessions: { create: async body => {
            calls.push({ portal: body });
            return { customer_portal_url: "https://sandbox.polar.sh/purchases?session=hosted-test-session", token: "private-session-token",
                customer_id: options.wrongCustomer ? checkoutId : customer, customer: { external_id: options.wrongOwner ? "other" : body.external_customer_id } };
        } } })
    });
    return { service, calls, users };
}
for (const [plan, product] of [["monthly", monthly], ["yearly", yearly]])
test(`${plan} checkout uses only the configured product and authenticated user`, async t => {
    const f = fixture(t);
    const result = await f.service.checkout("owner", { plan });
    const body = f.calls.find(call => call.checkout).checkout;
    assert.deepEqual(body.products, [product]);
    assert.equal(body.external_customer_id, "owner");
    assert.equal(body.customer_email, "reader@example.test");
    assert.deepEqual(body.metadata, { knozo_user_id: "owner", knozo_plan: plan, knozo_environment: "sandbox" });
    assert.equal(body.success_url, "http://localhost:3000/web/?billing=return");
    assert.equal(body.return_url, "http://localhost:3000/web/");
    assert.deepEqual(result, { checkoutId, url: "https://sandbox.polar.sh/checkout/test" });
    assert.deepEqual(f.users, [{ userId: "owner" }]);
    assert.ok(!JSON.stringify(result).includes("private-"));
});

for (const body of [undefined, {}, { plan: "pro" }, { plan: ["monthly"] }, { plan: "monthly", amount: 1 },
    { plan: "yearly", product_id: monthly }, { plan: "monthly", userId: "other" }, { plan: "monthly", external_customer_id: "other" }])
test(`rejects client billing overrides ${JSON.stringify(body)}`, async t => {
    const f = fixture(t);
    await assert.rejects(f.service.checkout("owner", body), { code: "BILLING_INVALID_REQUEST", statusCode: 400 });
    assert.equal(f.calls.length, 0);
});
test("missing user and provider error are safe; absent email is optional", async t => {
    const f = fixture(t, { noUser: true });
    await assert.rejects(f.service.checkout("missing", { plan: "monthly" }), { statusCode: 401 });
    const failing = fixture(t, { failure: true });
    await assert.rejects(failing.service.checkout("owner", { plan: "monthly" }), error => error.code === "BILLING_UNAVAILABLE" && !error.message.includes("private"));
    const noEmail = fixture(t, { noEmail: true });
    await noEmail.service.checkout("owner", { plan: "monthly" });
    assert.equal(noEmail.calls[0].checkout.customer_email, undefined);
});
test("active subscriptions go through the portal instead of a second checkout", async t => {
    const f = fixture(t, { active: true });
    await assert.rejects(f.service.checkout("owner", { plan: "yearly" }), { code: "BILLING_SUBSCRIPTION_EXISTS" });
    assert.equal(f.calls.length, 0);
});
test("portal uses the owned verified external mapping and returns only a URL", async t => {
    const f = fixture(t);
    const result = await f.service.portal("owner", {});
    assert.deepEqual(f.calls[0], { mapping: { userId: "owner", environment: "sandbox" } });
    assert.deepEqual(f.calls[1].portal, { external_customer_id: "owner", return_url: "http://localhost:3000/web/" });
    assert.deepEqual(Object.keys(result), ["url"]);
    assert.ok(!JSON.stringify(result).includes("private-session-token"));
    await assert.rejects(f.service.portal("owner", { customer_id: "other" }), { statusCode: 400 });
});
for (const options of [{ noMapping: true }, { wrongCustomer: true }, { wrongOwner: true }])
test(`portal refuses missing or mismatched mapping ${JSON.stringify(options)}`, async t => {
    const f = fixture(t, options);
    await assert.rejects(f.service.portal("owner", {}), { code: options.noMapping ? "BILLING_CUSTOMER_NOT_FOUND" : "BILLING_UNAVAILABLE" });
});
test("configuration defaults safely to Sandbox and refuses production and unsafe return URLs", t => {
    env(t, { POLAR_ENVIRONMENT: undefined });
    assert.equal(getPolarConfig().environment, "sandbox");
    for (const url of ["https://user:pass@site.test/web/", "https://site.test/web/?next=evil", "javascript:alert(1)", "https://site.test/other"])
    {
        process.env.POLAR_RETURN_URL = url;
        assert.throws(() => getPolarConfig({ checkout: true }), { code: "BILLING_UNAVAILABLE" });
    }
    process.env.POLAR_ENVIRONMENT = "production";
    process.env.POLAR_RETURN_URL = "http://localhost:3000/web/";
    assert.throws(() => getPolarConfig({ checkout: true }), { code: "BILLING_UNAVAILABLE" });
    process.env.POLAR_RETURN_URL = "https://localhost/web/";
    process.env.WEB_ORIGIN = "https://localhost";
    assert.throws(() => getPolarConfig({ checkout: true }), { code: "BILLING_UNAVAILABLE" });
    process.env.POLAR_RETURN_URL = "https://site.test/web/";
    process.env.WEB_ORIGIN = "https://site.test";
    assert.equal(getPolarConfig({ checkout: true }).environment, "production");
    assert.equal(hostedPolarUrl("https://polar.sh/checkout/live", "checkout"), "https://polar.sh/checkout/live");
    assert.throws(() => hostedPolarUrl("https://sandbox.polar.sh/checkout/test", "checkout"));
});

test("installed SDK uses the Sandbox API, version header and documented snake_case bodies", async t => {
    env(t, { POLAR_ACCESS_TOKEN: "test-only-sdk-contract-token" });
    const requests = [];
    t.mock.method(globalThis, "fetch", async (input, options) => {
        const request = new Request(input, options);
        requests.push({ url: request.url, version: request.headers.get("Polar-Version"), body: JSON.parse(await request.text()) });
        return Response.json({ id: checkoutId, url: "https://sandbox.polar.sh/checkout/fixture", customer_portal_url: "https://sandbox.polar.sh/purchases" });
    });
    const client = getPolarClient();
    await client.checkouts.create({ products: [monthly], external_customer_id: "owner" });
    await client.customerSessions.create({ external_customer_id: "owner", return_url: "http://localhost:3000/web/" });
    assert.deepEqual(requests.map(item => item.url), ["https://sandbox-api.polar.sh/v1/checkouts/", "https://sandbox-api.polar.sh/v1/customer-sessions/"]);
    assert.ok(requests.every(item => item.version === "2026-10"));
    assert.deepEqual(requests[0].body, { products: [monthly], external_customer_id: "owner" });
    assert.equal(requests[1].body.external_customer_id, "owner");
});

const now = new Date("2026-11-27T12:00:00Z");
const active = { status: "active", plan: "monthly", currentPeriodStart: new Date("2026-11-01"), currentPeriodEnd: new Date("2026-12-01"), billingInterval: "month" };
test("access is explicit and expires without needing another webhook", () => {
    assert.equal(subscriptionHasPro(active, now), true);
    assert.equal(subscriptionHasPro({ ...active, cancelAtPeriodEnd: true, canceledAt: now }, now), true);
    assert.equal(subscriptionHasPro(active, new Date("2026-12-01")), false);
    assert.equal(subscriptionHasPro({ ...active, status: "canceled" }, now), true);
    for (const status of ["incomplete", "past_due", "unpaid", "paused", "trial_ended"])
        assert.equal(subscriptionHasPro({ ...active, status }, now), false);
    assert.equal(subscriptionHasPro({ ...active, lastEventType: "subscription.revoked" }, now), false);
    assert.equal(subscriptionHasPro({ ...active, endedAt: now }, now), false);
    assert.equal(subscriptionHasPro({ ...active, status: "trialing", trialStart: new Date("2026-11-20"), trialEnd: new Date("2026-11-30") }, now), true);
    assert.equal(subscriptionHasPro({ ...active, status: "trialing", trialEnd: new Date("2026-11-26") }, now), false);
    assert.equal(safeSubscriptionStatus(null, now).plan, "free");
    const safe = safeSubscriptionStatus({ ...active, polarCustomerId: "private", lastDeliveryId: "private" }, now);
    assert.ok(!JSON.stringify(safe).includes("private"));
});
test("resource timestamps outrank delivery order and exact ties cannot undo revocation", () => {
    const a = { resourceModifiedAt: now, lastEventAt: now, lastEventPriority: 20, status: "active" };
    assert.equal(isNewerSubscriptionEvent({ ...a, resourceModifiedAt: new Date("2026-11-26"), lastEventAt: new Date("2026-11-28") }, a), false);
    assert.equal(isNewerSubscriptionEvent({ ...a, lastEventPriority: 100 }, a), true);
    assert.equal(isNewerSubscriptionEvent(a, { ...a, lastEventPriority: 100 }), false);
});

async function serve(t, app)
{
    const server = createServer(app);
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
    return `http://127.0.0.1:${server.address().port}`;
}
const sign = body => {
    const id = "delivery_signed", timestamp = String(Math.floor(Date.now() / 1000));
    return { "webhook-id": id, "webhook-timestamp": timestamp,
        "webhook-signature": "v1," + createHmac("sha256", Buffer.from(secret.slice(6), "base64")).update(`${id}.${timestamp}.${body}`).digest("base64") };
};
test("official signature verification uses raw bytes before JSON parsing; invalid deliveries do no work", async t => {
    env(t);
    const calls = [];
    const app = express();
    app.use("/api/v1/webhooks", createPolarWebhookRouter({ processor: { processEvent: async input => { calls.push(input); return { received: true }; } } }));
    app.use(express.json());
    const url = await serve(t, app);
    const body = '{ "type": "subscription.active", "data": {"id":"test"}, "timestamp":"2026-11-27T00:00:00Z" }';
    const send = (payload = body, headers = sign(body)) => fetch(`${url}/api/v1/webhooks/polar`, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: payload });
    assert.equal((await send()).status, 200);
    assert.equal(calls[0].rawBody.toString(), body);
    assert.equal(calls[0].deliveryId, "delivery_signed");
    assert.equal((await send(body + " ")).status, 403);
    assert.equal((await send(body, {})).status, 403);
    assert.equal((await send(body, { ...sign(body), "webhook-timestamp": "1" })).status, 403);
    assert.equal(calls.length, 1);
    delete process.env.POLAR_WEBHOOK_SECRET;
    assert.equal((await send()).status, 503);
});
test("billing routes require authentication, ignore forged host and limit mutations", async t => {
    const f = fixture(t);
    const app = express(); app.use(express.json());
    app.use("/billing", createBillingRouter({ service: f.service, authenticate: (req, res, next) => {
        if (req.get("Authorization") !== "Bearer fixture") return res.sendStatus(401);
        req.user = { userId: "owner" }; next();
    } }));
    const url = await serve(t, app);
    assert.equal((await fetch(url + "/billing/status")).status, 401);
    const headers = { "Content-Type": "application/json", Authorization: "Bearer fixture", Host: "evil.test" };
    assert.equal((await fetch(url + "/billing/checkout", { method: "POST", headers, body: JSON.stringify({ plan: "monthly", userId: "other" }) })).status, 400);
    assert.equal((await fetch(url + "/billing/checkout", { method: "POST", headers, body: JSON.stringify({ plan: "monthly" }) })).status, 200);
    assert.equal(f.calls.find(call => call.checkout).checkout.external_customer_id, "owner");
    let response;
    for (let i = 0; i < 15; i++) response = await fetch(url + "/billing/portal", { method: "POST", headers, body: "{}" });
    assert.equal(response.status, 429);
});
test("web billing uses the existing session with CSRF on POST and cannot accept a Bearer identity", async t => {
    env(t);
    const calls = [];
    const config = { origin: "https://app.example", sessionCookie: "test_session" };
    const csrf = webCsrfToken("session");
    const app = express(); app.use(express.json());
    app.use("/web", createWebRouter({ config: () => config,
        sessionService: { resolve: async token => token ? { userId: "web-owner", csrfToken: csrf } : null },
        billingService: { getStatus: async user => { calls.push(user); return { plan: "free", proActive: false }; },
            checkout: async user => { calls.push(user); return { url: "https://sandbox.polar.sh/checkout/test" }; },
            reconcile: async user => { calls.push(user); return { reconciled: 0 }; }, portal: async () => ({}) } }));
    const url = await serve(t, app);
    assert.equal((await fetch(url + "/web/api/billing/status", { headers: { Authorization: "Bearer wrong" } })).status, 401);
    const cookie = "test_session=" + "x".repeat(43);
    assert.equal((await fetch(url + "/web/api/billing/status", { headers: { Cookie: cookie } })).status, 200);
    assert.equal((await fetch(url + "/web/api/billing/checkout", { method: "POST", headers: { Cookie: cookie } })).status, 403);
    assert.equal((await fetch(url + "/web/api/billing/checkout", { method: "POST", headers: { Cookie: cookie, Origin: config.origin, "X-CSRF-Token": csrf, "Content-Type": "application/json" }, body: '{"plan":"monthly"}' })).status, 200);
    assert.equal((await fetch(url + "/web/api/billing/reconcile", { method: "POST", headers: { Authorization: "Bearer wrong" } })).status, 401);
    assert.equal((await fetch(url + "/web/api/billing/reconcile", { method: "POST", headers: { Cookie: cookie } })).status, 403);
    const reconciled = await fetch(url + "/web/api/billing/reconcile", { method: "POST", headers: { Cookie: cookie, Origin: config.origin, "X-CSRF-Token": csrf, "Content-Type": "application/json" }, body: '{}' });
    assert.equal(reconciled.status, 200);
    assert.deepEqual(await reconciled.json(), { status: "success", data: { reconciled: 0 } });
    assert.deepEqual(calls, ["web-owner", "web-owner", "web-owner"]);
});

test("actual application mount verifies raw bytes and safely acknowledges signed unknown events", async t => {
    env(t);
    const { default: app } = await import("../index.js");
    const url = await serve(t, app);
    const body = '{ "type": "future.unknown.event", "timestamp":"2026-11-27T00:00:00Z", "data":{} }';
    const response = await fetch(url + "/api/v1/webhooks/polar", { method: "POST", headers: { "Content-Type": "application/json", ...sign(body) }, body });
    assert.equal(response.status, 202);
    assert.equal(response.headers.get("cache-control"), "no-store");
});
test("processing failure is a sanitized non-2xx response so Polar can retry", async t => {
    env(t);
    const app = express();
    app.use("/webhooks", createPolarWebhookRouter({ processor: { processEvent: async () => { throw new Error("private-provider-response private-customer-token"); } } }));
    const url = await serve(t, app);
    const body = JSON.stringify({ type: "subscription.updated", data: {} });
    const response = await fetch(url + "/webhooks/polar", { method: "POST", headers: { "Content-Type": "application/json", ...sign(body) }, body });
    assert.equal(response.status, 503);
    assert.ok(!JSON.stringify(await response.json()).includes("private-"));
});
