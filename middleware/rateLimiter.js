import rateLimit from 'express-rate-limit';

/**
 * General rate limiter for all routes
 * 100 requests per 15 minutes per IP
 */
export const generalLimiter = rateLimit(
{
    // Polling must not consume either the general or OAuth request budget.
    skip: req => req.method === 'GET' && /^\/api\/v1\/content\/[^/]+\/sync-status\/?$/i.test(req.path),
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 100,
    message:
    {
        status: 'error',
        message: 'Too many requests from this IP, please try again later.',
        retryAfter: '15 minutes'
    },
    standardHeaders: true,
    legacyHeaders: false,
});

/**
 * Strict rate limiter for sensitive routes (auth, content creation)
 * 20 requests per 15 minutes per IP
 */
export const strictLimiter = rateLimit(
{
    windowMs: 15 * 60 * 1000,
    max: 20,
    message:
    {
        status: 'error',
        message: 'Too many requests from this IP, please try again later.',
        retryAfter: '15 minutes'
    },
    standardHeaders: true,
    legacyHeaders: false,
});

/**
 * Very strict rate limiter for authentication routes
 * 30 requests per 15 minutes per IP, shared across OAuth flows
 */
export const authLimiter = rateLimit(
{
    windowMs: 15 * 60 * 1000,
    max: 30,
    message:
    {
        status: 'error',
        message: 'Too many authentication attempts, please try again later.',
        retryAfter: '15 minutes'
    },
    standardHeaders: true,
    legacyHeaders: false,
});

/**
 * Rate limiter for API routes that might be called frequently
 * 200 requests per 15 minutes per IP
 */
export const apiLimiter = rateLimit(
{
    windowMs: 15 * 60 * 1000,
    max: 200,
    message:
    {
        status: 'error',
        message: 'API rate limit exceeded, please try again later.',
        retryAfter: '15 minutes'
    },
    standardHeaders: true,
    legacyHeaders: false,
});

// Read once during application setup. Existing exports remain available.
export const installRateLimiting = (app, { enabled = process.env.RATE_LIMIT_ENABLED === 'true' } = {}) =>
{
    if (!enabled)
    {
        return;
    }

    app.use(generalLimiter);
    app.use([
        '/api/v1/ticktick',
        '/api/v1/auth/google',
        '/api/v1/integrations/ticktick/link',
        '/api/v1/integrations/ticktick/callback',
        '/api/v1/integrations/notion/link',
        '/api/v1/integrations/notion/callback'
    ], authLimiter);
};
