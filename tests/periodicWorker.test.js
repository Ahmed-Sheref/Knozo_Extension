import test from 'node:test';
import assert from 'node:assert/strict';
import { startPeriodicWorker } from '../jobs/periodicWorker.js';
test('periodic worker cannot overlap and graceful stop drains the active operation', async t => {
    let interval, calls = 0, done;
    t.mock.method(globalThis, 'setInterval', fn => { interval = fn; return { unref() {} }; });
    t.mock.method(globalThis, 'clearInterval', () => {});
    const worker = startPeriodicWorker(async () => { calls++; await new Promise(resolve => { done = resolve; }); }, 60000, () => assert.fail('Unexpected worker error'));
    await Promise.resolve(); interval(); interval(); assert.equal(calls, 1);
    let stopped = false; const stop = worker.stop().then(() => { stopped = true; });
    await Promise.resolve(); assert.equal(stopped, false);
    done(); await stop; interval(); assert.equal(calls, 1);
});
