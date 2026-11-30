import { Resend } from 'resend';

export const emailFailure = (code, { retryable = false, uncertain = false } = {}) =>
    Object.assign(new Error('Email provider unavailable'),
    {
        code,
        retryable,
        uncertain,
        statusCode: 503
    });

export function emailSender(env = process.env)
{
    // Preserve the previously supported complete From header when configured.
    const explicit = env.EMAIL_FROM?.trim();

    if (explicit)
    {
        return /[\r\n]/.test(explicit) ? null : explicit;
    }

    const email = env.RESEND_FROM_EMAIL?.trim();
    const name = env.RESEND_FROM_NAME?.trim();

    if (!email || !/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/u.test(email))
    {
        return null;
    }
    if (name && /[\r\n<>"\\]/.test(name))
    {
        return null;
    }

    return name ? `${name} <${email}>` : email;
}

export function emailConfigured(env = process.env)
{
    return Boolean(env.RESEND_API_KEY?.trim() && emailSender(env));
}

export function createEmailProvider({ env = process.env, client, pause = ms => new Promise(resolve => setTimeout(resolve, ms)) } = {})
{
    const getClient = () => client || new Resend(env.RESEND_API_KEY);

    return {
        async send(message, { idempotencyKey } = {})
        {
            if (!emailConfigured(env))
            {
                throw emailFailure('EMAIL_NOT_CONFIGURED');
            }
            if (typeof idempotencyKey !== 'string' || !idempotencyKey || idempotencyKey.length > 256)
            {
                throw emailFailure('EMAIL_INVALID_KEY');
            }

            const payload = {
                ...message,
                from: emailSender(env),
                ...(env.EMAIL_REPLY_TO ? { replyTo: env.EMAIL_REPLY_TO } : {})
            };

            for (let attempt = 0; attempt < 3; attempt++)
            {
                let result;

                try
                {
                    result = await getClient().emails.send(payload, { idempotencyKey, signal: AbortSignal.timeout(10000) });
                }
                catch
                {
                    if (attempt < 2)
                    {
                        await pause(250 * 2 ** attempt);

                        continue;
                    }

                    throw emailFailure('EMAIL_TRANSPORT_UNCERTAIN', { retryable: true, uncertain: true });
                }

                if (!result.error && typeof result.data?.id === 'string')
                {
                    return { provider: 'resend', id: result.data.id, status: 'accepted' };
                }

                const status = Number(result.error?.statusCode);
                const retryable = status === 429 || status >= 500;

                if (retryable && attempt < 2)
                {
                    await pause(250 * 2 ** attempt);

                    continue;
                }

                throw emailFailure(
                    status === 401 || status === 403 ? 'EMAIL_AUTH_REJECTED' : status === 422 ? 'EMAIL_MESSAGE_REJECTED' : 'EMAIL_PROVIDER_REJECTED',
                    {
                        retryable,
                        uncertain: !status || status >= 500
                    });
            }
        },
        verify(payload, headers)
        {
            if (!env.RESEND_WEBHOOK_SECRET)
            {
                throw emailFailure('EMAIL_WEBHOOK_NOT_CONFIGURED');
            }

            return getClient().webhooks.verify(
            {
                payload,
                headers:
                {
                    id: headers['svix-id'],
                    timestamp: headers['svix-timestamp'],
                    signature: headers['svix-signature']
                },
                webhookSecret: env.RESEND_WEBHOOK_SECRET
            });
        }
    };
}

export default createEmailProvider();
