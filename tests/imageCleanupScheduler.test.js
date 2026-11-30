import test from "node:test";
import assert from "node:assert/strict";
import { startImageCleanupCron } from "../jobs/imageCleanup.js";

const settle = async () => { await Promise.resolve(); await Promise.resolve(); };
const interval = 15 * 60 * 1000;

test("cleanup advances across Cairo's repeated DST hour without a cron catch-up loop", async t =>
{
    const previousZone = process.env.TZ;
    process.env.TZ = "Africa/Cairo";
    t.after(() =>
    {
        if (previousZone === undefined) delete process.env.TZ;
        else process.env.TZ = previousZone;
    });
    t.mock.timers.enable({ apis: ["setInterval", "Date"], now: new Date("2026-10-29T20:45:00Z") });
    const runs = [];
    const task = startImageCleanupCron({ cleanupTask: async () => { runs.push(Date.now()); } });
    t.after(() => task.stop());
    await settle();
    for (let index = 0; index < 6; index++)
    {
        t.mock.timers.tick(interval);
        await settle();
    }
    assert.equal(runs.length, 7);
    for (let index = 1; index < runs.length; index++) assert.equal(runs[index] - runs[index - 1], interval);
    task.stop();
    t.mock.timers.tick(interval);
    await settle();
    assert.equal(runs.length, 7);
});

test("cleanup never overlaps or replays a backlog while an earlier pass is running", async t =>
{
    t.mock.timers.enable({ apis: ["setInterval"] });
    let release;
    let calls = 0;
    const gate = new Promise(resolve => { release = resolve; });
    const task = startImageCleanupCron({ cleanupTask: async () => { calls++; if (calls === 1) await gate; } });
    t.after(() => task.destroy());
    t.mock.timers.tick(4 * interval);
    assert.equal(calls, 1);
    release();
    await settle();
    t.mock.timers.tick(interval);
    await settle();
    assert.equal(calls, 2);
});

test("a cleanup failure is reported safely and does not disable later passes", async t =>
{
    t.mock.timers.enable({ apis: ["setInterval"] });
    const errors = t.mock.method(console, "error", () => {});
    let calls = 0;
    const task = startImageCleanupCron({ cleanupTask: async () => { if (++calls === 1) throw new Error("private provider details"); } });
    t.after(() => task.stop());
    await settle();
    assert.deepEqual(errors.mock.calls[0].arguments, ["[IMAGES] Cleanup job failed"]);
    t.mock.timers.tick(interval);
    await settle();
    assert.equal(calls, 2);
    assert.equal(errors.mock.callCount(), 1);
});
