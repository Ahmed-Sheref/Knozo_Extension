import
{
    jwt,
    string,
    body,
    success,
    errors
}
from './auth.docs.js';
export const userDocs = {
    '/api/v1/User/reading-preferences': {
        get: { tags: ['User Preferences'], security: jwt, summary: 'Read language and timezone for reading and email', responses: { ...errors, 200: success('Reading preferences') } },
        post: { tags: ['User Preferences'], security: jwt, summary: 'Update reading language and timezone without changing email opt-in', requestBody: body({ language: { type:'string',enum:['en','ar'] }, timezone:{type:'string'} }, []), responses: { ...errors, 200: success('Reading preferences saved') } }
    },
    '/api/v1/User/logout': { post: { tags: ['User Preferences'], security: jwt, summary: 'Revoke all extension bearer sessions for this account', responses: { ...errors, 200: success('Extension sessions revoked') } } },
    '/api/v1/User/ai-preferences': {
        get: { tags: ['User Preferences'], security: jwt, summary: 'Read the authenticated user AI output language', responses: { ...errors, 200: success('AI output language') } },
        post: { tags: ['User Preferences'], security: jwt, summary: 'Set AI output language', requestBody: body({ aiOutputLanguage: { type: 'string', enum: ['auto', 'en', 'ar'] } }, ['aiOutputLanguage']), responses: { ...errors, 200: success('AI language saved') } }
    },
    '/api/v1/User/email':
    {
        post:
        {
            tags: ['User Preferences'],
            security: jwt,
            summary: 'Update authenticated account email and digest preference',
            description: 'Ownership comes from JWT, not request userId. Supported backend feature temporarily absent from the extension. Existing schedules remain active until explicitly changed.',
            requestBody: body(
            {
                email:
                {
                    type: 'string',
                    format: 'email'
                },
                weeklyEmailEnabled:
                {
                    type: 'boolean'
                }
            }, ['email']),
            responses:
            {
                ...errors,
                200:
                {
                    description: 'status: success; message: Email settings updated!'
                }
            }
        }
    },

    '/api/v1/User/preferences/me':
    {
        get:
        {
            tags: ['User Preferences'],
            security: jwt,
            summary: 'Read authenticated delivery preferences',
            responses:
            {
                ...errors,
                200: success('Preferences with defaults for missing values',
                {
                    userId: string,
                    email: string,
                    weeklyEmailEnabled:
                    {
                        type: 'boolean',
                        default: false
                    },


                })
            }
        }
    }
};
