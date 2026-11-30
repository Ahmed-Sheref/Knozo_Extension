import sessions from "../services/webSessionService.js";
import { getWebConfig, readWebCookie } from "../auth/webSecurity.js";

export function createRequireWebSession({ sessionService = sessions, config = getWebConfig } = {})
{
    return async (req, res, next) =>
    {
        let stage = "configuration";

        try
        {
            const settings = config();

            stage = "reading session cookie";

            const token = readWebCookie(req, settings.sessionCookie);

            stage = "resolving user session";

            const user = await sessionService.resolve(token);

            if (!user)
            {
                return res.status(401).json({ status: "error", message: "Sign in to view your saved content." });
            }

            req.webUser = user;
            req.webSessionToken = token;
            req.webConfig = settings;

            return next();
        }
        catch (error)
        {
            console.error(
                "[WEB SESSION] Middleware failed",
                {
                    stage,
                    path: req.path,
                    name: typeof error?.name === "string" ? error.name : "Error",
                    code: typeof error?.code === "string" || Number.isFinite(error?.code) ?
                        error.code : null,
                    message: 'Session resolution unavailable'
                });

            return res.status(503).json({ status: "error", message: "Web sign-in is temporarily unavailable." });
        }
    };
}

export default createRequireWebSession();
