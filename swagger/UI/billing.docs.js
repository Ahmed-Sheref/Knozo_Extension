const security = [{ bearerAuth: [] }];
const errorResponses = { 400: { description: "Invalid request" }, 401: { description: "Authentication required" },
    409: { description: "Existing subscription or missing verified customer mapping" }, 429: { description: "Billing rate limit" }, 503: { description: "Billing unavailable" } };
export const billingDocs = {
    '/api/v1/billing/reconcile': {post:{tags:['Billing'],security,summary:'Refresh owned subscription facts from the authenticated payment provider',
        requestBody:{content:{'application/json':{schema:{type:'object',additionalProperties:false}}}},
        responses:{...errorResponses,200:{description:'Idempotently reconciled known products; does not trust return URL or client subscription claims'}}}},
    "/api/v1/billing/plan": { get: { tags: ["Billing"], security, summary: "Read the current plan, UTC usage limits and public prices", responses: { 200: { description: "Owner-scoped plan and usage without internal IDs or secrets" }, 401: errorResponses[401], 503: errorResponses[503] } } },
    "/api/v1/billing/checkout": { post: { tags: ["Billing"], security, summary: "Create a hosted Sandbox checkout for the authenticated user",
        requestBody: { required: true, content: { "application/json": { schema: { type: "object", additionalProperties: false, required: ["plan"], properties: { plan: { type: "string", enum: ["monthly", "yearly"] } } } } } },
        responses: { ...errorResponses, 200: { description: "Checkout ID and Sandbox hosted URL; does not grant Pro access" } } } },
    "/api/v1/billing/portal": { post: { tags: ["Billing"], security, summary: "Open the authenticated user's verified customer portal",
        responses: { ...errorResponses, 200: { description: "Hosted portal URL only; never returns a separate customer session token" } } } },
    "/api/v1/billing/status": { get: { tags: ["Billing"], security, summary: "Read verified local subscription status and Pro eligibility",
        responses: { 200: { description: "Safe application subscription fields only; Cache-Control: no-store" }, 401: errorResponses[401], 503: errorResponses[503] } } },
    "/api/v1/webhooks/polar": { post: { tags: ["Billing"], summary: "Receive raw, signed Polar Sandbox subscription events",
        description: "Public provider endpoint. Requires official SDK verification of webhook-id, webhook-timestamp and webhook-signature before persistence. API version 2026-10.",
        parameters: ["webhook-id", "webhook-timestamp", "webhook-signature"].map(name => ({ name, in: "header", required: true, schema: { type: "string" } })),
        requestBody: { required: true, content: { "application/json": { schema: { type: "object" } } } },
        responses: { 200: { description: "Processed or already processed delivery" }, 202: { description: "Unsupported event type ignored after signature verification" },
            400: { description: "Invalid payload" }, 403: { description: "Missing, expired or invalid signature" }, 409: { description: "Delivery ID payload mismatch" },
            413: { description: "Payload too large" }, 503: { description: "Missing configuration or retryable processing failure" } } } }
};
