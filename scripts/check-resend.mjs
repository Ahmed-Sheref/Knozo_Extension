// Read-only provider check. Does not send any email or modify DNS.
import 'dotenv/config';
import { Resend } from 'resend';
import { emailConfigured } from '../mail/provider.js';
if (!emailConfigured()) {
    console.error('Missing or invalid RESEND_API_KEY/sender. Set RESEND_FROM_EMAIL and optional RESEND_FROM_NAME, or EMAIL_FROM.'); process.exitCode = 1;
} else {
    const client = new Resend(process.env.RESEND_API_KEY);
    try {
        const result = await client.domains.list({ signal: AbortSignal.timeout(10000) });
        if (result.error) {
            console.error('Domain status unavailable. A sending-only key may not have domain-read permission. Check the Resend dashboard.'); process.exitCode = 1;
        } else console.log(JSON.stringify((result.data?.data || []).map(({ name, status }) => ({ name, status }))));
    } catch { console.error('Resend read-only check unavailable. No email was sent.'); process.exitCode = 1; }
}
