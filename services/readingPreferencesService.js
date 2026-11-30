import User from '../Models/User.js';
import { validTimezone } from './weeklyPreferencesService.js';

export function createReadingPreferences({ Users = User } = {})
{
    return {
        async get(userId)
        {
            const user = await Users.findOne({ userId }).select('language timezone').lean();

            return { language: user?.language || 'en', timezone: user?.timezone || 'UTC' };
        },
        async update(userId, body)
        {
            if (!body ||
                !Object.keys(body).length ||
                Object.keys(body).some(k => !['language', 'timezone'].includes(k)) ||
                body.language !== undefined &&
                !['ar', 'en'].includes(body.language) ||
                body.timezone !== undefined &&
                !validTimezone(body.timezone))
            {
                throw Object.assign(new Error('Choose a supported language and timezone.'), { statusCode: 400 });
            }

            await Users.updateOne({ userId }, { $set: body }, { runValidators: true });

            return this.get(userId);
        }
    };
}

export default createReadingPreferences();
