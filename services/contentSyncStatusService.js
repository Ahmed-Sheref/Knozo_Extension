import ImageAsset from "../Models/ImageAsset.js";
import Content from "../Models/Content.js";
import { safeNotionUrl, notionId } from "../validators/notionValidator.js";

const failure = (message, statusCode) => Object.assign(new Error(message), { statusCode });

const safeId = value => typeof value === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(value) ? value : null;

// MongoDB rejects a parent and its child in the same inclusion projection.
// Keep claim fields available for retry safety without selecting their parent.
export const CONTENT_SYNC_STATUS_PROJECTION = "_id userId destinations images integrations.tickTickId " +
    "integrations.ticktick.status integrations.ticktick.errorCode integrations.ticktick.taskId integrations.ticktick.aiStatus integrations.ticktick.lastAttemptAt " +
    "integrations.notion.status integrations.notion.errorCode integrations.notion.phase integrations.notion.pageId integrations.notion.pageUrl integrations.notion.lastAttemptAt " +
    "+integrations.ticktick.claim +integrations.notion.claim";

export const contentSyncStatus = content =>
{
    const integrations = content.integrations || {};
    const tick = integrations.ticktick;
    const notion = integrations.notion;
    // New captures obey explicit saved intent. Historical records without it
    // retain legacy inference; a missing Notion attempt projects queued without
    // adding queued to the persisted Notion state machine.
    const hasIntent = Boolean(content.destinations);
    const tickRequested = hasIntent ? content.destinations.ticktick?.enabled === true : Boolean(tick || integrations.tickTickId);
    const notionRequested = hasIntent ? content.destinations.notion?.enabled === true : Boolean(notion);

    const provider = (requested, state, legacyId) =>
    {
        const supported = ["queued", "pending", "synced", "failed", "partial", "uncertain"];
        let status = "queued";

        if (!requested)
        {
            status = "not_requested";
        }
        else if (supported.includes(state?.status))
        {
            status = state.status;
        }
        else if (legacyId)
        {
            status = "synced";
        }

        // This is a read-only uncertainty warning, never a lease expiry or a
        // release of the durable claim. A late response can still acknowledge it.
        const attemptedAt = state?.lastAttemptAt ? new Date(state.lastAttemptAt).getTime() : NaN;

        if (status === "pending" && Number.isFinite(attemptedAt) && Date.now() - attemptedAt > 180000)
        {
            status = "uncertain";
        }

        return {
            requested,
            status,
            errorCode: typeof state?.errorCode === "string" && /^(NOTION|TICKTICK)_[A-Z_]{1,70}$/.test(state.errorCode) ? state.errorCode : null,
            retryable: requested && !state?.claim && state?.errorCode !== "NOTION_SYNC_CONFLICT" && ["queued", "failed", "partial"].includes(status)
        };
    };

    const ticktick = provider(tickRequested, tick, integrations.tickTickId);
    const notionResult = provider(notionRequested, notion);

    if (notionRequested && content.images?.length && content.imageNotionIncluded !== false)
    {
        notionResult.textStatus = ["images", "complete"].includes(notion?.phase) ? "synced" : "pending";
        notionResult.imageStatus = "queued";

        if (notion?.status === "synced")
        {
            notionResult.imageStatus = "synced";
        }
        else if (notion?.errorCode === "NOTION_IMAGE_FAILED")
        {
            notionResult.imageStatus = "failed";
        }
        else if (notion?.phase === "images" && notion?.status === "uncertain")
        {
            notionResult.imageStatus = "uncertain";
        }
        else if (notion?.phase === "images")
        {
            notionResult.imageStatus = "pending";
        }
    }

    ticktick.taskId = ticktick.status === "synced" ? safeId(tick?.taskId || integrations.tickTickId) : null;
    ticktick.aiStatus = ["not_requested", "pending", "generated", "failed"].includes(tick?.aiStatus) ? tick.aiStatus : "not_requested";
    notionResult.pageId = notionResult.status === "synced" ? notionId(notion?.pageId) : null;
    notionResult.pageUrl = notionResult.status === "synced" && notionResult.pageId ? safeNotionUrl(notion?.pageUrl) : null;

    // Corrupt/legacy acknowledgements must never be promoted to a confirmed copy.
    if (ticktick.status === "synced" && !ticktick.taskId)
    {
        ticktick.status = "uncertain";
        ticktick.retryable = false;
    }
    if (notionResult.status === "synced" && (!notionResult.pageId || !notionResult.pageUrl))
    {
        notionResult.status = "uncertain";
        notionResult.retryable = false;

        if (notionResult.imageStatus)
        {
            notionResult.imageStatus = "uncertain";
        }
    }

    return { contentId: String(content._id), ticktick, notion: notionResult };
};

export const createContentSyncStatusService = ({ ContentModel = Content, AssetModel = ImageAsset } = {}) =>
{
    return {
        getStatus: async ({ userId, contentId }) =>
        {
            if (typeof contentId !== "string" || !/^[a-f0-9]{24}$/i.test(contentId))
            {
                throw failure("Invalid content ID", 400);
            }

            const content = await ContentModel.findOne({ _id: contentId, userId }).select(CONTENT_SYNC_STATUS_PROJECTION + " imageNotionIncluded");

            if (!content || content.userId !== userId)
            {
                throw failure("Content was not found for this account", 404);
            }

            const result = contentSyncStatus(content);

            if (content.images?.length &&
                content.imageNotionIncluded !== false &&
                result.notion.requested &&
                result.notion.status !== "synced")
            {
                const assets = await AssetModel.find({ userId, contentId, _id: { $in: content.images } }).select("status retained expiresAt notionStatus");

                if (assets.length !== content.images.length ||
                    assets.some(asset => asset.notionStatus !== "synced" && (
                        asset.status === "deleted" ||
                        asset.status === "deleting" ||
                        !asset.retained &&
                        asset.expiresAt <= new Date())))
                {
                    result.notion.imageStatus = "expired";
                    result.notion.retryable = false;
                }
            }

            return result;
        }
    };
};

export default createContentSyncStatusService();
