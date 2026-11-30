import User from "../Models/User.js";
import access from "./subscriptionAccessService.js";
import { WEEKLY_PICKS_PRO_ONLY } from "../config/plans.js";
import readingAnalytics from './readingAnalyticsService.js';

export const weeklyFailure = (message, statusCode = 400) => Object.assign(new Error(message), { statusCode });

export function validTimezone(value)
{
    try
    {
        new Intl.DateTimeFormat("en-US", { timeZone: value }).format();

        return typeof value === "string" && value.length <= 100;
    }
    catch
    {
        return false;
    }
}

export function createWeeklyPreferencesService(
{
    Users = User,
    subscriptions = access,
    analytics = Users === User ? readingAnalytics : { record: async () => {} },
    now = () => new Date()
} = {})
{
    const get = async userId =>
    {
        const user = await Users.findOne({ userId }).select("weeklyEmailEnabled timezone language +verifiedEmail").lean();
        const pro = await subscriptions.hasPro(userId);

        return {
            weeklyEmailEnabled: user?.weeklyEmailEnabled === true,
            timezone: user?.timezone || "UTC",
            language: user?.language || 'en',
            verifiedEmail: Boolean(user?.verifiedEmail),
            eligible: !WEEKLY_PICKS_PRO_ONLY || pro,
            pro
        };
    };

    const update = async (userId, body, verifiedEmail) =>
    {
        if (!body ||
            Object.keys(body).some(k => !["weeklyEmailEnabled", "timezone"].includes(k)) ||
            typeof body.weeklyEmailEnabled !== "boolean" ||
            !validTimezone(body.timezone))
        {
            throw weeklyFailure("Choose a valid email preference and timezone.");
        }

        const previous = await get(userId);

        if (body.weeklyEmailEnabled && !previous.eligible)
        {
            throw weeklyFailure("The weekly reading email is included in Pro. View Plan to upgrade.", 402);
        }
        if (body.weeklyEmailEnabled && !verifiedEmail && !previous.verifiedEmail)
        {
            throw weeklyFailure("Sign in with Google again to verify your email.", 409);
        }

        await Users.updateOne(
        {
            userId
        },
        {
            $set:
            {
                weeklyEmailEnabled: body.weeklyEmailEnabled,
                timezone: body.timezone,
                ...(verifiedEmail ? { verifiedEmail } : {})
            }
        });

        if (previous.weeklyEmailEnabled && !body.weeklyEmailEnabled)
        {
            await analytics.record({ key: `optout:${userId}:${Math.floor(now().getTime() / 604800000)}`, userId, type: 'opt_out' });
        }

        return get(userId);
    };

    return { get, update };
}

export default createWeeklyPreferencesService();
