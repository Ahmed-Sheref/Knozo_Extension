import test from 'node:test';
import assert from 'node:assert/strict';
import Content from '../Models/Content.js';
import User from '../Models/User.js';
import EmailDelivery from '../Models/EmailDelivery.js';
import { queueSync, createSyncOutboxService } from '../services/syncOutboxService.js';
import { createEmailEventService } from '../services/emailEventService.js';
import { createWeeklyEmailService } from '../services/weeklyEmailService.js';
import { startDisposableSearchMongo, searchMongoBinary } from './helpers/disposableSearchMongo.js';

test('durable outbox commits atomically, survives restart, leases one worker and stops ambiguous writes', { skip: !searchMongoBinary(), timeout: 60000 }, async t => {
    const mongo = await startDisposableSearchMongo({ replicaSet: true }); t.after(mongo.close);
    const Contents = mongo.connection.model('OutboxContent', Content.schema.clone());
    await Contents.createIndexes();
    const session = await mongo.connection.startSession();
    session.startTransaction();
    const [aborted] = await Contents.create([{ userId: 'owner', title: 'Aborted', rawText: 'Text' }], { session });
    queueSync(aborted, { ticktick: { enabled: true } }); await aborted.save({ session });
    await session.abortTransaction(); await session.endSession();
    assert.equal(await Contents.countDocuments(), 0);
    const doc = new Contents({ userId: 'owner', title: 'Committed', rawText: 'Text', destinations: { ticktick: { enabled: true } } });
    queueSync(doc, doc.destinations); await doc.save();
    assert.equal(doc.toJSON().syncOutbox, undefined);
    let calls = 0;
    const sync = { ticktick: async input => {
        assert.equal(input.userId, 'owner'); calls++;
        await new Promise(resolve => setTimeout(resolve, 20));
        await Contents.updateOne({ _id: input.contentId, userId: input.userId }, { $set: { 'integrations.ticktick.status': 'synced', 'integrations.ticktick.taskId': 'task' } });
        return { status: 'synced' };
    } };
    const a = createSyncOutboxService({ Contents, sync }), b = createSyncOutboxService({ Contents, sync });
    await Promise.all([a.processOne('ticktick'), b.processOne('ticktick')]);
    assert.equal(calls, 1); assert.equal((await Contents.findById(doc._id)).syncOutbox.ticktick.status, 'completed');
    await Contents.updateOne({ _id: doc._id }, { $set: {
        'syncOutbox.ticktick.status': 'processing', 'syncOutbox.ticktick.leaseUntil': new Date(0),
        'integrations.ticktick.status': 'uncertain', 'integrations.ticktick.claim': 'abandoned'
    } });
    await createSyncOutboxService({ Contents, sync }).processOne('ticktick');
    const recovered = await Contents.findById(doc._id);
    assert.equal(recovered.syncOutbox.ticktick.status, 'dead'); assert.equal(calls, 1);
    assert.equal(recovered.syncOutbox.ticktick.errorCode, 'SYNC_RECONCILIATION_REQUIRED');
});

test('email events suppress bounces idempotently and duplicate tests never change weekly history', { skip: !searchMongoBinary(), timeout: 60000 }, async t => {
    const mongo = await startDisposableSearchMongo(); t.after(mongo.close);
    const Users = mongo.connection.model('EmailUser', User.schema.clone());
    const Deliveries = mongo.connection.model('Delivery', EmailDelivery.schema.clone());
    await Promise.all([Users.createIndexes(), Deliveries.createIndexes()]);
    await Users.create({ userId: 'owner', verifiedEmail: 'approved@example.test', weeklyEmailEnabled: true });
    let sends = 0, marks = 0;
    const service = createWeeklyEmailService({ Users, Deliveries, subscriptions: { hasPro: async () => true },
        origin: () => 'https://example.test', secret: () => 'test-only-key', testRecipient: () => 'approved@example.test',
        picksService: { getPicks: async () => [], markPicked: async () => { marks++; } },
        send: async () => { sends++; return { id: 'provider-id' }; } });
    await Promise.all(Array.from({ length: 3 }, () => service.sendToUser('owner', { test: true, requestId: 'duplicate-request-12345' })));
    assert.equal(sends, 1); assert.equal(marks, 0);
    assert.equal((await Users.findOne({ userId: 'owner' })).lastWeeklyEmailAt, null);
    const events = createEmailEventService({ Users, Deliveries });
    const event = { type: 'email.bounced', created_at: new Date().toISOString(), data: { email_id: 'provider-id' } };
    await events.process(event); await events.process(event);
    await events.process({ ...event, type: 'email.delivered', created_at: new Date(Date.now() + 1000).toISOString() });
    assert.equal((await Users.findOne({ userId: 'owner' })).emailSuppressed, true);
    assert.equal((await Users.findOne({ userId: 'owner' })).weeklyEmailEnabled, true);
    assert.equal((await Deliveries.findOne({ providerId: 'provider-id' })).status, 'bounced');
    assert.equal((await service.deliveryStatus('owner')).status, 'bounced');
    assert.deepEqual(await service.deliveryStatus('other'), { status: 'none' });
    await assert.rejects(service.sendToUser('owner', { test: true }), { statusCode: 409 });
    await assert.rejects(events.process({ ...event, data: { email_id: 'not-recorded-yet' } }));
});
