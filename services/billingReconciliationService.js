import { createHash } from 'node:crypto';
import { getPolarClient, getPolarConfig, billingFailure } from '../integrations/polar/polarClient.js';
import processor from './polarWebhookService.js';
import { subscriptionSnapshot } from '../validators/billingValidator.js';

// Recover missed notifications using authenticated provider facts, never return-URL claims.
export function createBillingReconciliationService(
{
    getConfig = getPolarConfig,
    listSubscriptions = query => getPolarClient().subscriptions.list(query),
    processEvent = processor.processEvent
} = {})
{
    const inFlight = new Map();

    const reconcile = async userId =>
    {
        if (typeof userId !== 'string' || !userId)
        {
            throw billingFailure('BILLING_USER_NOT_FOUND', 401);
        }
        if (inFlight.has(userId))
        {
            return inFlight.get(userId);
        }

        const operation = (async () =>
        {
            const config = getConfig();
            let result;

            try
            {
                result = await listSubscriptions({ external_customer_id: userId, limit: 20, sorting: ['-started_at'] });
            }
            catch
            {
                throw billingFailure('BILLING_UNAVAILABLE');
            }

            if (!Array.isArray(result?.items))
            {
                throw billingFailure('BILLING_UNAVAILABLE');
            }

            const events = [];

            for (const subscription of result.items)
            {
                if (subscription.customer?.external_id !== userId)
                {
                    throw billingFailure('BILLING_UNAVAILABLE');
                }
                if (!Object.values(config.products).includes(subscription.product_id))
                {
                    continue;
                }

                const data = Object.fromEntries(['id', 'customer_id', 'product_id', 'status', 'amount', 'currency', 'recurring_interval',
                    'created_at', 'modified_at', 'current_period_start', 'current_period_end', 'trial_start', 'trial_end',
                    'cancel_at_period_end', 'canceled_at', 'ends_at', 'ended_at', 'started_at'
                ].map(key => [key, subscription[key]]));

                data.customer = { id: subscription.customer.id, external_id: subscription.customer.external_id };

                const event = { type: 'subscription.updated', timestamp: data.modified_at || data.created_at, data };

                if (!subscriptionSnapshot(event, config))
                {
                    throw billingFailure('BILLING_UNAVAILABLE');
                }

                events.push(event);
            }
            for (const event of events)
            {
                const rawBody = Buffer.from(JSON.stringify(event));
                const deliveryId = 'reconcile_' + createHash('sha256').update(config.environment).update(rawBody).digest('hex');

                await processEvent({ deliveryId, event, rawBody });
            }

            return { reconciled: events.length };
        })();

        inFlight.set(userId, operation);

        try
        {
            return await operation;
        }
        finally
        {
            if (inFlight.get(userId) === operation)
            {
                inFlight.delete(userId);
            }
        }
    };

    return { reconcile };
}

export default createBillingReconciliationService();
