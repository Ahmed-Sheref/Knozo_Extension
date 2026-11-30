import billingService from "../services/billingService.js";
import { billingFailure } from "../integrations/polar/polarClient.js";

export function respondBillingError(res, error)
{
    const safe = typeof error?.code === "string" && /^BILLING_[A-Z_]+$/.test(error.code);
    const status = safe && [400, 401, 403, 409, 503].includes(error.statusCode) ? error.statusCode : 503;
    const failure = billingFailure(safe ? error.code : "BILLING_UNAVAILABLE", status);

    return res.status(status).json({ status: "error", code: failure.code, message: failure.message });
}

export function createBillingController({ service = billingService, userId = req => req.user.userId } = {})
{
    const handler = action => async (req, res) =>
    {
        res.set("Cache-Control", "no-store");

        try
        {
            if (Object.keys(req.query || {}).length)
            {
                return res.status(400).json({ status: "error", message: "Billing endpoints accept no query parameters." });
            }

            const result = await action(userId(req), req.body);

            return res.json({ status: "success", data: result });
        }
        catch (error)
        {
            return respondBillingError(res, error);
        }
    };

    return {
        checkout: handler(service.checkout),
        portal: handler(service.portal),
        status: handler(service.getStatus),
        plan: handler(service.getPlan),
        reconcile: handler(service.reconcile)
    };
}
