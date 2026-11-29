import Content from "../Models/Content.js";
import { contentSearch } from "../validators/contentSearch.js";
import embeddings from "./embeddingService.js";
import planUsage from "./planUsageService.js";

export const SEARCH_EXCERPT_LENGTH = 240;

export function contentExcerpt(rawText, words)
{
    const text = typeof rawText === "string" ? rawText.replace(/\s+/gu, " ").trim() : "";

    if (!text)
    {
        return "";
    }

    const characters = Array.from(text);

    if (characters.length <= SEARCH_EXCERPT_LENGTH)
    {
        return text;
    }

    const lower = text.toLowerCase();
    const positions = words.map(word => lower.indexOf(word.toLowerCase())).filter(index => index >= 0);
    const match = positions.length ? Array.from(text.slice(0, Math.min(...positions))).length : 0;
    const start = Math.max(0, match - 60);
    const prefix = start > 0 ? "…" : "";
    const length = SEARCH_EXCERPT_LENGTH - prefix.length - 1;
    const end = Math.min(characters.length, start + length);

    return prefix + characters.slice(start, end).join("") + (end < characters.length ? "…" : "");
}

export function reciprocalRankFusion(wordRecords, meaningRecords)
{
    const merged = new Map();

    for (const [kind, records] of [
            ["word", wordRecords],
            ["meaning", meaningRecords]
        ])
    {
        const seen = new Set();

        records.forEach((record, index) =>
        {
            const key = String(record._id);

            if (seen.has(key))
            {
                return;
            }

            seen.add(key);

            const previous = merged.get(key);

            merged.set(
                key,
                {
                    record: previous?.record || record,
                    rank: (previous?.rank || 0) + 1 / (61 + index),
                    matchType: previous ? "both" : kind
                });
        });
    }

    return [...merged.values()].sort((a, b) => b.rank - a.rank || String(a.record._id).localeCompare(String(b.record._id)));
}

export function createWebSearchService({ Contents = Content, embedding = embeddings, usage = planUsage } = {})
{
    const search = async (userId, query, { semanticQuota = true } = {}) =>
    {
        if (typeof userId !== "string" || !userId)
        {
            throw new Error("Authenticated owner is required");
        }

        const { q, words, searchText, limit } = contentSearch(query);
        const filter = { userId, $text: { $search: searchText } };
        // Equality on userId is required by the existing compound text index.
        const wordLookup = Contents.find(filter).select(
        {
            _id: 1,
            title: 1,
            url: 1,
            createdAt: 1,
            rawText: 1,
            tags: 1,
            score: { $meta: "textScore" }
        }).sort({ score: { $meta: "textScore" }, createdAt: -1, _id: -1 }).limit(Math.max(limit + 1, embedding.enabled() ? 21 : 0)).maxTimeMS(5000).lean();
        let lease, semanticUsage, note = "",
            meaningRecords = null;

        const release = async () =>
        {
            if (lease)
            {
                await usage.release(lease).catch(() => {});
            }

            lease = null;
        };

        const meaningLookup = async () =>
        {
            if (!embedding.enabled())
            {
                return;
            }

            try
            {
                if (!await embedding.available())
                {
                    return;
                }
                if (semanticQuota)
                {
                    lease = await usage.reserve(userId, "semantic");

                    if (!lease)
                    {
                        semanticUsage = await usage.getUsage(userId, "semantic");
                        note = semanticUsage.window === "week" ? `You used your ${semanticUsage.limit} meaning searches this week. They reset on Monday. Word search still works.` : "Meaning search resets tomorrow. Word search still works.";

                        return;
                    }
                }
                else
                {
                    semanticUsage = await usage.getUsage(userId, "semantic");

                    if (semanticUsage.limit !== null && semanticUsage.used >= semanticUsage.limit)
                    {
                        return;
                    }
                }

                meaningRecords = await embedding.search(userId, q);

                if (meaningRecords === null || meaningRecords.length === 0)
                {
                    await release();
                }
            }
            catch
            {
                meaningRecords = null;
                await release();
            }
        };

        const [wordResult] = await Promise.allSettled([wordLookup, meaningLookup()]);

        if (wordResult.status === "rejected")
        {
            await release();

            throw wordResult.reason;
        }

        const records = wordResult.value;

        if (lease)
        {
            try
            {
                if (!await usage.complete(lease))
                {
                    meaningRecords = null;
                }

                await release();
            }
            catch
            {
                meaningRecords = null;
                await release();
            }

            semanticUsage = await usage.getUsage(userId, "semantic").catch(() => undefined);
        }

        const hybrid = Array.isArray(meaningRecords);
        const ranked = hybrid ? reciprocalRankFusion(records.slice(0, 20), meaningRecords) : records.map(record =>
        {
            return { record };
        });

        return {
            q,
            items: ranked.slice(0, limit).map(({ record: item, matchType }) =>
            {
                return {
                    id: String(item._id),
                    title: item.title,
                    url: item.url || null,
                    createdAt: item.createdAt,
                    excerpt: contentExcerpt(item.rawText, words),
                    tags: Array.isArray(item.tags) ? item.tags.filter(tag => typeof tag === "string") : [],
                    ...(hybrid ? { matchType } : {})
                };
            }),
            hasMore: ranked.length > limit || records.length > Math.max(20, limit),
            searchMode: hybrid ? "hybrid" : "word",
            ...(semanticUsage ? { usage: { semantic: semanticUsage } } : {}),
            ...(note ? { note } : {})
        };
    };

    return { search };
}

export default createWebSearchService();
