export function originSecurity(env = process.env)
{
    return (req, res, next) =>
    {
        const deployed = env.APP_ENV === 'prelaunch' || env.NODE_ENV === 'production';
        const allowed = new Set([env.WEB_ORIGIN || (deployed ? 'https://knozo.tech' : 'http://localhost:3000'),
            ...(env.EXTENSION_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean)
        ]);
        const origin = req.get('Origin');
        const localExtension = !deployed && /^chrome-extension:\/\/[a-p]{32}$/.test(origin || '');

        if (origin && !allowed.has(origin) && !localExtension)
        {
            return res.status(403).json({ status: 'error', message: 'Origin is not allowed' });
        }

        res.set('X-Content-Type-Options', 'nosniff');

        if (deployed)
        {
            res.set('Strict-Transport-Security', 'max-age=31536000');
        }
        if (origin)
        {
            res.vary('Origin');
            res.set({ 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Credentials': 'true' });
        }
        if (req.method === 'OPTIONS')
        {
            res.set(
            {
                'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
                'Access-Control-Allow-Headers': 'Authorization,Content-Type,X-CSRF-Token,Idempotency-Key'
            });

            return res.sendStatus(204);
        }

        next();
    };
}
