
import 'dotenv/config';
import { createOpsAlertService } from '../services/opsAlertService.js';

const unit = process.argv[2];

try {
    const alerts = createOpsAlertService();
    const result = await alerts.fail(unit);

    console.log(JSON.stringify({
        event: 'operational_failure',
        unit,
        notification: result.deduplicated ? 'deduplicated' : 'sent',
        ...result
    }));
} catch (error) {
    console.error(JSON.stringify({
        event: 'operational_alert_failed',
        unit: unit || null,
        code: error.code || 'OPS_ALERT_FAILED'
    }));

    process.exitCode = 1;
}
