import express from "express";
import requireAuth from "../middleware/requireAuth.js";
import notionLinkService from "../services/notionLinkService.js";

const errors = {
    INVALID_LINK_PARAMETERS: [400, "Invalid or unauthorized linking parameters"],
    INVALID_LINK_STATE: [400, "Invalid, expired, or already used linking state"],
    NOTION_LINK_CANCELLED: [400, "Notion authorization was not completed; start again"],
    GOOGLE_IDENTITY_REQUIRED: [403, "A Google-backed application account is required"],
    LINK_USER_NOT_FOUND: [401, "Application user no longer exists"],
    NOTION_ACCOUNT_CONFLICT: [409, "Notion identity conflict; no connection was replaced"],
    NOTION_OAUTH_FAILED: [502, "Notion authorization code exchange failed"],
    NOTION_LINK_UNAVAILABLE: [503, "Notion linking is not configured correctly"],
    TOKEN_ENCRYPTION_UNAVAILABLE: [503, "Provider token encryption is not configured correctly"]
};

export const createNotionLinkRouter = ({ service = notionLinkService, authenticate = requireAuth } = {}) =>
{
    const router = express.Router();

    router.use((req, res, next) =>
    {
        res.set("Cache-Control", "no-store");
        res.set("Pragma", "no-cache");
        res.set("Referrer-Policy", "no-referrer");
        next();
    });

    const respondError = (res, error) =>
    {
        const known = Object.hasOwn(errors, error?.code);
        const code = known ? error.code : "NOTION_LINK_FAILED";
        const [status, message] = known ?
            errors[code] : [500, "Notion linking failed"];

        // Log only safe error codes and status, never tokens or callback data.
        console.error("[NOTION LINK] Controlled failure", { code, status });

        return res.status(status).json({ status: "error", message });
    };

    const respondCallbackPage = res =>
    {
        return res.status(400).type("html").send('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Knozo</title></head><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#f6f7f4;color:#1a1e1b;font-family:system-ui,sans-serif"><main style="max-width:340px;text-align:center;padding:24px"><h1 style="font-size:20px;margin:0 0 8px">The connection didn&#39;t complete</h1><p style="margin:0;line-height:1.5">Close this window, then start the connection again from the Knozo extension.</p></main></body></html>');
    };

    router.post("/link", authenticate, async (req, res) =>
    {
        try
        {
            const data = await service.startLink(
            {
                userId: req.user.userId,
                redirectUri: req.body?.redirect_uri,
                clientNonce: req.body?.client_nonce
            });

            return res.status(200).json({ status: "success", data });
        }
        catch (error)
        {
            return respondError(res, error);
        }
    });
    router.get("/callback", async (req, res) =>
    {
        try
        {
            const result = await service.completeLink({ state: req.query.state, code: req.query.code, providerError: req.query.error });

            return res.redirect(result.redirectUrl);
        }
        catch (error)
        {
            // A failure with a validated redirect goes back to the extension
            // with a safe reason code; anything else gets a readable page,
            // never raw JSON in the browser window.
            const code = Object.hasOwn(errors, error?.code) ? error.code : 'NOTION_LINK_FAILED';

            console.error('[NOTION LINK] Callback failure', { code });

            if (typeof error?.redirectUrl === "string")
            {
                return res.redirect(error.redirectUrl);
            }

            return respondCallbackPage(res);
        }
    });
    router.get("/status", authenticate, async (req, res) =>
    {
        try
        {
            return res.json({ status: "success", data: await service.getStatus({ userId: req.user.userId }) });
        }
        catch (error)
        {
            return respondError(res, error);
        }
    });

    return router;
};

export default createNotionLinkRouter();
