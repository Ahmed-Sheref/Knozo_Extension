import ReadingEvent from '../Models/ReadingEvent.js';
import Subscription from '../Models/Subscription.js';
import { subscriptionHasPro } from './subscriptionAccessService.js';
import { polarEnvironment } from '../integrations/polar/polarClient.js';
import { DAY_MS } from '../config/weeklyDigest.js';

const ratio = (n, d) => d ? n / d : null;

export function weeklyReadingMetrics(events, { from, until, asOf = new Date(), proUsers = new Set() })
{
    const inWindow = event => new Date(event.at) >= from && new Date(event.at) < until;

    const generated = events.filter(e => e.type === 'generated' && inWindow(e));
    const campaigns = new Set(generated.map(e => String(e.campaignId)));

    const cohortEvents = type => events.filter(e => e.type === type && campaigns.has(String(e.campaignId)) && new Date(e.at) <= asOf);

    const pairs = type => new Set(cohortEvents(type).filter(e => e.contentId).map(e => `${e.campaignId}:${e.contentId}`));

    const clicks = pairs('digest_click'),
        finished = pairs('finished'),
        snoozed = pairs('snoozed');
    const attempts = new Set(cohortEvents('send_attempt').map(e => String(e.campaignId)));
    const delivered = new Set(cohortEvents('delivered').map(e => String(e.campaignId)));
    const skipped = events.filter(e => e.type === 'skipped' && e.reason === 'no_eligible_articles' && inWindow(e));
    const selected = generated.reduce((n, e) => n + (e.selectedCount || 0), 0);
    const mature = new Map();

    for (const e of generated)
    {
        if (+asOf - +new Date(e.at) >= 7 * DAY_MS && (!mature.has(e.userId) || new Date(e.at) < mature.get(e.userId)))
        {
            mature.set(e.userId, new Date(e.at));
        }
    }

    const returning = new Set(events.filter(e => e.type === 'return' && mature.has(e.userId) && +new Date(e.at) >= +mature.get(e.userId) + 7 * DAY_MS && +new Date(e.at) < +mature.get(e.userId) + 14 * DAY_MS).map(e => e.userId));

    return {
        generatedDigests: generated.length,
        eligibleArticles: generated.reduce((n, e) => n + (e.eligibleCount || 0), 0),
        selectedArticles: selected,
        attemptedDigests: attempts.size,
        deliveredDigests: delivered.size,
        bouncedDigests: new Set(cohortEvents('bounced').map(e => String(e.campaignId))).size,
        deliveryRate: ratio(delivered.size, attempts.size),
        articleClickThroughRate: ratio(clicks.size, selected),
        clickToFinishedRate: ratio([...finished].filter(key => clicks.has(key)).length, clicks.size),
        snoozeRate: ratio(snoozed.size, selected),
        matureReturningUserCohort: mature.size,
        subsequentWeekReturnRate: ratio(returning.size, mature.size),
        noEligibleDigestRate: ratio(skipped.length, generated.length + skipped.length),
        singleRecommendationRate: ratio(generated.filter(e => e.selectedCount === 1).length, generated.length),
        optOutUsers: new Set(events.filter(e => e.type === 'opt_out' && inWindow(e)).map(e => e.userId)).size,
        weeklyProRetentionAtReportTime: ratio([...mature.keys()].filter(user => proUsers.has(user)).length, mature.size)
    };
}

export async function weeklyReadingReport(
{
    from,
    until,
    asOf = new Date(),
    Events = ReadingEvent,
    Subscriptions = Subscription,
    environment = polarEnvironment()
})
{
    if (!Number.isFinite(+from) || !Number.isFinite(+until) || until <= from || +until - +from > 31 * DAY_MS)
    {
        throw new Error('Choose a report window of 1–31 days');
    }

    const events = await Events.find({ at: { $gte: from, $lte: asOf } }).limit(100001).lean();

    if (events.length > 100000)
    {
        throw new Error('Reporting window too large; narrow the dates');
    }

    const owners = [...new Set(events.filter(e => e.type === 'generated').map(e => e.userId))];
    const subscriptions = await Subscriptions.find({ environment, userId: { $in: owners } }).lean();
    const proUsers = new Set(subscriptions.filter(s => subscriptionHasPro(s, asOf)).map(s => s.userId));

    return {
        from,
        until,
        asOf,
        environment,
        metrics: weeklyReadingMetrics(events,
        {
            from,
            until,
            asOf,
            proUsers
        }),
        notes: ['No open pixels. Clicks are not proof of reading or usefulness.', 'Return cohort includes users observed for at least seven days; dashboard returns only.', 'Pro retention is current entitlement among mature digest recipients, not reconstructed historical billing.', 'Rates with no denominator are null, not zero.']
    };
}
