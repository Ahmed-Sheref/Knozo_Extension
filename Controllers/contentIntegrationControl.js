import contentSyncStatusService from "../services/contentSyncStatusService.js";
import ticktickContentService from "../services/ticktickContentService.js";
import ticktickProjectService from "../services/ticktickProjectService.js";

export const getSyncStatus = async (req, res) =>
{
    res.set("Cache-Control", "no-store");
    try
    {
        const data = await contentSyncStatusService.getStatus(
        {
            userId: req.user.userId,
            contentId: req.params.contentId
        });
        return res.json(
        {
            status: "success",
            data
        });
    }
    catch (error)
    {
        const status = [400, 404].includes(error.statusCode) ? error.statusCode : 503;
        return res.status(status).json(
        {
            status: "error",
            message: status === 503 ? "Synchronization status is unavailable" : error.message
        });
    }
};

export const syncTickTick = async (req, res) =>
{
    res.set("Cache-Control", "no-store");
    if (req.body != null && (typeof req.body !== "object" || Array.isArray(req.body) || Object.keys(req.body).length))
        return res.status(400).json(
        {
            status: "error",
            message: "This endpoint accepts no provider options"
        });
    try
    {
        const data = await ticktickContentService.syncContent(
        {
            userId: req.user.userId,
            contentId: req.params.contentId
        });
        return res.json(
        {
            status: "success",
            data
        });
    }
    catch (error)
    {
        const known = /^(TICKTICK_|CONTENT_NOT_FOUND)/.test(error?.code || "");
        return res.status(known ? error.statusCode : 503).json(
        {
            status: "error",
            code: known ? error.code : "TICKTICK_SYNC_FAILED",
            message: known ? error.message : "TickTick synchronization could not be confirmed"
        });
    }
};

export const listProjects = async (req, res) => {
    const projects = await ticktickProjectService.listProjects(req.user.userId);
    if (!projects.connected) return res.status(401).json({ status: "error", message: "TickTick account is not connected" });
    res.json({ status: "success", data: projects.data });
};

export const createProject = async (req, res, next) => {
    try {
        const projectName = req.body.name?.trim();
        if (!projectName) return res.status(400).json({ status: "error", message: "Project name is required" });
        const project = await ticktickProjectService.createProject(req.user.userId, projectName);
        if (!project.connected) return res.status(401).json({ status: "error", message: "TickTick account is not connected" });
        return res.status(201).json({ status: "success", data: project.data });
    } catch (error) { next(error); }
};
