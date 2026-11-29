import WebSession from "../Models/WebSession.js";
import User from "../Models/User.js";
import { WEB_SESSION_SECONDS, hashWebToken, randomWebToken, validWebToken, webCsrfToken } from "../auth/webSecurity.js";

const cleanText = (value, max) => typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null;

export function createWebSessionService({ Session = WebSession, Users = User, now = () => new Date() } = {})
{
    const create = async (userId, profile = {}) =>
    {
        const token = randomWebToken();

        await Session.create(
        {
            tokenHash: hashWebToken(token),
            userId,
            displayName: cleanText(profile?.name, 120),
            email: cleanText(profile?.email, 254),
            expiresAt: new Date(now().getTime() + WEB_SESSION_SECONDS * 1000)
        });

        return token;
    };

    const resolve = async token =>
    {
        if (!validWebToken(token))
        {
            return null;
        }

        // TTL deletion is asynchronous, so expiry is enforced on every read.
        const session = await Session.findOne({ tokenHash: hashWebToken(token), expiresAt: { $gt: now() } });

        if (!session)
        {
            return null;
        }

        const user = await Users.findOne({ userId: session.userId }).select("userId email");

        if (!user)
        {
            return null;
        }

        return {
            userId: user.userId,
            verifiedEmail: cleanText(session.email, 254),
            csrfToken: webCsrfToken(token),
            profile:
            {
                name: cleanText(session.displayName, 120),
                email: cleanText(session.email, 254) || cleanText(user.email, 254)
            }
        };
    };

    const revoke = async token =>
    {
        if (validWebToken(token))
        {
            await Session.deleteOne({ tokenHash: hashWebToken(token) });
        }
    };

    return { create, resolve, revoke };
}

export default createWebSessionService();
