import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import User from "../Models/User.js";
import Content from "../Models/Content.js";
import Subscription from "../Models/Subscription.js";
import PolarCustomer from "../Models/PolarCustomer.js";
import PolarWebhookEvent from "../Models/PolarWebhookEvent.js";
import { createPolarWebhookService } from "../services/polarWebhookService.js";
import { createSubscriptionAccessService } from "../services/subscriptionAccessService.js";
import {createBillingReconciliationService} from '../services/billingReconciliationService.js';
import { startDisposableSearchMongo, searchMongoBinary } from "./helpers/disposableSearchMongo.js";

test("Polar webhook inbox, history and entitlement transitions on an isolated replica set", { skip: !searchMongoBinary(), timeout: 60000 }, async t => {
    const mongo = await startDisposableSearchMongo({ replicaSet: true });
    t.after(mongo.close);
    const Users = mongo.connection.model("BillingUser", User.schema.clone());
    const Contents = mongo.connection.model("BillingContent", Content.schema.clone());
    const Subscriptions = mongo.connection.model("BillingSubscription", Subscription.schema.clone());
    const Customers = mongo.connection.model("BillingPolarCustomer", PolarCustomer.schema.clone());
    const Events = mongo.connection.model("BillingPolarWebhookEvent", PolarWebhookEvent.schema.clone());
    await Promise.all([Users.init(), Contents.init(), Subscriptions.init(), Customers.init(), Events.init()]);
    await Users.create([{ userId: "owner-a", email: "a@example.test", tickTickConnected: true }, { userId: "owner-b" }]);
    await Contents.create({ userId: "owner-a", title: "Existing capture", rawText: "Keep this intact", integrations: { tickTickId: "existing-task" } });
    const beforeUser = JSON.stringify(await Users.findOne({ userId: "owner-a" }).lean());
    const beforeContent = JSON.stringify(await Contents.findOne({ userId: "owner-a" }).lean());
    const config = { environment: "sandbox", products: { monthly: "b203828a-0654-4b7f-8077-1f173bd7a6a5", yearly: "94ea2d87-5e15-431c-a797-23060c5ae2c1" } };
    const dependencies = { Users, Subscriptions, Customers, Events, startSession: () => mongo.connection.startSession(), getConfig: () => config };
    const service = createPolarWebhookService(dependencies);
    const now = new Date("2026-11-27T12:00:00Z");
    const access = createSubscriptionAccessService({ Subscriptions, now: () => now });
    const customerId = randomUUID();
    const subscriptionId = randomUUID();
    const event = ({ type = "subscription.active", status = "active", revision = 1, subscription = subscriptionId, userId = "owner-a", customer = customerId, ...overrides } = {}) => ({
        type, timestamp: new Date(now.getTime() + revision * 1000).toISOString(),
        data: { id: subscription, customer_id: customer, customer: { id: customer, external_id: userId }, product_id: config.products.monthly,
            status, amount: 499, currency: "usd", recurring_interval: "month", recurring_interval_count: 1,
            created_at: "2026-11-01T00:00:00Z", modified_at: new Date(now.getTime() + revision * 1000).toISOString(),
            current_period_start: "2026-11-01T00:00:00Z", current_period_end: "2026-12-01T00:00:00Z",
            trial_start: null, trial_end: null, cancel_at_period_end: false, canceled_at: null, ended_at: null, ...overrides }
    });
    const send = (payload, deliveryId = randomUUID(), processor = service) => processor.processEvent({ deliveryId, event: payload, rawBody: Buffer.from(JSON.stringify(payload)) });

    await t.test("incomplete creation persists history without granting Pro", async () => {
        await send(event({ type: "subscription.created", status: "incomplete" }));
        assert.equal((await access.getStatus("owner-a")).proActive, false);
        assert.equal(await Subscriptions.countDocuments({ userId: "owner-a" }), 1);
        assert.equal((await Customers.findOne({ userId: "owner-a" })).polarCustomerId, customerId);
    });
    await t.test("active state grants Pro and concurrent duplicate delivery has one durable effect", async () => {
        const payload = event({ revision: 2 });
        const id = randomUUID();
        const results = await Promise.all([send(payload, id), send(payload, id), send(payload, id)]);
        assert.ok(results.every(item => item.received));
        assert.equal(await Events.countDocuments({ deliveryId: id }), 1);
        assert.equal((await Events.findOne({ deliveryId: id })).status, "processed");
        assert.equal((await Events.findOne({ deliveryId: id })).attempts, 1);
        assert.equal((await access.getStatus("owner-a")).proActive, true);
        await assert.rejects(send(event({ revision: 3 }), id), { statusCode: 409 });
    });
    await t.test("old resource state cannot overwrite newer state even with a newer envelope timestamp", async () => {
        const old = event({ type: "subscription.created", status: "incomplete", revision: 1 });
        old.timestamp = new Date(now.getTime() + 100000).toISOString();
        await send(old);
        assert.equal((await access.getStatus("owner-a")).proActive, true);
    });
    await t.test("scheduled cancellation preserves valid paid access; uncancel restores its flag", async () => {
        await send(event({ type: "subscription.canceled", revision: 3, cancel_at_period_end: true, canceled_at: now.toISOString(), ends_at: "2026-12-01T00:00:00Z" }));
        let status = await access.getStatus("owner-a");
        assert.equal(status.proActive, true); assert.equal(status.cancelAtPeriodEnd, true);
        await send(event({ type: "subscription.uncanceled", revision: 4 }));
        status = await access.getStatus("owner-a");
        assert.equal(status.proActive, true); assert.equal(status.cancelAtPeriodEnd, false);
    });
    await t.test("past due has no invented grace period; updated active recovers", async () => {
        await send(event({ type: "subscription.past_due", revision: 5, status: "past_due" }));
        assert.equal((await access.getStatus("owner-a")).proActive, false);
        assert.equal((await access.getStatus("owner-a")).status, "past_due");
        await send(event({ type: "subscription.updated", revision: 6 }));
        assert.equal((await access.getStatus("owner-a")).proActive, true);
    });
    await t.test("revocation removes access and an older or tied active event cannot resurrect it", async () => {
        await send(event({ type: "subscription.revoked", revision: 7, status: "canceled", ended_at: now.toISOString() }));
        await send(event({ revision: 6 }));
        await send(event({ revision: 7 }));
        assert.equal((await access.getStatus("owner-a")).proActive, false);
        assert.equal((await access.getStatus("owner-a")).status, "expired");
    });
    await t.test("new subscriptions preserve history and valid trials; incomplete newer history cannot hide valid access", async () => {
        await send(event({ type: "subscription.created", subscription: randomUUID(), status: "trialing", revision: 8,
            trial_start: "2026-11-20T00:00:00Z", trial_end: "2026-11-30T00:00:00Z" }));
        await send(event({ type: "subscription.created", subscription: randomUUID(), status: "incomplete", revision: 9 }));
        assert.equal(await Subscriptions.countDocuments({ userId: "owner-a" }), 3);
        assert.equal((await access.getStatus("owner-a")).proActive, true);
        assert.equal((await access.getStatus("owner-b")).plan, "free");
    });
    await t.test("failed processing stays retryable and does not grant unknown users access", async () => {
        const payload = event({ userId: "future-owner", customer: randomUUID(), subscription: randomUUID(), revision: 10 });
        const id = randomUUID();
        await assert.rejects(send(payload, id), { code: "BILLING_WEBHOOK_FAILED" });
        assert.equal((await Events.findOne({ deliveryId: id })).status, "failed");
        assert.equal(await Subscriptions.countDocuments({ userId: "future-owner" }), 0);
        await Users.create({ userId: "future-owner" });
        await send(payload, id);
        assert.equal((await Events.findOne({ deliveryId: id })).status, "processed");
        assert.equal((await access.getStatus("future-owner")).proActive, true);
    });
    await t.test("customer mappings cannot be reassigned to another user; other products are ignored", async () => {
        const id = randomUUID();
        await assert.rejects(send(event({ userId: "owner-b", subscription: randomUUID() }), id), { code: "BILLING_WEBHOOK_FAILED" });
        assert.equal(await Customers.countDocuments({ userId: "owner-b" }), 0);
        assert.equal(await Subscriptions.countDocuments({ userId: "owner-b" }), 0);
        const ignored = randomUUID();
        await send(event({ product_id: randomUUID() }), ignored);
        assert.equal((await Events.findOne({ deliveryId: ignored })).status, "ignored");
    });
    await t.test("failure after subscription write rolls back both business state and completion; redelivery recovers", async t => {
        const id = randomUUID(), resource = randomUUID();
        const payload = event({ subscription: resource, revision: 12 });
        const original = Events.updateOne;
        let fail = true;
        t.mock.method(Events, "updateOne", function (filter, update, options) {
            if (fail && update.$set?.status === "processed") throw new Error("Injected database acknowledgement failure");
            return original.call(this, filter, update, options);
        });
        await assert.rejects(send(payload, id), { code: "BILLING_WEBHOOK_FAILED" });
        assert.equal(await Subscriptions.countDocuments({ polarSubscriptionId: resource }), 0);
        assert.equal((await Events.findOne({ deliveryId: id })).status, "failed");
        fail = false;
        await send(payload, id);
        assert.equal(await Subscriptions.countDocuments({ polarSubscriptionId: resource }), 1);
        assert.equal((await Events.findOne({ deliveryId: id })).status, "processed");
    });
    await t.test("order.paid resolves canonical subscription and isolates identical IDs by environment", async () => {
        const resource = randomUUID();
        const canonical = event({ subscription: resource, revision: 30 }).data;
        const processor = createPolarWebhookService({ ...dependencies, getSubscription: async id => { assert.equal(id, resource); return canonical; } });
        const payload = { type: "order.paid", timestamp: now.toISOString(), data: { subscription_id: resource, customer_id: customerId } };
        const delivery = randomUUID();
        await send(payload, delivery, processor);
        assert.equal(await Subscriptions.countDocuments({ environment: "sandbox", polarSubscriptionId: resource }), 1);
        const production = createPolarWebhookService({ ...dependencies, getConfig: () => ({ ...config, environment: "production" }), getSubscription: async () => canonical });
        await send(payload, delivery, production);
        assert.equal(await Subscriptions.countDocuments({ environment: "production", polarSubscriptionId: resource }), 1);
        assert.equal(await Events.countDocuments({ deliveryId: delivery }), 2);
        const liveAccess = createSubscriptionAccessService({ Subscriptions, now: () => now, environment: () => "production" });
        assert.equal((await liveAccess.getStatus("owner-a")).proActive, true);
    });
    assert.equal(JSON.stringify(await Users.findOne({ userId: "owner-a" }).lean()), beforeUser);
    assert.equal(JSON.stringify(await Contents.findOne({ userId: "owner-a" }).lean()), beforeContent);
});

