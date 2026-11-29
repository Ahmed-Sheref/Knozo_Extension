import Content from "../Models/Content.js";
import { normalizedSavedUrl } from "../utils/normalizedSavedUrl.js";
import contentService from "../services/contentService.js";
import { suggestContentTags } from "../ai/generativeAI.js";

const createContent = async (req, res) =>
{
    try
    {
        const result = await contentService.createContent({ ...req.body, userId: req.user.userId });

        return res.status(201).json({ status: "success", data: result });
    }
    catch (error)
    {
        return res.status(error.statusCode || 500).json(
        {
            status: "error",
            message: error.statusCode && error.statusCode < 500 ? error.message : "Content save failed",
            ...(typeof error.code === "string" && /^NOTION_[A-Z_]+$/.test(error.code) ? { code: error.code } : {})
        });
    }
};

const getContentByUserId = async (req, res) =>
{
    try
    {
        const { userId } = req.params;
        const authenticatedUserId = req.user.userId;

        if (!userId || typeof userId !== "string" || userId.trim() === "")
        {
            return res.status(400).json({ status: "error", message: "userId is required and must be a non-empty string" });
        }
        if (userId !== authenticatedUserId)
        {
            return res.status(403).json({ status: "error", message: "You are not allowed to access this user's content" });
        }

        const contents = await Content.find({ userId: authenticatedUserId }).sort({ createdAt: -1 }).select("-__v");

        return res.status(200).json({ status: "success", data: contents, count: contents.length });
    }
    catch (error)
    {
        console.error("[CONTENT] Content lookup failed");

        return res.status(500).json({ status: "error", message: "Saved content lookup failed" });
    }
};

const getUserTags = async (req, res) =>
{
    const tags = await Content.distinct(
        "tags", { userId: req.user.userId }
    );

    tags.sort((firstTag, secondTag) =>
    {
        return firstTag.localeCompare(secondTag);
    });

    return res.status(200).json({ status: "success", data: tags, count: tags.length });
};

const getSavedByUrl = async (req, res) =>
{
    const url = typeof req.query.url === "string" ?
        req.query.url.trim() :
        "";

    if (!url || url.length > 2048)
    {
        return res.status(400).json({ status: "error", message: "A valid URL is required" });
    }

    let parsedUrl;

    try
    {
        parsedUrl = new URL(url);
    }
    catch
    {
        return res.status(400).json({ status: "error", message: "Invalid URL" });
    }

    if (!["http:", "https:"].includes(parsedUrl.protocol) || parsedUrl.username || parsedUrl.password)
    {
        return res.status(400).json({ status: "error", message: "Only HTTP and HTTPS URLs are supported" });
    }

    try
    {
        const saved = await Content.findOne({ userId: req.user.userId, $or: [{ normalizedUrl: normalizedSavedUrl(url) }, { url }] }).sort({ updatedAt: -1, createdAt: -1 }).select("_id createdAt updatedAt").lean();

        res.set("Cache-Control", "no-store");

        return res.status(200).json(
        {
            status: "success",
            data: saved ? { id: String(saved._id), createdAt: saved.createdAt, updatedAt: saved.updatedAt } : null
        });
    }
    catch (error)
    {
        console.error("[CONTENT] Saved URL lookup failed");

        return res.status(500).json({ status: "error", message: "Saved content lookup failed" });
    }
};

const getTagSuggestions = async (req, res) =>
{
    const rawText = req.body?.rawText;

    if (typeof rawText !== "string" || !rawText.trim())
    {
        return res.status(400).json({ status: "error", message: "Article text is required" });
    }
    if (rawText.length > 100000)
    {
        return res.status(400).json({ status: "error", message: "Article text is too long" });
    }

    try
    {
        const tags = await suggestContentTags(rawText);

        res.set("Cache-Control", "no-store");

        return res.status(200).json({ status: "success", data: tags });
    }
    catch
    {
        return res.status(503).json({ status: "error", message: "AI tag suggestions are temporarily unavailable" });
    }
};

export
{
    createContent,
    getContentByUserId,
    getUserTags,
    getSavedByUrl,
    getTagSuggestions
};
