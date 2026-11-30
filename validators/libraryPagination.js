export const LIBRARY_DEFAULT_LIMIT = 20;

export const LIBRARY_MAX_LIMIT = 50;

const invalidPagination = () => Object.assign(new Error("Use positive integer page and limit values; limit must not exceed 50."), { statusCode: 400 });

export function libraryPagination(query = {})
{
    if (!query ||
        typeof query !== "object" ||
        Array.isArray(query) ||
        Object.keys(query).some(key => !["page", "limit", "destination"].includes(key)))
    {
        throw invalidPagination();
    }

    const positiveInteger = (value, fallback) =>
    {
        if (value === undefined)
        {
            return fallback;
        }
        if (typeof value !== "string" || !/^[1-9]\d*$/.test(value))
        {
            throw invalidPagination();
        }

        const parsed = Number(value);

        if (!Number.isSafeInteger(parsed))
        {
            throw invalidPagination();
        }

        return parsed;
    };

    const page = positiveInteger(query.page, 1);
    const limit = positiveInteger(query.limit, LIBRARY_DEFAULT_LIMIT);
    const skip = (page - 1) * limit;

    if (limit > LIBRARY_MAX_LIMIT || !Number.isSafeInteger(skip))
    {
        throw invalidPagination();
    }

    const destination = query.destination === undefined ? null : query.destination;

    if (destination !== null && !["ticktick", "notion"].includes(destination))
    {
        throw invalidPagination();
    }

    return {
        page,
        limit,
        skip,
        destination
    };
}
