import express from "express";
import rateLimit from "express-rate-limit";
import { fileURLToPath } from "node:url";
import webAuth from "../services/webAuthService.js";
import sessions from "../services/webSessionService.js";
import contents from "../services/webContentService.js";
import webSearch from "../services/webSearchService.js";
import webAsk from "../services/webAskService.js";
import ticktickProjectService from "../services/ticktickProjectService.js";
import notionDestinationService from "../services/notionDestinationService.js";
import { createRequireWebSession } from "../middleware/requireWebSession.js";
import { getWebConfig, readWebCookie, setWebCookie, equalWebValue, WEB_OAUTH_SECONDS, WEB_SESSION_SECONDS } from "../auth/webSecurity.js";
import { createBillingRouter } from "./billingRoute.js";
import { createWeeklyRouter } from "./weeklyRoute.js";
import weeklyEmail from "../services/weeklyEmailService.js";
import aiPreferences from '../services/aiPreferencesService.js';

const webDirectory = fileURLToPath(new URL("../web/", import.meta.url));

const brandDirectory = fileURLToPath(new URL("../extension/assets/", import.meta.url));

const brandAssets = new Set(["knozo-wordmark.png", "knowvia-approved-wordmark.png", "knowvia-wordmark-dark.svg", "knowvia-mark.svg", "header-bg.svg", "header-bg-dark.svg", "knozo-wordmark.svg", "knozo-wordmark-dark.svg", "knozo-mark.svg", "knozo-mark-light.svg", "stardust.svg", "knozo-dashboard.png", "gmail.png", "notion.png", "ticktick.png", "engrave-corner.svg", "bricolage-grotesque.woff2"]);

