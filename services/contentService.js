import imageAssets from "./imageAssetService.js";
import { imageIntent } from "../validators/imageValidator.js";
import { contentSyncStatus } from "./contentSyncStatusService.js";
import { buildInitialIntegrationStates } from "./contentIntegrationState.js";
import { contentDestinations, invalidDestination } from "../validators/contentDestinations.js";
import notionCredentials from "./notionCredentials.js";
import { selectedNotionDestination } from "../validators/notionValidator.js";
import mongoose from "mongoose";
import Content from "../Models/Content.js";
import parseInput from "../utils/parse.js";
import analyzeContent from "../ai/generativeAI.js";
import normalizeTags from "../utils/normTags.js";
import postContentCreationService from "./postContentCreationService.js";
import { queueSync } from './syncOutboxService.js';
import { validateContentInput, validateQuizObject } from "../validators/contentValidator.js";
import User from "../Models/User.js";
import { getTickTickAccessToken } from "./ticktickCredentials.js";
import summaries from "./contentSummaryService.js";
import { free } from "../config/plans.js";
import { normalizedSavedUrl } from "../utils/normalizedSavedUrl.js";

const prepareContentInput = userInput =>
{
    const { listName, tags } = parseInput(userInput || "");

    return { listName: listName || "inbox", tags: normalizeTags(tags || []) };
};

const applyAiToContent = async ({ rawText, tags, useTagsAi, useSummaryAi, useQuiz, generated }) =>
{
    let finalTags = [...tags];
    let summary = null;
    let quiz = null;

    if (!useTagsAi && !useSummaryAi && !useQuiz)
    {
        return { finalTags, summary, quiz };
    }

    try
    {
        const aiData = generated || await analyzeContent(rawText, { includeSummary: false });

        if (useSummaryAi && aiData.summary)
        {
            summary = aiData.summary;
        }
        if (useTagsAi && aiData.ai_tags)
        {
            finalTags = normalizeTags([...finalTags, ...aiData.ai_tags]);
        }
        if (useQuiz && aiData.quiz)
        {
            quiz = aiData.quiz;
        }
    }
    catch (error)
    {
        console.error("[CONTENT] AI processing unavailable; original capture preserved");
    }

    return { finalTags, summary, quiz };
};

// Preserve the existing delivery eligibility contract.
const buildContentOptions = ({ useSummaryAi, useTagsAi, useQuiz, mergeSummaryWithContent }) =>
{
    return {
        useSummaryAi: Boolean(useSummaryAi),
        useTagsAi: Boolean(useTagsAi),
        useQuiz: Boolean(useQuiz),
        mergeSummaryWithContent: Boolean(mergeSummaryWithContent),
        includeInWeeklyEmail: Boolean(useSummaryAi),
        includeInTelegramQuiz: false
    };
};

const createContentDocument = async (
{
    session,
    userId,
    title,
    url,
    rawText,
    listName,
    tags,
    summary,
    quiz,
    options,
    destinations,
    integrations
}) =>
{
    const [content] = await Content.create(
        [
        {
            userId,
            title,
            url,
            normalizedUrl: normalizedSavedUrl(url),
            rawText,
            listName,
            tags,
            summary,
            quiz,
            options,
            destinations,
            integrations
        }],
        {
            session
        }
    );

    return content;
};

const requireContentOwner = async userId =>
{
    const user = await User.findOne({ userId }).select("tickTickAccessToken tickTickConnected aiOutputLanguage");

    if (!user)
    {
        const error = new Error("User not found");

        error.statusCode = 404;

        throw error;
    }

    return user;
};

// Verify only newly selected destinations.
// Existing provider copies must not be recreated.
const verifySelectedDestinations = async (
    userId,
    user,
    destinations
) =>
{
    if (destinations.notion.enabled)
    {
        const { connection } = await notionCredentials.getForUser({ userId });
        const selection = selectedNotionDestination(connection);

        if (
            destinations.notion.id && (destinations.notion.id !== selection.id || destinations.notion.type !== selection.type)
        )
        {
            throw invalidDestination(
                "Notion default changed. Confirm the current destination before saving"
            );
        }

        Object.assign(
            destinations.notion,
            selection,
            {
                connectionId: connection.accountId,
                connectionIdentity: connection.providerAccountId,
                workspaceId: connection.workspaceId
            }
        );
    }
    if (destinations.ticktick.enabled)
    {
        const accessToken = await getTickTickAccessToken(
            userId,
            user
        );

        if (!accessToken)
        {
            const error = new Error(
                "TickTick account is not connected"
            );

            error.statusCode = 401;

            throw error;
        }
    }
};

