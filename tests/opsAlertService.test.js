
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createOpsAlertService } from '../services/opsAlertService.js';

async function setup(t, send)
{
    const directory = await mkdtemp(join(tmpdir(), 'knozo-ops-'));

    t.after(() => rm(directory, { recursive: true, force: true }));

    const calls = [];
    let incident = 0;

    const provider = {
        async send(payload, options)
        {
            calls.push({ payload, options });

            if (send)
            {
                return send(payload, options, calls.length);
            }

            return { id: `message-${calls.length}` };
        }
    };

    const alerts = createOpsAlertService({
        env: { OPS_ALERT_EMAIL: 'ops@example.test' },
        provider,
        directory,
        now: () => new Date('2026-11-30T12:00:00.000Z'),
        idFactory: () => `incident-${++incident}`
    });

    return { alerts, calls, directory };
}

test('failure sends an email and records the incident', async t =>
{
    const { alerts, calls, directory } = await setup(t);

    const result = await alerts.fail('knozo-healthcheck.service');

    assert.equal(result.sent, true);
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0].payload.to, ['ops@example.test']);
    assert.match(calls[0].payload.subject, /Production incident/);

    const state = JSON.parse(await readFile(
        join(directory, 'knozo-healthcheck.service.incident.json'),
        'utf8'
    ));

    assert.equal(state.active, true);
    assert.equal(state.failureNotificationStatus, 'sent');
    assert.equal(state.incidentId, 'incident-1');

    const legacy = JSON.parse(await readFile(
        join(directory, 'last-failure.json'),
        'utf8'
    ));

    assert.equal(legacy.event, 'operational_failure');
    assert.equal(legacy.unit, 'knozo-healthcheck.service');
});

test('repeated failures do not send duplicate emails', async t =>
{
    const { alerts, calls } = await setup(t);

    await alerts.fail('knozo-healthcheck.service');
    const result = await alerts.fail('knozo-healthcheck.service');

    assert.equal(calls.length, 1);
    assert.equal(result.deduplicated, true);
});

test('recovery sends one notification and resolves the incident', async t =>
{
    const { alerts, calls, directory } = await setup(t);

    await alerts.fail('knozo-healthcheck.service');

    const result = await alerts.resolve('knozo-healthcheck.service');

    assert.equal(result.recovered, true);
    assert.equal(result.notificationSent, true);
    assert.equal(calls.length, 2);

    assert.match(calls[1].payload.subject, /Service recovered/);

    const state = JSON.parse(await readFile(
        join(directory, 'knozo-healthcheck.service.incident.json'),
        'utf8'
    ));

    assert.equal(state.active, false);
    assert.equal(state.recoveryNotificationStatus, 'sent');

    await alerts.resolve('knozo-healthcheck.service');

    assert.equal(calls.length, 2);
});

test('failed notification can be retried using the same idempotency key', async t =>
{
    const { alerts, calls, directory } = await setup(
        t,
        async (payload, options, attempt) =>
        {
            if (attempt === 1)
            {
                throw Object.assign(new Error('Test failure'), {
                    code: 'EMAIL_TRANSPORT_UNCERTAIN',
                    uncertain: true
                });
            }

            return { id: 'accepted-after-retry' };
        }
    );

    await assert.rejects(
        alerts.fail('knozo-backup.service')
    );

    const state = JSON.parse(await readFile(
        join(directory, 'knozo-backup.service.incident.json'),
        'utf8'
    ));

    assert.equal(state.failureNotificationStatus, 'failed');

    const result = await alerts.fail('knozo-backup.service');

    assert.equal(result.sent, true);
    assert.equal(calls.length, 2);

    assert.equal(
        calls[0].options.idempotencyKey,
        calls[1].options.idempotencyKey
    );
});

test('failed recovery notification can be retried safely', async t =>
{
    const { alerts, calls, directory } = await setup(
        t,
        async (payload, options, attempt) =>
        {
            if (attempt === 2)
            {
                throw Object.assign(new Error('Test failure'), {
                    code: 'EMAIL_TRANSPORT_UNCERTAIN',
                    uncertain: true
                });
            }

            return { id: `accepted-${attempt}` };
        }
    );

    await alerts.fail('knozo-backup.service');

    await assert.rejects(
        alerts.resolve('knozo-backup.service')
    );

    let state = JSON.parse(await readFile(
        join(directory, 'knozo-backup.service.incident.json'),
        'utf8'
    ));

    assert.equal(state.active, true);
    assert.equal(state.recoveryNotificationStatus, 'failed');

    const result = await alerts.resolve('knozo-backup.service');

    assert.equal(result.recovered, true);
    assert.equal(result.notificationSent, true);
    assert.equal(calls.length, 3);

    assert.equal(
        calls[1].options.idempotencyKey,
        calls[2].options.idempotencyKey
    );

    state = JSON.parse(await readFile(
        join(directory, 'knozo-backup.service.incident.json'),
        'utf8'
    ));

    assert.equal(state.active, false);
});

test('different incidents use stable and distinct idempotency keys', async t =>
{
    const { alerts, calls } = await setup(t);

    await alerts.fail('knozo-healthcheck.service');
    await alerts.fail('knozo-backup.service');

    assert.equal(calls.length, 2);

    const expected = incident =>
        'knozo-ops-failure-' +
        createHash('sha256').update(incident).digest('hex');

    assert.equal(
        calls[0].options.idempotencyKey,
        expected('incident-1')
    );

    assert.equal(
        calls[1].options.idempotencyKey,
        expected('incident-2')
    );
});

test('invalid service names are rejected', async t =>
{
    const { alerts, calls } = await setup(t);

    await assert.rejects(
        alerts.fail('../unauthorized')
    );

    assert.equal(calls.length, 0);
});
