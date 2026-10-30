import Content from "../Models/Content.js";
import contentService from "../services/contentService.js";

const createContent = async (req, res) =>
{
    try
    {
        const result = await contentService.createContent(
        {
            ...req.body,
            userId: req.user.userId
        });

        return res.status(201).json(
        {
            status: "success",
            data: result
        });
    }
    catch (error)
    {
        return res.status(error.statusCode || 500).json(
        {
            status: "error",
            message: error.statusCode && error.statusCode < 500 ? error.message : "Content save failed",
            ...(typeof error.code === "string" && /^NOTION_[A-Z_]+$/.test(error.code) ?
            {
                code: error.code
            } :
            {})
        });
    }
};

const getContentByUserId = async (req, res) =>
{
    try
    {
        const
        {
            userId
        } = req.params;
        const authenticatedUserId = req.user.userId;

        if (!userId || typeof userId !== "string" || userId.trim() === "")
        {
            return res.status(400).json(
            {
                status: "error",
                message: "userId is required and must be a non-empty string"
            });
        }

        if (userId !== authenticatedUserId)
        {
            return res.status(403).json(
            {
                status: "error",
                message: "You are not allowed to access this user's content"
            });
        }

        const contents = await Content.find(
            {
                userId: authenticatedUserId
            })
            .sort(
            {
                createdAt: -1
            })
            .select("-__v");

        return res.status(200).json(
        {
            status: "success",
            data: contents,
            count: contents.length
        });
    }
    catch (error)
    {
        console.error("[CONTENT] Error fetching content by userId:", error.message);

        return res.status(500).json(
        {
            status: "error",
            message: error.message
        });
    }
};

const getUserTags = async (req, res) =>
{
    const tags = await Content.distinct(
        "tags",
        {
            userId: req.user.userId
        }
    );

    tags.sort((firstTag, secondTag) =>
    {
        return firstTag.localeCompare(secondTag);
    });

    return res.status(200).json(
    {
        status: "success",
        data: tags,
        count: tags.length
    });
};

export
{
    createContent,
    getContentByUserId,
    getUserTags
};

