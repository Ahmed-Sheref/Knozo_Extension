import weeklyEmailService from '../services/weeklyEmailService.js';
import { startPeriodicWorker } from './periodicWorker.js';

export const startWeeklyEmailCron = () => startPeriodicWorker(async () =>
{
    await weeklyEmailService.recoverAccepted();
    await weeklyEmailService.sendWeeklyEmails();
}, 60000, () => console.error('[EMAIL] Weekly email job unavailable'));
