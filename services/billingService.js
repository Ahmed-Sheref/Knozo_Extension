import User from "../Models/User.js";
import PolarCustomer from "../Models/PolarCustomer.js";
import accessService from "./subscriptionAccessService.js";
import { getPolarClient, getPolarConfig, hostedPolarUrl, polarId, billingFailure, polarBillingAvailable } from "../integrations/polar/polarClient.js";
import { checkoutPlan, emptyBillingBody } from "../validators/billingValidator.js";
import planUsage from "./planUsageService.js";
import reconciliationService from './billingReconciliationService.js';

export function createBillingService(
{
    Users = User,
    Customers = PolarCustomer,
    access = accessService,
    getClient = getPolarClient,
    getConfig = getPolarConfig,
    usage = planUsage,
    reconciliation = reconciliationService
} = {})
{
    const owner = async userId =>
    {
        if (typeof userId !== "string" || !userId)
        {
            throw billingFailure("BILLING_USER_NOT_FOUND", 401);
        }

        const user = await Users.findOne({ userId }).select("userId email");

        if (!user)
        {
            throw billingFailure("BILLING_USER_NOT_FOUND", 401);
        }

        return user;
    };

    const checkout = async (userId, body) =>
    {
        const plan = checkoutPlan(body);
        const config = getConfig({ checkout: true });
        const user = await owner(userId);
        const current = await access.getStatus(userId);

        if (current.proActive || current.status === "past_due")
        {
            throw billingFailure("BILLING_SUBSCRIPTION_EXISTS", 409);
        }

        try
        {
            const result = await getClient().checkouts.create(
            {
                products: [config.products[plan]],
                external_customer_id: user.userId,
                ...(typeof user.email === "string" && user.email.trim() ? { customer_email: user.email.trim() } : {}),
                metadata: { knozo_user_id: user.userId, knozo_plan: plan, knozo_environment: config.environment },
                success_url: config.successUrl,
                return_url: config.returnUrl
            });

            if (!polarId(result.id))
            {
                throw new Error();
            }

            return { checkoutId: result.id, url: hostedPolarUrl(result.url, "checkout", config.environment) };
        }
        catch
        {
            throw billingFailure("BILLING_UNAVAILABLE");
        }
    };

    const portal = async (userId, body) =>
    {
        emptyBillingBody(body);

        const config = getConfig({ checkout: true });

        await owner(userId);

        const mapping = await Customers.findOne({ userId, environment: config.environment }).lean();

        if (!mapping)
        {
            throw billingFailure("BILLING_CUSTOMER_NOT_FOUND", 409);
        }

        try
        {
            const result = await getClient().customerSessions.create({ external_customer_id: userId, return_url: config.returnUrl });

            if (result.customer_id !== mapping.polarCustomerId || result.customer?.external_id !== userId)
            {
                throw new Error();
            }

            // The hosted URL is the only portal credential sent to the caller.
            // Never serialize the response's separate token or customer object.
            return { url: hostedPolarUrl(result.customer_portal_url, "portal", config.environment) };
        }
        catch
        {
            throw billingFailure("BILLING_UNAVAILABLE");
        }
    };

    const getStatus = async userId =>
    {
        await owner(userId);

        return access.getStatus(userId);
    };

    const getPlan = async userId =>
    {
        await owner(userId);

        return { ...await usage.getPlan(userId), billingAvailable: polarBillingAvailable() };
    };

    const reconcile = async (userId, body) =>
    {
        emptyBillingBody(body);
        await owner(userId);

        return reconciliation.reconcile(userId);
    };

    return {
        reconcile,
        checkout,
        portal,
        getStatus,
        getPlan
    };
}

export default createBillingService();
