import Settings from '../Models/User.js';

export const createUserSettingsService = ({ UserModel = Settings } = {}) =>
{
    return {
        updateEmail({ userId, email, weeklyEmailEnabled })
        {
            return UserModel.findOneAndUpdate(
            {
                userId
            },
            {
                email,
                weeklyEmailEnabled
            },
            {
                upsert: true,
                new: true,
                setDefaultsOnInsert: true
            });
        },
        updateQuizPreferences({ userId, receiveTelegramQuiz })
        {
            return UserModel.findOneAndUpdate({ userId }, { receiveTelegramQuiz }, { upsert: true, new: true, setDefaultsOnInsert: true });
        },
        async getPreferences(userId)
        {
            const user = await UserModel.findOne({ userId }).lean();

            return {
                userId,
                email: user?.email ?? '',
                weeklyEmailEnabled: user?.weeklyEmailEnabled ?? false,
                receiveTelegramQuiz: user?.receiveTelegramQuiz ?? true,
                telegramConnected: user?.telegramConnected ?? false,
                telegramChatId: user?.telegramChatId ?? null
            };
        }
    };
};

export default createUserSettingsService();
