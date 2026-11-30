import test from 'node:test';
import assert from 'node:assert/strict';
import { createAiPreferencesService } from '../services/aiPreferencesService.js';
import { outputLanguageInstruction } from '../ai/generativeAI.js';
test('AI preferences validate supported languages and enforce authenticated ownership', async () => {
    const calls = [];
    const service = createAiPreferencesService({ Users: { updateOne: async (filter, update) => calls.push({ filter, update }) } });
    for (const aiOutputLanguage of ['auto', 'ar', 'en']) assert.deepEqual(await service.update('owner', { aiOutputLanguage }), { aiOutputLanguage });
    assert.ok(calls.every(c => c.filter.userId === 'owner'));
    for (const body of [{ aiOutputLanguage: 'fr' }, { aiOutputLanguage: 'ar', userId: 'other' }, { aiOutputLanguage: { $ne: null } }]) await assert.rejects(service.update('owner', body), { statusCode: 400 });
    assert.equal(outputLanguageInstruction(undefined), '');
    assert.match(outputLanguageInstruction('auto'), /source content/);
    assert.match(outputLanguageInstruction('auto', 'question'), /question/);
    assert.match(outputLanguageInstruction('ar'), /Arabic/);
});
