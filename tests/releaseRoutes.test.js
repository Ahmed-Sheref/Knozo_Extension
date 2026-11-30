import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createWebRouter } from '../Routes/webRoute.js';
import { createEmailWebhookRouter } from '../Routes/emailWebhookRoute.js';
import { createHealthRouter } from '../Routes/healthRoute.js';
async function listen(t, app) {
    const server = app.listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
    return 'http://127.0.0.1:' + server.address().port;
}
test('unsubscribe GET never writes; confirmed and one-click POST are explicit', async t => {
    let writes = 0;
    const app = express();
    app.use('/web', createWebRouter({ weeklyServices: { emailService: {
        validUnsubscribe: token => token === 'valid', unsubscribe: async token => { if (token !== 'valid') return false; writes++; return true; }
    } } }));
    const base = await listen(t, app);
    const preview = await fetch(base + '/web/unsubscribe?token=valid');
    assert.equal(preview.status, 200); assert.match(await preview.text(), /Confirm unsubscribe/); assert.equal(writes, 0);
    assert.equal((await fetch(base + '/web/unsubscribe?token=bad')).status, 400); assert.equal(writes, 0);
    assert.equal((await fetch(base + '/web/unsubscribe?token=valid', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'List-Unsubscribe=One-Click' })).status, 200);
    assert.equal(writes, 1);
});
test('email webhook verifier gets exact bytes before JSON and failed persistence is not acknowledged', async t => {
    let processed = 0, fail = false;
    const body = '{ "type" : "email.delivered" }';
    const app = express();
    app.use('/webhooks', createEmailWebhookRouter({ verify: (value, headers) => {
        assert.equal(value, body); if (headers['svix-signature'] !== 'test-signed') throw new Error(); return JSON.parse(value);
    }, processEvent: async () => { processed++; if (fail) throw new Error(); } }));
    app.use(express.json());
    const base = await listen(t, app);
    const send = signature => fetch(base + '/webhooks/resend', { method: 'POST', headers: { 'Content-Type': 'application/json', 'svix-signature': signature }, body });
    assert.equal((await send('unsigned')).status, 400); assert.equal(processed, 0);
    assert.equal((await send('test-signed')).status, 200);
    fail = true; assert.equal((await send('test-signed')).status, 503);
});
test('readiness fails for a disconnected DB or stalled worker without exposing internal details', async t => {
    let connected = false;
    const worker = { lastSuccessAt: null };
    const app = express(); app.use('/health', createHealthRouter({ databaseReady: () => connected, worker, now: () => 1000000 }));
    const base = await listen(t, app);
    assert.equal((await fetch(base + '/health/live')).status, 200);
    assert.equal((await fetch(base + '/health/ready')).status, 503);
    connected = true; worker.lastSuccessAt = new Date(999999);
    const ready = await fetch(base + '/health/ready'); assert.equal(ready.status, 200);
    assert.deepEqual(await ready.json(), { status: 'ready', database: 'connected', worker: 'running' });
    worker.lastSuccessAt = new Date(0); assert.equal((await fetch(base + '/health/ready')).status, 503);
});
