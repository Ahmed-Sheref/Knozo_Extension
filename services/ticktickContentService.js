import { randomUUID } from "node:crypto";
import Content from "../Models/Content.js";
import { getTickTickAccessToken } from "./ticktickCredentials.js";
import { createTickTickTask, getTickTickProjects } from "../integrations/ticktick/ticktick.js";
import normalizeTags from "../utils/normTags.js";

export const ticktickFailure = (code, statusCode = 409) => Object.assign(
    new Error(
    {
        TICKTICK_NOT_REQUESTED: "TickTick was not requested for this capture",
        TICKTICK_NOT_CONNECTED: "Connect TickTick before retrying",
        TICKTICK_PROJECT_UNAVAILABLE: "The selected TickTick list is unavailable. Review it in TickTick before retrying",
        TICKTICK_SYNC_IN_PROGRESS: "TickTick synchronization is already claimed; interrupted attempts need review",
        TICKTICK_SYNC_UNCERTAIN: "A TickTick write may have completed. Review TickTick before retrying",
        TICKTICK_SYNC_FAILED: "TickTick synchronization failed",
        CONTENT_NOT_FOUND: "Content was not found for this account"
    } [code] || "TickTick synchronization failed"),
    {
        code,
        statusCode
    });

export const buildTickTickNoteContent = (originalText, summary) =>
{
    if (typeof summary !== "string" || !summary.trim())
    {
        return originalText;
    }

    const block = `AI Summary\n${summary.trim()}`;

    if (originalText.endsWith(block))
    {
        return originalText;
    }

    return `${originalText}\n\n${block}`;
};

