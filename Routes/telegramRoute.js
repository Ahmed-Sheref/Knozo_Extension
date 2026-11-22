import express from 'express';
import telegramWebhookService from '../services/telegramWebhookService.js';

const router = express.Router();

router.post('/webhook', async (req, res) =>
{
    const status = await telegramWebhookService.processUpdate(
    {
        expectedSecret: process.env.TELEGRAM_WEBHOOK_SECRET,
        receivedSecret: req.get('X-Telegram-Bot-Api-Secret-Token'),
        update: req.body
    });

    return res.sendStatus(status);
});

export default router;
