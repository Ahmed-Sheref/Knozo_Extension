import express from "express";
import rateLimit from "express-rate-limit";
import requireAuth from "../middleware/requireAuth.js";
import picks from "../services/picksService.js";
import preferences from "../services/weeklyPreferencesService.js";
import email from "../services/weeklyEmailService.js";
import reading from '../services/readingStateService.js';
import { validDigestLink } from '../auth/digestLink.js';
import readingPreferences from '../services/readingPreferencesService.js';
import analyticsService from '../services/readingAnalyticsService.js';
import { digestPolicy } from '../config/weeklyDigest.js';

export function createWeeklyRouter(
{
    authenticate = requireAuth,
    protect = (_q, _r, n) => n(),
    owner = req => req.user.userId,
    verifiedEmail = () => null,
    picksService = picks,
    preferencesService = preferences,
    emailService = email,
    readingService = reading,
    readingPreferencesService = readingPreferences,
    analytics = analyticsService
} = {})
{
    const router = express.Router();
    const limiter = rateLimit(
    {
        windowMs: 3600000,
        limit: 5,
        standardHeaders: true,
        legacyHeaders: false,
        message: { status: "error", message: "Please wait before sending another test email." }
    });

    const action = fn => async (req, res) =>
    {
        res.set("Cache-Control", "no-store");

        try
        {
            res.json({ status: "success", data: await fn(req) });
        }
        catch (e)
        {
            const code = [400, 402, 404, 409].includes(e.statusCode) ? e.statusCode : 503;

            res.status(code).json(
            {
                status: "error",
                message: code === 503 ? "Your weekly read is unavailable. Try again later." : e.message
            });
        }
    };

    router.get("/picks", authenticate, action(async req =>
    {
        const [items, prefs] = await Promise.all([picksService.getPicks(owner(req)), preferencesService.get(owner(req))]);

        return { items, minimumAgeDays: digestPolicy().minimumAgeDays, ...prefs };
    }));
    router.post("/picks/:contentId/opened", authenticate, protect, action(req => picksService.opened(owner(req), req.params.contentId).then(() =>
    {
        return { opened: true };
    })));
    router.get("/weekly-preferences", authenticate, action(req => preferencesService.get(owner(req))));
    router.get('/reading-preferences', authenticate, action(req => readingPreferencesService.get(owner(req))));
    router.post('/reading-return', authenticate, protect, action(async req =>
    {
        const week = Math.floor(Date.now() / 604800000);

        await analytics.record({ key: `return:${owner(req)}:${week}`, userId: owner(req), type: 'return' });

        return { recorded: true };
    }));
    router.post('/reading-preferences', authenticate, protect, action(req => readingPreferencesService.update(owner(req), req.body)));
    router.post("/weekly-preferences", authenticate, protect, express.json({ limit: "10kb" }), action(req => preferencesService.update(owner(req), req.body, verifiedEmail(req))));
    router.get('/weekly-email/preview', authenticate, action(req => emailService.preview(owner(req))));
    router.get('/weekly-email/status', authenticate, action(req => emailService.deliveryStatus(owner(req))));
    router.post('/reading/:contentId/:action', authenticate, protect, action(req =>
    {
        if (!['finished', 'snoozed', 'digest_click'].includes(req.params.action) ||
            !req.body ||
            Object.keys(req.body).some(k => !['campaignId', 'signature'].includes(k)))
        {
            throw Object.assign(new Error('Invalid reading request'), { statusCode: 400 });
        }
        if (req.params.action === 'digest_click' && !validDigestLink(req.body.campaignId, req.params.contentId, req.body.signature))
        {
            throw Object.assign(new Error('Invalid reading link'), { statusCode: 400 });
        }

        return readingService.transition(
            owner(req),
            req.params.contentId,
            req.params.action,
            {
                requestId: req.get('Idempotency-Key') || undefined,
                campaignId: req.body.campaignId
            });
    }));
    router.post("/weekly-email/test", authenticate, protect, limiter, action(req => emailService.sendToUser(owner(req), { test: true, requestId: req.get('Idempotency-Key') || undefined })));

    return router;
}
