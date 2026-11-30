import { imageError, imageId, imageLimits } from "../services/imageConfig.js";

export function validateImageMetadata(input)
{
    if (!input ||
        typeof input !== "object" ||
        Array.isArray(input) ||
        Object.keys(input).some(key => !["filename", "size", "mimeType"].includes(key)) ||
        typeof input.filename !== "string" ||
        !input.filename.trim() ||
        input.filename.length > 180 ||
        /[\x00-\x1f\x7f/\\]/.test(input.filename) ||
        !imageLimits.types.includes(input.mimeType) ||
        !Number.isSafeInteger(input.size) ||
        input.size < 1 ||
        input.size > imageLimits.sizeLimit)
    {
        throw imageError("Choose a PNG, JPEG, WebP or GIF image up to 5 MiB with a valid filename.");
    }

    return { filename: input.filename.trim(), size: input.size, mimeType: input.mimeType };
}

export function imageIntent(payload)
{
    if (payload.images === undefined)
    {
        return null;
    }

    const input = payload.images;

    if (!input ||
        typeof input !== "object" ||
        Array.isArray(input) ||
        Object.keys(input).some(key => !["uploadIds", "retain", "notion"].includes(key)) ||
        input.notion !== undefined &&
        typeof input.notion !== "boolean" ||
        input.retain !== undefined &&
        typeof input.retain !== "boolean" ||
        !Array.isArray(input.uploadIds) ||
        !input.uploadIds.length ||
        input.uploadIds.length > imageLimits.maximum ||
        input.uploadIds.some(id => !imageId(id)) ||
        new Set(input.uploadIds.map(id => id.toLowerCase())).size !== input.uploadIds.length)
    {
        throw imageError("Invalid image selection or retention choice.");
    }

    const notion = input.notion ?? payload.destinations?.notion?.enabled === true;
    const retain = input.retain ?? true;

    if (notion && payload.destinations?.notion?.enabled !== true)
    {
        throw imageError("Select Notion before including images there.");
    }
    if (!retain && !notion)
    {
        throw imageError("Choose Notion or keep a copy of the images in Knowvia.");
    }

    return { retain, notion, uploadIds: input.uploadIds.map(id => id.toLowerCase()) };
}
