// Product limits are placeholders and intentionally live in one place.
export const free = Object.freeze({ summariesPerMonth: 10, askPerDay: 5, semanticSearch: { limit: 5, window: "week" } });

export const pro = Object.freeze({ summariesPerMonth: null, askPerDay: 100, semanticSearch: { limit: 200, window: "day" } });

export const prices = Object.freeze(
{
    monthly: 4.99,
    yearly: 31.99,
    currency: "USD",
    yearlySavingsPercent: 47
});

export const WEEKLY_PICKS_PRO_ONLY = true;

export default Object.freeze({ free, pro });
