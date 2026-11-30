import express from 'express';
import provider from '../mail/provider.js';
import events from '../services/emailEventService.js';

export function createEmailWebhookRouter(
{
    verify = (body, headers) => provider.verify(body, headers),
    processEvent = event => events.process(event)
} = {})
{
    const router = express.Router();

    router.post('/resend', express.raw({ type: 'application/json', limit: '256kb', inflate: false }), async (req, res) =>
    {
        let event;

        try
        {
            if (!Buffer.isBuffer(req.body))
            {
                throw new Error();
            }

            event = verify(req.body.toString('utf8'), req.headers);
        }
        catch
        {
            return res.status(400).json({ status: 'error', message: 'Invalid email webhook' });
        }
        try
        {
            await processEvent(event);

            return res.json({ received: true });
        }
        catch
        {
            return res.status(503).json({ status: 'error', message: 'Email event processing unavailable' });
        }
    });

    return router;
}

export default createEmailWebhookRouter();
