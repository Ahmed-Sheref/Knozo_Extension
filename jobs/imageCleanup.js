import cleanup from "../services/imageCleanupService.js";

// Keep the existing entry point, but use elapsed-time scheduling. node-cron
// 4.2.1 can walk backwards through Cairo's repeated DST hour and spin forever.
export function startImageCleanupCron({ cleanupTask = cleanup } = {})
{
    let running = false;

    const run = async () =>
    {
        if (running)
        {
            return;
        }

        running = true;

        try
        {
            await cleanupTask();
        }
        catch
        {
            console.error("[IMAGES] Cleanup job failed");
        }
        finally
        {
            running = false;
        }
    };

    const task = setInterval(run, 15 * 60 * 1000);

    task.unref?.();
    void run();

    const stop = () => clearInterval(task);

    return { stop, destroy: stop };
}
