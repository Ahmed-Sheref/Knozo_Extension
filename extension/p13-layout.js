/* P13 composition: retain the existing capture, account and provider controls. */
(() => {
    const id = name => document.getElementById(name);
    const make = (tag, cls, html = '') => { const n = document.createElement(tag); n.className = cls; n.innerHTML = html; return n; };
    const svg = name => `<svg viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-${name}"/></svg>`;
    const defs = document.querySelector('.icon-definitions');
    defs.insertAdjacentHTML('beforeend', '<symbol id="icon-bookmark" viewBox="0 0 24 24"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></symbol><symbol id="icon-clock" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></symbol><symbol id="icon-image" viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="2"/><path d="m3 17 5-5 4 4 4-6 5 5"/></symbol><symbol id="icon-link" viewBox="0 0 24 24"><path d="M10 13a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-2 2M14 11a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l2-2"/></symbol><symbol id="icon-sparkle" viewBox="0 0 24 24"><path d="m12 2 2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5Z"/></symbol>');
    defs.insertAdjacentHTML('beforeend', '<symbol id="icon-settings-grid" viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/></symbol><symbol id="icon-settings-sliders" viewBox="0 0 24 24"><path d="M3 7h6m4 0h8M3 17h10m4 0h4"/><circle cx="11" cy="7" r="2"/><circle cx="15" cy="17" r="2"/></symbol><symbol id="icon-settings-bell" viewBox="0 0 24 24"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></symbol><symbol id="icon-settings-shield" viewBox="0 0 24 24"><path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6z"/><path d="m8 12 3 3 5-6"/></symbol>');
    const panel = id('panelSave');
    const header = document.querySelector('#appView .header-actions');
    const topbar = document.querySelector('#appView .popup-header');
    const theme = id('themeToggleBtn');
    if (theme && header) header.prepend(theme);

    // Reuse the real settings tab as the single Back control. This keeps keyboard
    // navigation and the existing tab handler intact without a second back button.
    const back = id('tabSave');
    if (back && topbar) {
        back.className = 'p13-back';
        back.innerHTML = svg('arrow-left');
        back.type = 'button';
        back.title = 'Back to capture';
        back.setAttribute('aria-label', 'Back to capture');
        topbar.prepend(back);
    }
    id('panelSettings')?.querySelector('.settings-navigation')?.remove();

    // Keep the existing settings controls and IDs, but group them into a calmer,
    // scannable hierarchy. Moving the original nodes preserves their listeners.
    const settingsPanel = id('panelSettings');
    if (settingsPanel && !settingsPanel.querySelector('.settings-groups')) {
        const dashboardCard = id('openDashboardLink')?.closest('.settings-card');
        const accountCard = settingsPanel.querySelector('.settings-card--account');
        const billingCard = id('billing-settings');
        const ticktickCard = settingsPanel.querySelector('.settings-card--destination');
        const notionCard = settingsPanel.querySelector('.settings-card--notion');

        const makeGroup = (groupId, title, note, cards, icon) => {
            const group = make('section', 'settings-group s-group');
            const heading = make('div', 's-head');
            const titleNode = document.createElement('h3');
            titleNode.id = `${groupId}-title`;
            titleNode.textContent = title;
            const noteNode = document.createElement('p');
            noteNode.textContent = note;
            const copy = document.createElement('div'); copy.append(titleNode, noteNode);
            heading.append(make('span','s-ico',svg(icon)), copy);
            group.id = groupId;
            group.setAttribute('aria-labelledby', titleNode.id);
            group.append(heading, ...cards.filter(Boolean));
            return group;
        };

        const groups = make('div', 'settings-groups');
        const notifications = make('article', 'settings-card');
        const notificationLink = document.createElement('a'); notificationLink.className = 'btn btn-secondary btn-sm';
        notificationLink.href = `${globalThis.KNOZO_DASHBOARD_ORIGIN}/web/#settings`; notificationLink.target = '_blank'; notificationLink.rel = 'noopener'; notificationLink.textContent = 'Email settings';
        const notificationHint = document.createElement('span'); notificationHint.className='settings-helper s-notification-hint'; notificationHint.textContent='Preview and email preferences live on your dashboard.';
        notifications.append(notificationLink, notificationHint);
        const privacy = make('article', 'settings-card');
        const privacyLink = document.createElement('a'); privacyLink.href = `${globalThis.KNOZO_DASHBOARD_ORIGIN}/privacy`; privacyLink.target = '_blank'; privacyLink.rel = 'noopener'; privacyLink.textContent = 'Privacy & data information'; privacyLink.className = 'btn btn-ghost btn-sm'; privacy.append(privacyLink);
        const planGroup = makeGroup('settings-plan-group', 'Plan & billing', 'Usage and subscription', [billingCard], 'sparkle');
        planGroup.hidden = Boolean(billingCard?.hidden);
        const hero = make('section','s-group'); hero.id='settings-dashboard-hero'; hero.setAttribute('aria-label','Knozo dashboard');
        if (dashboardCard) {
            const heroIcon = dashboardCard.querySelector('.settings-title-icon'); if (heroIcon) { heroIcon.innerHTML=svg('settings-grid'); heroIcon.classList.add('s-ico'); }
            const heroCopy = document.createElement('div'); heroCopy.className='s-hero-copy';
            const heroHeading = dashboardCard.querySelector('.settings-card-header'), heroHint=dashboardCard.querySelector('.settings-helper');
            heroCopy.append(...[heroHeading,heroHint].filter(Boolean));
            dashboardCard.prepend(...[heroIcon,heroCopy].filter(Boolean)); dashboardCard.append(id('openDashboardLink'));
            hero.append(dashboardCard);
        }
        groups.append(
            hero,
            makeGroup('settings-account-group', 'Account', 'Your Google sign-in', [accountCard], 'user'),
            planGroup,
            makeGroup('settings-connections-group', 'Connected apps', 'Notion and TickTick destinations', [notionCard, ticktickCard, id('platformVisibilitySettings')], 'settings-grid'),
            makeGroup('settings-preferences-group', 'Preferences', 'AI and reading defaults', [id('ai-preferences-card')], 'settings-sliders'),
            makeGroup('settings-notifications-group', 'Notifications', 'Weekly reading', [notifications], 'settings-bell'),
            makeGroup('settings-privacy-group', 'Privacy & data', 'Your saved knowledge', [privacy], 'settings-shield')
        );
        const anchor = id('preferencesStatus') || settingsPanel.querySelector('.settings-intro');
        if (anchor) anchor.after(groups);
        else settingsPanel.append(groups);
    }
    // Put secondary explanatory copy behind an explicit disclosure, preserving
    // the original live status nodes and every connect/destination control.
    for (const card of document.querySelectorAll('#panelSettings .settings-card')) {
        const hints = [...card.querySelectorAll('p.settings-helper')].filter(n => !n.id && !n.closest('details'));
        if (!hints.length) continue;
        const details = document.createElement('details'); details.className='settings-context-help';
        const summary = document.createElement('summary'); summary.textContent='Details'; details.append(summary,...hints); card.append(details);
    }

    document.addEventListener('keydown',e=>{ if(e.key!=='Escape'||e.defaultPrevented||!id('appView').classList.contains('settings-active')||document.querySelector('dialog[open]')) return; if(/^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName||'')) return; e.preventDefault(); id('tabSave').click(); });
    id('closePopupBtn').setAttribute('aria-label','Close capture window');
    const intro = panel.querySelector('.v2-intro'); intro.hidden = true;
    const editor = id('captureEditor'); const oldComposition = panel.querySelector('.v2-composition');
    const oldDest = panel.querySelector('.v2-destinations');
    const sheet = make('div','p13-sheet');
    const notice = make('div','p13-notice',`${svg('clock')}<span></span><a target="_blank" rel="noopener">Open saved copy</a><button class="duplicate-save-again" type="button">Save again anyway</button>`); notice.hidden = true;
    let saveAgain = false;
    notice.querySelector('button').addEventListener('click',()=>{ saveAgain=true; notice.hidden=true; id('saveArticleBtn').click(); });
    const domain = make('div','p13-domain',`${svg('globe')}<strong></strong>`);
    panel.prepend(notice,domain,sheet);
    const section = (name, glyph, meta = '') => {
        const s = make('section','p13-section'); const head = make('button','p13-head',`${svg(glyph)}<span>${name}</span><small>${meta}</small>${svg('chevron-down')}`); head.type = 'button'; head.setAttribute('aria-expanded','true');
        const body = make('div','p13-body'); body.id=`capture-section-${sheet.children.length+1}`; head.setAttribute('aria-controls',body.id); head.addEventListener('click',() => { body.hidden = !body.hidden; head.setAttribute('aria-expanded',String(!body.hidden)); }); s.append(head,body); sheet.append(s); return {body,meta:head.querySelector('small')};
    };
    const page = section('Title and source','document');
    const title = id('title'); panel.setAttribute('aria-label','Save page'); title.setAttribute('aria-label','TITLE');
    const titleLabel = make('label','p13-label','TITLE'); titleLabel.htmlFor = 'title';
    page.body.append(titleLabel,title,id('titleError'));
    const urlLabel = make('label','p13-label','SOURCE URL'); urlLabel.htmlFor = 'url'; page.body.append(urlLabel);
    function inlineEdit(field, label, glyph, parent) {
        const row = make('div','p13-info'); const icon = make('span','p13-leading',svg(glyph));
        const value = make('span','p13-value'); const edit = make('button','p13-edit',`${svg('edit')}Edit`); edit.type='button'; edit.setAttribute('aria-label',`Edit ${label}`);
        const error = id(`${field.id}Error`); let original = '';
        if(field.id==='rawText') row.classList.add('p13-article');
        const editActions = make('div','p13-edit-actions'); editActions.hidden=true;
        const done=make('button','p13-edit-done','Done'); done.type='button';
        const cancel=make('button','p13-edit-cancel','Cancel'); cancel.type='button';
        editActions.append(cancel,done);
        field.hidden = true; field.setAttribute('aria-label',label);
        const finish = cancel => { if (field.hidden) return; if(cancel) field.value=original; field.hidden=true; value.hidden=false; edit.hidden=false; editActions.hidden=true; row.classList.remove('is-editing'); field.dispatchEvent(new Event('input',{bubbles:true})); };
        done.addEventListener('click',()=>{finish(false);edit.focus();});
        cancel.addEventListener('click',()=>{finish(true);edit.focus();});
        field.addEventListener('p13-edit',()=>edit.click());
        edit.addEventListener('click', () => { original=field.value; value.hidden=true; edit.hidden=true; field.hidden=false; editActions.hidden=false; row.classList.add('is-editing'); field.focus(); field.select(); });
        field.addEventListener('keydown', e =>
        {
            if (e.key === 'Escape')
            {
                e.preventDefault(); e.stopPropagation(); finish(true); edit.focus();
            }
            else if (e.key === 'Enter' && field.tagName !== 'TEXTAREA')
            {
                e.preventDefault(); e.stopPropagation(); finish(false); edit.focus();
            }
        });
        field.addEventListener('blur',event=>{if(!row.contains(event.relatedTarget))finish(false);});
        row.append(icon,value,field,edit,editActions); parent.append(row,error); return value;
    }
    const source = inlineEdit(id('url'),'source URL','link',page.body);
    const tags = section('Tags','tag'); const tagsField=id('tagsField'); const box=id('tagsInputBox');
    const tagInput=id('tagInput'); tagInput.placeholder='Add tag…';
    const legacyLabel=id('tagsFieldLabel'); const legacyAdd=id('addTagBtn'); box.append(id('selectedTagsContainer'),tagInput,legacyAdd); legacyAdd.hidden=true; legacyLabel.classList.add('sr-only'); tagsField.replaceChildren(legacyLabel,box,id('tagSuggestions'),id('tagInputHint'),id('tagsLoadStatus'));
    tags.body.append(tagsField); const ai = make('div','p13-ai',`<div class="p13-ai-label"><span>${svg('sparkle')}</span>AI SUGGESTIONS</div><div class="p13-suggestions"></div>`); ai.hidden=true; tags.body.append(ai);
    const suggestionsHint = make('p','p13-suggestion-hint','Dashed tags are AI suggestions. Tap to add.'); tags.body.append(suggestionsHint);
    const content = section('Content and images','image'); const article = inlineEdit(id('rawText'),'article text','check',content.body); content.body.append(id('captureCount'),id('imageAttachments'),id('draftStorageError'));
    { const ia=id('imageAttachments'); if(!ia.getAttribute('aria-label')&&!ia.getAttribute('aria-labelledby')){ ia.setAttribute('role','group'); ia.setAttribute('aria-label','Images'); } }
    id('captureCount').hidden=true;
    const destinations=section('Destinations','download');
    const list=id('destinationRows'); destinations.body.append(list,id('libraryDestination'));
    for (const provider of ['notion','ticktick']) {
        const row=list.querySelector(`[data-provider="${provider}"]`); const toggle=id(provider==='notion'?'notionDestination':'connectTickTickFromSaveBtn');
        const cfg=id(`${provider}Configuration`); const identity=make('div','p13-dest-identity');
        identity.append(...Array.from(toggle.children).filter(n=>!n.classList.contains('selection-indicator')));
        const selection=toggle.querySelector('.selection-indicator'); toggle.replaceChildren(selection); toggle.setAttribute('role','switch');
        const picker = provider==='notion'?id('chooseNotionSaveDestinationBtn'):id('projectField');
        const createPanel = provider==='ticktick'?id('projectCreatePanel'):null;
        if(provider==='notion') { const config=id('notionSaveConfig'); config.append(picker); }
        const feedback=provider==='notion'?id('notionSelectionError'):null;
        const line=make('div','p13-dest-line');
        line.append(identity,provider==='notion'?id('notionSaveConfig'):picker,toggle);
        row.prepend(line);
        // Keep the picker in its compact grid column, but render list creation
        // as a separate full-width row so its form never inherits the 156px width.
        if(createPanel) {
            const createHost=make('div','p13-dest-create-host');
            createHost.append(createPanel);
            row.append(createHost);
        }
        if(feedback) row.append(feedback);
        cfg.hidden=true; row.querySelector('.v2-reorder').hidden=true;
    }
    id('libraryDestination').querySelector('.section-heading').hidden=true;
    id('libraryDestination').querySelector('.library-destination span').textContent='My knozo collection'; id('libraryDestination').querySelector('.destination-included').textContent='ALWAYS INCLUDED';
    // Keep legacy references alive but outside the visible capture composition.
    oldComposition.hidden=true; oldDest.hidden=true;
    // V2 uses this element in its settings wiring. Keep it in the document.
    const retained=make('div','p13-retained'); retained.hidden=true;  panel.append(retained);
    id('saveArticleBtn').querySelector('.save-icon use').setAttribute('href','#icon-bookmark');
    // Keep the plan summary before the primary action in both visual and tab order.
    const planFooter = document.querySelector('#appFooter .capture-plan-footer');
    if (planFooter) id('saveActions').before(planFooter);
    id('saveButtonLabel').textContent='Save to Knozo';
    let sourceTab, metadataEpoch=0, metadataKey='', suggestions=[], savedRecord=null;
    function renderTags(){ const active=new Set(typeof selectedTags==='undefined'?[]:selectedTags); const pending=suggestions.filter(t=>!active.has(typeof normalizeTag==='function'?normalizeTag(t):t)); ai.hidden=!pending.length; suggestionsHint.hidden=!pending.length; const chips=ai.querySelector('.p13-suggestions'); chips.replaceChildren(); for(const tag of pending){const b=make('button','p13-suggest'); b.type='button'; b.textContent='+ '+tag; b.addEventListener('click',()=>{addTag(tag);refresh();}); chips.append(b);} tags.meta.textContent=`${active.size} added · ${pending.length} suggested`; }
    function refresh(){
        source.textContent=id('url').value; source.title=source.textContent;
        try { domain.querySelector('strong').textContent=new URL(id('url').value).hostname; }catch{ domain.querySelector('strong').textContent=''; }
        domain.hidden=!domain.querySelector('strong').textContent;
        article.textContent=id('rawText').value.trim().slice(0,300) || 'Add the article text you want to keep.';
        article.parentElement.classList.toggle('is-empty',!id('rawText').value.trim());
        const names=[]; for(const [provider, label, toggleId, hintId] of [['notion','Notion','notionDestination','notionCaptureHint'],['ticktick','TickTick','connectTickTickFromSaveBtn','ticktickCaptureHint']]){ const t=id(toggleId); const on=t.getAttribute('aria-pressed')==='true' && id(hintId).textContent==='Connected'; t.setAttribute('aria-checked',String(on)); if(on)names.push(label); id(hintId).classList.toggle('p13-connected',id(hintId).textContent==='Connected'); }
        destinations.meta.textContent=names.length?`Sending to ${names.join(' + ')}`:'';
        renderTags();
    }
    function showSaved(record, justNow=false){ if(justNow)metadataEpoch++; savedRecord=record; saveAgain=false; notice.hidden=!record; if(!record)return; const when=justNow?'just now':new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric'}).format(new Date(record.createdAt||record.updatedAt)); notice.querySelector('span').textContent=justNow?'Saved just now':`You already saved this on ${when}`; notice.querySelector('button').hidden=justNow; notice.querySelector('a').href=`${globalThis.KNOZO_DASHBOARD_ORIGIN}/web/?content=${encodeURIComponent(record.id)}`; }
    async function loadMetadata(){ const url=id('url').value.trim(), text=id('rawText').value.trim(), key=JSON.stringify([url,text]); if(key===metadataKey)return; metadataKey=key; const epoch=++metadataEpoch; suggestions=[]; showSaved(null); renderTags(); if(!text)return;
        const [existing,aiResult]=await Promise.allSettled([url?apiFetch('/content/saved?url='+encodeURIComponent(url)):Promise.resolve(null),apiFetch('/content/suggestions',{method:'POST',body:JSON.stringify({rawText:text})})]); if(epoch!==metadataEpoch)return;
        if(existing.status==='fulfilled'&&existing.value?.data)showSaved(existing.value.data);
        if(aiResult.status==='fulfilled'&&Array.isArray(aiResult.value?.data))suggestions=aiResult.value.data.filter(t=>typeof t==='string'); renderTags();
    }
    id('tagInput').addEventListener('knowvia-tags',renderTags);
    let metadataTimer; for(const field of [id('url'),id('rawText')]) field.addEventListener('input',()=>{clearTimeout(metadataTimer);metadataTimer=setTimeout(()=>void loadMetadata(),600);});
    const localProgress=make('section','p13-local-progress'); localProgress.hidden=true; id('saveActions').after(localProgress);
    function startSave(destinations){ localProgress.replaceChildren(); const enabled=['notion','ticktick'].filter(p=>destinations[p]?.enabled); const h=make('div','p13-local-head',`<span class="p13-spinner"></span><strong>Saving page</strong><small>step 1 of ${enabled.length+1}</small>`); localProgress.append(h); const row=(name,state,working)=>{const n=make('div','p13-local-step'); const mark=make('span',working?'p13-spinner':'p13-step-dot'); const label=make('span','');label.textContent=name;const st=make('small','');st.textContent=state;n.append(mark,label,st);return n;};localProgress.append(row('Added to My knozo collection','Saving…',true)); for(const p of enabled)localProgress.append(row(`Send to ${p==='notion'?'Notion':'TickTick'}`,'Waiting',false));localProgress.hidden=false; }
    function finishSave(){localProgress.hidden=true;}
    window.addEventListener('load',()=>{ const dashUrl=`${globalThis.KNOZO_DASHBOARD_ORIGIN}/web/`; const dash=id('openDashboardLink'); if(dash) dash.href=dashUrl; const brand=document.querySelector('#appView .brand-lockup'); if(brand){ brand.style.cursor='pointer'; brand.title='Open my Knozo dashboard'; brand.addEventListener('click',()=>window.open(dashUrl,'_blank','noopener')); } });
    window.KnozoP13={refresh,loadMetadata,resetMetadata:()=>{metadataEpoch++;metadataKey='';suggestions=[];showSaved(null);renderTags();},startSave,finishSave,setSourceTab:tab=>{sourceTab=tab;window.KnowviaImages?.loadPageImages(tab);},getSourceTab:()=>sourceTab,showSaved,getSaved:()=>savedRecord,consumeSaveAgain:()=>{const value=saveAgain;saveAgain=false;return value;}};
})();
