import { createHmac } from 'node:crypto';
import { equalWebValue } from './webSecurity.js';

export function digestSignature(campaignId, contentId, secret = process.env.JWT_SECRET)
{
    if (!secret || ![campaignId, contentId].every(id => /^[a-f0-9]{24}$/i.test(String(id))))
    {
        throw new Error('Digest link unavailable');
    }

    return createHmac('sha256', secret).update(`digest:${campaignId}:${contentId}`).digest('base64url');
}

export function validDigestLink(campaignId, contentId, signature, secret = process.env.JWT_SECRET)
{
    try
    {
        return typeof signature === 'string' && equalWebValue(digestSignature(campaignId, contentId, secret), signature);
    }
    catch
    {
        return false;
    }
}

// Always returns a same-origin relative path. The link contains no user/email.
export function safeReadingReturn(value)
{
    if (typeof value !== 'string' || value.length > 512)
    {
        return null;
    }

    try
    {
        const url = new URL(value, 'https://knozo.invalid');

        if (url.origin !== 'https://knozo.invalid' || url.pathname !== '/web/' || url.hash)
        {
            return null;
        }
        if (!/^[a-f0-9]{24}$/i.test(url.searchParams.get('content') || ''))
        {
            return null;
        }
        if ([...url.searchParams.keys()].some(key => !['content', 'digest', 'signature'].includes(key)))
        {
            return null;
        }

        return url.pathname + url.search;
    }
    catch
    {
        return null;
    }
}
