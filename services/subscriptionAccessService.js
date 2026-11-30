import Subscription from "../Models/Subscription.js";
import { polarEnvironment } from "../integrations/polar/polarClient.js";

export function subscriptionHasPro(subscription, now = new Date())
{
    if (!subscription ||
        !["active", "trialing", "canceled"].includes(subscription.status) ||
        subscription.endedAt ||
        subscription.lastEventType === "subscription.revoked")
    {
        return false;
    }

    const start = new Date(subscription.currentPeriodStart).getTime();
    const end = new Date(subscription.currentPeriodEnd).getTime();

    if (!Number.isFinite(start) ||
        !Number.isFinite(end) ||
        start > now.getTime() ||
        end <= now.getTime() ||
        subscription.endsAt &&
        new Date(subscription.endsAt) <= now)
    {
        return false;
    }

    return subscription.status !== "trialing" || Boolean(subscription.trialStart && new Date(subscription.trialStart) <= now && subscription.trialEnd && new Date(subscription.trialEnd) > now);
}

export function safeSubscriptionStatus(subscription, now = new Date())
{
    if (!subscription)
    {
        return {
            plan: "free",
            status: "free",
            proActive: false,
            billingInterval: null,
            currentPeriodStart: null,
            currentPeriodEnd: null,
            cancelAtPeriodEnd: false,
            canceledAt: null,
            endedAt: null,
            endsAt: null,
            trialEnd: null
        };
    }

    const proActive = subscriptionHasPro(subscription, now);
    let status = subscription.status;

    if (["active", "trialing", "canceled", "incomplete_expired"].includes(status) &&
        !proActive && (
            subscription.endedAt ||
            new Date(subscription.currentPeriodEnd) <= now ||
            subscription.endsAt &&
            new Date(subscription.endsAt) <= now ||
            status === "trialing" &&
            subscription.trialEnd &&
            new Date(subscription.trialEnd) <= now ||
            status === "incomplete_expired" ||
            status === "canceled"))
    {
        status = "expired";
    }

    return {
        plan: subscription.plan,
        status,
        proActive,
        billingInterval: subscription.billingInterval,
        currentPeriodStart: subscription.currentPeriodStart || null,
        currentPeriodEnd: subscription.currentPeriodEnd || null,
        cancelAtPeriodEnd: subscription.cancelAtPeriodEnd === true,
        canceledAt: subscription.canceledAt || null,
        endedAt: subscription.endedAt || null,
        endsAt: subscription.endsAt || null,
        trialEnd: subscription.trialEnd || null
    };
}

export function createSubscriptionAccessService({ Subscriptions = Subscription, now = () => new Date(), environment = polarEnvironment } = {})
{
    const getStatus = async userId =>
    {
        if (typeof userId !== "string" || !userId)
        {
            throw new Error("Authenticated user required");
        }

        const history = await Subscriptions.find({ userId, environment: environment() }).sort({ resourceModifiedAt: -1, lastEventAt: -1 }).lean();

        // An older still-valid subscription must not be hidden by a newer incomplete checkout.
        return safeSubscriptionStatus(history.find(item => subscriptionHasPro(item, now())) || history[0], now());
    };

    return { getStatus, hasPro: async userId => (await getStatus(userId)).proActive };
}

export default createSubscriptionAccessService();
