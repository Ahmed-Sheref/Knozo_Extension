import User from '../Models/User.js';

export function createAiPreferencesService({ Users = User } = {})
{
    return {
        async get(userId)
        {
            const user = await Users.findOne({ userId }).select('aiOutputLanguage').lean();

            return { aiOutputLanguage: user?.aiOutputLanguage || null };
        },
        async update(userId, body)
        {
            if (!body || Object.keys(body).length !== 1 || !['auto', 'en', 'ar'].includes(body.aiOutputLanguage))
            {
                throw Object.assign(new Error('Choose Auto, English or Arabic.'), { statusCode: 400 });
            }

            await Users.updateOne({ userId }, { $set: { aiOutputLanguage: body.aiOutputLanguage } }, { runValidators: true });

            return { aiOutputLanguage: body.aiOutputLanguage };
        }
    };
}

export default createAiPreferencesService();
