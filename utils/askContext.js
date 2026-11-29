// Bounded, extractive passages. Never generate text or modify the saved source.
const normalized = text => text.normalize('NFKC').toLowerCase().replace(/[\u064B-\u065F\u0670]/gu, '');

const terms = text => new Set(normalized(text).match(/[\p{L}\p{N}]{3,}/gu) || []);

const clean = text => typeof text === 'string' ? text.replace(/\s+/gu, ' ').trim() : '';

export const ASK_ARTICLE_CONTEXT_LIMIT = 2000;

export function selectAskContext(record, question, limit = ASK_ARTICLE_CONTEXT_LIMIT)
{
    const summary = clean(record.summary),
        original = clean(record.rawText);
    const prefix = summary ? Array.from(summary).slice(0, 400).join('') : '';

    if (!original || original === summary)
    {
        return Array.from(summary || original).slice(0, limit).join('');
    }

    const budget = limit - prefix.length - (prefix ? 2 : 0);
    const chars = Array.from(original);

    if (chars.length <= budget)
    {
        return [prefix, original].filter(Boolean).join('\n\n');
    }

    const query = terms(question),
        chunks = [];

    for (let start = 0; start < chars.length; start += 480)
    {
        const text = chars.slice(start, start + 640).join('');

        chunks.push({ start, text, words: terms(text) });
    }

    const frequency = new Map([...query].map(word => [word, chunks.filter(c => c.words.has(word)).length]));

    for (const chunk of chunks)
    {
        chunk.score = [...query].reduce((n, word) => n + (chunk.words.has(word) ? 1 / (frequency.get(word) || 1) : 0), 0);
    }

    const selected = [];

    for (const chunk of [...chunks].sort((a, b) => b.score - a.score || a.start - b.start))
    {
        if (chunk.score <= 0 || selected.length === 3)
        {
            break;
        }
        if (selected.every(c => Math.abs(c.start - chunk.start) >= 640))
        {
            selected.push(chunk);
        }
    }
    // Across languages with no lexical overlap, retain distributed source coverage.
    for (const index of [0, Math.floor(chunks.length / 2), chunks.length - 1])
    {
        if (selected.length === 3)
        {
            break;
        }

        const chunk = chunks[index];

        if (selected.every(c => Math.abs(c.start - chunk.start) >= 640))
        {
            selected.push(chunk);
        }
    }

    const passages = selected.sort((a, b) => a.start - b.start).map(c => c.text).join('\n…\n');

    return Array.from([prefix, passages].filter(Boolean).join('\n\n')).slice(0, limit).join('');
}
