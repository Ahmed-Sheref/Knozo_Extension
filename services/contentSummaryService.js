import { randomUUID } from "node:crypto";
import mongoose from "mongoose";
import Content from "../Models/Content.js";
import analyzeContent from "../ai/generativeAI.js";
import usage from "./planUsageService.js";
import { embeddingText } from "../utils/embeddingText.js";

export function createContentSummaryService(
{
    Contents = Content,
    counters = usage,
    analyze = analyzeContent,
    startSession = () => mongoose.startSession()
} = {})
{
    const prepare = async ({ userId, rawText, existing, language }) =>
    {
        // Updating/retrying a saved article reuses its summary and never consumes again.
        if (existing)
        {
            return { summary: existing.summary || null, status: existing.aiStatus || "not_requested", existing: true };
        }

        let lease;

        try
        {
            lease = await counters.reserve(userId, "summaries");

            if (!lease)
            {
                return { summary: null, status: "limited", limited: true };
            }

            const aiData = await analyze(rawText, { language });
            const summary = typeof aiData?.summary === "string" ? aiData.summary.trim().slice(0, 20000) : "";

            if (summary)
            {
                return {
                    summary,
                    aiData,
                    status: "generated",
                    lease
                };
            }
        }
        catch
        {
            console.error("[SUMMARY] Generation unavailable; original article will be saved");
        }

        if (lease)
        {
            await counters.release(lease).catch(() => console.error("[SUMMARY] Reservation cleanup deferred"));
        }

        return { summary: null, status: "failed" };
    };

    const finish = async (prepared, content, session) =>
    {
        if (prepared.existing)
        {
            return;
        }

        content.aiStatus = prepared.status;
        content.aiAttempts = 1;
        content.summaryEligibleAt = new Date();

        if (prepared.summary)
        {
            if (!await counters.complete(prepared.lease, { session }))
            {
                prepared.summary = null;
                prepared.status = "failed";
                content.summary = null;
                content.aiStatus = "failed";
            }
            else
            {
                content.summaryCountedAt = new Date();
            }
        }

        await content.save({ session });
    };

    const retry = async ({ userId, contentId }) =>
    {
        const claim = randomUUID();
        const content = await Contents.findOneAndUpdate(
        {
            _id: contentId,
            userId,
            summaryEligibleAt: { $ne: null },
            summary: null,
            aiStatus: "failed",
            aiAttempts: { $lt: 4 },
            $or: [{ aiClaim: null }, { aiClaimExpiresAt: { $lt: new Date() } }]
        },
        {
            $set: { aiClaim: claim, aiClaimExpiresAt: new Date(Date.now() + 120000) },
            $inc: { aiAttempts: 1 }
        },
        {
            new: true
        });

        if (!content)
        {
            return;
        }

        const prepared = await prepare({ userId, rawText: content.rawText, language: content.aiOutputLanguage });
        let session;

        try
        {
            session = await startSession();
            await session.withTransaction(async () =>
            {
                const filter = {
                    _id: content._id,
                    userId,
                    aiClaim: claim,
                    summaryCountedAt: null,
                    summary: null
                };
                const current = await Contents.findOne(filter).session(session);

                if (!current)
                {
                    return;
                }

                const success = prepared.summary && await counters.complete(prepared.lease, { session });

                await Contents.updateOne(
                    filter,
                    {
                        $set:
                        {
                            summary: success ? prepared.summary : null,
                            semanticText: embeddingText(
                            {
                                title: current.title,
                                tags: current.tags,
                                rawText: current.rawText,
                                summary: success ? prepared.summary : null
                            }),
                            summaryCountedAt: success ? new Date() : null,
                            aiStatus: success ? "generated" : prepared.status === "limited" ? "limited" : "failed",
                            aiClaim: null,
                            aiClaimExpiresAt: null
                        }
                    },
                    {
                        session
                    });
            });
        }
        finally
        {
            await session?.endSession();
            await counters.release(prepared.lease).catch(() => {});
        }
        // Existing provider APIs create copies; they cannot safely append on a later
        // retry. Store the recovered summary for the dashboard without duplicating exports.
    };

    const retryPending = async () =>
    {
        const pending = await Contents.find({ summaryEligibleAt: { $ne: null }, aiStatus: "failed", aiAttempts: { $lt: 4 } }).limit(20).select("_id userId").lean();

        for (const content of pending)
        {
            await retry({ userId: content.userId, contentId: content._id }).catch(() => console.error("[SUMMARY] Background retry deferred"));
        }
    };

    return {
        prepare,
        finish,
        retry,
        retryPending,
        release: prepared => counters.release(prepared?.lease)
    };
}

export default createContentSummaryService();
