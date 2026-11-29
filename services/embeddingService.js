import Content from "../Models/Content.js";
import { VECTOR_INDEX, VECTOR_PATH, VECTOR_MODEL, VECTOR_MIN_SCORE, vectorSearchEnabled } from "../config/vectorSearch.js";

export { embeddingText, stripEmbeddingHtml } from "../utils/embeddingText.js";

export function createEmbeddingService(
{
    Contents = Content,
    enabled = vectorSearchEnabled,
    log = reason => console.error("[SEARCH] Word search retained:", reason),
    now = Date.now
} = {})
{
    let readiness;

    // A missing Atlas index can silently return []. Check readiness before charging.
    const available = async () =>
    {
        if (!enabled())
        {
            return false;
        }
        if (!readiness || readiness.expires < now())
        {
            readiness = {
                expires: now() + 30000,
                promise: Promise.resolve().then(async () =>
                {
                    const indexes = await Contents.collection.listSearchIndexes(VECTOR_INDEX, { maxTimeMS: 3000 }).toArray();
                    const ready = indexes.some(i => i.name === VECTOR_INDEX && i.type === "vectorSearch" && i.queryable === true && i.status === "READY" &&
                        i.latestDefinition?.fields?.some(f => f.type === "autoEmbed" && f.path === VECTOR_PATH && f.model === VECTOR_MODEL && f.modality === 'text') &&
                        i.latestDefinition?.fields?.some(f => f.type === "filter" && f.path === "userId"));

                    if (!ready)
                    {
                        log("VECTOR_INDEX_NOT_READY");
                    }

                    return ready;
                }).catch(() =>
                {
                    log("VECTOR_INDEX_CHECK_FAILED");

                    return false;
                })
            };
        }

        return readiness.promise;
    };

    const search = async (userId, q) =>
    {
        if (!enabled())
        {
            return null;
        }

        try
        {
            const results = await Contents.aggregate([
                {
                    $vectorSearch:
                    {
                        index: VECTOR_INDEX,
                        path: VECTOR_PATH,
                        query: { text: q },
                        filter: { userId },
                        numCandidates: 400,
                        limit: 20
                    }
                },
                {
                    $project:
                    {
                        _id: 1,
                        userId: 1,
                        title: 1,
                        url: 1,
                        createdAt: 1,
                        rawText: 1,
                        tags: 1,
                        semanticScore: { $meta: "vectorSearchScore" }
                    }
                },
                { $match: { userId, semanticScore: { $gte: VECTOR_MIN_SCORE } } }
            ]).option({ maxTimeMS: 8000 });

            return results.filter(r => r.userId === userId && Number.isFinite(r.semanticScore) && r.semanticScore >= VECTOR_MIN_SCORE);
        }
        catch
        {
            log("VECTOR_QUERY_FAILED");

            return null;
        }
    };

    return { search, enabled, available };
}

export default createEmbeddingService();
