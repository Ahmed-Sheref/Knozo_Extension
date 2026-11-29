import provider from './provider.js';
import { weeklyEmailTemplate, weeklyEmailText, weeklyEmailSubject } from './emailTemplate.js';

export const sendWeeklyEmail = (email, contents, options) => provider.send(
{
    to: [email],
    subject: weeklyEmailSubject(contents, options),
    html: weeklyEmailTemplate(contents, options),
    text: weeklyEmailText(contents, options),
    ...(!options.test ?
    {
        headers:
        {
            'List-Unsubscribe': `<${options.unsubscribeUrl}>`,
            'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click'
        }
    } : {})
},
{
    idempotencyKey: options.idempotencyKey
});
