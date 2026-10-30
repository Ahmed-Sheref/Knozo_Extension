import test from 'node:test';
import assert from 'node:assert/strict';
import userRouter from '../Routes/userRoute.js';
import telegramRouter from '../Routes/telegramRoute.js';
import ticktickRouter from '../Routes/ticktickRoute.js';
import User from '../Models/User.js';
import OAuthState from '../Models/OAuthState.js';
import OAuthExchange from '../Models/OAuthExchange.js';
import bot from '../utils/telegramBot.js';

function invoke(router, method, path, values = {}) {
    const handler = router.stack.find(layer => layer.route?.path === path && layer.route.methods[method]).route.stack.at(-1).handle;
    return new Promise((resolve, reject) => {
        const res = { statusCode: 200, status(code) { this.statusCode = code; return this; },
            json(body) { resolve({ statusCode: this.statusCode, body }); return this; },
            sendStatus(code) { resolve({ statusCode: code }); return this; },
            redirect(url) { resolve({ statusCode: 302, url }); return this; } };
        Promise.resolve(handler({ user: { userId: 'owner' }, query: {}, body: {}, get: () => undefined, ...values }, res, reject)).catch(reject);
    });
}

test('settings preserve authenticated ownership, update options and response defaults', async t => {
    const updates = t.mock.method(User, 'findOneAndUpdate', async () => ({ userId: 'owner', receiveTelegramQuiz: false }));
    const lookups = t.mock.method(User, 'findOne', () => ({ lean: async () => null }));
    assert.deepEqual(await invoke(userRouter, 'post', '/email', { body: { userId: 'other', email: 'a@example.com', weeklyEmailEnabled: true } }),
        { statusCode: 200, body: { status: 'success', message: 'Email settings updated!' } });
    assert.deepEqual(updates.mock.calls[0].arguments, [{ userId: 'owner' }, { email: 'a@example.com', weeklyEmailEnabled: true }, { upsert: true, new: true, setDefaultsOnInsert: true }]);
    assert.deepEqual((await invoke(userRouter, 'post', '/quiz-preferences', { body: { receiveTelegramQuiz: false } })).body,
        { status: 'success', message: 'Quiz preferences updated!', data: { userId: 'owner', receiveTelegramQuiz: false } });
    assert.deepEqual((await invoke(userRouter, 'get', '/preferences/me')).body, { status: 'success', data: {
        userId: 'owner', email: '', weeklyEmailEnabled: false, receiveTelegramQuiz: true, telegramConnected: false, telegramChatId: null } });
    assert.deepEqual(lookups.mock.calls[0].arguments, [{ userId: 'owner' }]);
});

test('settings validation rejects before writing and preserves error status property', async t => {
    const updates = t.mock.method(User, 'findOneAndUpdate', async () => assert.fail('unexpected write'));
    for (const [path, body, message] of [
        ['/email', {}, 'email is required and must be a non-empty string'],
        ['/email', { email: 'invalid' }, 'email must be a valid email address'],
        ['/email', { email: 'a@b.com', weeklyEmailEnabled: 'yes' }, 'weeklyEmailEnabled must be a boolean value'],
        ['/quiz-preferences', {}, 'receiveTelegramQuiz must be a boolean value']
    ]) await assert.rejects(invoke(userRouter, 'post', path, { body }), error => error.status === 400 && error.message === message);
    assert.equal(updates.mock.calls.length, 0);
});

test('Telegram webhook preserves secret checks and processing status codes', async t => {
    const before = process.env.TELEGRAM_WEBHOOK_SECRET;
    t.after(() => { if (before === undefined) delete process.env.TELEGRAM_WEBHOOK_SECRET; else process.env.TELEGRAM_WEBHOOK_SECRET = before; });
    const processUpdate = t.mock.method(bot, 'processUpdate', async () => {});
    delete process.env.TELEGRAM_WEBHOOK_SECRET;
    assert.equal((await invoke(telegramRouter, 'post', '/webhook')).statusCode, 503);
    process.env.TELEGRAM_WEBHOOK_SECRET = 'fixture';
    for (const value of [undefined, 'short', 'invalid']) assert.equal((await invoke(telegramRouter, 'post', '/webhook', { get: () => value })).statusCode, 403);
    assert.equal(processUpdate.mock.calls.length, 0);
    const body = { update_id: 1 };
    assert.equal((await invoke(telegramRouter, 'post', '/webhook', { get: () => 'fixture', body })).statusCode, 200);
    assert.deepEqual(processUpdate.mock.calls[0].arguments, [body]);
    processUpdate.mock.mockImplementation(async () => { throw new Error('fixture failure'); });
    assert.equal((await invoke(telegramRouter, 'post', '/webhook', { get: () => 'fixture' })).statusCode, 500);
});

test('legacy TickTick OAuth preserves validation and one-use state/exchange rejection', async t => {
    const state = t.mock.method(OAuthState, 'findOneAndDelete', async () => null);
    const exchange = t.mock.method(OAuthExchange, 'findOneAndDelete', async () => null);
    assert.deepEqual((await invoke(ticktickRouter, 'get', '/auth')).body, { status: 'error', message: 'Missing extension redirect_uri' });
    assert.deepEqual((await invoke(ticktickRouter, 'get', '/callback')).body, { status: 'error', message: 'Missing or invalid code or state' });
    assert.deepEqual((await invoke(ticktickRouter, 'get', '/callback', { query: { code: 'fixture', state: 'fixture' } })).body,
        { status: 'error', message: 'Invalid, expired, or already used OAuth state' });
    assert.equal(state.mock.calls.length, 1);
    assert.deepEqual((await invoke(ticktickRouter, 'post', '/auth/exchange')).body, { status: 'error', message: 'Invalid OAuth exchange parameters' });
    assert.deepEqual((await invoke(ticktickRouter, 'post', '/auth/exchange', { body: { exchange_code: 'e'.repeat(43), verifier: 'a'.repeat(64) } })).body,
        { status: 'error', message: 'Invalid, expired, or already used exchange code' });
    assert.equal(exchange.mock.calls.length, 1);
});
