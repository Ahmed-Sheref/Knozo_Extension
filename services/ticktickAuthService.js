import Settings from '../Models/User.js';
import { getAuthUrl, exchangeToken } from '../integrations/ticktick/ticktick.js';
import { hashToken, generateUserIdFromToken } from '../utils/createID.js';
import {createAppToken} from "../auth/jwt.js";
import { randomBytes, createHash } from 'node:crypto';
import OAuthState from '../Models/OAuthState.js';
import OAuthExchange from '../Models/OAuthExchange.js';



const STATE_EXPIRY_MS = 10 * 60 * 1000;
const EXCHANGE_EXPIRY_MS = 60 * 1000;

const hashState = (state) =>
{
    return createHash('sha256').update(state).digest('hex');
};

const hashExchangeCode = (code) =>
{
    return createHash('sha256').update(code).digest('hex');
};

const getAllowedRedirects = () =>
{
    return (process.env.ALLOWED_EXTENSION_REDIRECT_URIS || '').split(',').map(uri => uri.trim()).filter(Boolean);
};



export const createTickTickAuthService = ({
    UserModel = Settings, OAuthStateModel = OAuthState, OAuthExchangeModel = OAuthExchange,
    getAuthUrlFn = getAuthUrl, exchangeTokenFn = exchangeToken,
    createAppTokenFn = createAppToken, getAllowedRedirectsFn = getAllowedRedirects
} = {}) => {
    const reply = (statusCode, body) => ({ statusCode, body });
    const redirect = redirectUrl => ({ redirectUrl });
    // AUTH ROUTE
    const startAuth = (query) =>
    {
        console.log('=== TickTick Auth Route ===');

        const { redirect_uri, client_nonce, code_challenge } = query;

        console.log('Redirect URI:', redirect_uri);

        if (!redirect_uri)
        {
            console.log('Missing redirect_uri');
            return reply(400,
            {
                status: 'error',
                message: 'Missing extension redirect_uri'
            });
        }

        if (typeof redirect_uri !== 'string' || typeof client_nonce !== 'string' || !/^[A-Za-z0-9_-]{32,128}$/.test(client_nonce) || typeof code_challenge !== 'string' || !/^[a-f0-9]{64}$/.test(code_challenge))
        {
            return reply(400,
            {
                status: 'error',
                message: 'Invalid OAuth parameters'
            });
        }

        if (!getAllowedRedirectsFn().includes(redirect_uri))
        {
            return reply(400,
            {
                status: 'error',
                message: 'Unauthorized redirect URI'
            });
        }

        const state = randomBytes(32).toString('base64url');

        return OAuthStateModel.create(
        {
            stateHash: hashState(state),
            extensionRedirectUri: redirect_uri,
            clientNonce: client_nonce,
            codeChallenge: code_challenge,
            expiresAt: new Date(Date.now() + STATE_EXPIRY_MS)
        })
        .then(() =>
        {
            const authUrl = getAuthUrlFn(state);
            const parsedAuthUrl = new URL(authUrl);
            console.log('Redirecting to TickTick...');
            console.log('[OAUTH] Sent Redirect URI:', parsedAuthUrl.searchParams.get('redirect_uri'));
            console.log('Redirecting to TickTick...');

            return redirect(authUrl);
        })
        .catch((error) =>
        {
            console.error('OAuth initialization failed:', error.message);

            return reply(500,
            {
                status: 'error',
                message: 'Failed to initialize OAuth'
            });
        });
    };



    const exchangeAppCode = async (body) =>
    {
        try
        {
            const { exchange_code, verifier } = body || {};

            if (typeof exchange_code !== 'string' || typeof verifier !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(exchange_code) || !/^[a-f0-9]{64}$/.test(verifier))
            {
                return reply(400,
                {
                    status: 'error',
                    message: 'Invalid OAuth exchange parameters'
                });
            }

            const codeChallenge = createHash('sha256').update(verifier).digest('hex');

            const savedExchange = await OAuthExchangeModel.findOneAndDelete(
            {
                codeHash: hashExchangeCode(exchange_code),
                codeChallenge,
                expiresAt:
                {
                    $gt: new Date()
                }
            });

            if (!savedExchange)
            {
                return reply(400,
                {
                    status: 'error',
                    message: 'Invalid, expired, or already used exchange code'
                });
            }

            const user = await UserModel.findOne({ userId: savedExchange.userId });

            if (!user)
            {
                return reply(401,
                {
                    status: 'error',
                    message: 'OAuth user not found'
                });
            }

            const appToken = createAppTokenFn(user);

            return reply(200,
            {
                status: 'success',
                data:
                {
                    userId: user.userId,
                    token: appToken
                }
            });
        }
        catch (error)
        {
            console.error('OAuth exchange failed:', error.message);

            return reply(500,
            {
                status: 'error',
                message: 'Failed to exchange OAuth code'
            });
        }
    };

    const completeAuth = async (query) =>
    {
        console.log('=== TickTick Callback Route ===');

        try
        {
            const { code, state } = query;

            console.log('Authorization code:', code ? 'Received' : 'Missing');
            console.log('State:', state ? 'Received' : 'Missing');

            if (typeof code !== 'string' || typeof state !== 'string' || !code || !state)
            {
                console.log('Missing required parameters');
                return reply(400,
                {
                    status: 'error',
                    message: 'Missing or invalid code or state'
                });
            }

            const savedState = await OAuthStateModel.findOneAndDelete(
            {
                stateHash: hashState(state),
                expiresAt:
                {
                    $gt: new Date()
                }
            });

            if (!savedState)
            {
                return reply(400,
                {
                    status: 'error',
                    message: 'Invalid, expired, or already used OAuth state'
                });
            }

            const extensionRedirectUri = savedState.extensionRedirectUri;

            if (!getAllowedRedirectsFn().includes(extensionRedirectUri))
            {
                return reply(400,
                {
                    status: 'error',
                    message: 'Unauthorized OAuth redirect'
                });
            }

            console.log('Extension redirect URI:', extensionRedirectUri);

            console.log('Exchanging authorization code for tokens...');
            const tokenData = await exchangeTokenFn(code);

            console.log('Token exchange successful');
            console.log('Access token received:', tokenData.access_token ? 'DONE' : 'ERROR');
            console.log('Refresh token received:', tokenData.refresh_token ? 'DONE' : 'ERROR');

            const accessToken = tokenData.access_token;
            const refreshToken = tokenData.refresh_token;

            const tokenHash = hashToken(accessToken);

            console.log('Looking for existing user with token hash...');

            let user = await UserModel.findOne({ tickTickTokenHash: tokenHash });

            if (!user)
            {
                console.log('Creating new user...');
                user = await UserModel.create(
                {
                    userId: generateUserIdFromToken(accessToken),
                    tickTickTokenHash: tokenHash,
                    tickTickAccessToken: accessToken,
                    tickTickRefreshToken: refreshToken,
                    tickTickConnected: true
                });
                console.log('New user created with ID:', user.userId);
            }
            else
            {
                console.log('Updating existing user:', user.userId);
                user.tickTickAccessToken = accessToken;
                user.tickTickRefreshToken = refreshToken;
                user.tickTickConnected = true;
                await user.save();
                console.log('User updated successfully');
            }

            const exchangeCode = randomBytes(32).toString('base64url');

            await OAuthExchangeModel.create(
            {
                codeHash: hashExchangeCode(exchangeCode),
                codeChallenge: savedState.codeChallenge,
                userId: user.userId,
                expiresAt: new Date(Date.now() + EXCHANGE_EXPIRY_MS)
            });

            const finalUrl = `${extensionRedirectUri}?exchange_code=${encodeURIComponent(exchangeCode)}&client_nonce=${encodeURIComponent(savedState.clientNonce)}`;

            console.log('=== TickTick OAuth Flow Complete ===');

            return redirect(finalUrl);
        }
        catch (error)
        {
            console.error('OAuth callback failed');

            return reply(500,
            {
                status: 'error',
                message: error.message
            });
        }
    };

    return { startAuth, exchangeAppCode, completeAuth };
};

export default createTickTickAuthService();
