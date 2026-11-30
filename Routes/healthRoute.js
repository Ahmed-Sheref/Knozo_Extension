import express from 'express';
import mongoose from 'mongoose';
import outbox from '../services/syncOutboxService.js';

export function createHealthRouter(
{
    databaseReady = () => mongoose.connection.readyState === 1,
    worker = outbox.diagnostics,
    now = Date.now
} = {})
{
    const router = express.Router();

    router.get('/live', (_req, res) => res.json({ status: 'alive' }));
    router.get('/ready', async (_req, res) =>
    {
        res.set('Cache-Control', 'no-store');

        const database = databaseReady();
        const recent = worker.lastSuccessAt && now() - new Date(worker.lastSuccessAt).getTime() < 180000;
        const healthy = Boolean(database && recent);

        res.status(healthy ? 200 : 503).json(
        {
            status: healthy ? 'ready' : 'unavailable',
            database: database ? 'connected' : 'unavailable',
            worker: recent ? 'running' : 'starting_or_stalled'
        });
    });

    return router;
}

export default createHealthRouter();
