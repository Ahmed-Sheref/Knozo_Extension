// Elapsed-time scheduling avoids local-time DST loops and overlapping scans.
export function startPeriodicWorker(work, milliseconds, report)
{
    let active = null,
        stopped = false;

    const run = () =>
    {
        if (stopped || active)
        {
            return;
        }

        active = Promise.resolve().then(work).catch(() => report()).finally(() =>
        {
            active = null;
        });
    };

    const timer = setInterval(run, milliseconds);

    timer.unref?.();
    run();

    return {
        async stop()
        {
            stopped = true;
            clearInterval(timer);
            await active;
        }
    };
}