test('verified provider reconciliation recovers a missed webhook once and preserves cancellation semantics', {skip:!searchMongoBinary(),timeout:60000},async t=>{
 const mongo=await startDisposableSearchMongo({replicaSet:true});t.after(mongo.close);
 const Users=mongo.connection.model('RestoreUser',User.schema.clone()),Subscriptions=mongo.connection.model('RestoreSubscription',Subscription.schema.clone()),Customers=mongo.connection.model('RestoreCustomer',PolarCustomer.schema.clone()),Events=mongo.connection.model('RestoreEvent',PolarWebhookEvent.schema.clone());
 await Users.create({userId:'restore-owner'});
 const config={environment:'sandbox',products:{monthly:randomUUID(),yearly:randomUUID()}};
 const now=new Date('2026-11-29T00:00:00Z');
 const canonical={id:randomUUID(),customer_id:randomUUID(),customer:{external_id:'restore-owner'},product_id:config.products.monthly,status:'active',amount:499,currency:'usd',recurring_interval:'month',
  current_period_start:'2026-11-01T00:00:00Z',current_period_end:'2026-12-01T00:00:00Z',created_at:'2026-11-01T00:00:00Z',modified_at:'2026-11-29T00:00:00Z',cancel_at_period_end:false};canonical.customer.id=canonical.customer_id;
 const processor=createPolarWebhookService({Users,Subscriptions,Customers,Events,getConfig:()=>config,startSession:()=>mongo.connection.startSession()});
 const service=createBillingReconciliationService({getConfig:()=>config,listSubscriptions:async()=>({items:[canonical]}),processEvent:processor.processEvent});
 const access=createSubscriptionAccessService({Subscriptions,now:()=>now,environment:()=>config.environment});
 assert.equal(await access.hasPro('restore-owner'),false);
 await service.reconcile('restore-owner');await service.reconcile('restore-owner');
 assert.equal(await access.hasPro('restore-owner'),true);assert.equal(await Subscriptions.countDocuments(),1);assert.equal(await Events.countDocuments(),1);
 assert.equal(await access.hasPro('other-owner'),false);
 canonical.cancel_at_period_end=true;canonical.modified_at='2026-11-29T00:01:00Z';
 await service.reconcile('restore-owner');assert.equal(await access.hasPro('restore-owner'),true);
 canonical.status='canceled';canonical.ended_at='2026-11-28T23:59:00Z';canonical.modified_at='2026-11-29T00:02:00Z';
 await service.reconcile('restore-owner');assert.equal(await access.hasPro('restore-owner'),false);
});
