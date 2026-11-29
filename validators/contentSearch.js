export const SEARCH_DEFAULT_LIMIT = 20;

export const SEARCH_MAX_LIMIT = 50;

export const SEARCH_MAX_QUERY_LENGTH = 200;

const invalidSearch = message => Object.assign(new Error(message), { statusCode: 400 });

export function contentSearch(query = {}, { maxQueryLength = SEARCH_MAX_QUERY_LENGTH } = {})
{
    if (!query ||
        typeof query !== "object" ||
        Array.isArray(query) ||
        Object.keys(query).some(key => !["q", "limit"].includes(key)))
    {
        throw invalidSearch("Search accepts only q and limit.");
    }
    if (typeof query.q !== "string" || query.q.length > 4096 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(query.q))
    {
        throw invalidSearch("q must be text containing search words.");
    }

    const q = query.q.replace(/\s+/gu, " ").trim();

    if (!q || Array.from(q).length > maxQueryLength)
    {
        throw invalidSearch(`Enter search words, up to ${maxQueryLength} characters.`);
    }

    // This UI offers keywords, not Mongo phrase/negation operators or query objects.
    const words = q.match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu);

    if (!words)
    {
        throw invalidSearch("Enter at least one word or number to search.");
    }

    let limit = SEARCH_DEFAULT_LIMIT;

    if (query.limit !== undefined)
    {
        if (typeof query.limit !== "string" || !/^[1-9]\d*$/.test(query.limit))
        {
            throw invalidSearch("limit must be an integer from 1 to 50.");
        }

        limit = Number(query.limit);

        if (!Number.isSafeInteger(limit) || limit > SEARCH_MAX_LIMIT)
        {
            throw invalidSearch("limit must be an integer from 1 to 50.");
        }
    }

    return {
        q,
        words,
        searchText: words.join(" "),
        limit
    };
}
