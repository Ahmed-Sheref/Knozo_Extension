import test from 'node:test';
import assert from 'node:assert/strict';

import { validateContentInput, validateQuizObject } from '../validators/contentValidator.js';

test('validateContentInput returns null for valid content', () => 
{
    const result = validateContentInput(
    {
        userId: 'user123',
        title: 'Node.js Article',
        rawText: 'This is a valid article'
    });

    assert.equal(result, null);
});

test('invalid content throws a client error with the existing message', () =>
{
    const valid = { userId: 'user123', title: 'Article', rawText: 'Readable text' };
    for (const [override, message] of [
        [{ userId: '' }, 'userId is required and must be a non-empty string'],
        [{ title: 42 }, 'title is required and must be a non-empty string'],
        [{ rawText: '  ' }, 'rawText is required and must be a non-empty string'],
        [{ title: 'a'.repeat(501) }, 'title must be less than 500 characters'],
        [{ rawText: 'a'.repeat(100001) }, 'rawText must be less than 100,000 characters']
    ])
        assert.throws(() => validateContentInput({ ...valid, ...override }), { statusCode: 400, message });
    assert.equal(validateContentInput({ ...valid, title: 'a'.repeat(500), rawText: 'a'.repeat(100000) }), null);
});

test('optional quiz is accepted and invalid generated quizzes throw client errors', () =>
{
    const valid = { question: 'Which?', options: ['A', 'B'], correctAnswer: 'A' };
    assert.equal(validateQuizObject(null), null);
    assert.equal(validateQuizObject(valid), null);
    for (const [override, message] of [
        [{ question: '' }, 'quiz.question is required and must be a non-empty string'],
        [{ options: ['A'] }, 'quiz.options must be an array with at least 2 options'],
        [{ options: ['A', ''] }, 'all quiz.options must be non-empty strings'],
        [{ correctAnswer: '' }, 'quiz.correctAnswer is required and must be a non-empty string'],
        [{ correctAnswer: 'C' }, 'quiz.correctAnswer must exist in quiz.options']
    ])
        assert.throws(() => validateQuizObject({ ...valid, ...override }), { statusCode: 400, message });
});
