import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile } from 'node:fs/promises';
import { runtimeConfig, testerAllowed } from '../config/runtime.js';
import { originSecurity } from '../middleware/originSecurity.js';
import { buildExtension } from '../scripts/build-extension.mjs';
const base = { DATABASE: 'mongodb://127.0.0.1/isolated_test', JWT_SECRET: 'test-only-key'.repeat(4) };
test('deployment validation requires sandbox, isolated staging name, approved testers and no bulk delivery', () => {
    const env = { ...base, APP_ENV: 'prelaunch', NODE_ENV: 'production', DATABASE_NAME: 'knozo_staging', PRELAUNCH_TESTER_EMAILS: 'tester@example.test' };
    assert.equal(runtimeConfig(env).host, '127.0.0.1');
    for (const patch of [{ DATABASE_NAME: 'production' }, { POLAR_ENVIRONMENT: 'production' },
        { WEEKLY_EMAIL_ENABLED: 'true' }, { RATE_LIMIT_ENABLED: 'false' }, { WEB_ORIGIN: 'http://localhost:3000' },
        { PRELAUNCH_TESTER_EMAILS: '' }, { HOST: '0.0.0.0' }, { NODE_ENV: 'development' }]) {
        assert.throws(() => runtimeConfig({ ...env, ...patch }));
    }
    assert.equal(testerAllowed('TESTER@example.test', env), true);
    assert.equal(testerAllowed('other@example.test', env), false);
    assert.equal(testerAllowed(null, env), false);
});
test('browser origin policy rejects unexpected origins and allows only configured extension IDs', () => {
    const middleware = originSecurity({ NODE_ENV: 'production', EXTENSION_ORIGINS: 'chrome-extension://approved' });
    for (const [origin, allowed] of [['http://localhost:3000', false], ['https://evil.test', false], ['null', false],
        ['https://knozo.tech', true], ['chrome-extension://approved', true], [undefined, true]]) {
        let next = false;
        const res = { set() {}, vary() {}, status(code) { this.code = code; return this; }, json() {} };
        middleware({ method: 'GET', get: () => origin }, res, () => { next = true; });
        assert.equal(next, allowed);
        if (!allowed) assert.equal(res.code, 403);
    }
});
test('production extension build has separate API/dashboard origins and rejects localhost', async () => {
    await mkdir('.tmp/artifacts', { recursive: true });
    const parent = await mkdtemp('.tmp/artifacts/config-test-');
    const target = await buildExtension('production', parent + '/extension', {});
    const config = await readFile(target + '/api-config.js', 'utf8');
    assert.match(config, /https:\/\/knozo.tech\/api\/v1/);
    assert.match(config, /https:\/\/knozo.tech/);
    assert.doesNotMatch(config + await readFile(target + '/popup.html', 'utf8'), /localhost/);
    const manifest = JSON.parse(await readFile(target + '/manifest.json', 'utf8'));
    assert.ok(manifest.host_permissions.includes('https://knozo.tech/*'));
    assert.ok(manifest.host_permissions.includes('<all_urls>'));
    assert.equal(manifest.side_panel, undefined);
    await assert.rejects(buildExtension('production', parent + '/bad', { API_ORIGIN: 'http://localhost:3000' }));
});

test('development build explicitly restores local API and dashboard links',async()=>{
    await mkdir('.tmp/artifacts', { recursive: true });
    const parent=await mkdtemp('.tmp/artifacts/local-config-test-');
    const target=await buildExtension('development',parent+'/extension',{});
    assert.match(await readFile(target+'/api-config.js','utf8'),/http:\/\/localhost:3000\/api\/v1/);
    assert.match(await readFile(target+'/popup.html','utf8'),/http:\/\/localhost:3000\/web\//);
    assert.doesNotMatch(await readFile(target+'/popup.html','utf8'),/https:\/\/knozo.tech\/web\//);
});
