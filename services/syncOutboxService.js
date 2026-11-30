import { randomUUID } from 'node:crypto';
import Content from '../Models/Content.js';
import notion from './notionContentService.js';
import ticktick from './ticktickContentService.js';

// Jobs live in the same MongoDB document as the saved intent. A transaction
// cannot commit content without committing its corresponding outbox entries.
export function queueSync(content, destinations)
{
    for (const provider of ['notion', 'ticktick'])
    {
        if (destinations?.[provider]?.enabled && !content.syncOutbox?.[provider])
        {
            content.set(
                `syncOutbox.${provider}`,
                {
                    key: `${content._id}:${provider}`,
                    status: 'pending',
                    attempts: 0,
                    nextAttemptAt: new Date()
                });
        }
    }
}

export function createSyncOutboxService(
{
    Contents = Content,
    sync = { notion: input => notion.syncIfSelected(input), ticktick: input => ticktick.syncContent(input) },
    now = () => new Date()
} = {})
{
    let running = false;
    const diagnostics = { running: false, lastSuccessAt: null, lastFailureAt: null };

    const processOne = async provider =>
    {
        const path = `syncOutbox.${provider}`,
            lease = randomUUID();
        const content = await Contents.findOneAndUpdate(
        {
            $or: [
                {
                    [`${path}.status`]: 'pending', [`${path}.nextAttemptAt`]: { $lte: now() } },
                {
                    [`${path}.status`]: 'processing', [`${path}.leaseUntil`]: { $lt: now() } }
            ]
        },
        {
            $set:
            {
                [`${path}.status`]: 'processing',
                [`${path}.lease`]: lease,
                [`${path}.leaseUntil`]: new Date(now().getTime() + 120000)
            },
            $inc: {
                [`${path}.attempts`]: 1 }
        },
        {
            new: true,
            sort: {
                [`${path}.nextAttemptAt`]: 1 }
        }).select(`userId destinations syncOutbox integrations.${provider}.status integrations.${provider}.phase integrations.${provider}.lastAttemptAt +integrations.${provider}.claim`);

        if (!content)
        {
            return false;
        }

        const job = content.syncOutbox[provider];
        const owner = { _id: content._id, userId: content.userId, [`${path}.lease`]: lease };

        const finish = (status, errorCode = null) => Contents.updateOne(
            owner,
            {
                $set:
                {
                    [`${path}.status`]: status,
                    [`${path}.errorCode`]: errorCode,
                    [`${path}.lease`]: null,
                    [`${path}.leaseUntil`]: null,
                    [`${path}.nextAttemptAt`]: new Date(now().getTime() + Math.min(3600000, 1000 * 2 ** Math.min(job.attempts, 12)))
                }
            });

        const state = content.integrations?.[provider];

        if (state?.status === 'synced')
        {
            await finish('completed');

            return true;
        }
        if (state?.claim || ['pending', 'uncertain', 'partial'].includes(state?.status))
        {
            // Never repeat a possibly committed external POST. If an immediate
            // dispatcher is still active, wait; abandoned provider claims need review.
            const active = state?.lastAttemptAt && now().getTime() - new Date(state.lastAttemptAt).getTime() < 120000;

            await finish(active ? 'pending' : 'dead', active ? 'SYNC_ACTIVE' : 'SYNC_RECONCILIATION_REQUIRED');

            return true;
        }

        try
        {
            const result = await sync[provider]({ userId: content.userId, contentId: content._id });

            await finish(result?.status === 'synced' || result?.status === 'skipped' ? 'completed' : 'dead', result?.status === 'synced' ? null : 'SYNC_NOT_SELECTED');
        }
        catch (error)
        {
            const current = await Contents.findOne({ _id: content._id, userId: content.userId }).select(`integrations.${provider}.status +integrations.${provider}.claim`).lean();
            const saved = current?.integrations?.[provider];
            const ambiguous = saved?.claim || ['pending', 'uncertain', 'partial'].includes(saved?.status);

            await finish(ambiguous || job.attempts >= 6 ? 'dead' : 'pending', ambiguous ? 'SYNC_RECONCILIATION_REQUIRED' : 'SYNC_RETRY_REQUIRED');
            console.error('[SYNC OUTBOX]', { provider, code: ambiguous ? 'SYNC_RECONCILIATION_REQUIRED' : 'SYNC_RETRY_REQUIRED' });
        }

        return true;
    };

    const tick = async () =>
    {
        if (running)
        {
            return;
        }

        running = diagnostics.running = true;

        try
        {
            // Sequential and bounded to keep memory usage suitable for one small VM.
            for (const provider of ['notion', 'ticktick'])
            {
                for (let n = 0; n < 5; n++)
                {
                    if (!await processOne(provider))
                    {
                        break;
                    }
                }
            }

            diagnostics.lastSuccessAt = now();
        }
        catch
        {
            diagnostics.lastFailureAt = now();
            console.error('[SYNC OUTBOX] Scan unavailable');
        }
        finally
        {
            running = diagnostics.running = false;
        }
    };

    const start = () =>
    {
        const timer = setInterval(() => void tick(), 15000);

        timer.unref();
        void tick();

        return { stop: () => clearInterval(timer) };
    };

    return {
        processOne,
        tick,
        start,
        diagnostics
    };
}

export default createSyncOutboxService();
