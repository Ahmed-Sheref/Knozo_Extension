import { webhooks, billingFailure, polarEnvironment } from "../integrations/polar/polarClient.js";
import { subscriptionEvents } from "../validators/billingValidator.js";
import service from "../services/polarWebhookService.js";
import { respondBillingError } from "./billingControl.js";

export function createPolarWebhookController({ processor = service, verify = webhooks.validateEvent } = {})
{
    return async (req, res) =>
    {
        res.set("Cache-Control", "no-store");

        let configured = true;

        try
        {
            polarEnvironment();
        }
        catch
        {
            configured = false;
        }

        if (!configured || !process.env.POLAR_WEBHOOK_SECRET)
        {
            return respondBillingError(res, billingFailure("BILLING_UNAVAILABLE"));
        }

        const headers = Object.fromEntries(["webhook-id", "webhook-timestamp", "webhook-signature"].map(key => [key, req.get(key) || ""]));

        if (!Buffer.isBuffer(req.body) ||
            Object.values(headers).some(value => typeof value !== "string" ||
                !value ||
                value.length > 2048))
        {
            return respondBillingError(res, billingFailure("BILLING_INVALID_WEBHOOK", 403));
        }

        let event;

        try
        {
            event = await verify(req.body, headers, process.env.POLAR_WEBHOOK_SECRET);
        }
        catch (error)
        {
            if (error instanceof webhooks.PolarWebhookUnknownTypeError)
            {
                console.log("[BILLING] Ignored unknown verified webhook type");

                return res.status(202).json({ received: true });
            }

            return respondBillingError(res, billingFailure("BILLING_INVALID_WEBHOOK", error instanceof webhooks.PolarWebhookVerificationError ? 403 : 400));
        }
        try
        {
            if (!subscriptionEvents.has(event.type) && !["checkout.updated", "order.paid"].includes(event.type))
            {
                console.log("[BILLING] Ignored unsupported verified webhook type");

                return res.status(202).json({ received: true });
            }

            const result = await processor.processEvent({ event, deliveryId: headers["webhook-id"], rawBody: req.body });

            return res.status(200).json(result);
        }
        catch (error)
        {
            return respondBillingError(res, error);
        }
    };
}