export const createTickTickContentService = (
{
    ContentModel = Content,
    getToken = getTickTickAccessToken,
    createTask = createTickTickTask,
    getProjects = getTickTickProjects,
    analyze = async text => (await import("../ai/generativeAI.js")).default(text)
} = {}) =>
{
    const syncContent = async ({ userId, contentId }) =>
    {
        if (!/^[a-f0-9]{24}$/i.test(String(contentId)))
        {
            throw ticktickFailure("CONTENT_NOT_FOUND", 404);
        }

        const owner = { _id: contentId, userId };
        const content = await ContentModel.findOne(owner).select("+integrations.ticktick.claim");

        if (!content || content.userId !== userId)
        {
            throw ticktickFailure("CONTENT_NOT_FOUND", 404);
        }

        const state = content.integrations?.ticktick || {};

        if (state.status === "synced" && typeof state.taskId === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(state.taskId))
        {
            return { status: "synced", taskId: state.taskId };
        }
        // Compatibility read only when the modern execution state is absent.
        if (content.integrations?.tickTickId && !state.status)
        {
            return { status: "synced", taskId: content.integrations.tickTickId };
        }
        if (!content.destinations?.ticktick?.enabled)
        {
            throw ticktickFailure("TICKTICK_NOT_REQUESTED");
        }
        if (state.status === "uncertain" || state.status === "synced" || state.taskId)
        {
            throw ticktickFailure("TICKTICK_SYNC_UNCERTAIN");
        }
        if (state.claim || state.status === "pending")
        {
            throw ticktickFailure("TICKTICK_SYNC_IN_PROGRESS");
        }

        const claim = randomUUID();
        const claimed = await ContentModel.findOneAndUpdate(
        {
            ...owner,
            ...(Number.isInteger(content.__v) ? { __v: content.__v } : {}),
            "destinations.ticktick.enabled": true,
            "integrations.ticktick.claim": null,
            "integrations.ticktick.status": { $nin: ["pending", "synced", "partial", "uncertain"] }
        },
        {
            $set:
            {
                "integrations.ticktick.status": "pending",
                "integrations.ticktick.claim": claim,
                "integrations.ticktick.phase": "preparing",
                "integrations.ticktick.errorCode": null,
                "integrations.ticktick.lastAttemptAt": new Date()
            }
        },
        {
            new: true,
            runValidators: true
        }).select("_id");

        if (!claimed)
        {
            throw ticktickFailure("TICKTICK_SYNC_IN_PROGRESS");
        }

        const persist = async values =>
        {
            const updated = await ContentModel.findOneAndUpdate(
            {
                ...owner,
                "integrations.ticktick.claim": claim,
                "integrations.ticktick.status": "pending"
            },
            {
                $set: Object.fromEntries(Object.entries(values).map(([key, value]) => [`integrations.ticktick.${key}`, value]))
            },
            {
                new: true,
                runValidators: true
            }).select("_id");

            if (!updated)
            {
                throw new Error("Sync persistence failed");
            }
        };

        let writing = false;

        try
        {
            const token = await getToken(userId);

            if (!token)
            {
                throw ticktickFailure("TICKTICK_NOT_CONNECTED");
            }

            const projectId = content.destinations.ticktick.projectId;

            // No list chosen: TickTick files the task in the Inbox. Only a chosen
            // list is verified against the account before the write.
            if (projectId)
            {
                const projects = await getProjects(token);

                if (!Array.isArray(projects) || !projects.some(project => project?.id === projectId))
                {
                    throw ticktickFailure("TICKTICK_PROJECT_UNAVAILABLE");
                }
            }

            const options = content.destinations.ticktick.options || {};
            let tags = normalizeTags(options.tags || []);
            const summary = typeof content.summary === "string" && content.summary.trim() ? content.summary.trim() : null;
            let aiStatus = summary ? "generated" : content.aiStatus || "not_requested";

            if (options.useAiTags)
            {
                aiStatus = "failed";

                try
                {
                    const generated = await analyze(content.rawText, { includeSummary: false });

                    if (options.useAiTags && Array.isArray(generated.ai_tags))
                    {
                        tags = normalizeTags([...tags, ...generated.ai_tags.filter(tag => typeof tag === "string").slice(0, 30)]);
                    }
                    if ((!options.useAiTags ||
                            Array.isArray(generated.ai_tags) &&
                            generated.ai_tags.some(tag => typeof tag === "string" &&
                                tag.trim())))
                    {
                        aiStatus = "generated";
                    }
                }
                catch
                {
                    /* Keep original capture; never fabricate AI output. */
                }
            }

            await persist(
            {
                phase: "creating",
                summary,
                tags,
                aiStatus: !summary && content.aiStatus === "failed" ? "failed" : aiStatus
            });
            writing = true;

            const task = await createTask(
                token,
                {
                    title: content.title,
                    rawText: buildTickTickNoteContent(content.rawText, summary),
                    tags,
                    projectId: content.destinations.ticktick.projectId || undefined
                });

            if (typeof task?.id !== "string" || !/^[a-zA-Z0-9_-]{1,100}$/.test(task.id))
            {
                throw new Error("Invalid task acknowledgement");
            }

            const updated = await ContentModel.findOneAndUpdate(
            {
                ...owner,
                "integrations.ticktick.claim": claim,
                "integrations.ticktick.status": "pending"
            },
            {
                $set:
                {
                    "integrations.ticktick.status": "synced",
                    "integrations.ticktick.claim": null,
                    "integrations.ticktick.phase": "complete",
                    "integrations.ticktick.taskId": task.id,
                    // Keep compatibility aliases in the same claimed acknowledgement.
                    // Removing dual writes requires a separate consumer/data migration.
                    "integrations.tickTickId": task.id,
                    "integrations.tickTickProjectId": content.destinations.ticktick.projectId || null
                }
            },
            {
                new: true,
                runValidators: true
            }).select("_id");

            if (!updated)
            {
                throw new Error("Sync persistence failed");
            }

            return { status: "synced", taskId: task.id };
        }
        catch (error)
        {
            // Only a recognized provider rejection proves a sent write failed.
            // Proxy errors, timeouts and malformed responses remain ambiguous.
            const status = error?.response?.status;
            const rejection = error?.response?.data;
            const definitive = [400, 401, 403, 404, 422, 429].includes(status) &&
                typeof rejection?.errorCode === "string" &&
                /^(invalid_request|invalid_token|unauthorized|forbidden|access_denied|not_found|invalid_project|validation_error|rate_limit_exceeded|exceed_rate_limit|exceed_query_limit)$/i.test(rejection.errorCode) &&
                !rejection.id && !rejection.taskId && !rejection.additional_data?.committed_resource_id;

            console.error(
                "[TICKTICK] Sync failed",
                {
                    code: writing && !definitive ? "TICKTICK_SYNC_UNCERTAIN" : "TICKTICK_SYNC_FAILED",
                    status: Number.isInteger(status) ? status : null
                });

            const uncertain = writing && !definitive;
            const code = uncertain ? "TICKTICK_SYNC_UNCERTAIN" : ["TICKTICK_NOT_CONNECTED", "TICKTICK_PROJECT_UNAVAILABLE"].includes(error?.code) ? error.code : "TICKTICK_SYNC_FAILED";

            try
            {
                await persist({ status: uncertain ? "uncertain" : "failed", claim: uncertain ? claim : null, errorCode: code });
            }
            catch
            {
                /* Durable claim still prevents unsafe repeat writes. */
            }

            throw ticktickFailure(code);
        }
    };

    return { syncContent };
};

export default createTickTickContentService();
