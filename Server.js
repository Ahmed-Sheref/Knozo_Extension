import 'dotenv/config';
import mongoose from 'mongoose';
import app from './index.js';
import { runtimeConfig } from './config/runtime.js';
import { startImageCleanupCron } from './jobs/imageCleanup.js';
import { startWeeklyEmailCron } from './jobs/weeklyEmail.js';
import { startSummaryRetryCron } from './jobs/summaryRetry.js';
import { reportPolarConfiguration } from './integrations/polar/polarClient.js';
import outbox from './services/syncOutboxService.js';
import weekly from './services/weeklyEmailService.js';
import EmailDelivery from './Models/EmailDelivery.js';
import ReadingEvent from './Models/ReadingEvent.js';

let server;

const jobs = [];

let stopping = false;

async function shutdown()
{
    if (stopping)
    {
        return;
    }

    stopping = true;
    console.log(JSON.stringify({ event: 'shutdown_started' }));

    const deadline = setTimeout(() => process.exit(1), 30000);

    deadline.unref();

    const drainJobs = Promise.all(jobs.map(job => job?.stop?.()));

    if (server)
    {
        await new Promise(resolve => server.close(resolve));
    }

    await drainJobs;

    // Give already claimed integration work a chance to finish before closing DB.
    while (outbox.diagnostics.running)
    {
        await new Promise(resolve => setTimeout(resolve, 100));
    }

    await mongoose.disconnect();
    clearTimeout(deadline);
}

process.once('SIGTERM', () => void shutdown());

process.once('SIGINT', () => void shutdown());

try
{
    const config = runtimeConfig();

    process.env.WEB_ORIGIN ||= config.webOrigin;
    process.env.API_ORIGIN ||= config.apiOrigin;
    reportPolarConfiguration();
    await mongoose.connect(process.env.DATABASE, { dbName: config.dbName, serverSelectionTimeoutMS: 10000 });
    await EmailDelivery.createIndexes();
    await ReadingEvent.createIndexes();
    await weekly.recoverAccepted();
    jobs.push(startImageCleanupCron(), startWeeklyEmailCron(), startSummaryRetryCron(), outbox.start());
    server = app.listen(config.port, config.host, () => console.log(JSON.stringify({ event: 'server_started', mode: config.mode, port: config.port })));
    server.on('error', () =>
    {
        console.error('[SERVER] Listener unavailable');
        process.exitCode = 1;
        void shutdown();
    });
}
catch (error)
{
    console.error('[STARTUP] Configuration, database or background services unavailable');
    process.exitCode = 1;
    await shutdown();
}
