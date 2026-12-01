import Content from "../Models/Content.js";
import { libraryPagination } from "../validators/libraryPagination.js";
import { readingMinutes } from "./picksService.js";

export const WEB_PAGE_SIZE = 20;

export function createWebContentService({ Contents = Content } = {})
{
    const firstPage = async userId =>
    {
        if (typeof userId !== "string" || !userId)
        {
            throw new Error("Authenticated owner is required");
        }

        const records = await Contents.find({ userId }).sort({ createdAt: -1, _id: -1 }).limit(WEB_PAGE_SIZE).select("_id title url createdAt").lean();

        // Explicit projection also prevents future model fields leaking into this API.
        return records.map(item =>
        {
            return {
                id: String(item._id),
                title: item.title,
                url: item.url || null,
                createdAt: item.createdAt
            };
        });
    };

    const page = async (userId, query) =>
    {
        if (typeof userId !== "string" || !userId)
        {
            throw new Error("Authenticated owner is required");
        }

        const { page, limit, skip, destination } = libraryPagination(query);
        const filter = { userId };

        if (destination)
        {
            filter["integrations." + destination + ".status"] = "synced";
        }

        const [records, total] = await Promise.all([
            Contents.find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).select("_id title url createdAt tags summary rawText readingMinutes integrations").lean(),
            Contents.countDocuments(filter)
        ]);

        return {
            items: records.map(item =>
            {
                return {
                    id: String(item._id),
                    title: item.title,
                    url: item.url || null,
                    createdAt: item.createdAt,
                    tags: Array.isArray(item.tags) ? item.tags.filter(tag => typeof tag === "string") : [],
                    summary: typeof item.summary === "string" && item.summary.trim() ? item.summary.trim().slice(0, 400) : null,
                    readingMinutes: readingMinutes(item.rawText, item.readingMinutes),
                    synced:
                    {
                        notion: item.integrations?.notion?.status === "synced",
                        ticktick: item.integrations?.ticktick?.status === "synced"
                    }
                };
            }),
            total,
            page,
            pages: Math.ceil(total / limit)
        };
    };

    const detail = async (userId, contentId) =>
    {
        if (typeof userId !== "string" || !userId || typeof contentId !== "string" || !/^[a-f0-9]{24}$/i.test(contentId))
        {
            return null;
        }

        const item = await Contents.findOne({ _id: contentId, userId }).select("_id title url createdAt rawText summary tags aiStatus finishedAt snoozedUntil isRead").lean();

        if (!item)
        {
            return null;
        }

        return {
            id: String(item._id),
            title: item.title,
            url: item.url || null,
            createdAt: item.createdAt,
            rawText: item.rawText || "",
            summary: item.summary || null,
            summaryLimitReached: item.aiStatus === "limited",
            finishedAt: item.finishedAt || null,
            snoozedUntil: item.snoozedUntil || null,
            isRead: Boolean(item.isRead),
            tags: Array.isArray(item.tags) ? item.tags : []
        };
    };

    const homeSnapshot = async userId =>
    {
        if (typeof userId !== "string" || !userId)
        {
            throw new Error("Authenticated owner is required");
        }

        const [total, pool, ticktickCount, notionCount] = await Promise.all([
            Contents.countDocuments({ userId }),
            Contents.find({ userId }).sort({ createdAt: -1, _id: -1 }).limit(200).select("_id title url createdAt tags summary").lean(),
            Contents.countDocuments({ userId, "integrations.ticktick.status": "synced" }),
            Contents.countDocuments({ userId, "integrations.notion.status": "synced" })
        ]);

        const project = item =>
        {
            return {
                id: String(item._id),
                title: item.title,
                url: item.url || null,
                createdAt: item.createdAt,
                tags: Array.isArray(item.tags) ? item.tags.filter(tag => typeof tag === "string") : [],
                summary: typeof item.summary === "string" ? item.summary : null
            };
        };

        const recent = pool.slice(0, 3).map(project);
        const older = pool.slice(3);
        const revisit = [];

        while (revisit.length < 3 && older.length > 0)
        {
            revisit.push(project(older.splice(Math.floor(Math.random() * older.length), 1)[0]));
        }

        const tagCounts = new Map();

        for (const item of pool)
        {
            for (const tag of Array.isArray(item.tags) ? item.tags : [])
            {
                if (typeof tag === "string" && tag.trim())
                {
                    tagCounts.set(tag, (tagCounts.get(tag) || 0) + 1);
                }
            }
        }

        const tags = [...tagCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 6).map(([tag]) => tag);

        return {
            total,
            recent,
            revisit,
            tags,
            destinationCounts: { ticktick: ticktickCount, notion: notionCount }
        };
    };

    return {
        firstPage,
        page,
        detail,
        homeSnapshot
    };
}

export default createWebContentService();