export function createWebRouter(
{
    authService = webAuth,
    sessionService = sessions,
    contentService = contents,
    searchService = webSearch,
    askService = webAsk,
    ticktickProjects = ticktickProjectService,
    notionDestinations = notionDestinationService,
    config = getWebConfig,
    billingService,
    weeklyServices = {},
    preferenceService = aiPreferences
} = {})
{
    const router = express.Router();
    const requireSession = createRequireWebSession({ sessionService, config });
    const loginLimiter = rateLimit(
    {
        windowMs: 15 * 60 * 1000,
        limit: 30,
        standardHeaders: true,
        legacyHeaders: false
    });
    const askLimiter = rateLimit(
    {
        windowMs: 15 * 60 * 1000,
        limit: 20,
        standardHeaders: true,
        legacyHeaders: false
    });

    router.get('/weekly-preview', requireSession, async (req, res) =>
    {
        try
        {
            const preview = await (weeklyServices.emailService || weeklyEmail).preview(req.webUser.userId);

            res.set(
            {
                'Cache-Control': 'no-store',
                'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; base-uri 'none'; frame-ancestors 'self'; form-action 'none'; sandbox"
            });
            res.type('html').send(preview.html);
        }
        catch
        {
            res.status(503).type('text/plain').send('Your preview is unavailable. Please try again.');
        }
    });
    router.get('/api/ai-preferences', requireSession, async (req, res, next) =>
    {
        try
        {
            res.json({ status: 'success', data: await preferenceService.get(req.webUser.userId) });
        }
        catch (error)
        {
            next(error);
        }
    });
    router.post('/api/ai-preferences', requireSession, express.json({ limit: '2kb' }), async (req, res, next) =>
    {
        if (req.get('Origin') !== req.webConfig.origin || !equalWebValue(req.get('X-CSRF-Token'), req.webUser.csrfToken))
        {
            return res.sendStatus(403);
        }

        try
        {
            res.json({ status: 'success', data: await preferenceService.update(req.webUser.userId, req.body) });
        }
        catch (error)
        {
            next(error);
        }
    });
    router.use((req, res, next) =>
    {
        res.set(
        {
            "Cache-Control": "no-store",
            "Referrer-Policy": "no-referrer",
            "X-Content-Type-Options": "nosniff",
            "X-Frame-Options": "DENY",
            "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; connect-src 'self'; img-src 'self' https://www.google.com; frame-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
        });
        next();
    });
    router.use("/api/billing", createBillingRouter(
    {
        service: billingService,
        authenticate: requireSession,
        userId: req => req.webUser.userId,
        protect: (req, res, next) =>
        {
            if (req.get("Origin") !== req.webConfig.origin || !equalWebValue(req.get("X-CSRF-Token"), req.webUser.csrfToken))
            {
                return res.status(403).json({ status: "error", message: "Invalid billing request." });
            }

            return next();
        }
    }));
    router.use("/api", createWeeklyRouter(
    {
        ...weeklyServices,
        authenticate: requireSession,
        owner: req => req.webUser.userId,
        verifiedEmail: req => req.webUser.verifiedEmail,
        protect: (req, res, next) => req.get("Origin") === req.webConfig.origin && equalWebValue(req.get("X-CSRF-Token"), req.webUser.csrfToken) ? next() : res.status(403).json({ status: "error", message: "Refresh the page and try again." })
    }));
    router.get("/unsubscribe", async (req, res) =>
    {
        const service = weeklyServices.emailService || weeklyEmail;

        if (!service.validUnsubscribe(req.query.token))
        {
            return res.status(400).type('text/plain').send('This link is invalid or expired.');
        }

        res.type('html').send(`<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>Weekly email</title><h1>Turn off weekly email?</h1><form method="post" action="/web/unsubscribe?token=${encodeURIComponent(req.query.token)}"><button type="submit">Confirm unsubscribe</button></form></html>`);
    });
    router.post('/unsubscribe', express.urlencoded({ extended: false, limit: '8kb' }), async (req, res) =>
    {
        const service = weeklyServices.emailService || weeklyEmail;
        const success = await service.unsubscribe(req.query.token);

        res.status(success ? 200 : 400).type('text/plain').send(success ? 'Weekly email turned off. You can turn it on again in Settings.' : 'This link is invalid or expired.');
    });
    router.get("/auth/google", loginLimiter, async (req, res) =>
    {
        try
        {
            const settings = config();
            const result = await authService.begin(settings, req.query.returnTo);

            setWebCookie(res, settings, settings.oauthCookie, result.browser, WEB_OAUTH_SECONDS);
            res.redirect(result.url);
        }
        catch
        {
            res.status(503).json({ status: "error", message: "Web login is unavailable. Check the web OAuth configuration." });
        }
    });
    router.get("/auth/google/callback", loginLimiter, async (req, res) =>
    {
        try
        {
            const settings = config();
            const result = await authService.complete(
            {
                query: req.query,
                browser: readWebCookie(req, settings.oauthCookie),
                config: settings,
                previousToken: readWebCookie(req, settings.sessionCookie)
            });

            setWebCookie(res, settings, settings.oauthCookie, "", 0);

            if (result.error)
            {
                res.redirect(`/web/?auth=${result.error === "account_not_linked" ? "account_not_linked" : "login_failed"}`);

                return;
            }

            setWebCookie(res, settings, settings.sessionCookie, result.token, WEB_SESSION_SECONDS);
            res.redirect(result.returnTo || "/web/");
        }
        catch
        {
            // Never log OAuth errors, query strings, cookies or credential payloads.
            res.redirect("/web/?auth=login_failed");
        }
    });
    router.get("/api/session", requireSession, (req, res) =>
    {
        res.json({ status: "success", data: { csrfToken: req.webUser.csrfToken } });
    });
    router.get("/api/me", requireSession, (req, res) =>
    {
        const { name = null, email = null } = req.webUser.profile || {};
        const label = name || email;

        res.json(
        {
            status: "success",
            data: { name, email, initial: label ? Array.from(label)[0].toLocaleUpperCase() : null }
        });
    });
    router.get("/api/search", requireSession, async (req, res) =>
    {
        try
        {
            const data = await searchService.search(req.webUser.userId, req.query);

            return res.json({ status: "success", data });
        }
        catch (error)
        {
            const invalid = error.statusCode === 400;

            return res.status(invalid ? 400 : 503).json({ status: "error", message: invalid ? error.message : "Search is unavailable. Try again." });
        }
    });
    router.post("/api/ask", requireSession, askLimiter, express.json(), async (req, res) =>
    {
        try
        {
            const data = await askService.ask(req.webUser.userId, req.body);

            return res.json({ status: "success", data });
        }
        catch (error)
        {
            if (error.code === "ASK_LIMIT_REACHED")
            {
                return res.status(402).json({ status: "error", code: error.code, message: error.message });
            }
            if (error.code === 'ASK_RETRIEVAL_UNAVAILABLE')
            {
                return res.status(503).json({ status: 'error', code: error.code, message: 'Meaning search is unavailable. Try again shortly.' });
            }

            const invalid = error.statusCode === 400;

            return res.status(invalid ? 400 : 503).json({ status: "error", message: invalid ? error.message : "Ask is unavailable. Try again." });
        }
    });
    router.get("/api/library", requireSession, async (req, res) =>
    {
        try
        {
            const data = await contentService.page(req.webUser.userId, req.query);

            return res.json({ status: "success", data });
        }
        catch (error)
        {
            const invalid = error.statusCode === 400;

            return res.status(invalid ? 400 : 503).json({ status: "error", message: invalid ? error.message : "Your library is unavailable. Try again." });
        }
    });
    router.get("/api/home", requireSession, async (req, res) =>
    {
        let snapshot;

        try
        {
            snapshot = await contentService.homeSnapshot(req.webUser.userId);
        }
        catch (error)
        {
            console.error("[WEB HOME] Snapshot failed");

            return res.status(503).json({ status: "error", message: "Your home is unavailable. Try again." });
        }

        if (!snapshot)
        {
            console.error("[WEB HOME] Snapshot returned no data");

            return res.status(503).json({ status: "error", message: "Your home is unavailable. Try again." });
        }

        const [ticktick, notion] = await Promise.all([
            ticktickProjects.listProjects(req.webUser.userId).catch(() =>
            {
                return { connected: false };
            }),
            notionDestinations.getSelection({ userId: req.webUser.userId }).catch(() =>
            {
                return { destination: null };
            })
        ]);

        return res.json(
        {
            status: "success",
            data:
            {
                ...snapshot,
                destinations:
                {
                    ticktick:
                    {
                        connected: ticktick?.connected === true,
                        count: Number.isSafeInteger(snapshot.destinationCounts?.ticktick) ? snapshot.destinationCounts.ticktick : null
                    },
                    notion:
                    {
                        connected: notion?.destination != null,
                        count: Number.isSafeInteger(snapshot.destinationCounts?.notion) ? snapshot.destinationCounts.notion : null
                    }
                }
            }
        });
    });
    router.get("/api/contents", requireSession, async (req, res) =>
    {
        if (Object.keys(req.query).length)
        {
            res.status(400).json({ status: "error", message: "This first-page endpoint accepts no query parameters" });

            return;
        }

        try
        {
            const data = await contentService.firstPage(req.webUser.userId);

            res.json({ status: "success", data });
        }
        catch
        {
            res.status(503).json({ status: "error", message: "Your saved content is unavailable. Try again." });
        }
    });
    router.get("/api/contents/:contentId", requireSession, async (req, res) =>
    {
        if (Object.keys(req.query).length)
        {
            return res.status(400).json({ status: "error", message: "This endpoint accepts no query parameters" });
        }

        try
        {
            const data = await contentService.detail(req.webUser.userId, req.params.contentId);

            if (!data)
            {
                return res.status(404).json({ status: "error", message: "Saved content not found" });
            }

            return res.json({ status: "success", data });
        }
        catch
        {
            return res.status(503).json({ status: "error", message: "This saved content is unavailable. Try again." });
        }
    });
    router.post("/api/logout", requireSession, async (req, res) =>
    {
        try
        {
            const settings = config();

            if (req.get("Origin") !== settings.origin || !equalWebValue(req.get("X-CSRF-Token"), req.webUser.csrfToken))
            {
                res.status(403).json({ status: "error", message: "Invalid logout request" });

                return;
            }

            await sessionService.revoke(readWebCookie(req, settings.sessionCookie));
            setWebCookie(res, settings, settings.sessionCookie, "", 0);
            res.json({ status: "success" });
        }
        catch
        {
            res.status(503).json({ status: "error", message: "Sign out could not be confirmed. Try again." });
        }
    });
    router.get("/assets/:filename", (req, res) =>
    {
        if (!brandAssets.has(req.params.filename))
        {
            return res.sendStatus(404);
        }

        return res.sendFile(req.params.filename, { root: brandDirectory, cacheControl: false });
    });
    router.get("/", (req, res) => res.sendFile("index.html", { root: webDirectory, cacheControl: false }));
    router.get("/app.js", (req, res) => res.sendFile("app.js", { root: webDirectory, cacheControl: false }));
    router.get("/styles.css", (req, res) => res.sendFile("styles.css", { root: webDirectory, cacheControl: false }));
    router.get("/billing.js", (req, res) => res.sendFile("billing.js", { root: fileURLToPath(new URL("../extension/", import.meta.url)), cacheControl: false }));
    router.get("/billing.css", (req, res) => res.sendFile("billing.css", { root: fileURLToPath(new URL("../extension/", import.meta.url)), cacheControl: false }));
    router.get("/weekly.js", (req, res) => res.sendFile("weekly.js", { root: webDirectory, cacheControl: false }));
    router.get('/preferences.js', (_req, res) => res.sendFile('preferences.js', { root: webDirectory, cacheControl: false }));
    router.get('/reading.js', (_req, res) => res.sendFile('reading.js', { root: webDirectory, cacheControl: false }));
    router.get("/billing-web.js", (req, res) => res.sendFile("billing-web.js", { root: webDirectory, cacheControl: false }));

    return router;
}

export default createWebRouter();