// Convert Mongoose subdocuments into ordinary objects.
const toPlainObject = value =>
{
    return value && typeof value.toObject === "function" ?
        value.toObject() :
        value || {};
};

// Recover existing provider selections and legacy states.
const getPreviousProviderDestinations = content =>
{
    const saved = toPlainObject(content.destinations);
    const integrations = toPlainObject(content.integrations);
    const savedTicktick = toPlainObject(saved.ticktick);
    const savedNotion = toPlainObject(saved.notion);
    const ticktickState = toPlainObject(integrations.ticktick);
    const notionState = toPlainObject(integrations.notion);
    const ticktickEnabled =
        savedTicktick.enabled === true ||
        Boolean(
            ticktickState.status ||
            ticktickState.taskId ||
            integrations.tickTickId
        );
    const notionEnabled =
        savedNotion.enabled === true ||
        Boolean(
            notionState.status ||
            notionState.pageId
        );
    const ticktick = ticktickEnabled ?
    {
        ...savedTicktick,
        enabled: true,
        ...(
            savedTicktick.projectId ||
            ticktickState.projectId ||
            integrations.tickTickProjectId ? { projectId: savedTicktick.projectId || ticktickState.projectId || integrations.tickTickProjectId } : {}
        )
    } : { enabled: false };
    const notion = notionEnabled ?
    {
        ...savedNotion,
        enabled: true,
        ...(
            savedNotion.id || notionState.destinationId ? { id: savedNotion.id || notionState.destinationId } : {}
        ),
        ...(
            savedNotion.type || notionState.destinationType ? { type: savedNotion.type || notionState.destinationType } : {}
        ),
        ...(
            savedNotion.connectionId ||
            notionState.connectionId ? { connectionId: savedNotion.connectionId || notionState.connectionId } : {}
        ),
        ...(
            savedNotion.connectionIdentity ||
            notionState.connectionIdentity ? { connectionIdentity: savedNotion.connectionIdentity || notionState.connectionIdentity } : {}
        ),
        ...(
            savedNotion.workspaceId ||
            notionState.workspaceId ? { workspaceId: savedNotion.workspaceId || notionState.workspaceId } : {}
        )
    } : { enabled: false };

    return { ticktick, notion };
};

// Do not modify an article while an external write is unresolved.
// Time cannot prove that a remote write failed. Preserve interrupted claims
// and uncertain/partial work until reconciliation, regardless of their age.
const isProviderSyncInProgress = content =>
{
    const previous = getPreviousProviderDestinations(content);
    const integrations = toPlainObject(content.integrations);
    const ticktick = toPlainObject(integrations.ticktick);
    const notion = toPlainObject(integrations.notion);
    const ticktickActive =
        previous.ticktick.enabled &&
        (
            (
                Boolean(ticktick.claim) || ["pending", "uncertain", "partial"].includes(ticktick.status)
            ) ||
            (
                !ticktick.status &&
                !ticktick.taskId &&
                !integrations.tickTickId
            )
        );
    const notionActive =
        previous.notion.enabled &&
        (
            (
                Boolean(notion.claim) || ["pending", "uncertain", "partial"].includes(notion.status)
            ) ||
            (
                !notion.status &&
                !notion.pageId
            )
        );

    return Boolean(ticktickActive || notionActive);
};

// Separate previously selected providers from newly selected providers.
const buildExistingUpdatePlan = (
    existing,
    requested
) =>
{
    const previous = getPreviousProviderDestinations(existing);
    const integrations = toPlainObject(existing.integrations);
    const effectiveDestinations = { ticktick: requested.ticktick, notion: requested.notion };
    const dispatchDestinations = {
        ticktick: { ...requested.ticktick, enabled: false },
        notion: { ...requested.notion, enabled: false }
    };
    const preservedProviders = [];

    for (const provider of ["ticktick", "notion"])
    {
        // A provider whose last sync definitively failed stays retryable:
        // saving again with it selected re-dispatches it instead of
        // preserving the failed state forever. Successful, queued and
        // in-flight states keep the original preserve semantics so an
        // ordinary re-save never duplicates a Notion page or TickTick task.
        const providerState = toPlainObject(integrations[provider]);
        const lastSyncFailed = previous[provider].enabled &&
            providerState.status === "failed" && !providerState.claim;

        if (previous[provider].enabled && !lastSyncFailed)
        {
            effectiveDestinations[provider] = previous[provider];
            preservedProviders.push(provider);
        }
        else if (requested[provider].enabled)
        {
            dispatchDestinations[provider] = requested[provider];
        }
        else if (lastSyncFailed)
        {
            // Failed before and not selected this time: keep it as-is.
            effectiveDestinations[provider] = previous[provider];
            preservedProviders.push(provider);
        }
    }

    return { effectiveDestinations, dispatchDestinations, preservedProviders };
};

