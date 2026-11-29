import Content from "../Models/Content.js";
import { answerFromSaves } from "../ai/generativeAI.js";
import webSearch from "./webSearchService.js";
import { askQuestion } from "../validators/askQuestion.js";
import planUsage from "./planUsageService.js";
import aiPreferences from './aiPreferencesService.js';
import { selectAskContext } from '../utils/askContext.js';

export function createWebAskService(
{
    Contents = Content,
    searchService = webSearch,
    answer = answerFromSaves,
    usage = planUsage,
    languageFor = async () => null
} = {})
{
    const ask = async (userId, body) =>
    {
        const question = askQuestion(body);

        if (typeof userId !== "string" || !userId)
        {
            throw new Error("Authenticated owner is required");
        }

        const lease = await usage.reserve(userId, "ask");

        if (!lease)
        {
            throw Object.assign(
                new Error("You used today's Ask AI questions. Try tomorrow or view Pro."),
                {
                    code: "ASK_LIMIT_REACHED",
                    statusCode: 402
                });
        }

        try
        {
            const result = await searchService.search(userId, { q: question, limit: "6" }, { semanticQuota: false });
            const items = Array.isArray(result?.items) ? result.items : [];

            if (!items.length)
            {
                // Word-only retrieval cannot establish absence across languages.
                if (result?.searchMode === 'word')
                {
                    throw Object.assign(
                        new Error('Meaning search is unavailable. Try again shortly.'),
                        {
                            code: 'ASK_RETRIEVAL_UNAVAILABLE',
                            statusCode: 503
                        });
                }

                return { answer: null, sources: [] };
            }

            const ids = items.map(item => item.id);
            const records = await Contents.find({ userId, _id: { $in: ids } }).select(
            {
                title: 1,
                url: 1,
                summary: 1,
                rawText: 1
            }).lean();
            const recordMap = new Map(
                records.map(record => [String(record._id), record])
            );
            const contexts = items.map(item =>
            {
                const record = recordMap.get(String(item.id));

                if (!record)
                {
                    return null;
                }

                return {
                    title: typeof record.title === "string" && record.title.trim() ?
                        record.title : (typeof item.title === "string" ? item.title : "Saved article"),
                    text: selectAskContext(record, question)
                };
            }).filter(context => context && context.text.trim());

            if (!contexts.length)
            {
                return { answer: null, sources: [] };
            }

            const text = await answer(question, contexts, { language: await languageFor(userId) });

            if (typeof text !== 'string' || !text.trim())
            {
                throw new Error('Empty AI response');
            }
            if (!await usage.complete(lease))
            {
                throw new Error('Ask reservation expired');
            }

            return {
                answer: text,
                sources: items.filter(item =>
                {
                    const record = recordMap.get(String(item.id));

                    return record && selectAskContext(record, question).trim();
                }).map(item =>
                {
                    return { id: item.id, title: item.title, url: item.url };
                })
            };
        }
        finally
        {
            await usage.release(lease).catch(() => console.error('[ASK] Reservation cleanup deferred'));
        }
    };

    return { ask };
}

export default createWebAskService({ languageFor: async userId => (await aiPreferences.get(userId)).aiOutputLanguage });
