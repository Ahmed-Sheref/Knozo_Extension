const days = (env, key, fallback) =>
{
    const value = Number(env[key] ?? fallback);

    if (!Number.isInteger(value) || value < 1 || value > 365)
    {
        throw new Error(`Invalid ${key}`);
    }

    return value;
};

export const DAY_MS = 86400000;

export function digestPolicy(env = process.env)
{
    return {
        minimumAgeDays: days(env, 'WEEKLY_DIGEST_MIN_AGE_DAYS', 7),
        openCooldownDays: days(env, 'WEEKLY_DIGEST_OPEN_COOLDOWN_DAYS', 14),
        recommendationCooldownDays: 14,
        snoozeDays: 14,
        maximum: 3
    };
}
