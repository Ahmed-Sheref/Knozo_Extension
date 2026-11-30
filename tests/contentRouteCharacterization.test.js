import test from 'node:test';
import assert from 'node:assert/strict';
process.env.GROQ_API_KEY ||= 'fixture-not-a-key';
const { default: router } = await import('../Routes/contentRoute.js');
import User from '../Models/User.js';
import ConnectedAccount from '../Models/ConnectedAccount.js';
import statusService from '../services/contentSyncStatusService.js';
import syncService from '../services/ticktickContentService.js';

async function invoke(method, path, body = {}, userId = 'owner') {
    const route = router.stack.find(layer => layer.route?.path === path && layer.route.methods[method]).route;
    const req = { body, user: { userId }, params: { contentId: 'content' } };
    const res = { statusCode: 200, headers: {}, set(key, value) { this.headers[key] = value; return this; },
        status(code) { this.statusCode = code; return this; }, json(value) { this.body = value; return this; } };
    await new Promise((resolve, reject) => {
        const json = res.json.bind(res);
        res.json = value => { json(value); resolve(); return res; };
        Promise.resolve(route.stack.at(-1).handle(req, res, reject)).catch(reject);
    });
    return res;
}

test('project routes preserve owner lookup, validation order, response bodies and provider errors', async t => {
    let connected = false;
    const lookups = [];
    t.mock.method(User, 'findOne', async query => { lookups.push(query); return { tickTickConnected: connected, tickTickAccessToken: 'fixture' }; });
    t.mock.method(ConnectedAccount, 'findOne', () => ({ select: async () => null }));
    const provider = t.mock.method(globalThis, 'fetch', async (url, options) => ({ ok: true,
        json: async () => options?.method === 'POST' ? { id: 'new' } : [{ id: 'project' }] }));
    for (const name of [undefined, '', '   ']) {
        const response = await invoke('post', '/projects', { name });
        assert.equal(response.statusCode, 400);
        assert.deepEqual(response.body, { status: 'error', message: 'Project name is required' });
    }
    assert.equal(lookups.length, 0);
    for (const method of ['get', 'post']) {
        const response = await invoke(method, '/projects', { name: 'project', userId: 'attacker' });
        assert.equal(response.statusCode, 401);
        assert.deepEqual(response.body, { status: 'error', message: 'TickTick account is not connected' });
    }
    connected = true;
    assert.deepEqual((await invoke('get', '/projects')).body, { status: 'success', data: [{ id: 'project' }] });
    const response = await invoke('post', '/projects', { name: '  trimmed  ' });
    assert.equal(response.statusCode, 201);
    assert.deepEqual(response.body, { status: 'success', data: { id: 'new' } });
    assert.equal(JSON.parse(provider.mock.calls.at(-1).arguments[1].body).name, 'trimmed');
    assert.ok(lookups.every(query => query.userId === 'owner'));
    provider.mock.mockImplementation(async () => ({ ok: false }));
    await assert.rejects(invoke('get', '/projects'), /Failed to fetch TickTick projects/);
    await assert.rejects(invoke('post', '/projects', { name: 123 }), TypeError);
});

test('sync routes preserve cache policy, known errors and redacted fallbacks', async t => {
    let failure;
    const inputs = [];
    const execute = async input => { inputs.push(input); if (failure) throw failure; return { state: 'fixture' }; };
    t.mock.method(statusService, 'getStatus', execute);
    t.mock.method(syncService, 'syncContent', execute);
    for (const [method, path] of [['get', '/:contentId/sync-status'], ['post', '/:contentId/sync/ticktick']]) {
        const response = await invoke(method, path);
        assert.equal(response.headers['Cache-Control'], 'no-store');
        assert.deepEqual(response.body, { status: 'success', data: { state: 'fixture' } });
    }
    for (const statusCode of [400, 404, 500]) {
        failure = Object.assign(new Error('internal'), { statusCode });
        const response = await invoke('get', '/:contentId/sync-status');
        assert.equal(response.statusCode, statusCode === 500 ? 503 : statusCode);
        assert.equal(response.body.message, statusCode === 500 ? 'Synchronization status is unavailable' : 'internal');
    }
    for (const code of ['TICKTICK_RECONNECT_REQUIRED', 'CONTENT_NOT_FOUND', 'UNKNOWN']) {
        failure = Object.assign(new Error('internal'), { statusCode: 409, code });
        const response = await invoke('post', '/:contentId/sync/ticktick');
        assert.equal(response.statusCode, code === 'UNKNOWN' ? 503 : 409);
        assert.deepEqual(response.body, { status: 'error', code: code === 'UNKNOWN' ? 'TICKTICK_SYNC_FAILED' : code,
            message: code === 'UNKNOWN' ? 'TickTick synchronization could not be confirmed' : 'internal' });
    }
    const before = inputs.length;
    for (const body of [[], 'options', { userId: 'attacker' }]) {
        const response = await invoke('post', '/:contentId/sync/ticktick', body);
        assert.equal(response.statusCode, 400);
        assert.equal(response.body.message, 'This endpoint accepts no provider options');
    }
    assert.equal(inputs.length, before);
    assert.ok(inputs.every(input => input.userId === 'owner' && input.contentId === 'content'));
});
