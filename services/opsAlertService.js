
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createEmailProvider } from '../mail/provider.js';

const UNIT_PATTERN = /^[A-Za-z0-9@_.-]{1,180}$/;
const EMAIL_PATTERN = /^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/u;

function validateUnit(unit) {
    if (typeof unit !== 'string' || !UNIT_PATTERN.test(unit)) {
        throw Object.assign(new Error('Invalid service name'), {
            code: 'OPS_INVALID_UNIT'
        });
    }
}

function getRecipient(env) {
    const email = env.OPS_ALERT_EMAIL?.trim();

    if (!email || /[\r\n]/.test(email) || !EMAIL_PATTERN.test(email)) {
        throw Object.assign(new Error('Operations alert recipient is not configured'), {
            code: 'OPS_RECIPIENT_NOT_CONFIGURED'
        });
    }

    return email;
}

function idempotencyKey(kind, incidentId) {
    const hash = createHash('sha256')
        .update(incidentId)
        .digest('hex');

    return `knozo-ops-${kind}-${hash}`;
}

function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, char => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    })[char]);
}

export function createOpsAlertService({
    env = process.env,
    provider,
    directory = env.KNOZO_OPS_ALERT_DIRECTORY || '/srv/knozo/backups/alerts',
    now = () => new Date(),
    idFactory = randomUUID
} = {}) {
    const mailer = provider || createEmailProvider({ env });

    const statePath = unit =>
        join(directory, `${unit}.incident.json`);

    async function readState(unit) {
        try {
            return JSON.parse(
                await readFile(statePath(unit), 'utf8')
            );
        } catch (error) {
            if (error.code === 'ENOENT') return null;
            throw error;
        }
    }

    async function writeState(unit, state) {
        await mkdir(directory, {
            recursive: true,
            mode: 0o700
        });

        const target = statePath(unit);
        const temporary = `${target}.${process.pid}.${randomUUID()}.tmp`;

        try {
            await writeFile(
                temporary,
                JSON.stringify(state) + '\n',
                { mode: 0o600, flag: 'wx' }
            );

            await rename(temporary, target);
        } catch (error) {
            await rm(temporary, { force: true }).catch(() => {});
            throw error;
        }
    }

    async function writeLastFailure(event) {
    await mkdir(directory, {
        recursive: true,
        mode: 0o700
    });

    const target = join(directory, 'last-failure.json');
    const temporary = `${target}.${process.pid}.${randomUUID()}.tmp`;

    try {
        await writeFile(
            temporary,
            JSON.stringify(event) + '\n',
            { mode: 0o600, flag: 'wx' }
        );

        await rename(temporary, target);
    } catch (error) {
        await rm(temporary, { force: true }).catch(() => {});
        throw error;
    }
}

    async function send(message, key) {
        return mailer.send({
            to: [getRecipient(env)],
            ...message
        }, {
            idempotencyKey: key
        });
    }

    return {
        async fail(unit) {
            validateUnit(unit);

            await mkdir(directory, {
                recursive: true,
                mode: 0o700
            });

            let state = await readState(unit);

            if (state?.active &&
                state.failureNotificationStatus === 'sent') {
                return {
                    sent: false,
                    deduplicated: true
                };
            }

            if (!state?.active) {
                state = {
                    schemaVersion: 1,
                    incidentId: idFactory(),
                    unit,
                    active: true,
                    occurredAt: now().toISOString(),
                    failureNotificationStatus: 'pending'
                };
            }

            await writeState(unit, state);

            await writeLastFailure({
    event: 'operational_failure',
    unit,
    incidentId: state.incidentId,
    occurredAt: state.occurredAt
});

            try {
                const result = await send({
                    subject: `[Knozo] Production incident: ${unit}`,
                    text: [
                        'Knozo Production Incident',
                        '',
                        `Service: ${unit}`,
                        `Occurred at: ${state.occurredAt}`,
                        `Incident ID: ${state.incidentId}`,
                        '',
                        'Please investigate the service logs and system status.'
                    ].join('\n'),
                    html: `
                        <h2>Knozo Production Incident</h2>
                        <p>A production service has failed.</p>
                        <p><strong>Service:</strong> ${escapeHtml(unit)}</p>
                        <p><strong>Occurred:</strong> ${escapeHtml(state.occurredAt)}</p>
                        <p><strong>Incident:</strong> ${escapeHtml(state.incidentId)}</p>
                        <p>Please investigate the service logs.</p>
                    `
                }, idempotencyKey('failure', state.incidentId));

                state.failureNotificationStatus = 'sent';
                state.failureNotifiedAt = now().toISOString();
                state.providerMessageId = result.id;

                delete state.failureErrorCode;

                await writeState(unit, state);

                return {
                    sent: true,
                    deduplicated: false
                };
            } catch (error) {
                state.failureNotificationStatus = 'failed';
                state.failureErrorCode = error.code || 'OPS_EMAIL_FAILED';

                await writeState(unit, state);
                throw error;
            }
        },

        async resolve(unit) {
            validateUnit(unit);

            const state = await readState(unit);

            if (!state?.active) {
                return {
                    recovered: false,
                    notificationSent: false
                };
            }

            const resolvedAt = now().toISOString();

            if (state.failureNotificationStatus !== 'sent') {
                state.active = false;
                state.resolvedAt = resolvedAt;
                state.recoveryNotificationStatus = 'skipped';

                await writeState(unit, state);

                return {
                    recovered: true,
                    notificationSent: false
                };
            }

            if (state.recoveryNotificationStatus === 'sent') {
                return {
                    recovered: true,
                    notificationSent: false,
                    deduplicated: true
                };
            }

            state.recoveryNotificationStatus = 'pending';
            await writeState(unit, state);

            try {
                const result = await send({
                    subject: `[Knozo] Service recovered: ${unit}`,
                    text: [
                        'Knozo Production Recovery',
                        '',
                        `Service: ${unit}`,
                        `Incident started: ${state.occurredAt}`,
                        `Recovered at: ${resolvedAt}`,
                        `Incident ID: ${state.incidentId}`,
                        '',
                        'The service has recovered successfully.'
                    ].join('\n'),
                    html: `
                        <h2>Knozo Production Recovery</h2>
                        <p>The service has recovered.</p>
                        <p><strong>Service:</strong> ${escapeHtml(unit)}</p>
                        <p><strong>Incident started:</strong> ${escapeHtml(state.occurredAt)}</p>
                        <p><strong>Recovered:</strong> ${escapeHtml(resolvedAt)}</p>
                        <p><strong>Incident:</strong> ${escapeHtml(state.incidentId)}</p>
                    `
                }, idempotencyKey('recovery', state.incidentId));

                state.active = false;
                state.resolvedAt = resolvedAt;
                state.recoveryNotificationStatus = 'sent';
                state.recoveryNotifiedAt = now().toISOString();
                state.recoveryProviderMessageId = result.id;

                delete state.recoveryErrorCode;

                await writeState(unit, state);

                return {
                    recovered: true,
                    notificationSent: true
                };
            } catch (error) {
                state.recoveryNotificationStatus = 'failed';
                state.recoveryErrorCode = error.code || 'OPS_RECOVERY_EMAIL_FAILED';

                await writeState(unit, state);
                throw error;
            }
        }
    };
}
