(() => {
    const finished = document.getElementById('reading-finished'), snooze = document.getElementById('reading-snooze'), feedback = document.getElementById('reading-status');
    let current = null, epoch = 0, busy = false, language = 'en';
    const copy = () => language === 'ar' ? { finish: 'خلصت قراءته', done: 'تم إنهاء القراءة', later: 'فكّرني بيه بعدين', saved: 'تم الحفظ، والمقال لسه في مكتبتك.', snoozed: 'مؤجل حتى', error: 'لم نتمكن من حفظ الإجراء. حاول مرة أخرى.', linkError: 'تعذر تسجيل فتح رابط البريد. يمكنك قراءة المقال.' } :
        { finish: 'Mark as read', done: 'Marked as read', later: 'Remind me later', saved: 'Saved. Your article remains in your library.', snoozed: 'Snoozed until', error: 'Could not save this action. Try again.', linkError: 'Could not record the email link. Your article is still available.' };
    const paint = () => {
        const t = copy(), done = current?.item.finishedAt || current?.item.isRead, until = current?.item.snoozedUntil && new Date(current.item.snoozedUntil);
        finished.textContent = done ? t.done : t.finish; snooze.textContent = t.later;
        finished.disabled = busy || !current || Boolean(done);
        snooze.disabled = busy || !current || Boolean(done) || until > new Date();
        if (until > new Date()) feedback.textContent = `${t.snoozed} ${new Intl.DateTimeFormat(language, { dateStyle: 'medium' }).format(until)}`;
    };
    async function act(action, requestId) {
        const snapshot = current, version = epoch;
        const response = await fetch(`/web/api/reading/${snapshot.item.id}/${action}`, { method: 'POST', credentials: 'same-origin', cache: 'no-store',
            headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': snapshot.csrfToken, 'Idempotency-Key': requestId },
            body: JSON.stringify(snapshot.campaign ? { campaignId: snapshot.campaign.id, ...(action === 'digest_click' ? { signature: snapshot.campaign.signature } : {}) } : {}) });
        if (!response.ok) throw new Error();
        const result = (await response.json()).data;
        if (version === epoch && current === snapshot) Object.assign(current.item, result);
        return version === epoch;
    }
    for (const [button, action] of [[finished, 'finished'], [snooze, 'snoozed']]) button.addEventListener('click', async () => {
        if (busy || !current) return;
        const version = epoch; current.requests[action] ||= crypto.randomUUID(); busy = true; feedback.textContent = ''; paint();
        try {
            if (await act(action, current.requests[action])) { feedback.textContent = copy().saved; window.dispatchEvent(new Event('knozo:reading-changed')); }
        } catch { if (version === epoch) feedback.textContent = copy().error; }
        finally { if (version === epoch) { busy = false; paint(); } }
    });
    window.addEventListener('knozo:reader', event => {
        ++epoch; current = { ...event.detail, requests: {} }; busy = false; feedback.textContent = ''; paint();
        const version = epoch;
        if (current.campaign) void act('digest_click', current.requests.digest_click = crypto.randomUUID()).catch(() => { if (version === epoch) feedback.textContent = copy().linkError; });
    });
    window.addEventListener('knozo:reader-close', () => { ++epoch; current = null; busy = false; feedback.textContent = ''; paint(); });
    window.addEventListener('knozo:reading-language', event => { language = event.detail === 'ar' ? 'ar' : 'en'; paint(); });
    paint();
})();
