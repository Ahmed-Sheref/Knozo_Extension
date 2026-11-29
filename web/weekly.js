(function () {
    'use strict';
    const id = name => document.getElementById(name), logout = id('logout');
    let epoch = 0, prefs = null, busy = false, previewTrigger = null;
    const make = (tag, text, cls) => { const node = document.createElement(tag); if (text) node.textContent = text; if (cls) node.className = cls; return node; };
    const card = make('article', '', 'weekly-settings s-card');
    card.id = 'notification-settings';
    const title = make('h2', 'Notifications'), description = make('p', 'A weekly return to your saved articles.');
    const label = make('label', '', 'weekly-toggle'), toggle = make('input');
    toggle.type = 'checkbox'; toggle.id = 'weekly-email-enabled';
    const toggleCopy = make('span', '', 's-grow'); toggleCopy.append(make('span', 'Email me every Sunday', 's-lb'), make('span', 'Three picks from your own library, chosen for you.', 's-hint')); label.append(toggleCopy, toggle);
    const note = make('p', '', 'weekly-settings-note'), feedback = make('p', '', 'weekly-feedback'); feedback.setAttribute('role', 'status');
    const preview = make('button', 'Preview weekly email', 'button button-quiet'); preview.type = 'button';
    const upgrade = make('button', 'Manage plan', 'button button-quiet'); upgrade.type = 'button'; upgrade.addEventListener('click', () => id('nav-plan').click());
    const advanced = make('details', '', 'settings-advanced'); advanced.append(make('summary', 'Delivery tools'));
    const test = make('button', 'Send test to approved inbox', 'button button-quiet'); test.type = 'button';
    const status = make('button', 'Check delivery status', 'button button-quiet'); status.type = 'button'; advanced.append(test, status);
    const icon = (name, cls) => { const span = make('span', '', cls); const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('aria-hidden','true'); const use = document.createElementNS(svg.namespaceURI, 'use'); use.setAttribute('href', '#i-' + name); svg.append(use); span.append(svg); return span; };
    const header = make('div', '', 's-head'), headerCopy = make('div'); headerCopy.append(title, description); header.append(icon('bell','s-ico'), headerCopy);
    const schedule = make('div', '', 's-row'), scheduleCopy = make('div', '', 's-grow weekly-settings-note'), actions = make('div', '', 's-actions');
    scheduleCopy.append(icon('clock',''), note); actions.append(preview, upgrade); schedule.append(scheduleCopy, actions);
    card.append(header, label, schedule, advanced, feedback); id('settings-connections-card').before(card);
    const dialog = make('dialog', '', 'digest-preview-dialog'); dialog.id = 'digest-preview-dialog'; dialog.setAttribute('aria-labelledby', 'digest-preview-title');
    const heading = make('h2', 'Your weekly reading preview'); heading.id = 'digest-preview-title';
    const close = make('button', 'Close preview', 'button button-quiet'); close.type = 'button'; close.addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => { if (previewTrigger?.isConnected && !logout.hidden) previewTrigger.focus({ preventScroll:true }); });
    const frame = make('iframe'); frame.title = 'Weekly reading email preview'; frame.setAttribute('sandbox', ''); frame.referrerPolicy = 'no-referrer';
    const previewNote = make('p', 'Preview only. No email sent.'); dialog.append(heading, previewNote, close, frame); document.body.append(dialog);
    const picksPreview = make('button', 'Preview weekly email', 'button button-quiet'); picksPreview.type = 'button'; id('weekly-picks').append(picksPreview);
    const picksNote = make('p', '', 'weekly-picks-note'); id('weekly-picks-list').after(picksNote);
    const settings = make('button', 'Email settings', 'button button-quiet'); settings.type = 'button'; settings.addEventListener('click', () => id('nav-settings').click()); id('weekly-picks').append(settings);
    async function request(path, body) {
        let token;
        if (body !== undefined) {
            const response = await fetch('/web/api/session', { credentials: 'same-origin', cache: 'no-store' });
            if (!response.ok) throw new Error('Sign in again to continue.'); token = (await response.json()).data.csrfToken;
        }
        const response = await fetch('/web/api/' + path, { credentials: 'same-origin', cache: 'no-store', ...(body === undefined ? {} : { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': token, 'Idempotency-Key': crypto.randomUUID() }, body: JSON.stringify(body) }) });
        const result = await response.json();
        if (!response.ok) throw new Error(response.status === 503 ? 'Your weekly read is unavailable. Try again later.' : result.message || 'Refresh and try again.');
        return result.data;
    }
    function paint() {
        toggle.checked = prefs?.weeklyEmailEnabled === true;
        toggle.disabled = busy || !prefs || !prefs.eligible && !prefs.weeklyEmailEnabled;
        test.disabled = busy || !prefs?.eligible || !prefs?.verifiedEmail;
        preview.disabled = picksPreview.disabled = busy || !prefs;
        status.disabled = busy || !prefs;
        upgrade.hidden = !prefs || prefs.eligible;
        note.textContent = !prefs ? 'Open Settings again to retry.' : !prefs.eligible ? 'Preview is free. Automatic weekly delivery is included in Pro.' : `Sunday, 09:00 · ${prefs.timezone}`;
        picksNote.textContent = !prefs?.items?.length ? `Save articles with summaries and return after ${prefs?.minimumAgeDays || 7} days. Finished or postponed articles stay in your library.` : 'Chosen from your own saved library.';
    }
    function pickCard(p) {
        const button = make('button', '', 'revisit-card'); button.type = 'button';
        const text = make('div', '', 'revisit-text');
        const arabic = prefs?.language === 'ar';
        const reason = p.reasonType === 'related' ? (arabic ? 'مرتبط بمقالات حفظتها مؤخرًا' : p.reason) : p.savedAt ? `${arabic ? 'حفظته في' : 'Saved on'} ${new Intl.DateTimeFormat(arabic ? 'ar' : 'en', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(p.savedAt))}` : p.reason;
        text.append(make('span', `${p.domain} · ${p.readMinutes} ${arabic ? 'دقيقة قراءة' : 'min read'}`, 'pick-domain'), make('strong', p.title), make('span', p.summary, 'pick-summary'), make('span', reason, 'pick-reason'));
        button.append(text); button.addEventListener('click', () => location.assign(`/web/?content=${encodeURIComponent(p.contentId)}`)); return button;
    }
    async function refresh() {
        if (logout.hidden || busy) return;
        const current = ++epoch;
        try {
            const data = await request('picks'); if (current !== epoch) return;
            prefs = data; paint(); window.dispatchEvent(new CustomEvent('knozo:reading-language', { detail: data.language }));
            id('weekly-picks-list').replaceChildren(...data.items.map(pickCard)); id('weekly-picks-empty').hidden = data.items.length > 0;
            id('home-revisit').replaceChildren(...data.items.map(pickCard));
            if (!data.items.length) id('home-revisit').append(make('p', 'Your reading picks will appear here when saved articles are ready.', 'picks-empty'));
            id('home-revisit-section').hidden = false;
        } catch { if (current === epoch) { prefs = null; feedback.textContent = 'Your weekly read could not be loaded. Open Settings again to retry.'; paint(); } }
    }
    const showPreview = async event => {
        if (busy) return;
        previewTrigger = event.currentTarget;
        const current = epoch; busy = true; paint();
        try {
            const data = await request('weekly-email/preview'); if (current !== epoch) return;
            busy = false; paint(); previewTrigger.focus({preventScroll:true});
            frame.src = '/web/weekly-preview'; dialog.showModal(); close.focus();
            previewNote.textContent = data.count ? 'Preview only. No email sent.' : 'No eligible articles yet. Save articles with summaries and return after the waiting period.';
        } catch (error) { if (current === epoch) feedback.textContent = error.message; }
        finally { if (current === epoch) { busy = false; paint(); } }
    };
    preview.addEventListener('click', showPreview); picksPreview.addEventListener('click', showPreview);
    toggle.addEventListener('change', async () => {
        if (busy) return;
        const current = epoch, previous = prefs, enabled = toggle.checked; prefs = { ...prefs, weeklyEmailEnabled: enabled }; busy = true; paint(); feedback.textContent = 'Saving…';
        try {
            const data = await request('weekly-preferences', { weeklyEmailEnabled: enabled, timezone: prefs.timezone });
            if (current === epoch) { prefs = { ...previous, ...data }; feedback.textContent = enabled ? 'Weekly reading email is on.' : 'Weekly reading email is off.'; }
        } catch (error) { if (current === epoch) { prefs = previous; feedback.textContent = error.message; } }
        finally { if (current === epoch) { busy = false; paint(); } }
    });
    for (const [button, path] of [[test, 'weekly-email/test'], [status, 'weekly-email/status']]) button.addEventListener('click', async () => {
        if (busy) return;
        const current = epoch; busy = true; paint();
        try {
            const data = await request(path, button === test ? {} : undefined);
            if (current === epoch) feedback.textContent = button === test ? data.message : data.status === 'none' ? 'No email delivery recorded.' : data.status === 'accepted' ? 'Accepted by the email provider. Inbox delivery is not yet confirmed.' : `Latest ${data.kind === 'test' ? 'test' : 'weekly'} email: ${data.status}.`;
        } catch (error) { if (current === epoch) feedback.textContent = error.message; }
        finally { if (current === epoch) { busy = false; paint(); } }
    });
    const reset = () => { ++epoch; prefs = null; busy = false; feedback.textContent = ''; id('weekly-picks-list').replaceChildren(); dialog.close(); frame.removeAttribute('src'); paint(); };
    new MutationObserver(() => logout.hidden ? reset() : void refresh()).observe(logout, { attributes: true, attributeFilter: ['hidden'] });
    window.addEventListener('knozo:view', event => { if (['picks', 'settings', 'home'].includes(event.detail.view)) void refresh(); });
    window.addEventListener('knozo:reading-changed', () => void refresh());
    window.addEventListener('knozo:home', () => void refresh());
    window.addEventListener('pagehide', reset); paint(); if (!logout.hidden) void refresh();
})();
