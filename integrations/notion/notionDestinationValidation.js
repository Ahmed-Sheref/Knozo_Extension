import { notionFailure } from "./notionErrors.js";
import { notionId, safeNotionUrl } from "../../validators/notionValidator.js";

const titleText = fragments =>
{
    if (!Array.isArray(fragments))
    {
        return "";
    }

    const text = fragments.slice(0, 100).map(value =>
    {
        if (typeof value?.plain_text === "string")
        {
            return value.plain_text;
        }
        if (typeof value?.text?.content === "string")
        {
            return value.text.content;
        }

        return "";
    });

    return text.join("").trim().slice(0, 500);
};

export const normalizeNotionDestination = resource =>
{
    const pageTitle = resource.properties && typeof resource.properties === "object" ?
        Object.values(resource.properties).find(value => value?.type === "title")?.title : null;
    const title = titleText(resource.object === "page" ? pageTitle : resource.title);

    return {
        id: notionId(resource.id),
        type: resource.object,
        title: title || (resource.object === "page" ? "Untitled page" : "Untitled data source"),
        url: safeNotionUrl(resource.url),
        lastEditedTime: typeof resource.last_edited_time === "string" && Number.isFinite(Date.parse(resource.last_edited_time)) ?
            resource.last_edited_time : null
    };
};

export function validateNotionSearchResponse(data)
{
    if (data.object !== "list" ||
        !Array.isArray(data.results) ||
        data.results.length > 50 ||
        typeof data.has_more !== "boolean" || (
            data.has_more &&
            !notionId(data.next_cursor)) || (
            !data.has_more &&
            data.next_cursor != null))
    {
        throw notionFailure("NOTION_INVALID_RESPONSE");
    }

    for (const resource of data.results)
    {
        if (["page", "data_source"].includes(resource?.object) && !notionId(resource.id))
        {
            throw notionFailure("NOTION_INVALID_RESPONSE");
        }
    }
}

export function assertNotionResource(data, expectedType, expectedId)
{
    if (data.object !== expectedType || notionId(data.id) !== expectedId)
    {
        throw notionFailure("NOTION_INVALID_RESPONSE");
    }
    if (data.in_trash || data.is_archived)
    {
        throw notionFailure("NOTION_DESTINATION_INVALID");
    }
}

export function singleNotionDataSourceId(data)
{
    if (!Array.isArray(data.data_sources) || data.data_sources.length !== 1 || !notionId(data.data_sources[0]?.id))
    {
        throw notionFailure("NOTION_DATABASE_AMBIGUOUS");
    }

    return notionId(data.data_sources[0].id);
}

export function assertNotionDatabaseParent(data, databaseId)
{
    if (notionId(data.parent?.database_id) !== databaseId)
    {
        throw notionFailure("NOTION_INVALID_RESPONSE");
    }
}

export function notionDestinationSchema(data, type)
{
    if (type !== "data_source")
    {
        return { titleProperty: null, tagProperties: [] };
    }

    const properties = data.properties;

    if (!properties || typeof properties !== "object" || Array.isArray(properties))
    {
        throw notionFailure("NOTION_SCHEMA_INVALID");
    }

    const titles = Object.entries(properties).filter(([, value]) => value?.type === "title");

    if (titles.length !== 1 ||
        typeof titles[0][1].id !== "string" ||
        !titles[0][1].id.trim() ||
        titles[0][1].id.length > 200 ||
        !titles[0][0].trim())
    {
        throw notionFailure("NOTION_SCHEMA_INVALID");
    }

    return {
        titleProperty: titles[0][1].id,
        tagProperties: Object.entries(properties).filter(([name, value]) => /^tags?$/i.test(name.trim()) && value?.type === "multi_select" && typeof value.id === "string" && value.id.length > 0 && value.id.length <= 200 && Array.isArray(value.multi_select?.options)).map(([, value]) =>
        {
            return { id: value.id, options: value.multi_select.options };
        })
    };
}
