import { randomUUID } from "node:crypto";
import jwt from "jsonwebtoken";
import User from "../Models/User.js";
import picks from "./picksService.js";
import access from "./subscriptionAccessService.js";
import { sendWeeklyEmail } from "../mail/email.js";
import { WEEKLY_PICKS_PRO_ONLY } from "../config/plans.js";
import { weeklyFailure } from "./weeklyPreferencesService.js";
import { emailConfigured } from '../mail/provider.js';
import EmailDelivery from '../Models/EmailDelivery.js';
import { weeklyEmailTemplate, weeklyEmailText } from '../mail/emailTemplate.js';
import analyticsService from './readingAnalyticsService.js';
import { digestSignature } from '../auth/digestLink.js';

export function isWeeklyHour(timezone, now = new Date())
{
    try
    {
        const parts = new Intl.DateTimeFormat("en-US",
        {
            timeZone: timezone,
            weekday: "short",
            hour: "2-digit",
            minute: "2-digit",
            hourCycle: "h23"
        }).formatToParts(now);

        return parts.some(p => p.type === "weekday" && p.value === "Sun") && parts.some(p => p.type === "hour" && p.value === "09") && parts.some(p => p.type === "minute" && p.value === "00");
    }
    catch
    {
        return false;
    }
}

export function createWeeklyEmailService(
{
    Users = User,
    picksService = picks,
    subscriptions = access,
    send = sendWeeklyEmail,
    now = () => new Date(),
    origin = () => process.env.WEB_ORIGIN,
    secret = () => process.env.JWT_SECRET,
    Deliveries = send === sendWeeklyEmail ? EmailDelivery : null,
    testRecipient = () => process.env.EMAIL_TEST_RECIPIENT,
    analytics = Deliveries === EmailDelivery ? analyticsService : { record: async () => {} }
} = {})
{
    const prepare = async (userId, { delivery = false } = {}) =>
    {
        if (delivery && WEEKLY_PICKS_PRO_ONLY && !await subscriptions.hasPro(userId))
        {
            throw weeklyFailure("Weekly email is included in Pro. View Plan to upgrade.", 402);
        }

        const user = await Users.findOne({ userId }).select("+verifiedEmail weeklyEmailEnabled timezone language lastWeeklyEmailAt emailSuppressed").lean();

        if (delivery && !user?.verifiedEmail)
        {
            throw weeklyFailure("Sign in with Google again to verify your email.", 409);
        }

        const selected = picksService.selection ? await picksService.selection(userId) : { items: await picksService.getPicks(userId) };
        const articles = selected.items;
        const base = new URL(origin()).origin;

        if (delivery && !secret())
        {
            throw weeklyFailure("Email is unavailable. Try again later.", 503);
        }

        const token = delivery ? jwt.sign(
            {
                sub: userId,
                email: user.verifiedEmail,
                purpose: "weekly-unsubscribe"
            },
            secret(),
            {
                expiresIn: "90d",
                audience: "knozo-weekly",
                issuer: "knozo"
            }) : null;

        return {
            user,
            articles,
            eligibleCount: selected.eligibleCount ?? articles.length,
            options:
            {
                origin: base,
                language: user?.language || 'en',
                ...(token ? { unsubscribeUrl: `${base}/web/unsubscribe?token=${encodeURIComponent(token)}` } : {})
            }
        };
    };

    const preview = async userId =>
    {
        const { articles, options } = await prepare(userId);

        return {
            html: weeklyEmailTemplate(articles, options),
            text: weeklyEmailText(articles, options),
            count: articles.length,
            items: articles,
            language: options.language
        };
    };

    const sendToUser = async (userId, { test = false, requestId = randomUUID() } = {}) =>
    {
        const { user, articles, options, eligibleCount } = await prepare(userId, { delivery: true });

        if (user.emailSuppressed)
        {
            throw weeklyFailure('Email is suppressed after a delivery failure. Contact support.', 409);
        }
        if (send === sendWeeklyEmail && !emailConfigured())
        {
            throw weeklyFailure('Email is not configured. Please try later.', 503);
        }
        if (test)
        {
            const recipient = testRecipient();

            if (!recipient || recipient.toLowerCase() !== user.verifiedEmail.toLowerCase())
            {
                throw weeklyFailure('Test email is restricted to the approved verified test inbox.', 409);
            }
            if (!/^[A-Za-z0-9_-]{16,100}$/.test(requestId))
            {
                throw weeklyFailure('Invalid test request identifier.');
            }

            const key = `test/${userId}/${requestId}`;

            if (Deliveries)
            {
                try
                {
                    await Deliveries.create({ userId, key, kind: 'test' });
                }
                catch (error)
                {
                    if (error.code === 11000)
                    {
                        return { sent: false, message: 'This test request was already processed. Check delivery status.' };
                    }

                    throw error;
                }
            }

            try
            {
                const receipt = await send(recipient, articles, { ...options, test: true, idempotencyKey: key });

                if (Deliveries)
                {
                    await Deliveries.updateOne({ key }, { $set: { status: 'accepted', providerId: receipt.id, finalizedAt: now() } });
                }

                return { sent: true, message: 'Test email accepted by the provider. Inbox delivery is not yet confirmed.' };
            }
            catch (error)
            {
                if (Deliveries)
                {
                    await Deliveries.updateOne(
                    {
                        key
                    },
                    {
                        $set: { status: error.uncertain ? 'uncertain' : 'failed', errorCode: error.code || 'EMAIL_FAILED' }
                    });
                }

                throw weeklyFailure('Test email could not be confirmed. Check delivery status before retrying.', 503);
            }
        }
        if (!user.weeklyEmailEnabled)
        {
            return { sent: false };
        }
        if (!articles.length)
        {
            await analytics.record(
            {
                key: `empty:${userId}:${Math.floor(now().getTime() / 604800000)}`,
                userId,
                type: 'skipped',
                reason: 'no_eligible_articles',
                eligibleCount: 0,
                selectedCount: 0
            });

            return { sent: false, message: 'No unread picks yet. Save articles to build your weekly read.' };
        }

        const claim = randomUUID(),
            cutoff = new Date(now().getTime() - 6 * 86400000);
        const claimed = await Users.findOneAndUpdate(
        {
            userId,
            verifiedEmail: user.verifiedEmail,
            weeklyEmailClaim: null,
            weeklyEmailEnabled: true,
            emailSuppressed: { $ne: true },
            $or: [{ lastWeeklyEmailAt: null }, { lastWeeklyEmailAt: { $lt: cutoff } }]
        },
        {
            $set: { weeklyEmailClaim: claim }
        },
        {
            returnDocument: "after"
        });

        if (!claimed)
        {
            return { sent: false, message: "Your reading email was sent recently. Please try later." };
        }

        let providerStarted = false;

        try
        {
            let campaign;

            if (Deliveries)
            {
                campaign = await Deliveries.create(
                {
                    userId,
                    key: claim,
                    kind: 'weekly',
                    articleIds: articles.map(p => p.contentId)
                });
                options.articleUrls = Object.fromEntries(articles.map(p => [p.contentId, `${options.origin}/web/?content=${p.contentId}&digest=${campaign._id}&signature=${digestSignature(String(campaign._id), p.contentId, secret())}`]));
            }

            await analytics.record(
            {
                key: `generated:${claim}`,
                userId,
                type: 'generated',
                campaignId: campaign?._id,
                eligibleCount,
                selectedCount: articles.length
            });
            await analytics.record(
            {
                key: `attempt:${claim}`,
                userId,
                type: 'send_attempt',
                campaignId: campaign?._id,
                selectedCount: articles.length
            });
            providerStarted = true;

            const receipt = await send(
                user.verifiedEmail,
                articles, { ...options, idempotencyKey: claim });

            if (Deliveries)
            {
                await Deliveries.updateOne({ key: claim }, { $set: { status: 'accepted', providerId: receipt.id } });
            }

            await picksService.markPicked(userId, articles.map(p => p.contentId));
            await Users.updateOne({ userId, weeklyEmailClaim: claim }, { $set: { lastWeeklyEmailAt: now(), weeklyEmailClaim: null } });

            if (Deliveries)
            {
                await Deliveries.updateOne({ key: claim }, { $set: { finalizedAt: now() } });
            }

            return { sent: true, message: "Your weekly read is on its way." };
        }
        catch (error)
        { // Keep an ambiguous delivery claimed. Retrying automatically could send twice.
            if (!providerStarted)
            {
                error.uncertain = false;
            }
            if (Deliveries)
            {
                await Deliveries.updateOne(
                {
                    key: claim,
                    status: 'pending'
                },
                {
                    $set:
                    {
                        status: error.uncertain === false ? 'failed' : 'uncertain',
                        errorCode: error.code || 'EMAIL_UNCERTAIN'
                    }
                }).catch(() => {});
            }
            if (error.uncertain === false)
            {
                await Users.updateOne({ userId, weeklyEmailClaim: claim }, { $set: { weeklyEmailClaim: null } });
            }

            console.error(error.uncertain === false ? '[EMAIL] Delivery failed before acceptance; claim released' : '[EMAIL] Delivery uncertain; claim kept for operator review');

            throw weeklyFailure("Email could not be confirmed. Check your inbox before trying again.", 503);
        }
    };

    const decodeUnsubscribe = token =>
    {
        try
        {
            if (typeof token !== 'string' || token.length > 4096)
            {
                return null;
            }

            const data = jwt.verify(token, secret(), { audience: "knozo-weekly", issuer: "knozo", algorithms: ["HS256"] });

            if (data.purpose !== "weekly-unsubscribe" || typeof data.sub !== "string" || typeof data.email !== "string")
            {
                throw new Error();
            }

            return data;
        }
        catch
        {
            return null;
        }
    };

    const unsubscribe = async token =>
    {
        const data = decodeUnsubscribe(token);

        if (!data)
        {
            return false;
        }

        await Users.updateOne({ userId: data.sub, verifiedEmail: data.email }, { $set: { weeklyEmailEnabled: false } });
        await analytics.record(
        {
            key: `optout:${data.sub}:${Math.floor(now().getTime() / 604800000)}`,
            userId: data.sub,
            type: 'opt_out'
        });

        return true;
    };

    const recoverAccepted = async () =>
    {
        if (!Deliveries)
        {
            return;
        }

        const pending = await Deliveries.find(
        {
            kind: 'weekly',
            status: { $in: ['accepted', 'delivered', 'bounced', 'complained'] },
            finalizedAt: null
        }).limit(50).lean();

        for (const delivery of pending)
        {
            await picksService.markPicked(delivery.userId, delivery.articleIds);
            await Users.updateOne(
            {
                userId: delivery.userId,
                weeklyEmailClaim: delivery.key
            },
            {
                $set: { lastWeeklyEmailAt: delivery.createdAt, weeklyEmailClaim: null }
            });
            await Deliveries.updateOne({ _id: delivery._id }, { $set: { finalizedAt: now() } });
        }
    };

    const sendWeeklyEmails = async () =>
    {
        if (process.env.WEEKLY_EMAIL_ENABLED !== 'true')
        {
            return;
        }

        const users = await Users.find({ weeklyEmailEnabled: true, verifiedEmail: { $type: "string" } }).select("userId timezone").lean();

        for (const u of users)
        {
            if (isWeeklyHour(u.timezone || "UTC", now()))
            {
                await sendToUser(u.userId).catch(() => console.error("[EMAIL] Scheduled delivery skipped"));
            }
        }
    };

    const deliveryStatus = async userId =>
    {
        if (!Deliveries)
        {
            return { status: 'none' };
        }

        const delivery = await Deliveries.findOne({ userId }).sort({ createdAt: -1 }).select('status kind createdAt finalizedAt').lean();

        return delivery ? { status: delivery.status, kind: delivery.kind, attemptedAt: delivery.createdAt } : { status: 'none' };
    };

    return {
        deliveryStatus,
        sendToUser,
        sendWeeklyEmails,
        unsubscribe,
        preview,
        recoverAccepted,
        validUnsubscribe: token => Boolean(decodeUnsubscribe(token))
    };
}

export default createWeeklyEmailService();
