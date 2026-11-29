import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createEmailProvider, emailConfigured, emailSender } from '../mail/provider.js';
const env = { RESEND_API_KEY: 'test-only-key', EMAIL_FROM: 'owner@example.test', EMAIL_REPLY_TO: 'reply@example.test' };

test('separate Resend sender variables are used by the actual adapter and remain backend-controlled', async () => {
    const settings = { RESEND_API_KEY: 'test-only-key', RESEND_FROM_NAME: 'Knozo', RESEND_FROM_EMAIL: 'sender@example.test' };
    assert.equal(emailConfigured(settings), true);
    assert.equal(emailSender(settings), 'Knozo <sender@example.test>');
    let payload;
    const provider = createEmailProvider({ env: settings, client: { emails: { send: async message => { payload = message; return { data: { id: 'test-id' } }; } } } });
    await provider.send({ from: 'untrusted@example.test', to: ['approved@example.test'], subject: 'Test' }, { idempotencyKey: 'local-sender-test' });
    assert.equal(payload.from, 'Knozo <sender@example.test>');
    assert.equal(emailSender({ ...settings, EMAIL_FROM: 'Legacy <legacy@example.test>' }), 'Legacy <legacy@example.test>');
    assert.equal(emailSender({ ...settings, EMAIL_FROM: ' ', RESEND_FROM_NAME: '' }), 'sender@example.test');
});

test('sender aliases reject malformed addresses and injected header values before transport', async () => {
    for (const invalid of [{ RESEND_FROM_EMAIL: 'invalid' }, { RESEND_FROM_EMAIL: 'a@example.test\r\nBcc: other@example.test' },
        { RESEND_FROM_NAME: 'bad\nname' }, { RESEND_FROM_NAME: 'bad <other@example.test>' }, { EMAIL_FROM: 'a@example.test\nBcc:other@example.test' }]) {
        const settings = { RESEND_API_KEY: 'test-only', RESEND_FROM_EMAIL: 'sender@example.test', ...invalid };
        assert.equal(emailConfigured(settings), false);
        const provider = createEmailProvider({ env: settings, client: { emails: { send: async () => assert.fail('No transport for invalid sender') } } });
        await assert.rejects(provider.send({}, { idempotencyKey: 'test' }), { code: 'EMAIL_NOT_CONFIGURED' });
    }
});
test('Resend adapter sets backend sender and reuses idempotency key across bounded transient retries', async () => {
    const calls = [];
    const provider = createEmailProvider({ env, pause: async () => {}, client: { emails: { send: async (payload, options) => {
        calls.push({ payload, options });
        return calls.length < 3 ? { error: { statusCode: 429, message: 'private provider details' } } : { data: { id: 'accepted-id' } };
    } } } });
    assert.deepEqual(await provider.send({ to: ['tester@example.test'], subject: 'Test' }, { idempotencyKey: 'stable-test-id' }), { provider: 'resend', id: 'accepted-id', status: 'accepted' });
    assert.equal(calls.length, 3);
    assert.ok(calls.every(c => c.options.idempotencyKey === 'stable-test-id' && c.payload.from === env.EMAIL_FROM && c.payload.replyTo === env.EMAIL_REPLY_TO));
});
test('Resend adapter rejects missing configuration and permanent authentication or sender errors without retries', async () => {
    await assert.rejects(createEmailProvider({ env: {} }).send({}, { idempotencyKey: 'key' }), { code: 'EMAIL_NOT_CONFIGURED' });
    for (const [status, code] of [[401, 'EMAIL_AUTH_REJECTED'], [403, 'EMAIL_AUTH_REJECTED'], [422, 'EMAIL_MESSAGE_REJECTED']]) {
        let attempts = 0;
        const provider = createEmailProvider({ env, client: { emails: { send: async () => { attempts++; return { error: { statusCode: status, message: 'secret' } }; } } } });
        await assert.rejects(provider.send({}, { idempotencyKey: 'key' }), error => error.code === code && !error.message.includes('secret') && error.uncertain === false);
        assert.equal(attempts, 1);
    }
});
test('ambiguous transport failures preserve uncertainty after three identical retries', async () => {
    let attempts = 0;
    const provider = createEmailProvider({ env, pause: async () => {}, client: { emails: { send: async () => { attempts++; throw new Error('private'); } } } });
    await assert.rejects(provider.send({}, { idempotencyKey: 'key' }), { code: 'EMAIL_TRANSPORT_UNCERTAIN', uncertain: true });
    assert.equal(attempts, 3);
});
test('official Resend webhook verifier rejects unsigned, tampered and stale messages', () => {
    const secretBytes = Buffer.from('local-test-webhook-secret-only-32chars');
    const secret = 'whsec_' + secretBytes.toString('base64');
    const provider = createEmailProvider({ env: { ...env, RESEND_WEBHOOK_SECRET: secret } });
    const body = JSON.stringify({ type: 'email.delivered', data: { email_id: 'test' } });
    const id = 'msg_test', timestamp = String(Math.floor(Date.now() / 1000));
    const signature = 'v1,' + createHmac('sha256', secretBytes).update(`${id}.${timestamp}.${body}`).digest('base64');
    const headers = { 'svix-id': id, 'svix-timestamp': timestamp, 'svix-signature': signature };
    assert.equal(provider.verify(body, headers).type, 'email.delivered');
    assert.throws(() => provider.verify(body + ' ', headers));
    assert.throws(() => provider.verify(body, {}));
    assert.throws(() => provider.verify(body, { ...headers, 'svix-timestamp': '1' }));
});
