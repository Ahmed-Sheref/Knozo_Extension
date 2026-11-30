import mongoose from "mongoose";
import { createHash } from "node:crypto";
import User from "../Models/User.js";
import Subscription from "../Models/Subscription.js";
import PolarCustomer from "../Models/PolarCustomer.js";
import PolarWebhookEvent from "../Models/PolarWebhookEvent.js";
import { getPolarConfig, getPolarClient, polarId, billingFailure } from "../integrations/polar/polarClient.js";
import { subscriptionSnapshot } from "../validators/billingValidator.js";

export function isNewerSubscriptionEvent(incoming, previous)
{
    if (!previous)
    {
        return true;
    }
    if ((previous.endedAt ||
            previous.lastEventType === "subscription.revoked") && ["active", "trialing"].includes(incoming.status))
    {
        return false;
    }

    for (const field of ["resourceModifiedAt", "lastEventAt", "lastEventPriority"])
    {
        const left = field === "lastEventPriority" ? incoming[field] : new Date(incoming[field]).getTime();
        const right = field === "lastEventPriority" ? previous[field] : new Date(previous[field]).getTime();

        if (left !== right)
        {
            return left > right;
        }
    }

    return false;
}

export function createPolarWebhookService(
{
    Users = User,
    Subscriptions = Subscription,
    Customers = PolarCustomer,
    Events = PolarWebhookEvent,
    startSession = () => mongoose.startSession(),
    getConfig = getPolarConfig,
    getSubscription = id => getPolarClient().subscriptions.get(id)
} = {})
{
    let ready;

    const initialize = async () =>
    {
        // These are new billing collections only. Explicitly build their unique
        // indexes even when the existing connection disables automatic indexing.
        ready ??= Promise.all([Subscriptions, Customers, Events].map(async Model =>
        {
            await Model.init();
            await Model.createIndexes();
        })).catch(error =>
        {
            ready = null;

            throw error;
        });
        await ready;
    };

    const processEvent = async ({ deliveryId, event, rawBody }) =>
    {
        const config = getConfig();

        if (typeof deliveryId !== "string" || !/^[A-Za-z0-9_-]{1,200}$/.test(deliveryId))
        {
            throw billingFailure("BILLING_INVALID_WEBHOOK", 400);
        }

        let normalizedEvent = event;

        if (["checkout.updated", "order.paid"].includes(event.type))
        {
            const id = event.data?.subscription_id;

            if (id != null && !polarId(id))
            {
                throw billingFailure("BILLING_INVALID_WEBHOOK", 400);
            }
            if (id)
            {
                // Payment/checkout events alone never grant access. Resolve current
                // subscription facts using the same environment's authenticated SDK.
                let subscription;

                try
                {
                    subscription = await getSubscription(id);
                }
                catch
                {
                    throw billingFailure("BILLING_WEBHOOK_FAILED");
                }

                if (subscription.id !== id || subscription.customer_id !== event.data.customer_id)
                {
                    throw billingFailure("BILLING_INVALID_WEBHOOK", 400);
                }

                normalizedEvent = { type: "subscription.updated", timestamp: event.timestamp, data: subscription };
            }
        }

        const snapshot = subscriptionSnapshot(normalizedEvent, config);
        const payloadHash = createHash("sha256").update(rawBody).digest("hex");

        await initialize();

        let inbox;

        try
        {
            inbox = await Events.create(
            {
                environment: config.environment,
                deliveryId,
                eventType: event.type,
                payloadHash,
                snapshot,
                status: snapshot ? "received" : "ignored"
            });
        }
        catch (error)
        {
            if (error.code !== 11000)
            {
                throw billingFailure("BILLING_WEBHOOK_FAILED");
            }

            inbox = await Events.findOne({ environment: config.environment, deliveryId }).select("+payloadHash");

            if (!inbox || inbox.payloadHash !== payloadHash)
            {
                throw billingFailure("BILLING_INVALID_WEBHOOK", 409);
            }
        }

        if (["processed", "ignored"].includes(inbox.status))
        {
            return { received: true, duplicate: inbox.status === "processed" };
        }

        const session = await startSession();

        try
        {
            return await session.withTransaction(
                async () =>
                {
                    const delivery = await Events.findById(inbox._id).session(session).select("+snapshot");

                    if (delivery.status === "processed")
                    {
                        return { received: true, duplicate: true };
                    }

                    const next = delivery.snapshot;

                    // This write serializes simultaneous retries of the same delivery.
                    await Events.updateOne({ _id: delivery._id }, { $set: { status: "processing" }, $inc: { attempts: 1 } }, { session });

                    if (!await Users.exists({ userId: next.userId }).session(session))
                    {
                        throw billingFailure("BILLING_WEBHOOK_FAILED");
                    }

                    const mapping = await Customers.findOne({ environment: config.environment, userId: next.userId }).session(session);

                    if (mapping && mapping.polarCustomerId !== next.polarCustomerId)
                    {
                        throw billingFailure("BILLING_WEBHOOK_FAILED");
                    }
                    if (!mapping)
                    {
                        await Customers.create(
                            [{ environment: config.environment, userId: next.userId, polarCustomerId: next.polarCustomerId }],
                            {
                                session
                            });
                    }

                    const filter = { environment: config.environment, polarSubscriptionId: next.polarSubscriptionId };
                    const previous = await Subscriptions.findOne(filter).session(session);

                    if (previous && (previous.userId !== next.userId || previous.polarCustomerId !== next.polarCustomerId))
                    {
                        throw billingFailure("BILLING_WEBHOOK_FAILED");
                    }
                    if (isNewerSubscriptionEvent(next, previous))
                    {
                        await Subscriptions.updateOne(
                            filter,
                            {
                                $set: { ...next, lastDeliveryId: deliveryId }
                            },
                            {
                                session,
                                upsert: true,
                                runValidators: true
                            });
                    }

                    await Events.updateOne(
                    {
                        _id: delivery._id
                    },
                    {
                        $set: { status: "processed", errorCode: null, processedAt: new Date() }
                    },
                    {
                        session
                    });

                    return { received: true, duplicate: false };
                },
                {
                    readConcern: { level: "snapshot" },
                    writeConcern: { w: "majority" },
                    maxCommitTimeMS: 5000,
                    timeoutMS: 6000
                });
        }
        catch
        {
            // No provider calls occur in this transaction. Aborted processing can
            // safely be retried by Polar; never acknowledge a failed database write.
            try
            {
                await Events.updateOne(
                {
                    _id: inbox._id,
                    status: { $nin: ["processed", "ignored"] }
                },
                {
                    $set: { status: "failed", errorCode: "BILLING_WEBHOOK_FAILED" },
                    $inc: { attempts: 1 }
                });
            }
            catch { /* The original durable received event remains retryable. */ }

            throw billingFailure("BILLING_WEBHOOK_FAILED");
        }
        finally
        {
            await session.endSession();
        }
    };

    return { processEvent };
}

export default createPolarWebhookService();
