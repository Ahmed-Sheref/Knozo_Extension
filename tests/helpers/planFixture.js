import plans, { prices } from "../../config/plans.js";
export function planFixture(state = {}) {
    const pro = state.plan === "pro" || state.proActive;
    const limits = plans[pro ? "pro" : "free"];
    return { ...(typeof state.billingAvailable==='boolean'?{billingAvailable:state.billingAvailable}:{}), plan: pro ? "pro" : "free", status: state.status || "free", renewsAt: state.currentPeriodEnd || null, cancelAtPeriodEnd: state.cancelAtPeriodEnd || false,
        interval: "month", earlyAccess: Boolean(pro), earlyAccessFeatures: [], limits: plans, prices, environment: "sandbox",
        usage: { ask: { used: 0, limit: limits.askPerDay }, summaries: { used: 0, limit: limits.summariesPerMonth }, semantic: { used: 0, ...limits.semanticSearch } } };
}
