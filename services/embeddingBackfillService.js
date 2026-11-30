import { embeddingText } from "../utils/embeddingText.js";

// Bounded, repeatable and safe against concurrent article edits. Only source text
// changes; Atlas owns vector generation. Never rewrite historical timestamps.
export async function backfillEmbeddings(Contents,
{
    apply = false,
    afterId,
    progress = () => {},
    pause = ms => new Promise(resolve => setTimeout(resolve, ms))
} = {})
{
    const totals = {
        scanned: 0,
        changed: 0,
        unchanged: 0,
        concurrent: 0
    };
    let after = afterId;

    for (;;)
    {
        const batch = await Contents.find(after ? { _id: { $gt: after } } : {}).select("_id title summary tags rawText updatedAt +semanticText").sort({ _id: 1 }).limit(50).lean();

        if (!batch.length)
        {
            break;
        }

        const operations = [];

        for (const item of batch)
        {
            totals.scanned++;

            const text = embeddingText(item);

            if (item.semanticText === text)
            {
                totals.unchanged++;

                continue;
            }

            operations.push(
            {
                updateOne:
                {
                    filter:
                    {
                        _id: item._id,
                        ...(item.updatedAt ? { updatedAt: item.updatedAt } : { updatedAt: { $exists: false } })
                    },
                    update: { $set: { semanticText: text } },
                    timestamps: false
                }
            });
        }

        if (apply && operations.length)
        {
            let result;

            for (let attempt = 0; attempt < 3; attempt++)
            {
                try
                {
                    result = await Contents.bulkWrite(operations, { ordered: false, timestamps: false });

                    break;
                }
                catch (error)
                {
                    if (attempt === 2)
                    {
                        throw error;
                    }

                    await pause(250 * 2 ** attempt);
                }
            }

            totals.changed += result.matchedCount;
            totals.concurrent += operations.length - result.matchedCount;
        }
        else if (!apply)
        {
            totals.changed += operations.length;
        }

        after = batch.at(-1)._id;
        progress({ ...totals, afterId: String(after) });

        if (apply)
        {
            await pause(250);
        }
    }

    return totals;
}
