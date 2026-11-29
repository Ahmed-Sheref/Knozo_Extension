import test from 'node:test';
import assert from 'node:assert/strict';
import { createWeeklyEmailService } from '../services/weeklyEmailService.js';
function fixture() {
    const calls = { writes: 0, picked: 0, sends: [] };
    const Users = { findOne: () => ({ select() { return this; }, lean: async () => ({ verifiedEmail: 'tester@example.test', weeklyEmailEnabled: true }) }),
        updateOne: async () => { calls.writes++; }, findOneAndUpdate: async () => { calls.writes++; return {}; } };
    const service = createWeeklyEmailService({ Users, subscriptions: { hasPro: async () => true },
        picksService: { getPicks: async () => [{ contentId: 'a'.repeat(24), title: 'Safe test', summary: 'Saved summary' }], markPicked: async () => { calls.picked++; } },
        origin: () => 'https://example.test', secret: () => 'test-key-only', testRecipient: () => 'tester@example.test',
        send: async (...args) => calls.sends.push(args) });
    return { service, calls };
}
test('weekly preview never sends or changes history and test sends never change picks, preferences or real delivery history', async () => {
    const { service, calls } = fixture();
    const preview = await service.preview('owner');
    assert.equal(preview.count, 1); assert.match(preview.html, /Safe test/);
    assert.equal(calls.sends.length, 0);
    await service.sendToUser('owner', { test: true, requestId: 'stable-test-request-123' });
    assert.equal(calls.sends.length, 1);
    assert.equal(calls.writes, 0); assert.equal(calls.picked, 0);
    assert.equal(calls.sends[0][0], 'tester@example.test');
    assert.equal(calls.sends[0][2].test, true);
});
test('unsubscribe token validation is read-only; POST operation is explicit and repeatable', async () => {
    const { service, calls } = fixture();
    await service.sendToUser('owner', { test: true });
    const token = new URL(calls.sends[0][2].unsubscribeUrl).searchParams.get('token');
    assert.equal(service.validUnsubscribe(token), true); assert.equal(calls.writes, 0);
    assert.equal(service.validUnsubscribe(token + 'bad'), false);
    assert.equal(await service.unsubscribe(token), true);
    assert.equal(await service.unsubscribe(token), true);
    assert.equal(calls.writes, 2);
});
