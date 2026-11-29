import AuthIdentity from "../Models/AuthIdentity.js";
import { testerAllowed } from '../config/runtime.js';
import { safeReadingReturn } from '../auth/digestLink.js';
import User from "../Models/User.js";
import WebOAuthState from "../Models/WebOAuthState.js";
import sessions from "./webSessionService.js";
import { getGoogleAuthUrl, exchangeGoogleCode, verifyGoogleIdentity } from "../auth/googleOAuth.js";
import { WEB_OAUTH_SECONDS, hashWebToken, randomWebToken, validWebToken } from "../auth/webSecurity.js";

export function createWebAuthService(
{
    Identities = AuthIdentity,
    Users = User,
    States = WebOAuthState,
    sessionService = sessions,
    googleUrl = getGoogleAuthUrl,
    exchangeCode = exchangeGoogleCode,
    verifyIdentity = verifyGoogleIdentity,
    now = () => new Date()
} = {})
{
    const begin = async (config, returnTo) =>
    {
        const state = randomWebToken();
        const browser = randomWebToken();
        const nonce = randomWebToken();
        const verifier = randomWebToken();
        const codeChallenge = Buffer.from(hashWebToken(verifier), "hex").toString("base64url");
        const url = googleUrl(
        {
            state,
            nonce,
            codeChallenge,
            redirectUri: config.callback
        });

        await States.create(
        {
            stateHash: hashWebToken(state),
            browserHash: hashWebToken(browser),
            googleNonce: nonce,
            googleCodeVerifier: verifier,
            redirectUri: config.callback,
            returnTo: safeReadingReturn(returnTo),
            expiresAt: new Date(now().getTime() + WEB_OAUTH_SECONDS * 1000)
        });

        return { url, browser };
    };

    const complete = async ({ query, browser, config, previousToken }) =>
    {
        if (!validWebToken(query.state) ||
            !validWebToken(browser) ||
            query.error !== undefined ||
            typeof query.code !== "string" ||
            !query.code.trim() ||
            query.code.length > 4096)
        {
            return { error: "login_failed" };
        }

        // Consumed atomically, bound to this browser AND this web callback.
        const state = await States.findOneAndDelete(
        {
            stateHash: hashWebToken(query.state),
            browserHash: hashWebToken(browser),
            redirectUri: config.callback,
            expiresAt: { $gt: now() }
        }).select("+googleCodeVerifier");

        if (!state?.googleCodeVerifier)
        {
            return { error: "login_failed" };
        }

        const idToken = await exchangeCode({ code: query.code, codeVerifier: state.googleCodeVerifier, redirectUri: config.callback });
        const identity = await verifyIdentity({ idToken, expectedNonce: state.googleNonce, redirectUri: config.callback });

        if (!identity || typeof identity.providerSubject !== "string" || !identity.providerSubject || !testerAllowed(identity.email))
        {
            return { error: "login_failed" };
        }

        const linked = await Identities.findOne({ provider: "google", providerSubject: identity.providerSubject });

        if (!linked)
        {
            return { error: "account_not_linked" };
        }

        const user = await Users.findOne({ userId: linked.userId }).select("userId");

        if (!user)
        {
            return { error: "account_not_linked" };
        }

        // No app JWT or Google credentials are issued to the web client.
        await sessionService.revoke(previousToken);

        const token = await sessionService.create(user.userId, { name: identity.name, email: identity.email });

        return {
            token,
            ...(safeReadingReturn(state.returnTo) ? { returnTo: safeReadingReturn(state.returnTo) } : {})
        };
    };

    return { begin, complete };
}

export default createWebAuthService();
