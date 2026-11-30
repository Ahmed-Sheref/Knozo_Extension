// Error messages name variables without exposing their values.
export function runtimeConfig(env = process.env)
{
    const mode = env.APP_ENV || (env.NODE_ENV === 'production' ? 'production' : 'development');

    if (!['development', 'prelaunch', 'production'].includes(mode))
    {
        throw new Error('Invalid APP_ENV');
    }

    const deployed = mode !== 'development';

    if (env.NODE_ENV === 'production' && !deployed)
    {
        throw new Error('NODE_ENV=production requires APP_ENV=prelaunch or production');
    }

    const origin = (name, fallback) =>
    {
        const value = env[name] || fallback;

        try
        {
            const url = new URL(value);

            if (url.origin !== value ||
                url.username ||
                url.password || (
                    deployed ? url.protocol !== 'https:' || ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) : !['https:', 'http:'].includes(url.protocol)))
            {
                throw new Error();
            }

            return value;
        }
        catch
        {
            throw new Error(`Invalid ${name}`);
        }
    };

    const webOrigin = origin('WEB_ORIGIN', deployed ? 'https://knozo.tech' : 'http://localhost:3000');
    const apiOrigin = origin('API_ORIGIN', deployed ? 'https://api.knozo.tech' : 'http://localhost:3000');

    if (!env.DATABASE || !/^mongodb(?:\+srv)?:\/\//.test(env.DATABASE))
    {
        throw new Error('DATABASE is required');
    }
    if (!env.JWT_SECRET || (deployed && env.JWT_SECRET.length < 32))
    {
        throw new Error('JWT_SECRET is required (32+ characters when deployed)');
    }
    if (deployed && env.NODE_ENV !== 'production')
    {
        throw new Error('Deployed APP_ENV requires NODE_ENV=production');
    }
    if (deployed && env.RATE_LIMIT_ENABLED === 'false')
    {
        throw new Error('Deployed rate limiting cannot be disabled');
    }
    if (mode === 'prelaunch')
    {
        if (!/^[A-Za-z0-9_-]+_staging$/.test(env.DATABASE_NAME || ''))
        {
            throw new Error('Prelaunch DATABASE_NAME must end in _staging');
        }
        if ((env.POLAR_ENVIRONMENT || 'sandbox') !== 'sandbox')
        {
            throw new Error('Prelaunch requires Polar sandbox');
        }
        if (!env.PRELAUNCH_TESTER_EMAILS?.trim())
        {
            throw new Error('PRELAUNCH_TESTER_EMAILS is required');
        }
        if (env.WEEKLY_EMAIL_ENABLED === 'true')
        {
            throw new Error('Scheduled weekly email is disabled in prelaunch');
        }
    }

    const port = Number(env.PORT || 3000);

    if (!Number.isInteger(port) || port < 1 || port > 65535)
    {
        throw new Error('Invalid PORT');
    }
    if (deployed && env.HOST && !['127.0.0.1', '::1'].includes(env.HOST))
    {
        throw new Error('Deployed HOST must be loopback');
    }

    return {
        mode,
        deployed,
        webOrigin,
        apiOrigin,
        port,
        host: env.HOST || '127.0.0.1',
        dbName: env.DATABASE_NAME || undefined
    };
}

export function testerAllowed(email, env = process.env)
{
    if (env.APP_ENV !== 'prelaunch')
    {
        return true;
    }

    return typeof email === 'string' && (env.PRELAUNCH_TESTER_EMAILS || '').split(',').map(value => value.trim().toLowerCase()).filter(Boolean).includes(email.toLowerCase());
}
