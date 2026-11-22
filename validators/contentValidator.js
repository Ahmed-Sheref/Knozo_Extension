const invalidContent = message => Object.assign(new Error(message), { statusCode: 400 });

const validateQuizObject = (quiz) =>
{
    if (!quiz || typeof quiz !== 'object')
    {
        return null; // Quiz is optional
    }
    if (!quiz.question || typeof quiz.question !== 'string' || quiz.question.trim() === '')
    {
        throw invalidContent('quiz.question is required and must be a non-empty string');
    }
    if (!Array.isArray(quiz.options) || quiz.options.length < 2)
    {
        throw invalidContent('quiz.options must be an array with at least 2 options');
    }
    if (quiz.options.some(option => !option || typeof option !== 'string' || option.trim() === ''))
    {
        throw invalidContent('all quiz.options must be non-empty strings');
    }
    if (!quiz.correctAnswer || typeof quiz.correctAnswer !== 'string' || quiz.correctAnswer.trim() === '')
    {
        throw invalidContent('quiz.correctAnswer is required and must be a non-empty string');
    }
    if (!quiz.options.includes(quiz.correctAnswer))
    {
        throw invalidContent('quiz.correctAnswer must exist in quiz.options');
    }

    return null;
};

const validateContentInput = ({ userId, title, rawText }) =>
{
    if (!userId || typeof userId !== 'string' || userId.trim() === '')
    {
        throw invalidContent('userId is required and must be a non-empty string');
    }
    if (!title || typeof title !== 'string' || title.trim() === '')
    {
        throw invalidContent('title is required and must be a non-empty string');
    }
    if (!rawText || typeof rawText !== 'string' || rawText.trim() === '')
    {
        throw invalidContent('rawText is required and must be a non-empty string');
    }
    if (title.length > 500)
    {
        throw invalidContent('title must be less than 500 characters');
    }
    if (rawText.length > 100000)
    {
        throw invalidContent('rawText must be less than 100,000 characters');
    }

    return null;
};

export
{
    validateContentInput,
    validateQuizObject
};