const createContent = async payload =>
{
    const session = await mongoose.startSession();
    let prepared;

    try
    {
        const
        {
            userId,
            title,
            url,
            rawText,
            user_input,
            use_tagsAi,
            use_quiz,
            use_summaryAi,
            mergeSummaryWithContent
        } = payload;

        // Validate updateExisting.
        if (
            payload.updateExisting !== undefined && typeof payload.updateExisting !== "boolean"
        )
        {
            throw invalidDestination(
                "updateExisting must be a boolean"
            );
        }

        validateContentInput({ userId, title, rawText });

        const contentUrl = typeof url === "string" ?
            url.trim() :
            url;

        if (
            payload.updateExisting === true && (!contentUrl || typeof contentUrl !== "string")
        )
        {
            throw invalidDestination(
                "A URL is required to update existing content"
            );
        }

        const user = await requireContentOwner(userId);
        const requestedDestinations = contentDestinations(payload);
        // Search only inside the authenticated user's records.
        const existingContent =
            payload.updateExisting === true ?
            await Content.findOne({ userId, url: contentUrl }).select(
                "+integrations.ticktick.claim +integrations.notion.claim"
            ) :
            null;
        let destinations = requestedDestinations;
        let dispatchDestinations = requestedDestinations;
        let preservedProviders = [];

        if (existingContent)
        {
            if (isProviderSyncInProgress(existingContent))
            {
                const error = new Error(
                    "Provider synchronization is in progress. Try again after it finishes."
                );

                error.statusCode = 409;

                throw error;
            }

            const plan = buildExistingUpdatePlan(
                existingContent,
                requestedDestinations
            );

            destinations = plan.effectiveDestinations;
            dispatchDestinations = plan.dispatchDestinations;
            preservedProviders = plan.preservedProviders;
        }

        await verifySelectedDestinations(
            userId,
            user,
            dispatchDestinations
        );

        // Save verified metadata for newly selected providers.
        for (const provider of ["ticktick", "notion"])
        {
            if (dispatchDestinations[provider].enabled)
            {
                destinations[provider] = dispatchDestinations[provider];
            }
        }

        const hasUserInput = typeof user_input === "string";
        const { listName, tags } = prepareContentInput(user_input);
        const aiFlags = { useTagsAi: payload.destinations ? false : use_tagsAi, useSummaryAi: false, useQuiz: use_quiz };

        prepared = await summaries.prepare(
        {
            userId,
            rawText,
            existing: existingContent,
            language: user.aiOutputLanguage
        });

        const { finalTags, quiz } = await applyAiToContent(
        {
            rawText,
            tags,
            ...aiFlags,
            generated: prepared.aiData
        });
        const summary = prepared.summary;

        if (quiz)
        {
            validateQuizObject(quiz);
        }

        const options = buildContentOptions({ ...aiFlags, mergeSummaryWithContent });

        options.useSummaryAi = existingContent ? existingContent.options?.useSummaryAi === true : true;
        options.includeInWeeklyEmail = existingContent ? existingContent.options?.includeInWeeklyEmail === true : payload.includeInWeeklyEmail !== false;

        const images = imageIntent(payload);

        session.startTransaction();

        let content;

        if (existingContent)
        {
            // Read again inside the transaction so a concurrent provider claim
            // cannot be overwritten by a document read before AI/network work.
            const current = await Content.findOne({ _id: existingContent._id, userId, url: contentUrl }).session(session).select("+integrations.ticktick.claim +integrations.notion.claim");

            if (!current ||
                isProviderSyncInProgress(current) ||
                String(current.updatedAt) !== String(existingContent.updatedAt) ||
                JSON.stringify(current.integrations) !== JSON.stringify(existingContent.integrations))
            {
                const error = new Error("The saved content changed. Reload it before saving again.");

                error.statusCode = 409;

                throw error;
            }

            // UPDATE existing Knowvia record.
            content = current;
            content.title = title;
            content.url = contentUrl;
            content.normalizedUrl = normalizedSavedUrl(contentUrl);
            content.rawText = rawText;

            // Update list only when a list was explicitly provided.
            if (
                hasUserInput && /~[^\s#]+/.test(user_input)
            )
            {
                content.listName = listName;
            }
            // The extension sends the complete selected tag list.
            // Replace the old list instead of appending removed tags.
            if (hasUserInput)
            {
                content.tags = finalTags;
            }
            else if (aiFlags.useTagsAi && finalTags.length)
            {
                content.tags = normalizeTags([...(content.tags || []), ...finalTags]);
            }
            if (summary !== null)
            {
                content.summary = summary;
            }
            if (quiz)
            {
                content.quiz = quiz;
            }

            content.options = options;
            // Keep previously selected external copies unchanged.
            content.destinations = destinations;

            // Initialize only newly selected TickTick.
            const newIntegrationStates =
                buildInitialIntegrationStates(dispatchDestinations);

            if (newIntegrationStates.ticktick)
            {
                content.set(
                    "integrations.ticktick",
                    newIntegrationStates.ticktick
                );
            }
        }
        else
        {
            // CREATE a new Knowvia record.
            content = await createContentDocument(
            {
                session,
                userId,
                title,
                url: contentUrl,
                rawText,
                listName,
                tags: finalTags,
                summary,
                quiz,
                options,
                destinations,
                integrations: buildInitialIntegrationStates(destinations)
            });
        }
        // Append newly uploaded images without replacing old ones.
        if (images)
        {
            const previousImages = content.images ? [...content.images] : [];
            const previousNotionSetting =
                content.imageNotionIncluded !== false;

            if (
                previousImages.length && images.notion !== previousNotionSetting
            )
            {
                const error = new Error(
                    "New images must use the same Notion inclusion setting as previously saved images."
                );

                error.statusCode = 409;

                throw error;
            }

            content.imageRetention = Boolean(
                content.imageRetention || images.retain
            );
            content.imageNotionIncluded = previousImages.length ?
                previousNotionSetting :
                images.notion;

            const attachedImages = await imageAssets.attach(
            {
                userId,
                contentId: content._id,
                intent: images,
                notion: images.notion,
                session
            });

            content.images = [...previousImages, ...attachedImages];
        }
        // Existing records must always be saved.
        // New records are already created inside the transaction.
        if (existingContent || images)
        {
            await content.save({ session });
        }

        queueSync(content, dispatchDestinations);

        if (!existingContent && user.aiOutputLanguage)
        {
            content.aiOutputLanguage = user.aiOutputLanguage;
        }

        await content.save({ session });
        await summaries.finish(prepared, content, session);
        await session.commitTransaction();
        // Dispatch only new external destinations.
        // This works with the original dispatcher without changing its API.
        postContentCreationService.runPostCreationTasks({ content: { _id: content._id, userId: content.userId, destinations: dispatchDestinations } });

        const result = {
            content,
            syncStatus: contentSyncStatus(content),
            ai: { summary: prepared.summary, tags: finalTags, quiz },
            summaryLimitReached: prepared.limited === true,
            ...(prepared.limited ?
            {
                message: `Saved. You used your ${free.summariesPerMonth} summaries this month. They reset on the 1st. Upgrade to Pro for unlimited summaries.`
            } : {})
        };

        // Include update metadata only for explicit update requests.
        // Preserve the legacy response shape for ordinary saves.
        if (payload.updateExisting === true)
        {
            Object.assign(
                result,
                {
                    updatedExisting: Boolean(existingContent),
                    preservedProviders,
                    providerCopiesUnchanged: preservedProviders.length > 0
                });
        }

        return result;
    }
    catch (error)
    {
        if (session.inTransaction())
        {
            await session.abortTransaction();
        }

        console.error(
            "[CONTENT] Create/Update error:",
            error.statusCode || 500
        );

        throw error;
    }
    finally
    {
        await summaries.release(prepared).catch(() => console.error("[SUMMARY] Reservation cleanup deferred"));

        try
        {
            await session.endSession();
        }
        catch
        {
            console.error(
                "[CONTENT] Session cleanup needs attention"
            );
        }
    }
};

export default { createContent };
