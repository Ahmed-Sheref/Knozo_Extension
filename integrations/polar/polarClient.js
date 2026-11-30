import { createPolar, webhooks } from "@polar-sh/sdk/2026-10";

export const billingFailure = (code, statusCode = 503) =>
{
    const messages = {
        BILLING_UNAVAILABLE: "Billing is not available right now",
        BILLING_SANDBOX_ONLY: "Billing is available in Sandbox only.",
        BILLING_INVALID_REQUEST: "Choose the monthly or yearly plan without additional parameters.",
        BILLING_CUSTOMER_NOT_FOUND: "No verified billing account exists yet. Complete checkout and refresh your subscription status.",
        BILLING_USER_NOT_FOUND: "Sign in again to manage your subscription.",
        BILLING_SUBSCRIPTION_EXISTS: "You already have a subscription. Manage it in the customer portal.",
        BILLING_INVALID_WEBHOOK: "Invalid billing webhook.",
        BILLING_WEBHOOK_FAILED: "Billing event could not be processed. Please retry."
    };
    const safeCode = Object.hasOwn(messages, code) ? code : "BILLING_UNAVAILABLE";

    return Object.assign(new Error(messages[safeCode]), { code: safeCode, statusCode });
};

export const polarId = value => typeof value === "string" && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);

export function polarEnvironment()
{
    const environment = process.env.POLAR_ENVIRONMENT || "sandbox";

    if (!["sandbox", "production"].includes(environment))
    {
        throw billingFailure("BILLING_UNAVAILABLE");
    }

    return environment;
}

export function reportPolarConfiguration()
{
    const names = ["POLAR_ENVIRONMENT", "POLAR_ACCESS_TOKEN", "POLAR_WEBHOOK_SECRET", "POLAR_PRODUCT_ID_MONTHLY", "POLAR_PRODUCT_ID_YEARLY", "POLAR_RETURN_URL"];

    try
    {
        const environment = polarEnvironment();

        console.log("[BILLING] Active environment:", environment);

        const missing = names.filter(name => !process.env[name]?.trim());

        if (missing.length)
        {
            console.warn("[BILLING] Missing variables:", missing.join(", "));
        }

        try
        {
            getPolarConfig({ checkout: true });
        }
        catch
        {
            console.warn("[BILLING] Configuration invalid; billing is unavailable");
        }
    }
    catch
    {
        console.error("[BILLING] Invalid POLAR_ENVIRONMENT; expected sandbox or production. Billing disabled.");
    }
}

export function getPolarConfig({ checkout = false } = {})
{
    const environment = polarEnvironment();

    if (environment === "production" && ["POLAR_ACCESS_TOKEN", "POLAR_WEBHOOK_SECRET", "POLAR_RETURN_URL"].some(name => !process.env[name]?.trim()))
    {
        throw billingFailure("BILLING_UNAVAILABLE");
    }

    const products = { monthly: process.env.POLAR_PRODUCT_ID_MONTHLY, yearly: process.env.POLAR_PRODUCT_ID_YEARLY };

    if (!polarId(products.monthly) || !polarId(products.yearly) || products.monthly === products.yearly)
    {
        throw billingFailure("BILLING_UNAVAILABLE");
    }

    const config = { environment, products };

    if (checkout)
    {
        try
        {
            const url = new URL(process.env.POLAR_RETURN_URL);
            const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);

            if (url.username ||
                url.password ||
                environment === "production" &&
                local ||
                url.hash ||
                url.search ||
                url.pathname !== "/web/" ||
                process.env.WEB_ORIGIN &&
                url.origin !== process.env.WEB_ORIGIN ||
                !(url.protocol === "https:" ||
                    url.protocol === "http:" &&
                    local &&
                    environment === "sandbox" &&
                    process.env.NODE_ENV !== "production"))
            {
                throw new Error();
            }

            config.returnUrl = url.href;
            config.successUrl = `${url.href}?billing=return`;
        }
        catch
        {
            throw billingFailure("BILLING_UNAVAILABLE");
        }
    }

    return config;
}

let cached;

export function polarBillingAvailable()
{
    try
    {
        getPolarConfig({ checkout: true });

        return Boolean(process.env.POLAR_ACCESS_TOKEN?.trim());
    }
    catch
    {
        return false;
    }
}

export function getPolarClient()
{
    const { environment } = getPolarConfig();
    const token = process.env.POLAR_ACCESS_TOKEN;

    if (typeof token !== "string" || !token.trim())
    {
        throw billingFailure("BILLING_UNAVAILABLE");
    }
    if (!cached || cached.token !== token || cached.environment !== environment)
    {
        cached = { token, environment, client: createPolar({ accessToken: token, environment, timeout: 8 }) };
    }

    return cached.client;
}

export { webhooks };

export function hostedPolarUrl(value, kind, environment = polarEnvironment())
{
    try
    {
        const url = new URL(value);

        if (url.protocol !== "https:" ||
            url.hostname !== (environment === "production" ? "polar.sh" : "sandbox.polar.sh") ||
            url.port ||
            url.username ||
            url.password || (
                kind === "checkout" ? !url.pathname.startsWith("/checkout/") : !url.pathname.startsWith("/")))
        {
            throw new Error();
        }

        return url.href;
    }
    catch
    {
        throw billingFailure("BILLING_UNAVAILABLE");
    }
}
