import express from 'express';
import * as contentControl from '../Controllers/contentControl.js';
import * as integrationControl from '../Controllers/contentIntegrationControl.js';
import { asyncHandler } from '../middleware/errorMiddleware.js';
import requireAuth from '../middleware/requireAuth.js';

const router = express.Router();

router.get("/:contentId/sync-status", requireAuth, asyncHandler(integrationControl.getSyncStatus));

router.post("/:contentId/sync/ticktick", requireAuth, asyncHandler(integrationControl.syncTickTick));

router.route("/").post(asyncHandler(contentControl.createContent));

router.get("/projects", requireAuth, asyncHandler(integrationControl.listProjects));

router.post("/projects", requireAuth, asyncHandler(integrationControl.createProject));

router.get("/tags", requireAuth, asyncHandler(contentControl.getUserTags));

router.get(
    "/saved",
    requireAuth,
    asyncHandler(contentControl.getSavedByUrl)
);

router.post(
    "/suggestions",
    requireAuth,
    asyncHandler(contentControl.getTagSuggestions)
);

router.get("/user/:userId", asyncHandler(contentControl.getContentByUserId));

export default router;
