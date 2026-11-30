import { randomUUID } from "node:crypto";
import UsageCounter from "../Models/UsageCounter.js";
import accessService from "./subscriptionAccessService.js";
import plans, { prices } from "../config/plans.js";
import earlyAccessFeatures from "../config/earlyAccess.js";
import { polarEnvironment } from "../integrations/polar/polarClient.js";
import { vectorSearchEnabled } from "../config/vectorSearch.js";

export function usagePeriod(window, now = new Date())
{
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const end = new Date(start);

    if (window === "month")
    {
        start.setUTCDate(1);
        end.setUTCDate(1);
        end.setUTCMonth(end.getUTCMonth() + 1);
    }
    else if (window === "week")
    {
        start.setUTCDate(start.getUTCDate() - (start.getUTCDay() + 6) % 7);
        end.setTime(start.getTime());
        end.setUTCDate(end.getUTCDate() + 7);
    }
    else if (window === "day")
    {
        end.setUTCDate(end.getUTCDate() + 1);
    }
    else
    {
        throw new Error("Invalid usage window");
    }

    return { key: `${window}:${start.toISOString().slice(0, 10)}`, resetsAt: end };
}

export function createPlanUsageService(
{
    Counters = UsageCounter,
    access = accessService,
    now = () => new Date(),
    environment = polarEnvironment
} = {})
{
    let ready;

    const initialize = async () =>
    {
        ready ??= Counters.createIndexes().catch(error =>
        {
            ready = null;

            throw error;
        });
        await ready;
    };

    const planFor = async userId =>
    {
        const status = await access.getStatus(userId);
        const plan = status.proActive ? "pro" : "free";

        return { plan, status, limits: plans[plan] };
    };

    const specification = async (userId, kind, context) =>
    {
        if (typeof userId !== "string" || !userId || !["summaries", "ask", "semantic"].includes(kind))
        {
            throw new Error("Invalid usage owner or kind");
        }

        const info = context || await planFor(userId);
        const window = kind === "summaries" ? "month" : kind === "ask" ? "day" : info.limits.semanticSearch.window;
        const limit = kind === "summaries" ? info.limits.summariesPerMonth : kind === "ask" ? info.limits.askPerDay : info.limits.semanticSearch.limit;
        const period = usagePeriod(window, now());

        return {
            info,
            limit,
            window,
            resetsAt: period.resetsAt,
            filter: { userId, kind, period: `${environment()}:${period.key}` }
        };
    };

    const reserve = async (userId, kind) =>
    {
        const spec = await specification(userId, kind);

        if (spec.limit === null)
        {
            return { unlimited: true, spec };
        }

        await initialize();

        try
        {
            await Counters.updateOne(spec.filter, { $setOnInsert: { used: 0, reservations: [] } }, { upsert: true });
        }
        catch (error)
        {
            if (error.code !== 11000)
            {
                throw error;
            }
        }

        // Discard abandoned reservations; a late worker cannot commit an expired lease.
        await Counters.updateOne(
            spec.filter,
            [
            {
                $set:
                {
                    reservations:
                    {
                        $filter:
                        {
                            input: { $ifNull: ["$reservations", []] },
                            as: "lease",
                            cond: { $gt: ["$$lease.expiresAt", now()] }
                        }
                    }
                }
            }],
            {
                updatePipeline: true
            });

        const id = randomUUID();
        const result = await Counters.findOneAndUpdate(
        {
            ...spec.filter,
            $expr: { $lt: [{ $add: ["$used", { $size: { $ifNull: ["$reservations", []] } }] }, spec.limit] }
        },
        {
            $push: { reservations: { id, expiresAt: new Date(now().getTime() + 120000) } }
        },
        {
            new: true
        }).select("_id");

        return result ? { id, spec } : null;
    };

    const complete = async (lease, { session } = {}) =>
    {
        if (!lease)
        {
            return false;
        }
        if (lease.unlimited)
        {
            return true;
        }

        const result = await Counters.updateOne(
        {
            ...lease.spec.filter,
            reservations: { $elemMatch: { id: lease.id, expiresAt: { $gt: now() } } }
        },
        {
            $inc: { used: 1 },
            $pull: { reservations: { id: lease.id } }
        },
        {
            ...(session ? { session } : {})
        });

        return result.modifiedCount === 1;
    };

    const release = async lease =>
    {
        if (lease && !lease.unlimited)
        {
            await Counters.updateOne(lease.spec.filter, { $pull: { reservations: { id: lease.id } } });
        }
    };

    const consume = async (userId, kind) =>
    {
        const lease = await reserve(userId, kind);

        if (!lease)
        {
            return false;
        }

        return complete(lease);
    };

    const getUsage = async (userId, kind) =>
    {
        const spec = await specification(userId, kind);
        const counter = spec.limit === null ? null : await Counters.findOne(spec.filter).lean();

        return {
            used: counter?.used || 0,
            limit: spec.limit,
            window: spec.window,
            resetsAt: spec.resetsAt
        };
    };

    const getPlan = async userId =>
    {
        const info = await planFor(userId);
        const usage = {};

        for (const kind of ["summaries", "ask", "semantic"])
        {
            const spec = await specification(userId, kind, info);
            const counter = spec.limit === null ? null : await Counters.findOne(spec.filter).lean();

            usage[kind] = {
                used: counter?.used || 0,
                limit: spec.limit,
                resetsAt: spec.resetsAt,
                ...(kind === "semantic" ? { window: spec.window } : {})
            };
        }

        return {
            plan: info.plan,
            status: info.status.status,
            renewsAt: info.status.currentPeriodEnd,
            cancelAtPeriodEnd: info.status.cancelAtPeriodEnd,
            interval: info.status.billingInterval,
            earlyAccess: info.plan === "pro",
            earlyAccessFeatures: info.plan === "pro" ? earlyAccessFeatures : [],
            usage,
            limits: plans,
            prices,
            environment: environment(),
            semanticEnabled: vectorSearchEnabled()
        };
    };

    return {
        reserve,
        complete,
        release,
        consume,
        getPlan,
        planFor,
        getUsage
    };
}

export default createPlanUsageService();
