import express from 'express';
import userSettingsService from '../services/userSettingsService.js';
import { asyncHandler } from '../middleware/errorMiddleware.js';

const router = express.Router();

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

const validateQuizPreferencesInput = ({ userId, receiveTelegramQuiz }) =>
{
    if (!userId || typeof userId !== 'string' || userId.trim() === '')
    {
        return 'userId is required and must be a non-empty string';
    }

    if (typeof receiveTelegramQuiz !== 'boolean')
    {
        return 'receiveTelegramQuiz must be a boolean value';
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

    res.json(
    {
        status: 'success',
        message: 'Email settings updated!'
    });
}));

router.post('/quiz-preferences', asyncHandler(async (req, res) =>
{
    const userId = req.user.userId;
    const { receiveTelegramQuiz } = req.body;

    const validationError = validateQuizPreferencesInput({ userId, receiveTelegramQuiz });

    if (validationError)
    {
        const error = new Error(validationError);
        error.status = 400;
        throw error;
    }

    const updatedUser = await userSettingsService.updateQuizPreferences({ userId, receiveTelegramQuiz });

    res.json(
    {
        status: 'success',
        message: 'Quiz preferences updated!',
        data: 
        {
            userId: updatedUser.userId,
            receiveTelegramQuiz: updatedUser.receiveTelegramQuiz
        }
    });
}));

router.get('/preferences/me', asyncHandler(async (req, res) =>
{
    const userId = req.user.userId;

    const data = await userSettingsService.getPreferences(userId);
    res.json({ status: 'success', data });
}));

export default router;