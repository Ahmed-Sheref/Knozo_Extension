import { createHash } from 'node:crypto';
import ReadingEvent from '../Models/ReadingEvent.js';

export const readingEventKey = value => createHash('sha256').update(value).digest('hex');

export function createReadingAnalytics({ Events = ReadingEvent, now = () => new Date() } = {})
{
    return {
        async record({ key, userId, type, campaignId, contentId, eligibleCount, selectedCount, reason }, { session } = {})
        {
            await Events.updateOne(
            {
                key: readingEventKey(key)
            },
            {
                $setOnInsert:
                {
                    userId,
                    type,
                    campaignId,
                    contentId,
                    eligibleCount,
                    selectedCount,
                    reason,
                    at: now()
                }
            },
            {
                upsert: true,
                ...(session ? { session } : {})
            });
        }
    };
}

export default createReadingAnalytics();
