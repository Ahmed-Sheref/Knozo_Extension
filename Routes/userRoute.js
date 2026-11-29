import express from 'express';
import userSettingsService from '../services/userSettingsService.js';
import { asyncHandler } from '../middleware/errorMiddleware.js';
import aiPreferences from '../services/aiPreferencesService.js';
import User from '../Models/User.js';
import readingPreferences from '../services/readingPreferencesService.js';

const router = express.Router();

router.get('/reading-preferences', asyncHandler(async (req, res) => res.json({ status: 'success', data: await readingPreferences.get(req.user.userId) })));

router.post('/reading-preferences', asyncHandler(async (req, res) => res.json({ status: 'success', data: await readingPreferences.update(req.user.userId, req.body) })));

router.post('/logout', asyncHandler(async (req, res) =>
{
    await User.updateOne({ userId: req.user.userId }, { $inc: { authVersion: 1 } });
    res.json({ status: 'success' });
}));

router.get('/ai-preferences', asyncHandler(async (req, res) => res.json({ status: 'success', data: await aiPreferences.get(req.user.userId) })));

router.post('/ai-preferences', asyncHandler(async (req, res) => res.json({ status: 'success', data: await aiPreferences.update(req.user.userId, req.body) })));

const validateEmailInput = ({ userId, email, weeklyEmailEnabled }) =>
{
    if (!userId || typeof userId !== 'string' || userId.trim() === '')
    {
        return 'userId is required and must be a non-empty string';
    }
    if (!email || typeof email !== 'string' || email.trim() === '')
    {
        return 'email is required and must be a non-empty string';
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!emailRegex.test(email.trim()))
    {
        return 'email must be a valid email address';
    }
    if (weeklyEmailEnabled !== undefined && typeof weeklyEmailEnabled !== 'boolean')
    {
        return 'weeklyEmailEnabled must be a boolean value';
    }

    return null;
};

router.post('/email', asyncHandler(async (req, res) =>
{
    const userId = req.user.userId;
    const { email, weeklyEmailEnabled } = req.body;
    const validationError = validateEmailInput({ userId, email, weeklyEmailEnabled });

    if (validationError)
    {
        const error = new Error(validationError);

        error.status = 400;

        throw error;
    }

    await userSettingsService.updateEmail({ userId, email, weeklyEmailEnabled });
    res.json({ status: 'success', message: 'Email settings updated!' });
}));

router.get('/preferences/me', asyncHandler(async (req, res) =>
{
    const userId = req.user.userId;
    const data = await userSettingsService.getPreferences(userId);

    res.json({ status: 'success', data });
}));

export default router;
