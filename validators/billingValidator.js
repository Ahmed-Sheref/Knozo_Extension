import { billingFailure, polarId } from "../integrations/polar/polarClient.js";

const object = value => value && typeof value === "object" && !Array.isArray(value);

export function checkoutPlan(body)
{
    if (!object(body) ||
        Object.keys(body).length !== 1 ||
        !Object.hasOwn(body, "plan") ||
        !["monthly", "yearly"].includes(body.plan))
    {
        throw billingFailure("BILLING_INVALID_REQUEST", 400);
    }

    return body.plan;
}

export function emptyBillingBody(body)
{
    if (body !== undefined && (!object(body) || Object.keys(body).length))
    {
        throw billingFailure("BILLING_INVALID_REQUEST", 400);
    }
}

export const subscriptionEvents = new Set([
    "subscription.created", "subscription.active", "subscription.updated", "subscription.canceled",
    "subscription.uncanceled", "subscription.revoked", "subscription.past_due"
]);

const date = (value, required = false) =>
{
    if (value === undefined || value === null)
    {
        if (required)
        {
            throw billingFailure("BILLING_INVALID_WEBHOOK", 400);
        }

        return null;
    }
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(value) || !Number.isFinite(Date.parse(value)))
    {
        throw billingFailure("BILLING_INVALID_WEBHOOK", 400);
    }

    return new Date(value);
};

export function subscriptionSnapshot(event, config)
{
    if (!subscriptionEvents.has(event?.type))
    {
        return null;
    }

    const data = event.data;

    if (!object(data))
    {
        throw billingFailure("BILLING_INVALID_WEBHOOK", 400);
    }

    const plan = Object.keys(config.products).find(key => config.products[key] === data.product_id);

    if (!plan)
    {
        return null;
    } // Other products in the same Sandbox organization.
    const userId = data.customer?.external_id;

    if (!polarId(data.id) ||
        !polarId(data.customer_id) ||
        data.customer?.id !== data.customer_id ||
        typeof userId !== "string" ||
        !userId.trim() ||
        userId.length > 200 ||
        /[\x00-\x1f\x7f]/.test(userId) ||
        !["incomplete", "incomplete_expired", "trialing", "active", "past_due", "canceled", "unpaid", "paused", "trial_ended"].includes(data.status) ||
        typeof data.cancel_at_period_end !== "boolean" ||
        !Number.isSafeInteger(data.amount) ||
        data.amount < 0 ||
        typeof data.currency !== "string" ||
        !/^[a-z]{3}$/.test(data.currency) ||
        data.recurring_interval !== (plan === "monthly" ? "month" : "year"))
    {
        throw billingFailure("BILLING_INVALID_WEBHOOK", 400);
    }

    const lastEventAt = date(event.timestamp, true);
    const status = event.type === "subscription.revoked" ? "canceled" : event.type === "subscription.past_due" ? "past_due" : data.status;
    const endedAt = date(data.ended_at);

    return {
        environment: config.environment,
        userId,
        polarCustomerId: data.customer_id,
        polarSubscriptionId: data.id,
        polarProductId: data.product_id,
        plan,
        status,
        currency: data.currency,
        amount: data.amount,
        billingInterval: data.recurring_interval,
        currentPeriodStart: date(data.current_period_start, true),
        currentPeriodEnd: date(data.current_period_end, true),
        trialStart: date(data.trial_start),
        trialEnd: date(data.trial_end),
        cancelAtPeriodEnd: data.cancel_at_period_end,
        canceledAt: date(data.canceled_at),
        endsAt: date(data.ends_at),
        endedAt,
        startedAt: date(data.started_at),
        resourceModifiedAt: date(data.modified_at || data.created_at, true),
        lastEventAt,
        lastEventPriority: event.type === "subscription.revoked" || endedAt ? 100 : ["canceled", "unpaid", "incomplete_expired", "trial_ended"].includes(status) ? 90 : status === "paused" ? 85 : status === "past_due" ? 80 : status === "incomplete" ? 70 : data.cancel_at_period_end ? 60 : 20,
        lastEventType: event.type
    };
}
