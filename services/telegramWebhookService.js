import bot from '../jobs/telegramBot.js';
import { timingSafeEqual } from 'node:crypto';

export const createTelegramWebhookService = ({ botClient = bot } = {}) =>
{
    const status = code => code;

    const processUpdate = async ({ expectedSecret, receivedSecret, update }) =>
    {
        if (!expectedSecret)
        {
            console.error("[TELEGRAM] Webhook secret is not configured");

            return status(503);
        }
        if (typeof receivedSecret !== "string")
        {
            return status(403);
        }

        const expectedBuffer = Buffer.from(expectedSecret);
        const receivedBuffer = Buffer.from(receivedSecret);

        if (expectedBuffer.length !== receivedBuffer.length || !timingSafeEqual(expectedBuffer, receivedBuffer))
        {
            return status(403);
        }

        console.log("[TELEGRAM] Webhook reached:", update?.update_id, update?.message?.text);

        try
        {
            await botClient.processUpdate(update);

            return status(200);
        }
        catch (error)
        {
            console.error("[TELEGRAM] Webhook error:", error);

            return status(500);
        }
    };

    return { processUpdate };
};

export default createTelegramWebhookService();
