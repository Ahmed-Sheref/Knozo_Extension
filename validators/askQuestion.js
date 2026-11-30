export const ASK_MAX_QUESTION_LENGTH = 500;

const invalidAsk = message => Object.assign(new Error(message), { statusCode: 400 });

export function askQuestion(body)
{
    if (!body ||
        typeof body !== "object" ||
        Array.isArray(body) ||
        Object.keys(body).length !== 1 ||
        !Object.prototype.hasOwnProperty.call(body, "question"))
    {
        throw invalidAsk("Ask accepts only question.");
    }
    if (typeof body.question !== "string" || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(body.question))
    {
        throw invalidAsk("Enter a question, up to 500 characters.");
    }

    const q = body.question.replace(/\s+/gu, " ").trim();

    if (!q || Array.from(q).length > ASK_MAX_QUESTION_LENGTH)
    {
        throw invalidAsk("Enter a question, up to 500 characters.");
    }

    return q;
}
