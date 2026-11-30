import summary from '../services/contentSummaryService.js';
import { startPeriodicWorker } from './periodicWorker.js';

export const startSummaryRetryCron = () => startPeriodicWorker(() => summary.retryPending(), 60000, () => console.error('[SUMMARY] Retry scan unavailable'));
