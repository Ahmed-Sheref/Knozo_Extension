import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import Content from '../Models/Content.js';
import ReadingEvent from '../Models/ReadingEvent.js';
import EmailDelivery from '../Models/EmailDelivery.js';
import { createReadingAnalytics, readingEventKey } from './readingAnalyticsService.js';
import { DAY_MS } from '../config/weeklyDigest.js';

const fail = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });

export function createReadingStateService(
{
    Contents = Content,
    Events = ReadingEvent,
    Deliveries = EmailDelivery,
    startSession = () => mongoose.startSession(),
    now = () => new Date()
} = {})
{
    const analytics = createReadingAnalytics({ Events, now });

    const transition = async (userId, id, action, { requestId = randomUUID(), campaignId } = {}) =>
    {
        if (!userId ||
            !/^[a-f0-9]{24}$/i.test(String(id)) ||
            !['finished', 'snoozed', 'digest_click'].includes(action) ||
            !/^[A-Za-z0-9_-]{16,100}$/.test(requestId))
        {
            throw fail('Invalid reading action');
        }
        if (campaignId && !/^[a-f0-9]{24}$/i.test(String(campaignId)))
        {
            throw fail('Invalid reading link');
        }

        const session = await startSession();

        try
        {
            return await session.withTransaction(async () =>
            {
                const content = await Contents.findOne({ _id: id, userId }).session(session);

                if (!content)
                {
                    throw fail('Saved article not found', 404);
                }
                if (campaignId && !await Deliveries.exists(
                    {
                        _id: campaignId,
                        userId,
                        kind: 'weekly',
                        articleIds: id
                    }).session(session))
                {
                    throw fail('Reading link not found', 404);
                }

                const key = `${action}:${userId}:${id}:${action === 'finished' ? 'explicit-finish' : requestId}`;
                const previous = await Events.exists({ key: readingEventKey(key) }).session(session);
                const at = now();

                if (action === 'snoozed' && (content.finishedAt || content.isRead))
                {
                    throw fail('This article is already marked as read', 409);
                }

                const unchanged = action === 'finished' && Boolean(content.finishedAt) || action === 'snoozed' && content.snoozedUntil > at;

                if (!previous && !unchanged)
                {
                    if (action === 'finished')
                    {
                        content.finishedAt ||= at;
                        content.isRead = true;
                    }
                    if (action === 'snoozed' && !content.finishedAt && !content.isRead && (!content.snoozedUntil || content.snoozedUntil <= at))
                    {
                        content.snoozedUntil = new Date(at.getTime() + 14 * DAY_MS);
                    }
                    if (action === 'digest_click')
                    {
                        content.lastDigestOpenedAt = at;
                        content.openedAt ||= at;
                    }

                    await content.save({ session });
                    await analytics.record(
                    {
                        key,
                        userId,
                        type: action,
                        campaignId,
                        contentId: id
                    }, { session });
                }

                return {
                    contentId: String(id),
                    finishedAt: content.finishedAt || null,
                    snoozedUntil: content.snoozedUntil || null,
                    lastDigestOpenedAt: content.lastDigestOpenedAt || null,
                    isRead: Boolean(content.isRead)
                };
            });
        }
        finally
        {
            await session.endSession();
        }
    };

    return { transition };
}

export default createReadingStateService();
