import test from 'node:test';
import assert from 'node:assert/strict';
import { createWeeklyEmailService } from '../services/weeklyEmailService.js';
import { weeklyEmailTemplate, weeklyEmailText, weeklyEmailSubject } from '../mail/emailTemplate.js';
import { weeklyReadingMetrics } from '../services/weeklyReadingReportService.js';
test('Free preview uses real owner articles without email verification, Pro entitlement, writes or AI', async () => {
    let sends = 0;
    const articles = [{ contentId: 'a'.repeat(24), title: 'Owner article', summary: 'Existing summary', readMinutes: 2, savedAt: new Date('2026-10-01') }];
    const service = createWeeklyEmailService({ Users: { findOne: query => { assert.deepEqual(query, { userId: 'free-owner' }); return { select() { return this; }, lean: async () => ({ language: 'ar' }) }; } },
        subscriptions: { hasPro: async () => assert.fail('Preview must not require Pro') }, secret: () => undefined,
        picksService: { getPicks: async owner => { assert.equal(owner, 'free-owner'); return articles; }, markPicked: async () => assert.fail('No recommendation mutation') },
        origin: () => 'https://knozo.example', send: async () => { sends++; }, analytics: { record: async () => assert.fail('Preview must not write') } });
    const preview = await service.preview('free-owner');
    assert.equal(preview.count, 1); assert.equal(preview.items[0].title, 'Owner article');
    assert.match(preview.html, /dir="rtl"/); assert.equal(sends, 0);
});
test('localized email keeps source titles, escapes HTML, uses actual counts and a safe CTA for every article', () => {
    const article = { contentId: 'b'.repeat(24), title: '<img src=x onerror="bad()"> English title', summary: '<script>unsafe</script>' + ' text'.repeat(100), readMinutes: 4, reasonType: 'saved', savedAt: '2026-10-15', domain: 'example.test' };
    for (const language of ['en', 'ar']) {
        const options = { language, origin: 'https://knozo.example', unsubscribeUrl: 'https://knozo.example/web/unsubscribe?token=signed', articleUrls: { [article.contentId]: 'javascript:alert(1)' } };
        const html = weeklyEmailTemplate([article], options), text = weeklyEmailText([article], options);
        assert.ok(html.includes(language === 'ar' ? 'افتح في Knozo' : 'Open in Knozo'));
        assert.ok(html.includes('English title')); assert.ok(html.includes('&lt;img'));
        assert.doesNotMatch(html, /<script>|javascript:|onerror="bad/);
        assert.doesNotMatch(html + weeklyEmailSubject([article], options), /3 things/);
        assert.ok(text.includes('https://knozo.example/web/?content=' + article.contentId));
        assert.equal((weeklyEmailTemplate([article, { ...article, contentId: 'c'.repeat(24) }], options).match(/padding:11px 18px/g) || []).length, 2);
    }
    assert.match(weeklyEmailTemplate([], { language: 'en', origin: 'https://knozo.example' }), /No eligible articles/);
});
test('digest analytics measures real outcomes and does not infer reading from clicks', () => {
    const from = new Date('2026-11-01'), until = new Date('2026-11-08'), asOf = new Date('2026-11-16');
    const e = (type, extras = {}) => ({ type, userId: 'owner', campaignId: 'campaign', at: new Date('2026-11-02'), ...extras });
    const events = [e('generated', { selectedCount: 2, eligibleCount: 8 }), e('send_attempt'), e('delivered'), e('delivered'),
        e('digest_click', { contentId: 'one' }), e('digest_click', { contentId: 'one' }), e('finished', { contentId: 'one' }), e('snoozed', { contentId: 'two' }),
        e('return', { at: new Date('2026-11-10') }), e('skipped', { reason: 'no_eligible_articles', campaignId: null, userId: 'other' }), e('opt_out')];
    const report = weeklyReadingMetrics(events, { from, until, asOf, proUsers: new Set(['owner']) });
    assert.equal(report.deliveryRate, 1); assert.equal(report.articleClickThroughRate, .5); assert.equal(report.clickToFinishedRate, 1);
    assert.equal(report.snoozeRate, .5); assert.equal(report.noEligibleDigestRate, .5); assert.equal(report.subsequentWeekReturnRate, 1); assert.equal(report.weeklyProRetentionAtReportTime, 1);
    const noFinish = weeklyReadingMetrics(events.filter(e => e.type !== 'finished'), { from, until, asOf });
    assert.equal(noFinish.clickToFinishedRate, 0);
    assert.equal(weeklyReadingMetrics([], { from, until, asOf }).deliveryRate, null);
});

test('Pro delivery skips an empty digest with a reason; opt-out and downgrade never send', async () => {
    let pro=true, enabled=true, selected=[], writes=0, sends=0; const events=[];
    const service=createWeeklyEmailService({Users:{findOne:()=>({select(){return this;},lean:async()=>({verifiedEmail:'approved@example.test',weeklyEmailEnabled:enabled})}),findOneAndUpdate:async()=>{writes++;return{};}},
        subscriptions:{hasPro:async()=>pro},picksService:{getPicks:async()=>selected},origin:()=> 'https://knozo.example',secret:()=> 'test-only-secret',send:async()=>{sends++;},analytics:{record:async e=>events.push(e)}});
    assert.equal((await service.sendToUser('owner')).sent,false);assert.equal(events[0].reason,'no_eligible_articles');
    assert.equal(writes,0);assert.equal(sends,0);
    enabled=false;selected=[{contentId:'a'.repeat(24),title:'Existing'}];assert.equal((await service.sendToUser('owner')).sent,false);
    pro=false;await assert.rejects(service.sendToUser('owner'),{statusCode:402});assert.equal(sends,0);
});
