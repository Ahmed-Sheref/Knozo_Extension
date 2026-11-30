import test from 'node:test';
import assert from 'node:assert/strict';
import { eligibleArticle, rankPicks, readingMinutes } from '../services/picksService.js';
import { digestPolicy, DAY_MS } from '../config/weeklyDigest.js';
import { digestSignature, validDigestLink, safeReadingReturn } from '../auth/digestLink.js';
const now = new Date('2026-11-29T09:00:00Z');
const article = (changes = {}) => ({ _id: 'a'.repeat(24), title: 'Memory and sleep', rawText: 'word '.repeat(441), summary: 'A saved summary', createdAt: new Date(now - 8 * DAY_MS), tags: ['sleep'], url: 'https://sleep.test/article', ...changes });
test('digest eligibility distinguishes opening, finishing, snooze and cooldown boundaries', () => {
    assert.equal(eligibleArticle(article(), now), true);
    for (const patch of [{ createdAt: new Date(now - 6 * DAY_MS) }, { summary: ' ' }, { summary: null }, { finishedAt: now }, { isRead: true }, { snoozedUntil: new Date(+now + 1) }, { lastDigestOpenedAt: new Date(now - 13 * DAY_MS) }, { lastPickedAt: new Date(now - 13 * DAY_MS) }]) assert.equal(eligibleArticle(article(patch), now), false);
    for (const patch of [{ openedAt: now }, { snoozedUntil: now }, { lastDigestOpenedAt: new Date(now - 14 * DAY_MS) }, { createdAt: new Date(now - 7 * DAY_MS) }, { createdAt: new Date(now - 1000 * DAY_MS) }]) assert.equal(eligibleArticle(article(patch), now), true);
    assert.equal(digestPolicy({ WEEKLY_DIGEST_MIN_AGE_DAYS: '10' }).minimumAgeDays, 10);
    assert.throws(() => digestPolicy({ WEEKLY_DIGEST_MIN_AGE_DAYS: 'NaN' }));
});
test('diversity selects different topics and domains, deduplicates and remains deterministic for 0/1/2/3 results', () => {
    const a = article(), b = article({ _id: 'b'.repeat(24), title: 'Sleep habits', url: 'https://sleep.test/b' });
    const c = article({ _id: 'c'.repeat(24), title: 'MongoDB transactions', tags: ['database'], url: 'https://database.test/c' });
    const d = article({ _id: 'd'.repeat(24), title: 'Urban gardening', tags: ['garden'], url: 'https://garden.test/d' });
    const ranked = rankPicks([b, a, c, d, a], now);
    assert.deepEqual(ranked.map(r => r.contentId), [a._id, c._id, d._id]);
    assert.deepEqual(rankPicks([d, c, a, b], now), ranked);
    assert.equal(rankPicks([], now).length, 0);
    assert.equal(rankPicks([a], now).length, 1);
    assert.equal(rankPicks([a, c], now).length, 2);
    assert.equal(rankPicks([a, { ...b, url: a.url + '?utm_source=test' }], now).length, 1);
    assert.equal(readingMinutes('word '.repeat(441)), 3);
    assert.equal(readingMinutes('word', 8), 8);
    assert.equal(rankPicks([article({ tags: undefined })], now)[0].reasonType, 'saved');
});
test('interest explanations require other recent saved tags; deep links are signed and cannot redirect off-site', () => {
    assert.equal(rankPicks([article()], now)[0].reasonType, 'saved');
    assert.equal(rankPicks([article()], now, { recent: [article({ createdAt: now })] })[0].reasonType, 'related');
    const campaign = 'b'.repeat(24), id = 'a'.repeat(24), secret = 'test-only-key';
    const signature = digestSignature(campaign, id, secret);
    assert.equal(validDigestLink(campaign, id, signature, secret), true);
    assert.equal(validDigestLink('c'.repeat(24), id, signature, secret), false);
    assert.equal(safeReadingReturn(`/web/?content=${id}&digest=${campaign}&signature=${signature}`)?.startsWith('/web/'), true);
    for (const path of ['https://evil.test/web/?content=' + id, '//evil.test/web/?content=' + id, '/web/?content=' + id + '&next=https://evil.test']) assert.equal(safeReadingReturn(path), null);
});
