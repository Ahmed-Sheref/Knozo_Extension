import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

export const WEB_SESSION_SECONDS = 14 * 24 * 60 * 60;

export const WEB_OAUTH_SECONDS = 10 * 60;

export const randomWebToken = () => randomBytes(32).toString("base64url");

export const hashWebToken = value => createHash("sha256").update(value).digest("hex");

export const validWebToken = value => typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);

export const webCsrfToken = token => hashWebToken(`knowvia-web-logout:${token}`);

export function equalWebValue(left, right)
{
    if (typeof left !== "string" || typeof right !== "string")
    {
        return false;
    }

    const a = Buffer.from(left);
    const b = Buffer.from(right);

    return a.length === b.length && timingSafeEqual(a, b);
}

// Deliberately explicit: never infer an OAuth origin from Host or forwarded headers.
export function getWebConfig()
{
    const dev = process.env.NODE_ENV !== "production";
    const origin = process.env.WEB_ORIGIN || (dev ? "http://localhost:3000" : undefined);
    const callback = process.env.GOOGLE_WEB_REDIRECT_URI || (origin ? `${origin}/web/auth/google/callback` : undefined);

    try
    {
        const url = new URL(origin);
        const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
        const secure = url.protocol === "https:";

        if (url.origin !== origin ||
            url.username ||
            url.password || (
                !secure &&
                !(url.protocol === "http:" &&
                    local &&
                    process.env.NODE_ENV !== "production")) ||
            callback !== `${origin}/web/auth/google/callback`)
        {
            throw new Error();
        }

        return {
            origin,
            callback,
            secure,
            sessionCookie: secure ? "__Host-knowvia_web" : "knowvia_web_dev",
            oauthCookie: secure ? "__Host-knowvia_web_oauth" : "knowvia_web_oauth_dev"
        };
    }
    catch
    {
        throw new Error("Web login is not configured");
    }
}

export function readWebCookie(req, name)
{
    const pairs = (req.headers.cookie || "").split(";").map(value => value.trim());
    const matches = pairs.filter(value => value.startsWith(`${name}=`));

    if (matches.length !== 1)
    {
        return null;
    }

    const value = matches[0].slice(name.length + 1);

    return validWebToken(value) ? value : null;
}

export function setWebCookie(res, config, name, value, seconds)
{
    res.cookie(name, value,
    {
        httpOnly: true,
        secure: config.secure,
        sameSite: "lax",
        path: "/",
        maxAge: seconds * 1000
    });
}
