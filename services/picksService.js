import Content from '../Models/Content.js';
import { DAY_MS, digestPolicy } from '../config/weeklyDigest.js';
import { normalizedSavedUrl } from '../utils/normalizedSavedUrl.js';

export function readingMinutes(text, stored)
{
    return Number.isFinite(stored) && stored >= 1 ? Math.ceil(stored) : Math.max(1, Math.ceil((text || '').trim().split(/\s+/u).filter(Boolean).length / 220));
}

const words = value => new Set((value || '').normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) || []);

const overlap = (a, b) => [...a].filter(word => b.has(word)).length;

const domain = record =>
{
    try
    {
        return new URL(record.url).hostname.replace(/^www\./, '');
    }
    catch
    {
        return '';
    }
};

export function eligibleArticle(record, now = new Date(), policy = digestPolicy())
{
    return !record.finishedAt && !record.isRead && typeof record.summary === 'string' && /\S/u.test(record.summary) &&
        record.options?.includeInWeeklyEmail !== false && new Date(record.createdAt) <= new Date(now - policy.minimumAgeDays * DAY_MS) &&
        (!record.snoozedUntil || new Date(record.snoozedUntil) <= now) &&
        (!record.lastDigestOpenedAt || new Date(record.lastDigestOpenedAt) <= new Date(now - policy.openCooldownDays * DAY_MS)) &&
        (!record.lastPickedAt || new Date(record.lastPickedAt) <= new Date(now - policy.recommendationCooldownDays * DAY_MS));
}

export function rankPicks(records, now = new Date(), { policy = digestPolicy(), recent = records } = {})
{
    const interests = new Set(recent.filter(r => new Date(r.createdAt) > new Date(now - DAY_MS * 7)).flatMap(r => r.tags || []));
    const seen = new Set(),
        urls = new Set(),
        titles = new Set();
    const candidates = records.filter(r => eligibleArticle(r, now, policy)).sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt) || String(a._id).localeCompare(String(b._id))).filter(r =>
    {
        const id = String(r._id),
            url = normalizedSavedUrl(r.url),
            title = [...words(r.title)].join(' ');

        if (seen.has(id) || url && urls.has(url) || title && titles.has(title))
        {
            return false;
        }

        seen.add(id);

        if (url)
        {
            urls.add(url);
        }
        if (title)
        {
            titles.add(title);
        }

        return true;
    });
    const selected = [];

    while (selected.length < policy.maximum && candidates.length)
    {
        const score = r => selected.reduce((sum, s) => sum + (domain(r) && domain(r) === domain(s) ? 1 : 0) +
            overlap(new Set(r.tags || []), new Set(s.tags || [])) / Math.max(1, (r.tags || []).length) * 2, 0);

        candidates.sort((a, b) => score(a) - score(b) || new Date(a.createdAt) - new Date(b.createdAt) || String(a._id).localeCompare(String(b._id)));

        const next = candidates.shift();
        const titleWords = words(next.title);

        if (selected.some(s =>
            {
                const other = words(s.title);

                return titleWords.size >= 4 &&
                    overlap(titleWords, other) / Math.max(titleWords.size, other.size) >= .85;
            }))
        {
            continue;
        }

        selected.push(next);
    }

    return selected.map(r =>
    {
        const related = (r.tags || []).some(tag => interests.has(tag));

        return {
            contentId: String(r._id),
            title: r.title,
            domain: domain(r) || 'Saved note',
            summary: r.summary.replace(/\s+/gu, ' ').slice(0, 180),
            readMinutes: readingMinutes(r.rawText, r.readingMinutes),
            savedAt: r.createdAt,
            reasonType: related ? 'related' : 'saved',
            reason: related ? 'Related to articles you saved this week' : `Saved on ${new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(r.createdAt))}`
        };
    });
}

export function createPicksService({ Contents = Content, now = () => new Date(), policy = digestPolicy } = {})
{
    const selection = async userId =>
    {
        if (typeof userId !== 'string' || !userId)
        {
            throw new Error('Authenticated owner required');
        }

        const clock = now(),
            settings = policy();
        const filter = {
            userId,
            finishedAt: null,
            isRead: { $ne: true },
            summary: { $type: 'string', $regex: /\S/u },
            'options.includeInWeeklyEmail': { $ne: false },
            createdAt: { $lte: new Date(clock - settings.minimumAgeDays * DAY_MS) },
            $and: [
                { $or: [{ snoozedUntil: null }, { snoozedUntil: { $lte: clock } }] },
                {
                    $or: [{ lastDigestOpenedAt: null }, { lastDigestOpenedAt: { $lte: new Date(clock - settings.openCooldownDays * DAY_MS) } }]
                },
                {
                    $or: [{ lastPickedAt: null }, { lastPickedAt: { $lte: new Date(clock - settings.recommendationCooldownDays * DAY_MS) } }]
                }
            ]
        };
        const [candidates, recent, eligibleCount] = await Promise.all([
            Contents.find(filter).sort({ createdAt: 1, _id: 1 }).limit(500).select('_id title url rawText summary tags createdAt isRead finishedAt snoozedUntil lastDigestOpenedAt lastPickedAt readingMinutes options.includeInWeeklyEmail').lean(),
            Contents.find({ userId, createdAt: { $gt: new Date(clock - DAY_MS * 7) } }).sort({ createdAt: -1 }).limit(500).select('_id tags createdAt').lean(),
            Contents.countDocuments(filter)
        ]);

        return { items: rankPicks(candidates, clock, { policy: settings, recent }), eligibleCount };
    };

    return {
        selection,
        getPicks: async userId => (await selection(userId)).items,
        async opened(userId, id)
        {
            if (/^[a-f0-9]{24}$/i.test(id))
            {
                await Contents.updateOne({ _id: id, userId, openedAt: null }, { $set: { openedAt: now() } });
            }
        },
        async markPicked(userId, ids)
        {
            await Contents.updateMany({ userId, _id: { $in: ids } }, { $set: { lastPickedAt: now() } });
        }
    };
}

export default createPicksService();
