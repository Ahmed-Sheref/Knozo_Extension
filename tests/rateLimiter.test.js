import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { installRateLimiting, generalLimiter, authLimiter } from '../middleware/rateLimiter.js';

async function server(t, enabled) {
    const previous = process.env.RATE_LIMIT_ENABLED;
    if (enabled === undefined) delete process.env.RATE_LIMIT_ENABLED;
    else process.env.RATE_LIMIT_ENABLED = enabled;
    t.after(() => {
        if (previous === undefined) delete process.env.RATE_LIMIT_ENABLED;
        else process.env.RATE_LIMIT_ENABLED = previous;
    });
    generalLimiter.resetKey('127.0.0.1');
    authLimiter.resetKey('127.0.0.1');
    const app = express();
    installRateLimiting(app);
    app.use((req, res) => res.json({ status: 'success' }));
    const listener = app.listen(0, '127.0.0.1');
    await new Promise(resolve => listener.once('listening', resolve));
    t.after(() => new Promise(resolve => listener.close(resolve)));
    const root = `http://127.0.0.1:${listener.address().port}`;
    return async path => {
        const response = await fetch(root + path);
        const body = await response.json();
        return { status: response.status, headers: response.headers, body };
    };
}

test('rate limiting is off by default, including authentication', async t => {
    const request = await server(t);
    for (let i = 0; i < 110; i++) {
        const response = await request('/api/v1/ticktick/auth');
        assert.equal(response.status, 200);
        assert.equal(response.headers.has('ratelimit-limit'), false);
    }
});

test('enabled rate limiting exempts polling even after the general budget is exhausted', async t => {
    const request = await server(t, 'true');
    for (let i = 0; i < 120; i++) assert.equal((await request('/api/v1/content/content/sync-status')).status, 200);
    for (let i = 0; i < 100; i++) assert.equal((await request('/api/v1/content/projects')).status, 200);
    const limited = await request('/api/v1/content/projects');
    assert.equal(limited.status, 429);
    assert.equal(limited.body.message, 'Too many requests from this IP, please try again later.');
    assert.ok(limited.headers.has('retry-after'));
    for (const path of ['/api/v1/content/content/sync-status', '/API/V1/CONTENT/content/SYNC-STATUS/']) {
        assert.equal((await request(path)).status, 200);
    }
});

test('enabled OAuth budget is stricter and shared without applying to Notion content operations', async t => {
    const request = await server(t, 'true');
    const paths = ['/api/v1/auth/google', '/api/v1/ticktick/auth', '/api/v1/integrations/notion/link', '/api/v1/integrations/ticktick/callback'];
    for (let i = 0; i < 30; i++) assert.equal((await request(paths[i % paths.length])).status, 200);
    const limited = await request(paths[0]);
    assert.equal(limited.status, 429);
    assert.equal(limited.body.message, 'Too many authentication attempts, please try again later.');
    assert.equal((await request('/api/v1/integrations/notion/status')).status, 200);
    assert.equal((await request('/api/v1/integrations/notion/sync/content')).status, 200);
    assert.equal((await request('/api/v1/content/content/sync-status')).status, 200);
});

test('public pages and static assets never spend or bypass the protected API budget', async t => {
    const request=await server(t,'true');
    const assets=['/','/web/','/pricing','/web/app.js','/web/billing-web.js','/web/styles.css','/web/assets/knozo-wordmark.png'];
    for(let i=0;i<120;i++)assert.equal((await request(assets[i%assets.length])).status,200);
    for(let i=0;i<100;i++)assert.equal((await request('/web/api/session')).status,200);
    assert.equal((await request('/web/api/session')).status,429);
    for(const path of assets)assert.equal((await request(path)).status,200);
    for(const path of ['/web/api/private.js','/api/v1/content/private.css'])assert.equal((await request(path)).status,429);
});
