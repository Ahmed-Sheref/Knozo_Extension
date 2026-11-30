
import 'dotenv/config';
import { createOpsAlertService } from '../services/opsAlertService.js';

const unit = 'knozo-healthcheck.service';
const alerts = createOpsAlertService();

let healthy = false;

try {
    if (!process.env.WEB_ORIGIN) {
        throw new Error('Production origin is missing');
    }

    const url = new URL('/health/ready', process.env.WEB_ORIGIN);

    if (url.protocol !== 'https:') {
        throw new Error('Production HTTPS origin is required');
    }

    const response = await fetch(url, {
        signal: AbortSignal.timeout(15000),
        redirect: 'error'
    });

    const result = await response.json();

    if (
        !response.ok ||
        result.status !== 'ready' ||
        result.database !== 'connected' ||
        result.worker !== 'running'
    ) {
        throw new Error('Production health check failed');
    }

    healthy = true;

    console.log(JSON.stringify({
        event: 'health_check',
        healthy: true
    }));

} catch (error) {
    console.error(JSON.stringify({
        event: 'health_check',
        healthy: false,
        code: error.code || 'HEALTH_CHECK_FAILED'
    }));

    process.exitCode = 1;
}

// Resolve previous incidents only after successful health verification.
if (healthy) {
    try {
        const result = await alerts.resolve(unit);

        if (result.recovered) {
            console.log(JSON.stringify({
                event: 'health_recovery',
                unit,
                ...result
            }));
        }

    } catch (error) {
        console.error(JSON.stringify({
            event: 'recovery_notification_failed',
            unit,
            code: error.code || 'OPS_RECOVERY_EMAIL_FAILED'
        }));
    }
}
