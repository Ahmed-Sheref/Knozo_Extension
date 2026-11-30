// Optional browser regression check. All fixtures exist only in this test harness;
// the shipped extension always calls the configured backend.
// Requires Playwright and a locally installed Chrome. No live accounts are used.
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import { planFixture } from "../tests/helpers/planFixture.js";

const root = fileURLToPath(new URL("../", import.meta.url));
const output = process.env.KNOWVIA_QA_DIR || path.join(root, ".tmp", "knowvia-ui");
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true,
    executablePath: process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe" });
const failures = [];
let checks = 0;
const check = async (name, action) => {
    try { await action(); checks++; console.log(`PASS ${name}`); }
    catch (error) { failures.push(name); console.error(`FAIL ${name}: ${error.stack}`); }
};

async function popup({ signedIn = true, ticktick = true, notion = true, width = 480, height = 600, theme = "light", reducedMotion = "no-preference", previewImage = "https://example.com/cover.svg", clipboard = "", hasTouch = false, notionSelected = false, storedReceipt = null, seedDraft = null, layoutPrefs = null } = {})
{
    const page = await browser.newPage({ viewport: { width, height }, reducedMotion, hasTouch });
    page.setDefaultTimeout(6000);
    await page.route("https://example.com/cover.svg", route => route.fulfill({ status: 200, contentType: "image/svg+xml",
        body: `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240" viewBox="0 0 240 240"><defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="#b4b2f0"/><stop offset="1" stop-color="#f3dce9"/></linearGradient><linearGradient id="mountain" x2="1" y2="1"><stop stop-color="#628ce9"/><stop offset="1" stop-color="#273d88"/></linearGradient></defs><rect width="240" height="240" fill="url(#sky)"/><path d="m-20 185 85-112 43 52 42-83 110 162v36H-20Z" fill="#8b9ade"/><path d="m-15 209 77-90 32 36 59-92 110 177H-15Z" fill="url(#mountain)"/><path d="m128 102 25-39 28 45-24-13-10 11-10-7Z" fill="#cedbf7"/><path d="m-15 221 83-50 54 39 67-65 74 74v21H-15Z" fill="#1e346b"/></svg>` }));
    const errors = [];
    page.on("pageerror", error => { errors.push(error.message); console.error("BROWSER RUNTIME:", error.stack); });
    page.on("console", message => { if (message.type() === "error") errors.push(message.text()); });
    await page.addInitScript(({ signedIn, ticktick, notion, theme, previewImage, clipboard, notionSelected, storedReceipt, seedDraft, layoutPrefs, publicPlan, publicProPlan }) => {
        const values = signedIn ? { sk_userId: "fixture-user", sk_token: "fixture-app-session", sk_signed_in: true,
            ticktick_connected: ticktick, ticktick_theme: theme } : { ticktick_theme: theme };
        if (storedReceipt) values.knowvia_last_sync = storedReceipt;
        if (seedDraft) values.knowvia_capture_draft = seedDraft;
        if (layoutPrefs) values.knowvia_platform_layout_fixture_user = layoutPrefs;
        if (layoutPrefs) values["knowvia_platform_layout_fixture-user"] = layoutPrefs;
        const listeners = [];
        const select = keys => Object.fromEntries((Array.isArray(keys) ? keys : [keys]).map(key => [key, values[key]]));
        const sendChanges = updates => {
            const changes = Object.fromEntries(Object.entries(updates).map(([key, value]) => [key, { oldValue: values[key], newValue: value }]));
            Object.assign(values, updates);
            listeners.forEach(listener => listener(changes, "local"));
        };
        window.fixture = { values, requests: [], authActions: [], sendChanges, saveMode: "success", delay: 0,
            ticktickMode: ticktick ? "connected" : "disconnected", notionMode: notion ? "connected" : "disconnected",
            preferenceError: false, openedTabs: [], copied: [], notionSelection: notionSelected ? { id: "11111111-1111-1111-1111-111111111111", type: "page" } : null,
            notionDestinations: [
                { id: "11111111-1111-1111-1111-111111111111", type: "page", title: "Reading notes", url: "https://www.notion.so/reading-notes", lastEditedTime: null },
                { id: "22222222-2222-2222-2222-222222222222", type: "data_source", title: "Knowledge library", url: null, lastEditedTime: null },
                { id: "33333333-3333-3333-3333-333333333333", type: "page", title: "Ideas worth keeping", url: null, lastEditedTime: null }
            ], notionSearchMode: "normal", notionSearchDelay: {}, notionSelectionError: false, notionWriteDelay: 0,
            notionSyncMode: "synced", notionRetryAfter: 2, syncStates: null, lastIntent: {} };
        window.chrome = {
            storage: { local: {
                get: (keys, callback) => { const result = select(keys); if (callback) callback(result); return Promise.resolve(result); },
                set: (updates, callback) => { sendChanges(updates); callback?.(); return Promise.resolve(); },
                remove: (keys, callback) => { (Array.isArray(keys) ? keys : [keys]).forEach(key => delete values[key]); callback?.(); return Promise.resolve(); }
            }, onChanged: { addListener: listener => listeners.push(listener) } },
            runtime: { lastError: null, sendMessage: (message, callback) => {
                if (message.action === "getConnectionState") { callback({ pending: false }); return; }
                window.fixture.authActions.push(message.action);
                callback({ started: true });
            } },
            action: { setBadgeText: async () => {} },
            tabs: {
                query: async () => [{ id: 1, title: "Designing a calmer reading workflow", url: "https://example.com/reading" }],
                sendMessage: (_id, _message, callback) => callback({ ok: true, data: {
                    title: "Designing a calmer reading workflow", url: "https://example.com/reading", selectedText: "",
                    previewImage,
                    pageText: "Give useful ideas a place to land. Capture what matters, organize it with a few thoughtful tags, and return to it when you need it." } }),
                create: async details => { fixture.openedTabs.push(details.url); }
            }
        };
        Object.defineProperty(navigator, "clipboard", { value: { readText: async () => clipboard, writeText: async text => { fixture.copied.push(text); } } });
        window.fetch = async (url, options) => {
            const f = window.fixture;
            if (String(url).startsWith("https://r2.example.test/"))
            {
                f.requests.push({ route: "r2-put", method: options.method, size: options.body.size });
                if (f.imageUploadError) throw new TypeError("Image upload interrupted");
                return new Response("", { status: 200 });
            }
            const route = new URL(url).pathname.replace("/api/v1", "");
            const params = new URL(url).searchParams;
            const body = options.body ? JSON.parse(options.body) : null;
            f.requests.push({ route, query: Object.fromEntries(params), method: options.method, body, authorization: options.headers.Authorization });
            if (f.delay) await new Promise(resolve => setTimeout(resolve, f.delay));
            let status = 200;
            let data;
            const headers = { "Content-Type": "application/json" };
            if (route === "/images/uploads") {
                const id = String((f.uploadCounter = (f.uploadCounter || 0) + 1)).padStart(24,"0");
                data = { status:"success", data:{uploadId:id,uploadUrl:`https://r2.example.test/${id}`,headers:{"Content-Type":body.mimeType}} };
            } else if (/^\/images\/[a-f0-9]{24}\/complete$/.test(route)) {
                data = { status:"success", data:{status:"uploaded"} };
            } else if (route.startsWith("/images/") && options.method === "DELETE") {
                data = {status:"success",data:{deleted:true}};
            } else if (route === "/content/projects") {
                if (f.ticktickMode === "offline") throw new TypeError("Failed to fetch");
                if (f.ticktickMode === "disconnected") { status = 401; data = { status: "error", message: "TickTick account is not connected" }; }
                else data = { status: "success", data: options.method === "POST" ? { id: "new-list", name: body.name }
                    : [{ id: "reading", name: "Reading" }, { id: "ideas", name: "Ideas" }] };
            } else if (route === "/integrations/notion/status") {
                if (f.notionMode === "offline") throw new TypeError("Failed to fetch");
                data = { status: "success", data: { connected: f.notionMode === "connected", reconnectRequired: f.notionMode === "reconnect",
                    workspaceName: "Personal workspace", workspaceIcon: null } };
            } else if (route === "/integrations/notion/destination") {
                if (f.notionWriteDelay && options.method !== "GET") await new Promise(resolve => setTimeout(resolve, f.notionWriteDelay));
                if (f.notionSelectionError) { status = 503; data = { status: "error", code: "NOTION_PERSISTENCE_FAILED", message: "Default destination could not be saved." }; }
                else {
                    if (options.method === "DELETE") f.notionSelection = null;
                    if (options.method === "PUT") f.notionSelection = f.notionDestinations.find(value => value.id === body.destinationId && value.type === body.destinationType);
                    data = { status: "success", data: { destination: f.notionSelection } };
                }
            } else if (route === "/integrations/notion/destinations") {
                const query = params.get("query") || "";
                if (f.notionSearchDelay[query]) await new Promise(resolve => setTimeout(resolve, f.notionSearchDelay[query]));
                if (f.notionSearchMode === "error") { status = 503; data = { status: "error", code: "NOTION_PROVIDER_UNAVAILABLE", message: "Notion is temporarily unavailable." }; }
                else {
                    const results = f.notionSearchMode === "empty" ? [] : f.notionDestinations.filter(value => value.title.toLowerCase().includes(query.toLowerCase()));
                    const offset = params.has("cursor") ? 50 : 0;
                    data = { status: "success", data: { destinations: results.slice(offset, offset + 50), hasMore: results.length > offset + 50,
                        nextCursor: results.length > offset + 50 ? "44444444-4444-4444-4444-444444444444" : null } };
                }
            } else if (route.startsWith("/integrations/notion/sync/")) {
                if (f.notionSyncMode === "pending") { status = 409; data = { status: "error", code: "NOTION_SYNC_IN_PROGRESS", message: "Notion synchronization is in progress." }; }
                else if (f.notionSyncMode === "uncertain") { status = 409; data = { status: "error", code: "NOTION_SYNC_UNCERTAIN", message: "A Notion write may have completed." }; }
                else if (f.notionSyncMode === "rate") { status = 429; headers["Retry-After"] = String(f.notionRetryAfter); data = { status: "error", code: "NOTION_RATE_LIMITED", message: "Notion is rate limited." }; }
                else if (f.notionSyncMode === "error") { status = 403; data = { status: "error", code: "NOTION_PERMISSION_DENIED", message: "Notion permission is missing." }; }
                else if (f.notionSyncMode === "transport") throw new TypeError("Failed to fetch");
                else data = { status: "success", data: { status: "synced", pageId: "99999999-9999-9999-9999-999999999999",
                    pageUrl: f.notionSyncMode === "unsafe-url" ? "javascript:alert(1)" : "https://www.notion.so/provider-confirmed-capture", alreadySynced: true } };
            } else if (/^\/content\/[a-f0-9]{24}\/sync-status$/.test(route)) {
                if (f.syncReadDelay) await new Promise(resolve => setTimeout(resolve, f.syncReadDelay));
                if (f.syncReadError) throw new TypeError("Failed to fetch");
                const states = f.syncStates || Object.fromEntries(["ticktick", "notion"].map(provider => [provider, { requested: Boolean(f.lastIntent[provider]?.enabled),
                    status: f.lastIntent[provider]?.enabled ? "synced" : "not_requested", retryable: false, errorCode: null,
                    ...(provider === "notion" ? { pageId: "99999999-9999-9999-9999-999999999999", pageUrl: "https://www.notion.so/provider-confirmed-capture" } : { taskId: "real-task", aiStatus: "not_requested" }) }]));
                data = { status: "success", data: { contentId: "aaaaaaaaaaaaaaaaaaaaaaaa", ...states } };
            } else if (/^\/content\/[a-f0-9]{24}\/sync\/ticktick$/.test(route)) {
                data = { status: "success", data: { status: "synced", taskId: "real-task" } };
            } else if (route === "/billing/plan") data = { status: "success", data: {...(f.billingStatus?.proActive ? { ...publicProPlan, renewsAt:f.billingStatus.currentPeriodEnd, interval:f.billingStatus.interval||"month", cancelAtPeriodEnd:f.billingStatus.cancelAtPeriodEnd||false } : publicPlan),...(f.billingUsage?{usage:f.billingUsage}:{})} };
            else if (route === "/content/saved") data = { status: "success", data: null };
            else if (route === "/content/suggestions") data = { status: "success", data: ["reading", "productivity"] };
            else if (route === "/content/tags") data = { status: "success", data: ["reading", "productivity"] };
            else if (route === '/User/ai-preferences') { if (body) f.language = body.aiOutputLanguage; data = { status: 'success', data: { aiOutputLanguage: f.language || null } }; }
            else if (route === '/User/reading-preferences') { if(body)f.readingPreferences=body;data={status:'success',data:f.readingPreferences||{language:'en',timezone:'UTC'}}; }
            else if (route === '/User/logout') data = { status: 'success' };
            else if (route === "/User/preferences/me") data = { status: "success", data: { email: "reader@example.com", weeklyEmailEnabled: true,
                receiveTelegramQuiz: true, telegramConnected: false } };
            else if (route === "/content") {
                f.lastIntent = body.destinations || {};
                status = f.saveMode === "expired" ? 401 : f.saveMode === "error" ? 500 : 201;
                data = f.saveMode === "expired" ? { status: "error", message: "Invalid or expired token" } : f.saveMode === "error" ? { status: "error", message: "Save unavailable. Please try again." }
                    : { status: "success", data: { content: f.saveMode === "malformed" ? {} : { _id: "aaaaaaaaaaaaaaaaaaaaaaaa", imageRetention: body.images?.retain, images: body.images?.uploadIds } } };
            } else if (["/User/email", "/User/quiz-preferences"].includes(route)) {
                status = f.preferenceError ? 500 : 200;
                data = { status: f.preferenceError ? "error" : "success", message: f.preferenceError ? "Could not save preferences." : "Updated" };
            } else throw new Error(`Unexpected request: ${route}`);
            return new Response(JSON.stringify(data), { status, headers });
        };
    }, { signedIn, ticktick, notion, theme, previewImage, clipboard, notionSelected, storedReceipt, seedDraft, layoutPrefs, publicPlan: planFixture(), publicProPlan:planFixture({proActive:true,status:"active"}) });
    await page.goto(pathToFileURL(path.join(root, "extension", "popup.html")).href);
    await page.waitForFunction(signedIn => signedIn
        ? document.getElementById("notionStatus").textContent !== "Checking…"
        : document.getElementById("onboardingView").style.display === "flex", signedIn);
    // Theme and shared component transitions must settle before visual capture.
    await page.waitForTimeout(200);
    return { page, errors };
}

try {
    if (process.env.KNOZO_UI_PART === 'release') {
        for (const theme of ['light', 'dark']) for (const width of [320, 480, 560]) {
            await check(`Release preferences, save, keyboard and links: ${theme}, ${width}px`, async () => {
                const { page, errors } = await popup({ theme, width, height: 800, hasTouch: true });
                assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
                for (const selector of ['#tabSettings', '#closePopupBtn', '.p13-image-add']) {
                    const bounds = await page.locator(selector).boundingBox();
                    assert.ok(bounds.width >= 44 && bounds.height >= 44, selector + ' touch target');
                }
                const lowContrast = await page.evaluate(() => {
                    const style = getComputedStyle(document.documentElement);
                    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 1;
                    const ctx = canvas.getContext('2d');
                    const luminance = () => {
                        const rgb = Array.from(ctx.getImageData(0, 0, 1, 1).data).slice(0, 3).map(c => c / 255).map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
                        return rgb[0] * .2126 + rgb[1] * .7152 + rgb[2] * .0722;
                    };
                    return [['--ink-0', '--surface'], ['--ink-2', '--bg-3'], ['--green', '--green-soft'], ['--red', '--red-soft'], ['--blue', '--blue-soft'], ['--action-ink', '--action']].filter(([fg, bg]) => {
                        ctx.fillStyle = style.getPropertyValue('--surface').trim(); ctx.fillRect(0, 0, 1, 1);
                        ctx.fillStyle = style.getPropertyValue(bg).trim(); ctx.fillRect(0, 0, 1, 1); const b = luminance();
                        ctx.fillStyle = style.getPropertyValue(fg).trim(); ctx.fillRect(0, 0, 1, 1); const f = luminance();
                        return (Math.max(b, f) + .05) / (Math.min(b, f) + .05) < 4.5;
                    });
                });
                assert.deepEqual(lowContrast, [], 'Readable semantic and action text');
                await page.getByRole('button', { name: 'Edit article text', exact: true }).click();
                await page.locator('#rawText').fill('A new Arabic and English note. نص محفوظ.');
                await page.locator('.p13-article').getByRole('button', { name: 'Done', exact: true }).click();
                await page.locator('#saveArticleBtn').click();
                await page.waitForFunction(() => fixture.requests.some(r => r.route === '/content'));
                assert.equal(await page.evaluate(() => fixture.requests.find(r => r.route === '/content').body.rawText), 'A new Arabic and English note. نص محفوظ.');
                await page.locator('#tabSettings').click();
                assert.deepEqual(await page.locator('#panelSettings .settings-groups > .s-group').evaluateAll(groups=>groups.map(group=>group.id)),[
                    'settings-dashboard-hero','settings-account-group','settings-plan-group','settings-connections-group',
                    'settings-preferences-group','settings-notifications-group','settings-privacy-group'
                ]);
                assert.equal(await page.locator('#settings-knozo-group').count(),0);
                assert.equal(await page.locator('#settings-dashboard-hero #openDashboardLink').count(),1);
                assert.equal(await page.locator('#settings-connections-group #platformVisibilitySettings').count(),1);
                assert.deepEqual(await page.evaluate(()=>{
                    const privacy=document.getElementById('settings-privacy-group');
                    const rect=privacy.getBoundingClientRect();
                    return [...document.querySelectorAll('#panelSettings button, #panelSettings a, #panelSettings input, #panelSettings select')]
                        .map(node=>node.closest('label')||node)
                        .filter(node=>node.checkVisibility()&&!privacy.contains(node)&&node.getBoundingClientRect().bottom>rect.top)
                        .map(node=>node.id||node.textContent.trim());
                }),[],'Privacy follows every other visible settings control');
                const language = page.locator('#extension-ai-language');
                await language.selectOption('ar');
                await page.locator('#extension-ai-language-status').filter({ hasText: 'AI language saved.' }).waitFor();
                assert.equal(await page.evaluate(() => fixture.language), 'ar');
                await page.locator('#extension-reading-language').selectOption('ar');
                await page.locator('#extension-reading-timezone').fill('Africa/Cairo');
                await page.getByRole('button',{name:'Save reading preferences',exact:true}).click();
                await page.locator('#extension-ai-language-status').filter({hasText:'Reading preferences saved.'}).waitFor();
                assert.deepEqual(await page.evaluate(()=>fixture.readingPreferences),{language:'ar',timezone:'Africa/Cairo'});
                assert.equal(await page.locator('#openDashboardLink').getAttribute('href'), 'https://knozo.tech/web/');
                await page.locator('#panelSettings').evaluate(node => { for (let current = node; current; current = current.parentElement) current.scrollTop = 0; });
                await page.locator('#settings-dashboard-hero').evaluate(node=>{document.activeElement?.blur();node.scrollIntoView({block:'start',behavior:'instant'});});
                await page.screenshot({ path: path.join(output, `release-settings-${theme}-${width}.png`), fullPage: true });
                await page.locator('#settings-connections-group').scrollIntoViewIfNeeded();
                await page.screenshot({ path: path.join(output, `release-settings-connections-${theme}-${width}.png`), fullPage: true });
                await page.locator('#settings-preferences-group').scrollIntoViewIfNeeded();
                await page.screenshot({ path: path.join(output, `release-settings-lower-${theme}-${width}.png`), fullPage: true });
                await page.locator('#signOutBtn').click();
                await page.waitForFunction(() => document.getElementById('onboardingView').style.display === 'flex');
                assert.ok(await page.evaluate(() => fixture.requests.some(r => r.route === '/User/logout')));
                assert.deepEqual(errors, []);
                await page.close();
            });
        }
    } else if (process.env.KNOZO_UI_PART === 'billing-fixes') {
        for(const theme of ['light','dark'])for(const width of [320,480,560]){
            await check(`Used counters and completed receipt dismissal: ${theme} ${width}`,async()=>{
                const {page,errors}=await popup({theme,width,height:800});
                assert.match(await page.locator('#capture-plan-status').textContent(),/0 of 5 used today/);
                await page.evaluate(()=>{fixture.billingUsage={ask:{used:2,limit:5},summaries:{used:1,limit:10},semantic:{used:3,limit:5,window:'week'}};window.dispatchEvent(new Event('knozo:plan-refresh'));});
                await page.locator('#capture-plan-status').filter({hasText:'2 of 5 used today'}).waitFor();
                await page.locator('#saveArticleBtn').click();
                await page.locator('#dismissSyncReceiptBtn').waitFor({state:'visible'});
                await page.screenshot({path:path.join(output,`receipt-close-${theme}-${width}.png`),fullPage:true});
                const writes=await page.evaluate(()=>fixture.requests.filter(r=>r.method==='POST').length);
                await page.locator('#dismissSyncReceiptBtn').click();
                await page.locator('#syncReceipt').waitFor({state:'hidden'});
                assert.equal(await page.evaluate(()=>fixture.values.knowvia_last_sync.dismissed),true);
                assert.equal(await page.evaluate(()=>fixture.requests.filter(r=>r.method==='POST').length),writes);
                await page.locator('#title').fill('Next article after dismissing');
                await page.getByRole('button',{name:'Edit article text',exact:true}).click();
                await page.locator('#rawText').fill('Another article saved after closing the completed receipt.');
                await page.locator('.p13-article').getByRole('button',{name:'Done',exact:true}).click();
                await page.locator('#saveArticleBtn').click();
                await page.locator('#dismissSyncReceiptBtn').waitFor({state:'visible'});
                assert.equal(await page.evaluate(()=>fixture.requests.filter(r=>r.route==='/content').length),2);
                assert.equal(await page.evaluate(()=>fixture.values.knowvia_last_sync.dismissed),false);
                assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
                assert.deepEqual(errors,[]);await page.close();
            });
        }
    } else if (process.env.KNOZO_UI_PART === 'footer') {
        for (const theme of ['light','dark']) for (const width of [320,480,560]) {
            await check(`Capture footer history, plan hierarchy and save: ${theme} ${width}`,async()=>{
                const {page,errors}=await popup({theme,width,height:800,storedReceipt:{userId:'fixture-user',contentId:'aaaaaaaaaaaaaaaaaaaaaaaa'}});
                await page.evaluate(()=>{fixture.syncStates={ticktick:{requested:false,status:'not_requested',retryable:false},notion:{requested:true,status:'uncertain',retryable:false}};});
                await page.locator('#previousSave').waitFor({state:'visible'});
                await page.locator('#previousSave summary').click();
                await page.locator('#syncReceipt').waitFor({state:'visible'});
                await page.locator('#refreshSyncStatusBtn').waitFor({state:'visible'});
                await page.locator('#refreshSyncStatusBtn').click();
                await page.waitForFunction(()=>fixture.requests.filter(request=>request.route.endsWith('/sync-status')).length>=2);
                await page.locator('#previousSave summary').click();
                for(const pro of [false,true]){
                    await page.evaluate(pro=>{fixture.billingStatus={proActive:pro,currentPeriodEnd:'2027-11-27T00:00:00Z',cancelAtPeriodEnd:pro};window.dispatchEvent(new Event('knozo:plan-refresh'));},pro);
                    await page.locator('#capture-plan-status').filter({hasText:pro?'Pro plan':'Free · Ask AI:'}).waitFor();
                    const geometry=await page.evaluate(()=>{
                        const plan=document.querySelector('.capture-plan-footer').getBoundingClientRect(),save=document.getElementById('saveArticleBtn').getBoundingClientRect();
                        return {planBottom:plan.bottom,saveTop:save.top,saveHeight:save.height,tabOrder:Boolean(document.getElementById('capture-plan-link').compareDocumentPosition(document.getElementById('saveArticleBtn'))&Node.DOCUMENT_POSITION_FOLLOWING),overflow:document.documentElement.scrollWidth>innerWidth};
                    });
                    assert.ok(geometry.planBottom<=geometry.saveTop);assert.ok(geometry.saveHeight>=44);assert.equal(geometry.tabOrder,true);assert.equal(geometry.overflow,false);
                    assert.match(await page.locator('#capture-plan-link').getAttribute('href'),/\/web\/#plan$/);
                    await page.locator('#saveArticleBtn').scrollIntoViewIfNeeded();
                    await page.screenshot({path:path.join(output,`footer-${pro?'pro':'free'}-${theme}-${width}.png`),fullPage:true});
                }
                assert.equal(await page.evaluate(()=>fixture.requests.filter(request=>request.method==='POST'&&request.route.includes('/sync/')).length),0);
                await page.evaluate(()=>{fixture.syncStates=null;});
                await page.locator('#saveArticleBtn').click();
                await page.waitForFunction(()=>fixture.requests.some(request=>request.route==='/content'));
                assert.equal(await page.evaluate(()=>fixture.requests.filter(request=>request.route==='/content').length),1);
                assert.deepEqual(errors,[]);await page.close();
            });
        }
    } else if (process.env.KNOZO_UI_PART === 'weekly-polish') {
        for (const theme of ['light','dark']) for (const width of [320,480,560]) {
            await check(`Capture edits, list creation, Notion selection and failed-save recovery: ${theme} ${width}`, async () => {
                const {page,errors} = await popup({theme,width,height:800});
                const longUrl='https://example.com/reading?source='+ 'long-source-value'.repeat(35);
                await page.getByRole('button',{name:'Edit source URL',exact:true}).click();
                await page.locator('#url').fill(longUrl);
                await page.locator('.p13-info').filter({has:page.locator('#url')}).getByRole('button',{name:'Done',exact:true}).click();
                await page.getByRole('button',{name:'Edit article text',exact:true}).click();
                await page.locator('#rawText').fill('Reading draft with Arabic نص عربي محفوظ');
                await page.locator('.p13-article').getByRole('button',{name:'Done',exact:true}).click();
                await page.locator('#connectTickTickFromSaveBtn').click();
                await page.locator('#projectPickerToggleBtn').click();
                await page.locator('#projectSearchInput').fill('Reading');
                await page.locator('#projectSearchInput').press('ArrowDown');
                await page.locator('#projectSearchInput').press('Enter');
                await page.locator('#openCreateProjectBtn').click();
                await page.locator('#projectNameInput').fill('Weekly reading');
                await page.locator('#projectPickerToggleBtn').click();
                assert.equal(await page.locator('#projectCreatePanel').isVisible(),true);
                assert.equal(await page.locator('#projectNameInput').inputValue(),'Weekly reading');
                await page.locator('#confirmCreateProjectBtn').click();
                await page.waitForFunction(()=>fixture.requests.some(r=>r.route==='/content/projects'&&r.method==='POST'));
                await page.locator('#chooseNotionSaveDestinationBtn').click();
                await page.locator('.notion-result').filter({hasText:'Knowledge library'}).click();
                await page.locator('#confirmNotionDestinationBtn').click();
                await page.waitForFunction(()=>!document.getElementById('notionDestinationDialog').open);
                await page.locator('#notionDestination').click();
                await page.evaluate(()=>{fixture.saveMode='error';});
                await page.locator('#saveArticleBtn').click();
                await page.locator('#statusBar').filter({hasText:'Save unavailable'}).waitFor();
                assert.equal(await page.locator('#rawText').inputValue(),'Reading draft with Arabic نص عربي محفوظ');
                assert.equal(await page.locator('#saveArticleBtn').isEnabled(),true);
                assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
                await page.screenshot({path:path.join(output,`weekly-capture-${theme}-${width}.png`),fullPage:true});
                await page.evaluate(()=>{fixture.saveMode='success';});
                await page.locator('#saveArticleBtn').click();
                await page.waitForFunction(()=>fixture.requests.filter(r=>r.route==='/content').length===2);
                const payload=await page.evaluate(()=>fixture.requests.filter(r=>r.route==='/content').at(-1).body);
                assert.equal(payload.url,longUrl);assert.equal(payload.rawText,'Reading draft with Arabic نص عربي محفوظ');
                assert.equal(payload.destinations.ticktick.enabled,true);assert.equal(payload.destinations.ticktick.projectId,'new-list');
                assert.equal(payload.destinations.notion.enabled,true);
                assert.equal(await page.evaluate(()=>fixture.requests.find(r=>r.route==='/content/projects'&&r.method==='POST').body.name),'Weekly reading');
                assert.deepEqual(errors,[]);await page.close();
            });
        }
    } else if (process.env.KNOZO_UI_PART === "3") {
        for (const theme of ["light","dark"]) for(const width of [320,360,560]) {
            await check(`Capture and billing detail review: ${theme}, ${width}px`,async()=>{
                const {page}=await popup({theme,width,height:800});
                await page.evaluate(()=>{document.getElementById('rawText').value='';KnozoP13.refresh();setCaptureRecovery('This page cannot be captured. Add a title and description to save a note.');});
                assert.ok((await page.locator('.p13-article').boundingBox()).height<160,'restricted-page note stays compact');
                await page.getByRole('button',{name:'Edit article text',exact:true}).click();
                await page.locator('#rawText').fill('New note');
                await page.locator('.p13-article').getByRole('button',{name:'Cancel',exact:true}).click();
                assert.equal(await page.locator('#rawText').inputValue(),'');
                await page.getByRole('button',{name:'Edit article text',exact:true}).click();
                await page.locator('#rawText').fill('A complete article. '.repeat(1500));
                await page.locator('.p13-article').getByRole('button',{name:'Done',exact:true}).click();
                assert.equal((await page.locator('#rawText').inputValue()).length,'A complete article. '.repeat(1500).length);
                assert.ok((await page.locator('.p13-article').boundingBox()).height<160,'long article preview stays compact');
                const section=page.locator('.p13-section').filter({has:page.locator('#rawText')});
                await section.locator('.p13-head').click();assert.equal(await section.locator('.p13-body').isVisible(),false);
                await section.locator('.p13-head').click();assert.equal(await section.locator('.p13-body').isVisible(),true);
                assert.equal(await page.locator('#saveArticleBtn').isVisible(),true);
                assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
                await page.screenshot({path:path.join(output,`review-capture-${theme}-${width}.png`)});
                await page.locator('#tabSettings').click();await page.locator('#billing-settings').scrollIntoViewIfNeeded();
                assert.equal(await page.locator('#billing-settings .billing-heading').count(),0);
                assert.equal(await page.locator('#billing-settings .billing-note').count(),0);
                assert.ok((await page.locator('#billing-settings').boundingBox()).height<360);
                await page.screenshot({path:path.join(output,`review-settings-${theme}-${width}.png`)});
                await page.evaluate(()=>{fixture.billingStatus={proActive:true,interval:"year",cancelAtPeriodEnd:true,currentPeriodEnd:"2027-11-27T00:00:00Z"};dispatchEvent(new Event("focus"));});
                await page.locator('#billing-settings .billing-status').filter({hasText:/Canceled.*Pro active until/}).waitFor();
                assert.ok((await page.locator('#billing-settings').boundingBox()).height<400);
                await page.screenshot({path:path.join(output,`review-settings-pro-${theme}-${width}.png`)});
                await page.getByRole('button',{name:'Back to capture',exact:true}).click();
                assert.equal(await page.locator('#panelSave').isVisible(),true);
                await page.close();
            });
        }
    } else if (process.env.KNOZO_UI_PART === "2") {
        for (const theme of ["light", "dark"]) for (const width of [360, 480]) {
            await check(`Calm capture layout: ${theme}, ${width}px`, async () => {
                const { page } = await popup({ theme, width, height: 700 });
                await page.getByRole("button", { name: "Go Pro", exact: true }).waitFor();
                const save = page.locator("#saveArticleBtn");
                assert.equal(await save.isVisible(), true);
                assert.equal(await page.locator("#saveButtonLabel").textContent(), "Save to Knozo");
                const bounds = await save.boundingBox();
                assert.equal(bounds.height, 44);
                assert.ok(bounds.y + bounds.height <= 700);
                assert.equal(await page.locator(".capture-plan-footer").isVisible(), true);
                assert.equal(await page.locator(".p13-section").count(), 4);
                assert.equal(await page.locator("#imageCount").isVisible(), true);
                assert.equal(await page.locator("#imageCount").textContent(), "0 / 6");
                assert.match(await page.locator(".p13-suggest").first().textContent(), /^\+ /);
                assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
                assert.equal(await page.evaluate(() => getComputedStyle(document.body, "::before").display), "none");
                assert.equal(await save.evaluate(n => getComputedStyle(n).backgroundImage), "none");
                await page.screenshot({ path: path.join(output, `part2-${theme}-${width}.png`) });
                await page.locator(".main-scroll").evaluate(n => { n.scrollTop = n.scrollHeight; });
                const after = await save.boundingBox();
                assert.equal(after.y, bounds.y);
                await page.locator("#projectPickerBtn").click();
                await page.locator("#projectSearchInput").fill("Read");
                await page.locator("#projectSearchInput").press("ArrowDown");
                await page.locator("#projectSearchInput").press("Enter");
                assert.equal(await page.locator("#projectSelect").inputValue(), "reading");
                await page.evaluate(() => { fixture.billingStatus = { plan: "monthly", status: "active", proActive: true, currentPeriodEnd: "2027-01-01T00:00:00Z" }; dispatchEvent(new Event("focus")); });
                await page.getByRole("button", { name: "Pro", exact: true }).waitFor();
                assert.match(await page.locator("#capture-plan-status").textContent(), /Pro plan.*Renews/);
                await page.getByRole("button", { name: "Pro", exact: true }).click();
                assert.match(await page.evaluate(() => fixture.openedTabs.at(-1)), /\/web\/#plan$/);
                await page.locator("#tabSettings").click();
                assert.equal(await page.locator("#panelSettings").isVisible(), true);
                assert.equal(await save.isVisible(), false);
                await page.getByRole("button", { name: "Back to capture", exact: true }).click();
                assert.equal(await save.isVisible(), true);
                await page.close();
            });
        }
    } else if (process.env.KNOZO_UI_PART === "1") {
        for (const theme of ["light", "dark"]) for (const width of [360, 480]) {
            await check(`TickTick picker: ${theme}, ${width}px`, async () => {
                const { page } = await popup({ theme, width, height: 800 });
                await page.locator("#connectTickTickFromSaveBtn").click();
                const input = page.locator("#projectSearchInput");
                const picker = page.locator("#projectPickerBtn");
                const add = page.locator("#openCreateProjectBtn");
                await picker.scrollIntoViewIfNeeded();
                assert.equal(await input.evaluate(n => n.readOnly), true);
                assert.equal(await input.evaluate(n => getComputedStyle(n).caretColor), "rgba(0, 0, 0, 0)");
                assert.equal(await picker.evaluate(n => getComputedStyle(n).cursor), "pointer");
                assert.equal(await add.getAttribute("aria-label"), "New list");
                assert.equal(await add.getAttribute("title"), "New list");
                const before = await picker.boundingBox();
                const button = await add.boundingBox();
                assert.equal(before.height, 36);
                assert.equal(button.height, 36);
                assert.ok(Math.abs(button.x - before.x - before.width - 8) < 1);
                await add.click();
                assert.equal(await page.locator("#projectCreatePanel").isVisible(), true);
                const during = await picker.boundingBox();
                assert.ok(Math.abs(during.x - before.x) < 1 && Math.abs(during.width - before.width) < 1);
                assert.ok(Math.abs(during.y - before.y) < 1);
                await picker.click({ position: { x: 3, y: 3 } });
                // The full-width create form now remains open independently while searching lists.
                assert.equal(await input.evaluate(n => n.readOnly), false);
                await input.fill("Read");
                await input.press("ArrowDown");
                await input.press("Enter");
                assert.equal(await page.locator("#projectSelect").inputValue(), "reading");
                assert.equal(await input.evaluate(n => n.readOnly), true);
                assert.match(await input.inputValue(), /Reading/i);
                // Reopen while the input still has focus, then dismiss a search.
                await input.click();
                assert.equal(await input.evaluate(n => n.readOnly), false);
                await input.fill("nothing matches this");
                await input.press("Escape");
                assert.equal(await input.evaluate(n => n.readOnly), true);
                assert.match(await input.inputValue(), /Reading/i);
                await input.focus();
                assert.equal(await picker.evaluate(n => getComputedStyle(n).outlineWidth), "2px");
                await input.press("Tab");
                assert.equal(await input.evaluate(n => n.readOnly), true);
                await page.screenshot({ path: path.join(output, `part1-${theme}-${width}.png`) });
                await page.close();
            });
        }
    } else {
    const { page, errors } = await popup();
    await check("single-column capture, editable content and official loaded logo", async () => {
        assert.equal(await page.locator("#articlePreview, #previewImage, #editCaptureBtn, #refreshPageBtn").count(), 0);
        assert.equal(await page.locator("#captureEditor").isVisible(), true);
        assert.equal(await page.locator("#panelSettings").isVisible(), false);
        assert.match(await page.locator("#title").inputValue(), /calmer reading workflow/);
        assert.match(await page.locator("#rawText").inputValue(), /Give useful ideas/);
        assert.equal(await page.locator("#url").inputValue(), "https://example.com/reading");
        assert.equal(await page.locator("#ticktickStatusSecondary").textContent(), "Connected");
        assert.equal(await page.locator("#captureCount").textContent(), "131 characters");
        assert.equal(await page.locator("#saveButtonLabel").textContent(), "Save capture");
        assert.equal(await page.locator(".v2-wordmark").evaluateAll(images => images.every(image => image.complete && image.naturalWidth > 0)), true);
    });
    await check("connected providers remain unselected until explicitly enabled", async () => {
        assert.equal(await page.locator("#connectTickTickFromSaveBtn").getAttribute("aria-pressed"), "false");
        assert.equal(await page.locator("#notionDestination").getAttribute("aria-pressed"), "false");
        assert.equal(await page.locator("#projectField").isVisible(), true);
        await page.locator("#connectTickTickFromSaveBtn").click();
        assert.equal(await page.locator("#projectField").isVisible(), true);
        assert.equal(await page.locator("#notionSaveConfig").isVisible(), true);
        assert.deepEqual(await page.evaluate(() => fixture.authActions), []);
    });
    await check("keyboard list selection and removable tag chips", async () => {
        await page.locator("#projectSearchInput").fill("Read");
        await page.locator("#projectSearchInput").press("ArrowDown");
        await page.locator("#projectSearchInput").press("Enter");
        assert.equal(await page.locator("#projectSelect").inputValue(), "reading");
        for (const tag of ["focus", "reading"]) {
            await page.locator("#tagInput").fill(tag);
            await page.locator("#tagInput").press("Enter");
        }
        await page.locator("#tagInput").press("Escape");
        assert.match(await page.locator("#selectedTagsContainer").textContent(), /focus/);
        assert.match(await page.locator("#selectedTagsContainer").textContent(), /reading/);
        await page.locator(".main-scroll").evaluate(element => { element.scrollTop = 0; });
        await page.locator(".v2-dest-heading h2").click();
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
        const layout = await page.locator(".main-scroll").evaluate(element => ({ scrollHeight: element.scrollHeight, clientHeight: element.clientHeight,
            sections: [...document.querySelectorAll("#panelSave > *")].filter(child => child.getBoundingClientRect().height > 0)
                .map(child => ({ id: child.id, className: child.className, height: child.getBoundingClientRect().height })) }));
        console.log("Capture layout:", JSON.stringify(layout));
        await page.locator(".main-scroll").evaluate(element => { element.scrollTop = 0; });
        await page.waitForTimeout(220);
        await page.screenshot({ path: path.join(output, "capture.png") });
        await page.locator(".tag-chip").filter({ hasText: "reading" }).locator("button").click();
        assert.doesNotMatch(await page.locator("#selectedTagsContainer").textContent(), /reading/);
        assert.ok(layout.clientHeight > 0);
    });
    await check("editing updates field counts without a duplicate preview", async () => {
        const original = await page.locator("#title").inputValue();
        await page.locator("#title").fill("A more thoughtful reading workflow");
        assert.equal(await page.locator("#titleCount").textContent(), "34/500");
        assert.equal(await page.locator("#articlePreview").count(), 0);
        await page.locator("#title").fill(original);
    });
    await check("list creation uses the existing endpoint and selects the returned list", async () => {
        await page.keyboard.press("Escape");
        await page.locator("#openCreateProjectBtn").click();
        await page.locator("#projectNameInput").fill("Research");
        await page.locator("#confirmCreateProjectBtn").click();
        await page.waitForFunction(() => document.getElementById("projectSelect").value === "new-list");
        const request = await page.evaluate(() => fixture.requests.find(request => request.route === "/content/projects" && request.method === "POST"));
        assert.deepEqual(request.body, { name: "Research" });
        await page.locator("#projectSearchInput").fill("Read");
        await page.locator("#projectSearchInput").press("ArrowDown");
        await page.locator("#projectSearchInput").press("Enter");
    });
    await check("invalid hidden fields open the editor and receive keyboard focus", async () => {
        const title = await page.locator("#title").inputValue();
        await page.evaluate(() => { document.getElementById("title").value = ""; });
        const before = await page.evaluate(() => fixture.requests.filter(request => request.route === "/content").length);
        await page.locator("#saveArticleBtn").click();
        assert.equal(await page.locator("#captureEditor").isVisible(), true);
        assert.equal(await page.locator("#title").getAttribute("aria-invalid"), "true");
        assert.equal(await page.evaluate(() => document.activeElement.id), "title");
        assert.equal(await page.evaluate(() => fixture.requests.filter(request => request.route === "/content").length), before);
        await page.locator("#title").fill(title);
        await page.locator("#title").focus();
    });
    await check("approved layout removes global modes and scopes AI to TickTick", async () => {
        assert.equal(await page.locator(".save-options-section").isVisible(), false);
        assert.equal(await page.locator("#captureOptionsBtn").isVisible(), false);
        assert.equal(await page.locator(".v2-ticktick-ai").count(), 0);
        assert.equal(await page.locator("#useSummaryAi").isVisible(), false);
        await page.evaluate(() => { document.getElementById("useSummaryAi").checked = true; });
        assert.equal(await page.locator("#mergeSummaryWithContent").count(), 0);
        assert.equal(await page.locator("#notionConfiguration input[type=checkbox]:not(#includeNotionImages)").count(), 0);
    });
    await check("save failures retain the draft and malformed success is rejected", async () => {
        await page.evaluate(() => { fixture.saveMode = "error"; });
        await page.locator("#saveArticleBtn").click();
        await page.waitForFunction(() => document.getElementById("statusText").textContent.includes("Save unavailable"));
        assert.match(await page.locator("#title").inputValue(), /calmer/);
        await page.screenshot({ path: path.join(output, "error.png") });
        await page.evaluate(() => { fixture.saveMode = "malformed"; });
        await page.locator("#saveArticleBtn").click();
        await page.waitForFunction(() => document.getElementById("statusText").textContent.includes("could not be confirmed"));
        assert.match(await page.locator("#title").inputValue(), /calmer/);
    });
    await check("indeterminate saving state, one request, and confirmed library-only success", async () => {
        await page.evaluate(() => { fixture.saveMode = "success"; fixture.delay = 500; fixture.requests.length = 0; saveArticle(); saveArticle(); });
        await page.waitForFunction(() => document.getElementById("saveArticleBtn").getAttribute("aria-busy") === "true");
        assert.equal(await page.locator("#saveArticleBtn").isDisabled(), true);
        assert.equal(await page.locator("#saveArticleBtn").evaluate(element => getComputedStyle(element).opacity), "1");
        assert.equal(await page.locator(".v2-save-progress").isVisible(), false);
        assert.doesNotMatch(await page.locator("#statusBar").textContent(), /\d+%/);
        assert.equal(await page.locator("#statusBar [aria-valuenow]").count(), 0);
        await page.screenshot({ path: path.join(output, "saving.png") });
        await page.waitForFunction(() => document.getElementById("statusText").textContent.startsWith("Saved to Knowvia."));
        const requests = await page.evaluate(() => fixture.requests.filter(request => request.route === "/content"));
        assert.equal(requests.length, 1);
        assert.equal(requests[0].authorization, "Bearer fixture-app-session");
        assert.equal(requests[0].body.destinations.ticktick.projectId, "reading");
        assert.deepEqual(requests[0].body.ticktickOptions.tags, ["focus"]);
        assert.equal(requests[0].body.ticktickOptions.useAiSummary, true);
        assert.equal(requests[0].body.ticktickOptions.mergeSummaryWithContent, undefined);
        assert.equal(Object.hasOwn(requests[0].body, "userId"), false);
        assert.equal(Object.hasOwn(requests[0].body, "previewImage"), false);
        assert.equal(await page.locator("#statusText").textContent(), "Saved to Knowvia.");
        assert.equal(await page.locator("#title").inputValue(), "");
        assert.equal(await page.evaluate(() => scrollY), 0, "Field focus must scroll the content area, not the outer document");
        assert.ok((await page.locator(".popup-header").boundingBox()).y >= 0);
        const footer = await page.locator("#appFooter").boundingBox();
        assert.ok(footer.y + footer.height <= 600);
        await page.locator(".main-scroll").evaluate(element => { element.scrollTop = 0; });
        await page.waitForTimeout(200);
        await page.screenshot({ path: path.join(output, "saved.png") });
        await page.evaluate(() => { fixture.delay = 0; });
    });
    await check("settings gear and back button keep capture as the primary view", async () => {
        await page.locator("#tabSettings").click();
        assert.equal(await page.locator("#tabSettings").getAttribute("aria-expanded"), "true");
        assert.equal(await page.locator("#panelSettings").isVisible(), true);
        assert.equal(await page.locator("#panelSave").isVisible(), false);
        assert.equal(await page.locator("#saveActions").isVisible(), false);
        await page.locator("#tabSave").click();
        assert.equal(await page.locator("#tabSettings").getAttribute("aria-expanded"), "false");
        assert.equal(await page.locator("#panelSave").isVisible(), true);
    });
    await check("Notion connection, reconnect and unavailable states", async () => {
        await page.locator("#tabSettings").click();
        assert.equal(await page.locator("#notionStatus").textContent(), "Connected");
        assert.match(await page.locator("#notionCapabilityNote").textContent(), /choose a default/i);
        await page.waitForTimeout(200);
        await page.screenshot({ path: path.join(output, "settings.png") });
        await page.evaluate(() => { fixture.notionMode = "reconnect"; });
        await page.locator("#refreshConnectionsBtn").click();
        await page.waitForFunction(() => document.getElementById("notionStatus").textContent === "Reconnect required");
        assert.equal(await page.locator("#connectNotionBtn").textContent(), "Reconnect");
        await page.evaluate(() => { fixture.notionMode = "offline"; });
        await page.locator("#refreshConnectionsBtn").click();
        await page.waitForFunction(() => document.getElementById("notionStatus").textContent === "Unavailable");
        assert.match(await page.locator("#notionConnectionHint").textContent(), /Cannot reach/);
    });
    await check("Notion OAuth pending, cancellation and callback refresh", async () => {
        await page.locator("#connectNotionBtn").click();
        assert.equal(await page.locator("#connectTickTickBtn").isDisabled(), true);
        assert.deepEqual(await page.evaluate(() => fixture.authActions), ["startNotionAuth"]);
        await page.evaluate(() => fixture.sendChanges({ sk_auth_ui: { provider: "Notion", status: "error", message: "Connection cancelled. Try again." } }));
        assert.equal(await page.locator("#connectNotionBtn").isEnabled(), true);
        assert.match(await page.locator("#notionAuthFeedback").textContent(), /cancelled/);
        await page.evaluate(() => { fixture.notionMode = "connected"; fixture.sendChanges({ sk_auth_ui: { provider: "Notion", status: "success" } }); });
        await page.waitForFunction(() => document.getElementById("notionStatus").textContent === "Connected");
    });
    await check("delivery controls are absent without changing stored preferences", async () => {
        for (const id of ["email", "weeklyEmailToggle"])
            assert.equal(await page.locator(`#${id}`).isVisible(), false);
        assert.equal(await page.evaluate(() => fixture.requests.some(r => ["/User/email", "/User/quiz-preferences"].includes(r.route))), false);
    });
    await check("provider outages never reuse a cached connected label", async () => {
        await page.evaluate(() => { fixture.ticktickMode = "offline"; });
        await page.locator("#refreshConnectionsBtn").click();
        await page.waitForFunction(() => document.getElementById("ticktickStatusSecondary").textContent === "Check connection");
        await page.locator("#tabSave").click();
        assert.equal(await page.locator("#projectField").isVisible(), true);
        assert.equal(await page.locator("#projectField").isVisible(), true);
    });
    await check("no JavaScript console errors", () => assert.deepEqual(errors, []));
    await page.close();

    const signedOut = await popup({ signedIn: false });
    await check("Google onboarding and duplicate authentication guard", async () => {
        await signedOut.page.screenshot({ path: path.join(output, "onboarding.png") });
        await signedOut.page.locator("#connectGoogleBtn").click();
        assert.equal(await signedOut.page.locator("#connectGoogleBtn").isDisabled(), true);
        await signedOut.page.evaluate(() => connectGoogle());
        assert.deepEqual(await signedOut.page.evaluate(() => fixture.authActions), ["startGoogleAuth"]);
        assert.deepEqual(signedOut.errors, []);
    });
    await signedOut.page.close();

    for (const [width, height, theme] of [[320, 480, "light"], [480, 600, "dark"]]) {
        const compact = await popup({ ticktick: false, notion: false, width, height, theme, reducedMotion: "reduce", previewImage: "" });
        await check(`${width}px ${theme} layout, disconnected save and reduced motion`, async () => {
            assert.equal(await compact.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
            assert.equal(await compact.page.locator("#projectField").isVisible(), true);
            assert.equal(await compact.page.locator("#libraryDestination").isVisible(), false);
            assert.equal(await compact.page.locator("#previewCover").isVisible(), false);
            assert.equal(await compact.page.locator("#saveButtonLabel").textContent(), "Save capture");
            await compact.page.screenshot({ path: path.join(output, `capture-${width}-${theme}.png`) });
            await compact.page.locator("#title").focus();
            assert.equal(await compact.page.locator("#title").evaluate(element => getComputedStyle(element).transitionDuration), "0s");
            await compact.page.locator("#title").focus();
            await compact.page.locator("#saveArticleBtn").click();
            await compact.page.waitForFunction(() => document.getElementById("statusText").textContent.startsWith("Saved to Knowvia."));
            const body = await compact.page.evaluate(() => fixture.requests.find(request => request.route === "/content").body);
            assert.deepEqual(body.destinations, { ticktick: { enabled: false }, notion: { enabled: false } });
            assert.deepEqual(compact.errors, []);
        });
        await compact.page.close();
    }
    for (const unsafe of ["javascript:alert(1)", "https://user:secret@example.com/cover.svg"]) {
        const invalid = await popup({ previewImage: unsafe });
        await check(`unsafe preview image is rejected (${unsafe.startsWith("javascript") ? "script URL" : "URL credentials"})`, async () => {
            assert.equal(await invalid.page.locator("#previewImage").isVisible(), false);
            assert.equal(await invalid.page.locator("#previewCover").isVisible(), false);
            assert.equal(await invalid.page.locator("#previewImage").count(), 0);
            assert.equal(await invalid.page.locator("#panelSave img").count(), 0);
            assert.deepEqual(invalid.errors, []);
        });
        await invalid.page.close();
    }
    const clipboard = await popup({ clipboard: "An unrelated copied note." });
    await check("clipboard capture never borrows the current page cover", async () => {
        assert.equal(await clipboard.page.locator("#previewImage").isVisible(), false);
        assert.match(await clipboard.page.locator("#rawText").inputValue(), /unrelated copied note/);
        assert.equal(await clipboard.page.locator("#imageGrid img").count(), 0);
        assert.deepEqual(clipboard.errors, []);
    });
    await clipboard.page.close();

    const linked = await popup({ notionSelected: true });
    const n = linked.page;
    await check("Notion reads the explicit default, hydrates its title and never auto-selects a search result", async () => {
        assert.equal(await n.locator("#notionCaptureHint").textContent(), "Connected · off");
        assert.equal(await n.locator("#notionDestination").evaluate(node => node.classList.contains("selected")), false);
        await n.locator("#notionDestination").click();
        assert.equal(await n.evaluate(() => fixture.requests.filter(request => request.method === "PUT").length), 0);
        await n.screenshot({ path: path.join(output, "notion-capture-connected.png") });
    });
    await check("Notion modal supports focus, cancel, keyboard selection and a safe capture shortcut", async () => {
        await n.locator("#chooseNotionSaveDestinationBtn").click();
        await n.waitForFunction(() => document.querySelectorAll(".notion-result").length === 3);
        assert.equal(await n.evaluate(() => document.activeElement.id), "notionSearchInput");
        await n.keyboard.press("Control+s");
        assert.equal(await n.evaluate(() => fixture.requests.filter(request => request.route === "/content").length), 0);
        await n.locator("#notionSearchInput").press("ArrowDown");
        await n.keyboard.press("ArrowDown");
        assert.match(await n.locator(".notion-result[aria-selected=true]").textContent(), /Knowledge library/);
        await n.screenshot({ path: path.join(output, "notion-destination-picker.png") });
        await n.locator("#cancelNotionDestinationBtn").click();
        assert.equal(await n.locator("#notionDestinationDialog").isVisible(), false);
        assert.equal(await n.evaluate(() => document.activeElement.id), "chooseNotionSaveDestinationBtn");
        assert.equal(await n.evaluate(() => fixture.requests.filter(request => request.method === "PUT").length), 0);
        assert.equal(await n.locator("#notionSaveDestinationName").textContent(), "Reading notes");
    });
    await check("Notion default confirmation sends only the verified choice and blocks duplicate writes/Escape while pending", async () => {
        await n.locator("#chooseNotionSaveDestinationBtn").click();
        await n.locator(".notion-result").filter({ hasText: "Knowledge library" }).click();
        await n.evaluate(() => { fixture.notionWriteDelay = 400; });
        await n.locator("#confirmNotionDestinationBtn").click();
        assert.equal(await n.locator("#confirmNotionDestinationBtn").isDisabled(), true);
        await n.keyboard.press("Escape");
        assert.equal(await n.locator("#notionDestinationDialog").isVisible(), true);
        await n.evaluate(() => document.getElementById("confirmNotionDestinationBtn").click());
        await n.waitForFunction(() => !document.getElementById("notionDestinationDialog").open);
        const writes = await n.evaluate(() => fixture.requests.filter(request => request.method === "PUT"));
        assert.equal(writes.length, 1);
        assert.deepEqual(writes[0].body, { destinationId: "22222222-2222-2222-2222-222222222222", destinationType: "data_source" });
        assert.equal(writes[0].authorization, "Bearer fixture-app-session");
        assert.equal(await n.locator("#notionSaveDestinationName").textContent(), "Knowledge library");
        await n.evaluate(() => { fixture.notionWriteDelay = 0; });
    });
    await check("failed Notion selection stays in the dialog and preserves the current default", async () => {
        await n.locator("#chooseNotionSaveDestinationBtn").click();
        await n.locator(".notion-result").filter({ hasText: "Reading notes" }).click();
        await n.evaluate(() => { fixture.notionSelectionError = true; });
        await n.locator("#confirmNotionDestinationBtn").click();
        await n.waitForFunction(() => !document.getElementById("notionDestinationError").hidden);
        assert.match(await n.locator("#notionDestinationError").textContent(), /could not be saved/);
        assert.equal(await n.locator("#notionSaveDestinationName").textContent(), "Knowledge library");
        assert.equal(await n.locator("#confirmNotionDestinationBtn").isEnabled(), true);
        await n.screenshot({ path: path.join(output, "notion-selection-error.png") });
        await n.evaluate(() => { fixture.notionSelectionError = false; });
        await n.locator("#cancelNotionDestinationBtn").click();
    });
    await check("Notion selection clearing is explicit and does not disconnect the workspace", async () => {
        await n.locator("#chooseNotionSaveDestinationBtn").click();
        await n.locator("#clearNotionDestinationBtn").click();
        await n.waitForFunction(() => !document.getElementById("notionDestinationDialog").open);
        assert.match(await n.locator("#notionSaveDestinationName").textContent(), /choose/i);
        assert.equal(await n.locator("#notionStatus").textContent(), "Connected");
        const clear = await n.evaluate(() => fixture.requests.findLast(request => request.method === "DELETE"));
        assert.equal(clear.route, "/integrations/notion/destination");
        assert.equal(clear.body, null);
    });
    await check("Notion search ignores late responses and renders untrusted titles as text", async () => {
        await n.locator("#chooseNotionSaveDestinationBtn").click();
        await n.evaluate(() => { fixture.notionSearchDelay.Reading = 600; });
        await n.locator("#notionSearchInput").fill("Reading");
        await n.waitForFunction(() => fixture.requests.some(request => request.query.query === "Reading"));
        await n.locator("#notionSearchInput").fill("Knowledge");
        await n.waitForFunction(() => document.querySelectorAll(".notion-result").length === 1 && document.querySelector(".notion-result").textContent.includes("Knowledge"));
        await n.waitForTimeout(650);
        assert.match(await n.locator(".notion-result").textContent(), /Knowledge/);
        await n.evaluate(() => { fixture.notionDestinations[0].title = '<img src=x onerror="window.injected=true">'; });
        await n.locator("#notionSearchInput").fill("");
        await n.waitForFunction(() => document.querySelectorAll(".notion-result").length === 3);
        assert.match(await n.locator(".notion-result").first().textContent(), /<img/);
        assert.equal(await n.locator("#notionDestinationResults img").count(), 0);
        assert.equal(await n.evaluate(() => window.injected || false), false);
        await n.locator("#notionSearchInput").press("Escape");
    });
    await check("Notion discovery supports bounded pagination and moves keyboard focus into the newly loaded page", async () => {
        await n.evaluate(() => {
            fixture.notionDestinations = Array.from({ length: 65 }, (_, index) => ({ id: (index + 100).toString(16).padStart(32, "0").replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5"),
                type: index % 2 ? "data_source" : "page", title: `Destination ${String(index + 1).padStart(2, "0")}`, url: null, lastEditedTime: null }));
        });
        await n.locator("#chooseNotionSaveDestinationBtn").click();
        await n.waitForFunction(() => document.querySelectorAll(".notion-result").length === 50);
        await n.locator("#loadMoreNotionDestinationsBtn").click();
        await n.waitForFunction(() => document.querySelectorAll(".notion-result").length === 65);
        assert.equal(await n.locator("#loadMoreNotionDestinationsBtn").isVisible(), false);
        assert.match(await n.evaluate(() => document.activeElement.textContent), /Destination 51/);
        assert.equal(await n.evaluate(() => fixture.requests.findLast(request => request.route === "/integrations/notion/destinations").query.cursor), "44444444-4444-4444-4444-444444444444");
        await n.screenshot({ path: path.join(output, "notion-destination-pagination.png") });
        await n.locator("#closeNotionDialogBtn").click();
    });
    await check("Notion empty/error states retain an accessible retry and recover without selecting anything", async () => {
        await n.locator("#chooseNotionSaveDestinationBtn").click();
        await n.locator("#notionSearchInput").fill("no-result-for-this-title");
        await n.waitForFunction(() => !document.getElementById("notionDestinationState").hidden);
        assert.match(await n.locator("#notionDestinationStateTitle").textContent(), /No destinations/);
        await n.screenshot({ path: path.join(output, "notion-empty.png") });
        await n.evaluate(() => { fixture.notionSearchMode = "error"; });
        await n.locator("#refreshNotionDestinationsBtn").click();
        await n.waitForFunction(() => document.getElementById("notionDestinationStateTitle").textContent.includes("Couldn't"));
        await n.screenshot({ path: path.join(output, "notion-discovery-error.png") });
        await n.evaluate(() => { fixture.notionSearchMode = "normal"; });
        await n.locator("#notionSearchInput").fill("Destination 01");
        await n.waitForFunction(() => document.querySelectorAll(".notion-result").length === 1);
        assert.equal(await n.locator("#confirmNotionDestinationBtn").isDisabled(), true);
        await n.locator("#closeNotionDialogBtn").click();
        assert.deepEqual(linked.errors, []);
    });
    await n.close();

    for (const [tick, notion] of [[false, false], [true, false], [false, true], [true, true]]) {
        const sample = await popup({ notionSelected: true });
        const p = sample.page;
        await check(`explicit destinations TickTick=${tick} Notion=${notion} and authoritative status`, async () => {
            if (tick) {
                await p.locator("#connectTickTickFromSaveBtn").click();
                await p.locator("#projectSearchInput").fill("Read");
                await p.locator("#projectSearchInput").press("ArrowDown");
                await p.locator("#projectSearchInput").press("Enter");
            }
            if (notion) await p.locator("#notionDestination").click();
            await p.locator("#saveArticleBtn").click();
            await p.waitForFunction(() => document.getElementById("syncReceipt").hidden === false && document.getElementById("ticktickSyncState").textContent.length);
            const request = await p.evaluate(() => fixture.requests.find(request => request.route === "/content"));
            assert.equal(request.body.destinations.ticktick.enabled, tick);
            assert.equal(request.body.destinations.notion.enabled, notion);
            assert.equal(Object.hasOwn(request.body, "ticktickOptions"), tick);
            assert.equal(await p.locator("#ticktickSyncState").textContent(), tick ? "Synchronized" : "Not requested");
            assert.equal(await p.locator("#notionSyncState").textContent(), notion ? "Synchronized" : "Not requested");
            assert.equal(await p.evaluate(() => fixture.requests.filter(request => request.method === "POST" && request.route.includes("/sync/")).length), 0);
            if (notion) {
                await p.locator("#openConfirmedNotionBtn").click();
                assert.deepEqual(await p.evaluate(() => fixture.openedTabs), ["https://www.notion.so/provider-confirmed-capture"]);
            }
            await p.waitForTimeout(180);
            await p.locator("#syncReceipt").scrollIntoViewIfNeeded();
            await p.screenshot({ path: path.join(output, `destinations-${tick}-${notion}.png`) });
            assert.deepEqual(sample.errors, []);
        });
        await p.close();
    }
    const pending = await popup({ notionSelected: true });
    await check("read-only polling handles queued, failed, uncertain and confirmed provider states", async () => {
        const p = pending.page;
        await p.locator("#notionDestination").click();
        await p.evaluate(() => { fixture.syncStates = { ticktick: { requested: false, status: "not_requested", retryable: false }, notion: { requested: true, status: "pending", retryable: false } }; });
        await p.locator("#saveArticleBtn").click();
        await p.waitForFunction(() => document.getElementById("notionSyncState").textContent === "In progress");
        assert.equal(await p.locator("#notionSyncRetry").isVisible(), false);
        await p.evaluate(() => { fixture.syncStates.notion = { requested: true, status: "uncertain", retryable: false }; });
        await p.locator("#refreshSyncStatusBtn").click();
        await p.waitForFunction(() => document.getElementById("notionSyncState").textContent === "Needs review");
        assert.equal(await p.locator("#notionSyncRetry").isVisible(), false);
        assert.equal(await p.evaluate(() => fixture.requests.filter(r => r.method === "POST" && r.route.includes("/sync/")).length), 0);
        await p.evaluate(() => { fixture.syncStates.notion = { requested: true, status: "failed", retryable: true }; });
        await p.locator("#refreshSyncStatusBtn").click();
        await p.waitForFunction(() => !document.getElementById("notionSyncRetry").hidden);
        await p.locator("#notionSyncRetry").click();
        await p.waitForFunction(() => fixture.requests.some(r => r.method === "POST" && r.route.includes("/sync/")));
        assert.equal(await p.evaluate(() => fixture.requests.filter(r => r.route === "/content").length), 1);
        assert.deepEqual(pending.errors, []);
    });
    await pending.page.close();
    for (const userId of ["fixture-user", "another-user"]) {
        const sample = await popup({ storedReceipt: { userId, contentId: "aaaaaaaaaaaaaaaaaaaaaaaa" } });
        await check(`read-only receipt restore excludes other owners: ${userId}`, async () => {
            assert.equal(await sample.page.locator("#syncReceipt").isVisible(), false);
            assert.equal(await sample.page.locator("#previousSave").isVisible(), userId === "fixture-user");
            assert.equal(await sample.page.locator("#statusTitle").textContent(), "Ready to save");
            if (userId === "fixture-user") {
                await sample.page.locator("#previousSave > summary").click();
                await sample.page.locator("#syncReceipt").waitFor({ state: "visible" });
                assert.equal(await sample.page.locator("#previousSave #syncReceipt").count(), 1);
            }
            assert.equal(await sample.page.evaluate(() => fixture.requests.filter(r => r.method === "POST").length), 0);
        });
        await sample.page.close();
    }
    const expired = await popup();
    await check("expired application sessions return to sign-in and retain unsaved content", async () => {
        await expired.page.evaluate(() => { fixture.saveMode = "expired"; });
        await expired.page.locator("#saveArticleBtn").click();
        await expired.page.waitForFunction(() => document.getElementById("onboardingView").style.display === "flex");
        assert.match(await expired.page.locator("#rawText").inputValue(), /Give useful ideas/);
        assert.equal(await expired.page.evaluate(() => fixture.values.sk_token), null);
    });
    await expired.page.close();

    const edited = await popup();
    let draft;
    await check("manual editing persists an owner-scoped draft across popup reopen", async () => {
        await edited.page.locator("#title").focus();
        await edited.page.locator("#title").fill("My unsaved draft");
        await edited.page.locator("#rawText").fill("Do not lose this content after closing the popup.");
        await edited.page.waitForTimeout(220);
        draft = await edited.page.evaluate(() => fixture.values.knowvia_capture_draft);
        assert.equal(draft.title, "My unsaved draft");
    });
    await edited.page.close();
    for (const userId of ["fixture-user", "other-owner"]) {
        const reopened = await popup({ seedDraft: { ...draft, userId } });
        await check(`draft restore is owner scoped: ${userId}`, async () => {
            assert.equal(await reopened.page.locator("#title").inputValue(), userId === "fixture-user" ? "My unsaved draft" : "Designing a calmer reading workflow");
            assert.deepEqual(reopened.errors, []);
        });
        await reopened.page.close();
    }
    const noList = await popup();
    await check("TickTick requires an actual list and its placeholder cannot be selected", async () => {
        const p = noList.page;
        await p.locator("#connectTickTickFromSaveBtn").click();
        await p.locator("#saveArticleBtn").click();
        await p.waitForFunction(() => document.getElementById("projectLoadError").textContent.includes("Choose a TickTick list"));
        assert.equal(await p.evaluate(() => fixture.requests.filter(r => r.route === "/content").length), 0);
        assert.equal(await p.locator('.picker-option[data-project-id=""]').isDisabled(), true);
        await p.locator("#projectSearchInput").press("ArrowDown");
        await p.locator("#projectSearchInput").press("Enter");
        assert.notEqual(await p.locator("#projectSelect").inputValue(), "");
        assert.deepEqual(noList.errors, []);
    });
    await noList.page.close();
    const personalization = await popup({ notionSelected: true });
    let layoutPrefs;
    await check("V2 provider ordering, visibility, hidden-provider exclusion and reset", async () => {
        const p = personalization.page;
        await p.locator('[data-provider="ticktick"] [data-move="-1"]').click();
        assert.deepEqual(await p.locator("#destinationRows > article").evaluateAll(rows => rows.map(row => row.dataset.provider)), ["ticktick", "notion"]);
        await p.locator("#notionDestination").click();
        await p.locator("#managePlatformsBtn").click();
        await p.locator("#showNotionPlatform").uncheck();
        layoutPrefs = await p.evaluate(() => fixture.values["knowvia_platform_layout_fixture-user"]);
        assert.equal(layoutPrefs.visible.notion, false);
        assert.equal(await p.locator("#platformVisibilityDialog").isVisible(), true);
        assert.equal(await p.locator("#email").count(), 1);
        await p.locator("#donePlatformsBtn").click();
        assert.equal(await p.locator('[data-provider="notion"]').isVisible(), false);
        await p.locator("#saveArticleBtn").click();
        await p.waitForFunction(() => fixture.requests.some(request => request.route === "/content"));
        assert.equal(await p.evaluate(() => fixture.requests.find(request => request.route === "/content").body.destinations.notion.enabled), false);
        assert.deepEqual(personalization.errors, []);
    });
    await personalization.page.close();
    const restoredLayout = await popup({ layoutPrefs });
    await check("V2 platform preferences survive reopen and reset without reconnecting", async () => {
        const p = restoredLayout.page;
        assert.equal(await p.locator('[data-provider="notion"]').isVisible(), false);
        assert.deepEqual(await p.locator("#destinationRows > article").evaluateAll(rows => rows.map(row => row.dataset.provider)), ["ticktick", "notion"]);
        await p.locator("#managePlatformsBtn").click();
        await p.locator("#resetPlatformsBtn").click();
        await p.locator("#donePlatformsBtn").click();
        assert.equal(await p.locator('[data-provider="notion"]').isVisible(), true);
        assert.equal(await p.locator("#notionDestination").getAttribute("aria-pressed"), "false");
        assert.deepEqual(await p.evaluate(() => fixture.authActions), []);
        assert.deepEqual(restoredLayout.errors, []);
    });
    await restoredLayout.page.close();
    const wide = await popup({ width: 1440, height: 1046 });
    await check("single-column wide composition and working local attachment controls", async () => {
        const p = wide.page;
        const editor = await p.locator(".v2-editor").boundingBox();
        const destinations = await p.locator(".v2-destinations").boundingBox();
        assert.equal(await p.locator("#articlePreview").count(), 0);
        assert.ok(Math.abs(editor.x - destinations.x) < 1 && Math.abs(editor.width - destinations.width) < 1);
        assert.ok(destinations.y >= editor.y + editor.height);
        assert.equal(await p.locator("#chooseImagesBtn").isEnabled(), true);
        assert.equal(await p.locator("#imageFileInput").getAttribute("multiple"), "");
        await p.screenshot({ path: path.join(output, "v2-approved-wide.png") });
        assert.deepEqual(wide.errors, []);
    });
    await wide.page.close();
    const controls = await popup();
    await check("dropdown toggles, outside click, Escape and unrelated menus remain consistent", async () => {
        const p = controls.page;
        await p.locator("#connectTickTickFromSaveBtn").click();
        await p.locator("#projectPickerToggleBtn").click();
        assert.equal(await p.locator("#projectMenu").isVisible(), true);
        await p.locator("#projectPickerToggleBtn").click();
        assert.equal(await p.locator("#projectMenu").isVisible(), false);
        await p.locator("#addTagBtn").click();
        assert.equal(await p.locator("#tagSuggestions").isVisible(), true);
        await p.locator("#projectSearchInput").focus();
        assert.equal(await p.locator("#tagSuggestions").isVisible(), false);
        await p.locator("#projectSearchInput").press("Escape");
        assert.equal(await p.locator("#projectMenu").isVisible(), false);
        await p.locator("#projectPickerToggleBtn").click();
        await p.locator(".v2-dest-heading h2").click();
        assert.equal(await p.locator("#projectMenu").isVisible(), false);
    });
    await check("account copy and theme work while delivery actions remain absent", async () => {
        const p = controls.page;
        await p.locator("#tabSettings").click();
        await p.locator(".account-details summary").click();
        await p.locator("#copyUserIdBtn").click();
        assert.deepEqual(await p.evaluate(() => fixture.copied), ["fixture-user"]);
        assert.equal(await p.locator("#copyTelegramCommandBtn").count(), 0);
        assert.equal(await p.locator("#openTelegramBotBtn").count(), 0);
        await p.locator("#themeToggleBtn").click();
        assert.equal(await p.evaluate(() => fixture.values.ticktick_theme), "dark");
        assert.deepEqual(controls.errors, []);
    });
    await controls.page.close();

    for (const [width, height, theme, touch] of [[320, 360, "light", true], [320, 480, "light", true], [375, 600, "dark", true], [480, 600, "light", false], [768, 768, "dark", true], [1280, 800, "light", false]]) {
        const sample = await popup({ width, height, theme, hasTouch: touch, notionSelected: true });
        await check(`${width}×${height} ${theme} Notion modal: bounded layout, isolated scrolling and keyboard focus`, async () => {
            await sample.page.locator("#notionDestination").click();
            await sample.page.locator("#chooseNotionSaveDestinationBtn").click();
            await sample.page.waitForFunction(() => document.querySelectorAll(".notion-result").length === 3);
            await sample.page.waitForTimeout(180);
            const box = await sample.page.locator("#notionDestinationDialog").boundingBox();
            assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= height);
            for (const control of ["#closeNotionDialogBtn", "#confirmNotionDestinationBtn", "#cancelNotionDestinationBtn", "#clearNotionDestinationBtn"]) {
                const bounds = await sample.page.locator(control).boundingBox();
                assert.ok(bounds.y >= box.y && bounds.y + bounds.height <= box.y + box.height, `${control} remains inside the dialog`);
                if (touch) assert.ok(bounds.height >= 44, `${control} needs a touch target`);
            }
            await sample.page.locator("#notionSearchInput").press("Shift+Tab");
            await sample.page.keyboard.press("Shift+Tab");
            assert.equal(await sample.page.evaluate(() => document.getElementById("notionDestinationDialog").contains(document.activeElement)), true);
            await sample.page.screenshot({ path: path.join(output, `notion-dialog-${width}-${height}-${theme}.png`) });
            await sample.page.locator("#notionSearchInput").press("Escape");
            assert.equal(await sample.page.evaluate(() => document.getElementById("notionDestinationDialog").open), false);
            assert.equal(await sample.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
            assert.deepEqual(sample.errors, []);
        });
        await sample.page.close();
    }

    // Layout and interaction checks exercise the actual shared components at
    // popup, phone, tablet and desktop viewport sizes. No production state is used.
    for (const [width, height, theme, hasTouch] of [
        [320, 480, "light", true], [375, 600, "dark", true],
        [420, 600, "light", false], [480, 600, "light", false],
        [768, 768, "dark", true], [1280, 800, "light", false]
    ]) {
        const sample = await popup({ width, height, theme, hasTouch });
        const p = sample.page;
        await p.locator("#connectTickTickFromSaveBtn").click();
        const name = `${width}-${theme}${hasTouch ? "-touch" : ""}`;
        await check(`${name}: capture, touch targets, glyph rendering and picker boundaries`, async () => {
            assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
            const action = await p.locator("#saveArticleBtn").boundingBox();
            assert.ok(action.y >= 0 && action.y + action.height <= height);
            if (hasTouch) {
                for (const selector of ["#tabSettings", "#closePopupBtn", "#chooseImagesBtn"]) {
                    const bounds = await p.locator(selector).boundingBox();
                    assert.ok(bounds.width >= 44 && bounds.height >= 44, `${selector} needs a touch target`);
                }
            }
            const emptyGlyphs = await p.locator("svg:not(.icon-definitions)").evaluateAll(icons => icons.filter(icon => {
                const rect = icon.getBoundingClientRect();
                return rect.width && rect.height && icon.getBBox().width === 0;
            }).length);
            assert.equal(emptyGlyphs, 0, "visible vector glyphs must render");
            const lowContrast = await p.evaluate(() => {
                const styles = getComputedStyle(document.documentElement);
                const luminance = token => {
                    let hex = styles.getPropertyValue(token).trim().replace("#", "");
                    if (hex.length === 3) hex = [...hex].map(value => value + value).join("");
                    const rgb = [0, 2, 4].map(index => parseInt(hex.slice(index, index + 2), 16) / 255)
                        .map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
                    return rgb[0] * .2126 + rgb[1] * .7152 + rgb[2] * .0722;
                };
                return [["--ink-0", "--surface"], ["--ink-2", "--bg-3"], ["--ink-3", "--surface"],
                    ["--blue", "--blue-soft"], ["--green", "--green-soft"], ["--red", "--red-soft"],
                    ["--amber", "--amber-soft"], ["--action-ink", "--action"]].filter(([foreground, background]) => {
                    const a = luminance(foreground), b = luminance(background);
                    return !((Math.max(a, b) + .05) / (Math.min(a, b) + .05) >= 4.5);
                });
            });
            assert.deepEqual(lowContrast, [], "shared text and semantic color pairs need 4.5:1 contrast");
            await p.screenshot({ path: path.join(output, `capture-${name}.png`) });
            for (const [input, menu] of [["#projectSearchInput", "#projectMenu"], ["#tagInput", "#tagSuggestions"]]) {
                await p.locator(input).focus();
                await p.waitForTimeout(180);
                const viewport = await p.locator(".main-scroll").boundingBox();
                const anchor = await p.locator(input).boundingBox();
                const bounds = await p.locator(menu).boundingBox();
                assert.ok(bounds && bounds.y >= viewport.y - 1 && bounds.y + bounds.height <= viewport.y + viewport.height + 1, `${menu} must fit inside the content viewport`);
                assert.ok(anchor.y >= viewport.y && anchor.y + anchor.height <= viewport.y + viewport.height, "picker input stays visible");
                await p.screenshot({ path: path.join(output, `picker-${menu.slice(1)}-${name}.png`) });
                await p.locator(input).press("Escape");
            }
        });
        await check(`${name}: forms, settings, keyboard focus and lower preferences remain reachable`, async () => {
            await p.locator("#title").focus();
            assert.equal(await p.locator("#captureEditor").isVisible(), true);
            await p.locator("#rawText").scrollIntoViewIfNeeded();
            await p.screenshot({ path: path.join(output, `editor-${name}.png`) });
            await p.locator("#title").focus();
            await p.locator("#tabSettings").click();
            await p.screenshot({ path: path.join(output, `settings-top-${name}.png`) });
            assert.equal(await p.locator("#email").isVisible(), false);
            assert.equal(await p.locator("#telegramQuizToggle").count(), 0);
            await p.locator("#platformVisibilitySettings").scrollIntoViewIfNeeded();
            await p.screenshot({ path: path.join(output, `settings-bottom-${name}.png`) });
            await p.locator("#tabSave").click();
            assert.equal(await p.evaluate(() => document.activeElement.id), "tabSettings");
            await p.locator("#tabSettings").press("Tab");
            assert.equal(await p.evaluate(() => document.activeElement.id), "closePopupBtn");
            assert.equal(await p.locator("#closePopupBtn").evaluate(element => getComputedStyle(element).outlineStyle), "solid");
            assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
            assert.deepEqual(sample.errors, []);
        });
        await p.close();
    }
    for (const [width, height, theme] of [[320, 480, "light"], [375, 600, "dark"], [768, 768, "light"]]) {
        const sample = await popup({ signedIn: false, width, height, theme, hasTouch: width < 480 });
        await check(`${width}px ${theme} onboarding: sign-in and feedback are reachable`, async () => {
            await sample.page.locator("#connectGoogleBtn").scrollIntoViewIfNeeded();
            await sample.page.screenshot({ path: path.join(output, `onboarding-${width}-${theme}.png`) });
            await sample.page.locator("#connectGoogleBtn").click();
            await sample.page.evaluate(() => fixture.sendChanges({ sk_auth_ui: { provider: "Google", status: "error", message: "Sign-in cancelled. Try again." } }));
            await sample.page.locator("#onboardingAuthStatus").scrollIntoViewIfNeeded();
            assert.match(await sample.page.locator("#onboardingAuthStatus").textContent(), /cancelled/);
            assert.equal(await sample.page.locator("#connectGoogleBtn").isEnabled(), true);
            assert.equal(await sample.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
            assert.deepEqual(sample.errors, []);
        });
        await sample.page.close();
    }
    const providerSample = await popup({ notionSelected: true, width: 1270, height: 889 });
    await check("provider tag draft restores separately and linking loaders belong to one provider", async () => {
        const p = providerSample.page;
        await p.locator("#notionTagInput").fill("Reference");
        await p.locator("#notionTagInput").press("Enter");
        await p.locator("#addTagBtn").click();
        await p.locator("#tagInput").fill("TickOnly");
        await p.locator("#tagInput").press("Enter");
        await p.keyboard.press("Escape");
        await p.waitForFunction(() => fixture.values.knowvia_capture_draft?.notionTags?.includes("reference"));
        const draft = await p.evaluate(() => fixture.values.knowvia_capture_draft);
        assert.deepEqual(draft.notionTags, ["reference"]);
        assert.ok(draft.ticktickTags.includes("tickonly"));
        if (await p.locator("#connectTickTickFromSaveBtn").getAttribute("aria-pressed") !== "true") await p.locator("#connectTickTickFromSaveBtn").click();
        assert.equal(await p.locator(".v2-ticktick-ai").count(), 0);
        await p.screenshot({ path: path.join(output, 'provider-simplified.png') });
        for (const provider of ["TickTick", "Notion", "Google"]) {
            await p.evaluate(provider => renderAuthUI({ provider, status: "pending" }), provider);
            for (const [id, owner] of [["connectTickTickBtn","TickTick"],["connectNotionBtn","Notion"],["reauthGoogleBtn","Google"]])
                assert.equal(await p.locator(`#${id}`).getAttribute("aria-busy"), String(provider === owner));
            await p.locator("#tabSettings").click();
            await p.screenshot({ path: path.join(output, `provider-loading-${provider}.png`) });
            await p.evaluate(provider => renderAuthUI({ provider, status: "error", message: "Cancelled" }), provider);
            await p.locator("#tabSave").click();
        }
        const restored = await popup({ seedDraft: draft, width:1270, height:889 });
        assert.match(await restored.page.locator("#notionTagChips").textContent(), /reference/);
        assert.match(await restored.page.locator("#selectedTagsContainer").textContent(), /tickonly/);
        await restored.page.close();
        assert.deepEqual(providerSample.errors, []);
    });
    await providerSample.page.close();
    const finalSample = await popup({ width:1270, height:889 });
    await check("balanced Settings, RTL long capture and independent sync refresh failure", async () => {
        const p = finalSample.page;
        await p.locator("#tabSettings").click();
        const boxes = await Promise.all(["account", "notion", "destination"].map(name => p.locator(`.settings-card--${name}`).boundingBox()));
        assert.ok(boxes.every(box => Math.abs(box.y - boxes[0].y) < 1));
        assert.ok(boxes.every(box => Math.abs(box.width - boxes[0].width) < 1));
        await p.evaluate(() => renderAuthUI({ provider:"Notion", status:"error", message:"Notion connection cancelled. Try again." }));
        await p.screenshot({ path:path.join(output,"final-settings-error.png") });
        await p.evaluate(() => renderAuthUI(null));
        assert.equal(await p.locator("#notionAuthFeedback").isVisible(), false);
        await p.locator("#tabSave").click();
        await p.locator("#title").fill("مقال عربي عن تنظيم المعرفة");
        await p.locator("#rawText").fill("محتوى عربي طويل ومفيد ".repeat(4000));
        assert.equal(await p.locator("#title").evaluate(node => getComputedStyle(node).direction), "rtl");
        assert.equal(await p.locator("#rawText").inputValue(), "محتوى عربي طويل ومفيد ".repeat(4000));
        assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        await p.screenshot({ path:path.join(output,"final-arabic-long-capture.png") });
        await p.evaluate(async () => { fixture.syncReadError=true; setStatus("Saved to Knowvia.","success"); await syncUI.saved("aaaaaaaaaaaaaaaaaaaaaaaa"); });
        await p.waitForFunction(() => document.getElementById("syncReceiptDetail").textContent.includes("Sync status unavailable"));
        assert.equal(await p.locator("#statusText").textContent(), "Saved to Knowvia.");
        assert.ok(!/Saved|Cannot reach Knowvia/.test(await p.locator("#syncReceiptDetail").textContent()));
        await p.locator("#syncReceipt").scrollIntoViewIfNeeded();
        await p.screenshot({ path:path.join(output,"final-sync-refresh-error.png") });
        await p.evaluate(() => { fixture.syncReadError=false; });
        await p.locator("#refreshSyncStatusBtn").click();
        await p.waitForFunction(() => document.getElementById("syncReceiptDetail").textContent === "Export status");
        assert.deepEqual(finalSample.errors, []);
    });
    await finalSample.page.close();
    const editSample = await popup({ width:1270, height:889, notionSelected:true });
    await check("real Edit/source buttons update the payload; primary confirmation ignores slow polling", async () => {
        const p = editSample.page;
        await p.locator("#title").focus();
        assert.equal(await p.evaluate(() => document.activeElement.id), "title");
        await p.locator("#title").fill("Edited title");
        await p.locator("#rawText").fill("Complete edited original article.");
        assert.equal(await p.locator("#titleCount").textContent(), "12/500");
        await p.locator("#url").fill("https://example.com/edited");
        await p.screenshot({path:path.join(output,"ux-edit-source.png")});
        await p.locator("#notionDestination").click();
        await p.evaluate(() => { fixture.syncReadDelay=2000; });
        await p.locator("#saveArticleBtn").click();
        await p.waitForFunction(() => document.getElementById("statusText").textContent === "Saved to Knowvia.");
        assert.equal(await p.locator('#saveArticleBtn').getAttribute('aria-busy'),'true');
        await p.waitForFunction(() => document.getElementById("saveArticleBtn").getAttribute("aria-busy") !== "true");
        const saved = await p.evaluate(() => fixture.requests.filter(r=>r.route==="/content").at(-1).body);
        assert.equal(saved.title,"Edited title");assert.equal(saved.rawText,"Complete edited original article.");
        assert.equal(saved.url,"https://example.com/edited");
        await p.screenshot({path:path.join(output,"ux-primary-confirmed-polling.png")});
        await p.locator("#tabSettings").click();await p.locator("#themeToggleBtn").click();await p.locator("#tabSave").click();
        assert.equal(await p.locator("#appView .brand-lockup .logo-dark").isVisible(),true);
        assert.equal(await p.locator("#appView .brand-lockup .logo-light").isVisible(),false);
        const svg = await readFile(path.resolve("extension/assets/knowvia-wordmark-dark.svg"), "utf8");
        const alpha=await p.evaluate(async svg=>{const image=new Image();image.src="data:image/svg+xml;base64,"+btoa(svg);await image.decode();const canvas=document.createElement("canvas");canvas.width=843;canvas.height=195;const ctx=canvas.getContext("2d");ctx.drawImage(image,0,0,843,195);return ctx.getImageData(0,0,1,1).data[3];},svg);
        assert.equal(alpha,0);
        await p.screenshot({path:path.join(output,"ux-dark-transparent-logo.png")});
        for (const [tick,notion] of [["pending","not_requested"],["not_requested","pending"],["pending","pending"],["synced","failed"],["synced","pending"],["synced","synced"]]) {
            await p.evaluate(async ({tick,notion})=>{
                fixture.syncReadDelay=0;fixture.syncReadError=false;
                fixture.syncStates={ticktick:{requested:tick!=="not_requested",status:tick,retryable:false},notion:{requested:notion!=="not_requested",status:notion,retryable:notion==="failed",pageId:"99999999-9999-9999-9999-999999999999",pageUrl:"https://www.notion.so/test"}};
                await syncUI.saved("aaaaaaaaaaaaaaaaaaaaaaaa");
            },{tick,notion});
            await p.waitForFunction(({tick,notion})=>document.getElementById("ticktickSyncRow").dataset.state===tick&&document.getElementById("notionSyncRow").dataset.state===notion,{tick,notion});
            assert.equal(await p.locator("#ticktickSyncRow").isVisible(),tick!=="not_requested");
            assert.equal(await p.locator("#notionSyncRow").isVisible(),notion!=="not_requested");
            await p.screenshot({path:path.join(output,`ux-result-${tick}-${notion}.png`)});
            if(tick==="synced"&&notion==="pending") {
                await p.evaluate(()=>{fixture.syncReadError=true;});
                await p.locator("#refreshSyncStatusBtn").click();
                await p.waitForFunction(()=>document.getElementById("syncReceiptDetail").textContent.includes("Sync status unavailable"));
                assert.equal(await p.locator("#ticktickSyncRow").getAttribute("data-state"),"synced");
                assert.equal(await p.locator("#notionSyncRow").getAttribute("data-state"),"pending");
                await p.screenshot({path:path.join(output,"ux-preserved-result-status-unavailable.png")});
            }
        }

        await p.evaluate(async()=>{chrome.tabs.query=async()=>[{id:1,title:"Extensions",url:"chrome://extensions/"}];chrome.tabs.sendMessage=(_id,_message,callback)=>callback(null);await refreshPageData();});
        assert.equal(await p.locator("#captureRecovery").isVisible(),true);
        assert.equal(await p.locator("#appFooter #syncReceipt").count(),0);
        assert.equal(await p.locator("#syncReceipt").isVisible(),false);
        assert.notEqual(await p.locator("#saveArticleBtn").getAttribute("data-state"),"success");
        assert.equal(await p.locator("#statusBar").getAttribute("class"),"status-bar status-bar--info");
        await p.screenshot({path:path.join(output,"ux-restricted-capture.png")});
        await p.locator("#rawText").fill("A manually entered note.");
        assert.equal(await p.locator("#captureRecovery").isVisible(),false);
        assert.equal(await p.locator("#rawText").inputValue(),"A manually entered note.");
        await p.screenshot({path:path.join(output,"ux-manual-note-recovered.png")});
        assert.deepEqual(editSample.errors,[]);
    });
    await editSample.page.close();
    const attachments = await popup({ width:1270, height:700 });
    const ap = attachments.page;
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lXcAAAAASUVORK5CYII=','base64');
    const file = name => ({ name, mimeType:'image/png', buffer:png });
    await ap.evaluate(() => {
        const create = URL.createObjectURL.bind(URL), revoke = URL.revokeObjectURL.bind(URL);
        window.imageResources = { created:[], revoked:[] };
        URL.createObjectURL = blob => { const url = create(blob); imageResources.created.push(url); return url; };
        URL.revokeObjectURL = url => { imageResources.revoked.push(url); revoke(url); };
    });
    await check("device file chooser supports multiple local thumbnails and individual removal", async () => {
        const chooser = ap.waitForEvent('filechooser');
        await ap.locator('#chooseImagesBtn').click();
        await (await chooser).setFiles([file('One.png'),file('Two.png')]);
        await ap.waitForFunction(() => document.querySelectorAll('#imageGrid img').length===2);
        assert.equal(await ap.locator('#imageCount').textContent(),'2 / 6');
        assert.equal(await ap.locator('#retainImages').count(),0);
        await ap.screenshot({path:path.join(output,'images-device-multiple.png')});
        await ap.getByRole('button',{name:'Remove image One.png',exact:true}).click();
        assert.equal(await ap.locator('#imageGrid img').count(),1);
        assert.equal(await ap.evaluate(()=>imageResources.revoked.length),1);
    });
    await check("clipboard event adds images; ordinary text keeps native paste behavior", async () => {
        await ap.locator('#imageAttachments').evaluate((area,bytes)=>{
            const data=new DataTransfer();data.items.add(new File([new Uint8Array(bytes)],'Clipboard.png',{type:'image/png',lastModified:1234}));
            area.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
        },[...png]);
        await ap.waitForFunction(()=>document.querySelectorAll('#imageGrid img').length===2);
        const prevented=await ap.locator('#rawText').evaluate(field=>{
            const data=new DataTransfer();data.setData('text/plain','Ordinary text');
            const event=new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true});
            field.dispatchEvent(event);return event.defaultPrevented;
        });
        assert.equal(prevented,false);
        assert.equal(await ap.locator('#imageGrid img').count(),2);
        await ap.locator('#imageAttachments').evaluate(async(area,bytes)=>{
            const data=new DataTransfer();data.items.add(new File([new Uint8Array(bytes)],'Clipboard.png',{type:'image/png',lastModified:1234}));
            area.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
            await new Promise(resolve=>requestAnimationFrame(resolve));
        },[...png]);
        assert.equal(await ap.locator('#imageGrid img').count(),2);
        await ap.screenshot({path:path.join(output,'images-clipboard.png')});
        await ap.locator('#pasteImageBtn').click();
        await ap.waitForFunction(()=>document.getElementById('imageError').textContent.includes('Ctrl+V'));
    });
    await check("invalid, corrupt, and oversized images preserve text and earlier selections", async () => {
        const title=await ap.locator('#title').inputValue(), text=await ap.locator('#rawText').inputValue();
        for(const [invalid,message] of [
            [{name:'Invalid.txt',mimeType:'text/plain',buffer:Buffer.from('not an image')},/use PNG/],
            [{name:'Corrupt.png',mimeType:'image/png',buffer:Buffer.from('invalid PNG')},/could not read/],
            [{name:'Large.png',mimeType:'image/png',buffer:Buffer.alloc(5*1024*1024+1)},/up to 5 MB/]
        ]) {
            await ap.locator('#imageFileInput').setInputFiles(invalid);
            await ap.waitForFunction(()=>!document.getElementById('imageError').hidden);
            assert.match(await ap.locator('#imageError').textContent(),message);
            assert.equal(await ap.locator('#imageGrid img').count(),2);
            assert.equal(await ap.locator('#title').inputValue(),title);
            assert.equal(await ap.locator('#rawText').inputValue(),text);
            assert.equal(await ap.locator('#statusBar').getAttribute('class'),'status-bar status-bar--info');
        }
        await ap.locator('#imageError').scrollIntoViewIfNeeded();
        await ap.screenshot({path:path.join(output,'images-validation.png')});
    });
    await check("six-image limit accepts valid files within a mixed batch without losing previews", async () => {
        await ap.locator('#imageFileInput').setInputFiles([file('3.png'),{name:'No.svg',mimeType:'image/svg+xml',buffer:Buffer.from('<svg/>')},file('4.png'),file('5.png'),file('6.png'),file('7.png')]);
        await ap.waitForFunction(()=>document.getElementById('imageCount').textContent==='6 / 6');
        assert.match(await ap.locator('#imageError').textContent(),/up to 6 images/);
        await ap.locator('#title').fill('Images stay while editing');
        await ap.locator('#rawText').fill('Mixed English and عربي notes.');
        assert.equal(await ap.locator('#imageGrid img').count(),6);
        await ap.locator('#imageGrid').scrollIntoViewIfNeeded();
        await ap.screenshot({path:path.join(output,'images-six-thumbnails.png')});
    });
    await check("save sends verified image IDs with retention; draft reset revokes every temporary URL", async () => {
        assert.equal(await ap.evaluate(()=>fixture.requests.filter(r=>r.method==='POST').length),0);
        await ap.locator('#saveArticleBtn').click();
        await ap.waitForFunction(()=>document.getElementById('statusText').textContent==='Saved to Knowvia.');
        const payload=await ap.evaluate(()=>fixture.requests.filter(r=>r.route==='/content').at(-1).body);
        assert.equal(payload.title,'Images stay while editing');
        assert.equal(payload.rawText,'Mixed English and عربي notes.');
        assert.deepEqual(Object.keys(payload).sort(),['title','url','rawText','destinations','user_input','use_summaryAi','use_tagsAi','use_quiz','mergeSummaryWithContent','images'].sort());
        assert.equal(await ap.locator('#imageGrid img').count(),0);
        assert.equal(await ap.evaluate(()=>imageResources.created.every(url=>imageResources.revoked.includes(url))),true);
        assert.equal(payload.images.retain,true);
        assert.equal(payload.images.uploadIds.length,6);
        assert.equal(await ap.evaluate(()=>fixture.requests.filter(r=>r.route==="r2-put").length),6);
        assert.equal(await ap.locator(".image-save-result").count(),0);
        assert.equal(await ap.evaluate(()=>JSON.stringify(fixture.values).includes('data:image/')),false);
        await ap.screenshot({path:path.join(output,'images-text-only-save-confirmed.png')});
        await ap.locator('#title').fill('A fresh draft');
        assert.equal(await ap.locator('#appFooter #syncReceipt').count(),0);
        assert.equal(await ap.locator('#previousSave').isVisible(),true);
        assert.equal(await ap.locator('#syncReceipt').isVisible(),false);
        assert.equal(await ap.locator('#statusTitle').textContent(),'Ready to save');
        await ap.screenshot({path:path.join(output,'fresh-draft-no-stale-result.png')});
        assert.deepEqual(attachments.errors,[]);
    });
    await ap.close();

    const lifecycle = await popup({ width:1270, height:700, notionSelected:true });
    const lp = lifecycle.page;
    await check("empty description validates beside editor and leaves the title intact", async () => {
        await lp.locator('#rawText').fill('');
        await lp.locator('#saveArticleBtn').click();
        assert.equal(await lp.locator('#rawTextError').textContent(),'Description is required.');
        assert.equal(await lp.locator('#rawTextError').isVisible(),true);
        assert.equal(await lp.locator('#rawText').getAttribute('aria-invalid'),'true');
        assert.match(await lp.locator('#title').inputValue(),/calmer/);
        assert.equal(await lp.evaluate(()=>fixture.requests.filter(r=>r.route==='/content').length),0);
        await lp.screenshot({path:path.join(output,'empty-description-validation.png')});
        await lp.locator('#rawText').fill('English with العربية and a URL https://example.com.');
        assert.equal(await lp.locator('#rawTextError').isVisible(),false);
        assert.equal(await lp.locator('#rawText').getAttribute('aria-invalid'),null);
    });
    await check("concurrent status refreshes issue one read and never duplicate provider writes", async () => {
        await lp.evaluate(async () => {
            fixture.syncStates={ticktick:{requested:false,status:'not_requested',retryable:false},notion:{requested:true,status:'pending',retryable:false}};
            await syncUI.saved('aaaaaaaaaaaaaaaaaaaaaaaa',{ticktick:{enabled:false},notion:{enabled:true}});
        });
        await lp.waitForFunction(()=>document.getElementById('notionSyncState').textContent==='In progress');
        const before=await lp.evaluate(()=>fixture.requests.filter(r=>r.route.endsWith('/sync-status')).length);
        await lp.evaluate(()=>{
            fixture.syncReadDelay=300;
            document.getElementById('refreshSyncStatusBtn').click();
            document.getElementById('refreshSyncStatusBtn').click();
        });
        await lp.waitForFunction(()=>!document.getElementById('refreshSyncStatusBtn').disabled);
        assert.equal(await lp.evaluate(()=>fixture.requests.filter(r=>r.route.endsWith('/sync-status')).length),before+1);
        assert.equal(await lp.evaluate(()=>fixture.requests.filter(r=>r.method==='POST').length),0);
    });
    await check("uncertain provider writes stay unrepeatable even if a stale retry flag is present", async () => {
        await lp.evaluate(()=>{fixture.syncStates.notion={requested:true,status:'uncertain',retryable:true};fixture.syncReadDelay=0;});
        await lp.locator('#refreshSyncStatusBtn').click();
        await lp.waitForFunction(()=>document.getElementById('notionSyncState').textContent==="Needs review");
        assert.equal(await lp.locator('#notionSyncRetry').isVisible(),false);
        await lp.evaluate(()=>document.getElementById('notionSyncRetry').click());
        assert.equal(await lp.evaluate(()=>fixture.requests.filter(r=>r.method==='POST').length),0);
        await lp.locator('#title').fill('Fresh content with previous receipt');
        assert.equal(await lp.locator('#syncReceipt').isVisible(),false);
        assert.equal(await lp.locator('#statusTitle').textContent(),'Ready to save');
        assert.deepEqual(lifecycle.errors,[]);
    });
    await lp.close();


    for (const [width,height] of [[320,700],[400,800],[780,800],[900,800],[1000,800],[1270,889]]) {
        const sample=await popup({width,height,notionSelected:true});
        const p=sample.page;
        await check(`${width}x${height}: independent configuration, visible tags and readable receipts`, async()=>{
            assert.equal(await p.locator('#connectTickTickFromSaveBtn').getAttribute('aria-pressed'),'false');
            assert.equal(await p.locator('#projectSearchInput').isEnabled(),true);
            assert.equal(await p.locator('#openCreateProjectBtn').isEnabled(),true);
            await p.locator('#projectSearchInput').fill('Read');
            await p.locator('#projectSearchInput').press('ArrowDown');await p.locator('#projectSearchInput').press('Enter');
            assert.equal(await p.locator('#projectSelect').inputValue(),'reading');
            await p.locator('#connectTickTickFromSaveBtn').click();await p.locator('#connectTickTickFromSaveBtn').click();
            assert.equal(await p.locator('#projectSelect').inputValue(),'reading');
            assert.equal(await p.locator('#notionDestination').getAttribute('aria-pressed'),'false');
            assert.equal(await p.locator('#tagInput').isVisible(),true);
            await p.locator('#tagInput').fill('LongTagNameForAReadingWorkflow');await p.locator('#tagInput').press('Enter');
            assert.match(await p.locator('#selectedTagsContainer').textContent(),/longtagname/);
            await p.locator('#notionTagInput').fill('Reading');await p.locator('#notionTagInput').press('Enter');
            await p.locator('#notionTagInput').fill('Reading');await p.locator('#notionTagInput').press('Enter');
            assert.equal(await p.locator('#notionTagChips .tag-chip').count(),1);
            await p.locator('#tagInput').scrollIntoViewIfNeeded();
            await p.screenshot({path:path.join(output,`repair-config-${width}.png`)});
            await p.evaluate(async()=>{fixture.syncReadError=true;await syncUI.saved('aaaaaaaaaaaaaaaaaaaaaaaa',{ticktick:{enabled:true},notion:{enabled:false}});});
            await p.waitForFunction(()=>document.getElementById('syncReceiptDetail').textContent.includes('unavailable'));
            await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
            await p.waitForFunction(()=>!document.getAnimations().some(a=>a.effect?.target?.id==='appFooter'&&a.playState==='running'));
            const {confirmation,footer}=await p.evaluate(()=>{
                const rect=selector=>{const r=document.querySelector(selector).getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};};
                return {confirmation:rect('.primary-save-result'),footer:rect('#appFooter')};
            });
            assert.ok(confirmation.x>=0 && confirmation.x+confirmation.width<=width);
            assert.ok(confirmation.y>=footer.y && confirmation.y+confirmation.height<=footer.y+footer.height);
            assert.ok(footer.y+footer.height<=height);
            assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
            assert.equal(await p.locator('#ticktickSyncRetry').isVisible(),false);
            await p.screenshot({path:path.join(output,`repair-status-${width}.png`)});
            assert.deepEqual(sample.errors,[]);
        });
        await p.close();
    }


    const preservedAi=await popup({width:1270,height:889,seedDraft:{userId:'fixture-user',title:'Preserved draft',rawText:'Original content',useAiSummary:true,useAiTags:true,ticktickTags:[],notionTags:[]}});
    await check("single connected tag entry and retired AI values retain the existing contract",async()=>{
        const p=preservedAi.page;
        assert.equal(await p.locator('.v2-ticktick-ai').count(),0);
        assert.equal(await p.locator('.tag-entry input').count(),2);
        assert.equal(await p.locator('.tag-entry button').count(),2);
        await p.locator('#tagInput').fill('Focus');await p.locator('#addTagBtn').click();
        await p.locator('#tagInput').fill('Focus');await p.locator('#tagInput').press('Enter');
        assert.equal(await p.locator('#selectedTagsContainer .tag-chip').count(),1);
        await p.locator('#selectedTagsContainer button').click();
        assert.equal(await p.locator('#selectedTagsContainer .tag-chip').count(),0);
        await p.locator('#projectSearchInput').fill('Read');await p.locator('#projectSearchInput').press('ArrowDown');await p.locator('#projectSearchInput').press('Enter');
        await p.locator('#connectTickTickFromSaveBtn').click();
        await p.locator('#saveArticleBtn').click();
        await p.waitForFunction(()=>fixture.requests.some(r=>r.route==='/content'));
        const body=await p.evaluate(()=>fixture.requests.find(r=>r.route==='/content').body);
        assert.equal(body.ticktickOptions.useAiSummary,true);assert.equal(body.ticktickOptions.useAiTags,true);
        assert.equal(body.rawText,'Original content');
        assert.deepEqual(preservedAi.errors,[]);
    });
    await preservedAi.page.close();


    const tickFeedback=await popup({width:400,height:800});
    await check("TickTick feedback separates confirmed saving, failure, uncertainty and failed lookup",async()=>{
        const p=tickFeedback.page;
        for(const [status,retryable,expected] of [['pending',false,'In progress'],['synced',false,'Synchronized'],['failed',true,"Failed"],['uncertain',false,"Needs review"]]){
            await p.evaluate(async({status,retryable})=>{
                fixture.syncStates={ticktick:{requested:true,status,retryable},notion:{requested:false,status:'not_requested',retryable:false}};
                await syncUI.saved('aaaaaaaaaaaaaaaaaaaaaaaa',{ticktick:{enabled:true},notion:{enabled:false}});
            },{status,retryable});
            await p.waitForFunction(expected=>document.getElementById('ticktickSyncState').textContent===expected,expected);
            assert.equal(await p.locator('.primary-save-result').textContent(),'Synchronized');
            assert.equal(await p.locator('#notionSyncRow').isVisible(),false);
            assert.equal(await p.locator('#ticktickSyncRetry').isVisible(),retryable);
            if(retryable) assert.equal(await p.locator('#refreshSyncStatusBtn').isVisible(),false);
            await p.screenshot({path:path.join(output,`final-ticktick-${status}.png`)});
        }
        await p.evaluate(async()=>{fixture.syncReadError=true;await syncUI.saved('aaaaaaaaaaaaaaaaaaaaaaaa',{ticktick:{enabled:true},notion:{enabled:false}});});
        await p.waitForFunction(()=>document.getElementById('ticktickSyncState').textContent==='Queued');
        assert.equal(await p.locator('#syncReceiptDetail').isVisible(),true);
        assert.equal(await p.locator('#ticktickSyncRetry').isVisible(),false);
        assert.equal(await p.locator('#refreshSyncStatusBtn').isVisible(),true);
        await p.screenshot({path:path.join(output,'final-ticktick-status-unavailable.png')});
        assert.deepEqual(tickFeedback.errors,[]);
    });
    await tickFeedback.page.close();

    const confirmedThenOffline = await popup({width:1000,height:800});
    await check("initial confirmed provider status survives a failed first lookup; partial images stay separate", async()=>{
        const p=confirmedThenOffline.page;
        await p.evaluate(async()=>{
            fixture.syncReadError=true;
            await syncUI.saved('aaaaaaaaaaaaaaaaaaaaaaaa',{ticktick:{enabled:true},notion:{enabled:true}},{
                contentId:'aaaaaaaaaaaaaaaaaaaaaaaa',ticktick:{requested:true,status:'synced',retryable:false,taskId:'confirmed-task'},
                notion:{requested:true,status:'partial',retryable:true,textStatus:'synced',imageStatus:'failed'}
            });
        });
        await p.waitForFunction(()=>document.getElementById('syncReceiptDetail').textContent.includes('unavailable'));
        assert.equal(await p.locator('#ticktickSyncState').textContent(),'Synchronized');
        assert.equal(await p.locator('#notionSyncState').textContent(),'Partly saved · images need attention');
        assert.equal(await p.locator('.image-save-result').count(),0);
        assert.equal(await p.locator('#notionSyncRetry').isVisible(),false);
        await p.evaluate(()=>{
            fixture.syncReadError=false;
            fixture.syncStates={ticktick:{requested:true,status:'synced',retryable:false},
                notion:{requested:true,status:'synced',retryable:false,textStatus:'synced',imageStatus:'synced'}};
        });
        await p.locator('#refreshSyncStatusBtn').click();
        await p.waitForFunction(()=>document.getElementById('notionSyncState').textContent==='Synchronized');
        assert.deepEqual(confirmedThenOffline.errors,[]);
    });
    await confirmedThenOffline.page.close();

    const sourceClipboard = await popup({clipboard:'Copied page source:\n<!DOCTYPE html><html><script>unwanted_source()</script></html>'});
    await check("automatic clipboard page source requires intentional paste instead of silently saving markup", async()=>{
        const p=sourceClipboard.page;
        assert.equal(await p.locator('#rawText').inputValue(),'');
        assert.match(await p.locator('#captureRecovery').textContent(),/page source/);
        assert.equal(await p.evaluate(()=>fixture.requests.some(r=>r.route==='/content')),false);
        await p.locator('#rawText').fill('<script>const intentional = true;</script>');
        assert.match(await p.locator('#rawText').inputValue(),/const intentional/);
    });
    await sourceClipboard.page.close();

    const unreadablePage = await popup();
    await check("an inaccessible page cannot fall back to HTML or JavaScript",async()=>{
        const p=unreadablePage.page;
        await p.evaluate(async()=>{
            chrome.tabs.sendMessage=(_id,_message,callback)=>callback({ok:false,error:'Page access denied'});
            await refreshPageData();
        });
        assert.equal(await p.locator('#rawText').inputValue(),'');
        assert.match(await p.locator('#captureRecovery').textContent(),/cannot be captured/);
        assert.equal(await p.evaluate(()=>fixture.requests.some(r=>r.route==='/content')),false);
    });
    await unreadablePage.page.close();


    const pendingNotionTag=await popup({width:1000,height:800,notionSelected:true});
    await check("Save includes an uncommitted Notion tag without borrowing TickTick tags",async()=>{
        const p=pendingNotionTag.page;
        await p.locator('#notionDestination').click();
        await p.locator('#notionTagInput').fill('Notion Pending');
        await p.locator('#tagInput').fill('Tick only');await p.locator('#tagInput').press('Enter');
        await p.locator('#saveArticleBtn').click();
        await p.waitForFunction(()=>fixture.requests.some(r=>r.route==='/content'));
        const body=await p.evaluate(()=>fixture.requests.find(r=>r.route==='/content').body);
        assert.deepEqual(body.notionOptions.tags,['notionpending']);
        assert.equal(body.destinations.ticktick.enabled,false);
        assert.equal(Object.hasOwn(body,'ticktickOptions'),false);
        assert.equal(body.rawText.includes('Give useful ideas'),true);
        await p.waitForFunction(()=>document.getElementById('statusText').textContent==='Saved to Knowvia.');
        assert.equal(await p.locator('#notionTagInput').inputValue(),'');
        assert.deepEqual(pendingNotionTag.errors,[]);
    });
    await pendingNotionTag.page.close();

    const recoveringReceipt=await popup({width:1000,height:800});
    await check("queued receipt recovers to independently confirmed providers after a status GET failure",async()=>{
        const p=recoveringReceipt.page;
        await p.evaluate(async()=>{
            fixture.syncReadError=true;
            await syncUI.saved('aaaaaaaaaaaaaaaaaaaaaaaa',{ticktick:{enabled:true},notion:{enabled:true}},{
                contentId:'aaaaaaaaaaaaaaaaaaaaaaaa',ticktick:{requested:true,status:'queued',retryable:false},notion:{requested:true,status:'queued',retryable:false}
            });
        });
        await p.waitForFunction(()=>document.getElementById('syncReceiptDetail').textContent.includes('unavailable'));
        assert.equal(await p.locator('#ticktickSyncState').textContent(),'Queued');
        assert.equal(await p.locator('#notionSyncState').textContent(),'Queued');
        assert.equal(await p.locator('#saveArticleBtn').getAttribute('aria-busy'),'true');
        await p.evaluate(()=>{
            fixture.syncReadError=false;
            fixture.syncStates={ticktick:{requested:true,status:'synced',retryable:false},notion:{requested:true,status:'failed',retryable:true}};
        });
        await p.locator('#refreshSyncStatusBtn').click();
        await p.waitForFunction(()=>document.getElementById('ticktickSyncState').textContent==='Synchronized');
        assert.equal(await p.locator('#notionSyncState').textContent(),"Failed");
        assert.equal(await p.locator('#notionSyncRetry').isVisible(),true);
        await p.evaluate(()=>{fixture.syncStates.notion={requested:true,status:'synced',retryable:false};});
        await p.locator('#refreshSyncStatusBtn').click();
        await p.waitForFunction(()=>document.getElementById('notionSyncState').textContent==='Synchronized');
        assert.equal(await p.locator('#refreshSyncStatusBtn').isVisible(),false);
        assert.equal(await p.locator('#ticktickSyncRow .sync-step-name').isVisible(),true);
        assert.equal(await p.locator('#notionSyncRow .sync-step-name').isVisible(),true);
        assert.equal(await p.evaluate(()=>fixture.requests.some(r=>r.route.includes('/sync/') && r.method==='POST')),false);
        assert.deepEqual(recoveringReceipt.errors,[]);
    });
    await recoveringReceipt.page.close();

    const independentImages=await popup({width:1000,height:800,notionSelected:true});
    await check("global images retain independently when Notion image inclusion is disabled",async()=>{
        const p=independentImages.page;
        await p.locator('#imageFileInput').setInputFiles({name:'Independent.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lXcAAAAASUVORK5CYII=','base64')});
        await p.waitForFunction(()=>document.querySelectorAll('#imageGrid img').length===1);
        const parent=await p.locator('#imageAttachments').evaluate(node=>node.parentElement.className);
        await p.locator('#notionDestination').click();
        assert.equal(await p.locator('#notionImageOptions').isVisible(),true);
        await p.locator('#includeNotionImages').uncheck();
        await p.locator('#notionDestination').click();await p.locator('#notionDestination').click();
        assert.equal(await p.locator('#includeNotionImages').isChecked(),false);
        assert.equal(await p.locator('#imageAttachments').evaluate(node=>node.parentElement.className),parent);
        assert.equal(await p.locator('#retainImages').count(),0);
        await p.locator('#saveArticleBtn').click();
        await p.waitForFunction(()=>document.getElementById('statusText').textContent==='Saved to Knowvia.');
        const body=await p.evaluate(()=>fixture.requests.find(r=>r.route==='/content').body);
        assert.equal(body.images.notion,false);assert.equal(body.images.retain,true);
        assert.equal(body.destinations.notion.enabled,true);
        assert.equal(await p.locator('#saveArticleBtn').isDisabled(),true);
        assert.deepEqual(independentImages.errors,[]);
    });
    await independentImages.page.close();

    const stagedProgress=await popup({width:400,height:800});
    await check("progress remains contextual through provider completion and exposes only confirmed provider actions",async()=>{
        const p=stagedProgress.page;
        await p.evaluate(async()=>{
            fixture.syncStates={ticktick:{requested:true,status:'pending',retryable:false},notion:{requested:true,status:'pending',retryable:false,textStatus:'synced',imageStatus:'pending'}};
            await syncUI.saved('aaaaaaaaaaaaaaaaaaaaaaaa',{ticktick:{enabled:true},notion:{enabled:true}});
        });
        await p.waitForFunction(()=>document.getElementById('notionSyncState').textContent.includes('In progress · images'));
        assert.match(await p.locator('#syncProgressHeading').textContent(),/Syncing/);
        assert.equal(await p.locator('#openConfirmedTickTickBtn').isVisible(),false);
        assert.equal(await p.locator('#openConfirmedNotionBtn').isVisible(),false);
        await p.evaluate(()=>{fixture.syncStates.notion={requested:true,status:'synced',retryable:false,imageStatus:'synced',pageUrl:'https://www.notion.so/provider-confirmed-capture'};});
        await p.locator('#refreshSyncStatusBtn').click();
        await p.waitForFunction(()=>!document.getElementById('openConfirmedNotionBtn').hidden);
        assert.match(await p.locator('#syncProgressHeading').textContent(),/Syncing/);
        await p.evaluate(()=>{fixture.syncStates.ticktick={requested:true,status:'synced',retryable:false,taskId:'confirmed-task'};});
        await p.locator('#refreshSyncStatusBtn').click();
        await p.waitForFunction(()=>document.getElementById('syncProgressHeading').textContent==='Saved successfully');
        await p.locator('#openConfirmedTickTickBtn').click();
        assert.ok((await p.evaluate(()=>fixture.openedTabs)).includes('https://ticktick.com/webapp/'));
        await p.screenshot({path:path.join(output,'integrated-destination-menu.png')});
        assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
        await p.screenshot({path:path.join(output,'final-progress-complete.png')});
        assert.deepEqual(stagedProgress.errors,[]);
    });
    await stagedProgress.page.close();

    for (const theme of ['light','dark']) {
        const visual=await popup({width:1270,height:889,theme,notionSelected:true});
        await check(`${theme}: receipt states, direct actions and reduced-motion progress`,async()=>{
            const p=visual.page;
            await p.screenshot({path:path.join(output,`polish-${theme}-idle.png`)});
            await p.evaluate(()=>{fixture.delay=700;saveArticle();});
            await p.waitForFunction(()=>document.getElementById('statusText').textContent==='Saving to Knowvia…');
            assert.equal(await p.locator('#syncReceipt').isVisible(),false);
            await p.screenshot({path:path.join(output,`polish-${theme}-saving.png`)});
            await p.waitForFunction(()=>!document.getElementById('syncReceipt').hidden);
            for(const status of ['queued','pending','partial','synced','uncertain']) {
                await p.evaluate(async status=>{
                    fixture.delay=0;
                    fixture.syncStates={ticktick:{requested:true,status,retryable:status==='partial',taskId:'confirmed-task'},notion:{requested:true,status,retryable:status==='partial',pageUrl:'https://www.notion.so/provider-confirmed-capture'}};
                    await syncUI.saved('aaaaaaaaaaaaaaaaaaaaaaaa',{ticktick:{enabled:true},notion:{enabled:true}});
                },status);
                assert.equal(await p.locator('#savedContentActions').count(),0);
                for(const provider of ['notion','ticktick']) {
                    const selector=`#${provider}SyncRow`;
                    const animation=await p.locator(selector).evaluate(el=>getComputedStyle(el,'::after').animationName);
                    assert.equal(animation==='sync-glide',status==='pending');
                    const action=p.locator(`${selector} #openConfirmed${provider==='notion'?'Notion':'TickTick'}Btn`);
                    assert.equal(await action.isVisible(),status==='synced');
                }
                assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
                await p.screenshot({path:path.join(output,`polish-${theme}-${status}.png`)});
            }
            await p.emulateMedia({reducedMotion:'reduce'});
            await p.evaluate(async()=>{fixture.syncStates.ticktick.status='pending';await syncUI.saved('aaaaaaaaaaaaaaaaaaaaaaaa',{ticktick:{enabled:true},notion:{enabled:true}});});
            assert.equal(await p.locator('#ticktickSyncRow').evaluate(el=>getComputedStyle(el,'::after').animationName),'none');
            assert.deepEqual(visual.errors,[]);
        });
        await visual.page.close();
    }

    for(const theme of ['light','dark']) for(const size of [{width:1270,height:889},{width:1000,height:650},{width:400,height:600},{width:320,height:360}]) {
        const sample=await popup({...size,theme,notionSelected:true});
        await check(`${theme} ${size.width}x${size.height}: in-flow footer, aligned actions and bounded receipt`,async()=>{
            const p=sample.page;
            const settle=async()=>{
                await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
                await p.waitForFunction(()=>!document.getAnimations().some(a=>a.effect?.target?.id==='appFooter'&&a.playState==='running'));
            };
            for(const status of ['pending','partial','uncertain','synced']) {
                await p.evaluate(async status=>{
                    fixture.syncStates={ticktick:{requested:true,status,retryable:status==='partial',taskId:'confirmed-task'},notion:{requested:true,status,retryable:status==='partial',pageUrl:'https://www.notion.so/provider-confirmed-capture'}};
                    await syncUI.saved('aaaaaaaaaaaaaaaaaaaaaaaa',{ticktick:{enabled:true},notion:{enabled:true}});
                },status);
                // Check the space reservation during the resize, not just its end.
                await p.evaluate(async()=>{
                    for(let frame=0;frame<14;frame++) {
                        const main=document.querySelector('.main-scroll').getBoundingClientRect();
                        const footer=document.getElementById('appFooter').getBoundingClientRect();
                        if(main.bottom>footer.top+.5 || footer.bottom>innerHeight+.5) throw new Error('Footer overlaps the form during resize');
                        await new Promise(requestAnimationFrame);
                    }
                });
                await settle();
                const geometry=await p.evaluate(()=>{
                    const rect=sel=>{const r=document.querySelector(sel).getBoundingClientRect();return {top:r.top,bottom:r.bottom,left:r.left,right:r.right,width:r.width,height:r.height};};
                    return {main:rect('.main-scroll'),footer:rect('#appFooter'),receipt:rect('#syncReceipt'),save:rect('#saveActions'),header:rect('.popup-header'),tick:rect('#ticktickSyncState'),notion:rect('#notionSyncState'),icon:rect('#syncReceipt .sync-primary-step .sync-step-icon'),tickIcon:rect('#ticktickSyncRow .sync-step-icon')};
                });
                assert.ok(geometry.main.height>60);
                assert.ok(geometry.main.bottom<=geometry.footer.top+.5);
                assert.ok(geometry.receipt.bottom<=geometry.save.top+.5);
                assert.ok(geometry.header.height>=56&&geometry.header.height<=64);
                assert.equal(geometry.tick.left,geometry.notion.left);
                assert.equal(geometry.icon.width,geometry.tickIcon.width);
                assert.equal(geometry.icon.height,geometry.tickIcon.height);
                assert.ok(geometry.receipt.height<=Math.min(size.height*.32,240)+1);
                if(['partial','synced'].includes(status)) {
                    const actions=await p.locator(status==='partial'?'#ticktickSyncRetry, #notionSyncRetry':'#openConfirmedTickTickBtn, #openConfirmedNotionBtn').evaluateAll(nodes=>nodes.map(el=>{const r=el.getBoundingClientRect(),row=el.parentElement.getBoundingClientRect();return {right:r.right,top:r.top,bottom:r.bottom,rowTop:row.top,rowBottom:row.bottom};}));
                    assert.equal(actions[0].right,actions[1].right);
                    for(const action of actions) assert.ok(action.top>=action.rowTop&&action.bottom<=action.rowBottom);
                }
                const reach=await p.evaluate(()=>{
                    const scroll=document.querySelector('.main-scroll');scroll.scrollTop=scroll.scrollHeight;
                    return {bottom:document.querySelector('[data-provider="ticktick"]').getBoundingClientRect().bottom,footer:document.getElementById('appFooter').getBoundingClientRect().top};
                });
                assert.ok(reach.bottom<=reach.footer+1,'Last form row remains reachable above footer');
                assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
                await p.screenshot({path:path.join(output,`panel-${theme}-${size.width}-${size.height}-${status}.png`)});
            }
            await p.evaluate(()=>{const detail=document.getElementById('syncReceiptDetail');detail.hidden=false;detail.textContent='A recoverable provider result needs review. '.repeat(80);});
            await settle();
            assert.ok(await p.locator('#syncReceipt').evaluate(el=>el.scrollHeight>el.clientHeight));
            await p.locator('#syncReceipt').evaluate(el=>el.scrollTop=el.scrollHeight);
            await p.locator('#openConfirmedNotionBtn').focus();
            assert.equal(await p.evaluate(()=>document.activeElement.id),'openConfirmedNotionBtn');
            await p.emulateMedia({reducedMotion:'reduce'});
            await p.evaluate(()=>{document.documentElement.dir='rtl';});
            await p.evaluate(async()=>{fixture.syncStates.notion.status='uncertain';await syncUI.saved('aaaaaaaaaaaaaaaaaaaaaaaa',{ticktick:{enabled:true},notion:{enabled:true}});});
            await settle();
            assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
            assert.equal(await p.evaluate(()=>document.getAnimations().some(a=>a.effect?.target?.id==='appFooter'&&a.playState==='running')),false);
            assert.deepEqual(sample.errors,[]);
        });
        await sample.page.close();
    }

    for(const theme of ['light','dark']) {
        const sample=await popup({width:1270,height:800,theme,notionSelected:true});
        await check(`${theme}: local network artwork, guarded dismissal, focus and new-save reset`,async()=>{
            const p=sample.page;
            const header=await p.locator('.popup-header').evaluate(async el=>{
                const style=getComputedStyle(el),url=style.backgroundImage.match(/url\("([^"]+)"\)/)[1];
                const img=new Image();img.src=url;await img.decode();return {url,width:img.naturalWidth,height:el.getBoundingClientRect().height};
            });
            assert.match(header.url,new RegExp(theme==='dark'?'header-bg-dark.svg$':'header-bg.svg$'));
            assert.equal(header.width,1270);assert.ok(header.height<=64);
            const idleHeight=await p.locator('#appFooter').evaluate(el=>el.getBoundingClientRect().height);
            await p.evaluate(async()=>{
                fixture.syncStates={ticktick:{requested:true,status:'pending',retryable:false},notion:{requested:true,status:'queued',retryable:false}};
                await syncUI.saved('aaaaaaaaaaaaaaaaaaaaaaaa',{ticktick:{enabled:true},notion:{enabled:true}});
            });
            assert.equal(await p.locator('#dismissSyncReceiptBtn').isVisible(),false);
            await p.keyboard.press('Escape');
            assert.equal(await p.locator('#syncReceipt').isVisible(),true);
            await p.evaluate(()=>{fixture.syncStates={ticktick:{requested:true,status:'synced',retryable:false},notion:{requested:true,status:'partial',retryable:false,textStatus:'synced',imageStatus:'pending'}};});
            await p.locator('#refreshSyncStatusBtn').click();
            assert.equal(await p.locator('#dismissSyncReceiptBtn').isVisible(),false,'Outstanding image delivery cannot be dismissed');
            await p.screenshot({path:path.join(output,`dismiss-${theme}-pending.png`)});
            await p.evaluate(()=>{fixture.syncStates={ticktick:{requested:true,status:'synced',retryable:false,taskId:'confirmed-task'},notion:{requested:true,status:'synced',retryable:false,pageUrl:'https://www.notion.so/provider-confirmed-capture'}};});
            await p.locator('#refreshSyncStatusBtn').click();
            await p.waitForFunction(()=>!document.getElementById('dismissSyncReceiptBtn').hidden);
            await p.screenshot({path:path.join(output,`dismiss-${theme}-synced.png`)});
            const writes=await p.evaluate(()=>fixture.requests.filter(r=>r.method==='POST').length);
            await p.locator('#dismissSyncReceiptBtn').focus();await p.keyboard.press('Escape');
            await p.waitForFunction(()=>document.getElementById('syncReceipt').hidden);
            await p.waitForFunction(()=>!document.getAnimations().some(a=>a.effect?.target?.id==='appFooter'&&a.playState==='running'));
            assert.equal(await p.locator('#previousSave').isVisible(),false);
            assert.ok(['title','saveArticleBtn'].includes(await p.evaluate(()=>document.activeElement.id)));
            assert.ok(Math.abs(await p.locator('#appFooter').evaluate(el=>el.getBoundingClientRect().height)-idleHeight)<1);
            assert.equal(await p.evaluate(()=>fixture.requests.filter(r=>r.method==='POST').length),writes);
            const stored=await p.evaluate(()=>fixture.values.knowvia_last_sync);
            assert.equal(stored.dismissed,true);assert.equal(stored.reviewRequired,false);
            const reopened=await popup({theme,storedReceipt:stored});
            assert.equal(await reopened.page.locator('#syncReceipt').isVisible(),false);
            assert.equal(await reopened.page.locator('#previousSave').isVisible(),false);
            await reopened.page.close();
            // Same-ID new saves must clear the flag too (the fixtures reuse an ID).
            await p.locator('#saveArticleBtn').click();
            await p.waitForFunction(()=>!document.getElementById('dismissSyncReceiptBtn').hidden);
            assert.equal(await p.locator('#syncReceipt').isVisible(),true);
            assert.equal(await p.evaluate(()=>fixture.values.knowvia_last_sync.dismissed),false);
            assert.equal(await p.evaluate(()=>fixture.requests.filter(r=>r.method==='POST').length),writes+1);
            assert.deepEqual(sample.errors,[]);
        });
        await sample.page.close();
    }
    for(const status of ['failed','partial','uncertain']) {
        const sample=await popup({width:400,height:700,hasTouch:true,reducedMotion:'reduce'});
        await check(`${status}: dismissed results retain owner-scoped explicit status recovery`,async()=>{
            const p=sample.page;
            await p.evaluate(async status=>{
                fixture.syncStates={ticktick:{requested:true,status,retryable:status!=='uncertain'},notion:{requested:false,status:'not_requested',retryable:false}};
                await syncUI.saved('aaaaaaaaaaaaaaaaaaaaaaaa',{ticktick:{enabled:true},notion:{enabled:false}});
            },status);
            await p.waitForFunction(()=>!document.getElementById('dismissSyncReceiptBtn').hidden);
            const close=await p.locator('#dismissSyncReceiptBtn').boundingBox();assert.ok(close.width>=44&&close.height>=44);
            await p.locator('#dismissSyncReceiptBtn').click();
            await p.waitForFunction(()=>document.getElementById('syncReceipt').hidden);
            assert.equal(await p.locator('#previousSave > summary').isVisible(),true);
            const stored=await p.evaluate(()=>fixture.values.knowvia_last_sync);
            assert.equal(stored.dismissed,true);assert.equal(stored.reviewRequired,true);
            const reopened=await popup({storedReceipt:stored});
            const r=reopened.page;
            assert.equal(await r.locator('#syncReceipt').isVisible(),false);
            assert.equal(await r.locator('#previousSave').getAttribute('open'),null);
            await r.evaluate(status=>{fixture.syncStates={ticktick:{requested:true,status,retryable:status!=='uncertain'},notion:{requested:false,status:'not_requested',retryable:false}};},status);
            await r.locator('#previousSave > summary').click();
            await r.waitForFunction(()=>!document.getElementById('syncReceipt').hidden&&document.getElementById('ticktickSyncState').textContent!=='');
            assert.equal(await r.locator('#ticktickSyncRetry').isVisible(),status!=='uncertain');
            assert.equal(await r.evaluate(()=>fixture.values.knowvia_last_sync.dismissed),false);
            assert.equal(await r.evaluate(()=>fixture.requests.filter(r=>r.method==='POST').length),0);
            await r.screenshot({path:path.join(output,`dismiss-${status}-recovered.png`)});
            if(status==='uncertain') {
                await r.evaluate(()=>{fixture.syncStates.ticktick={requested:true,status:'pending',retryable:false};});
                await r.locator('#refreshSyncStatusBtn').click();
                assert.equal(await r.locator('#dismissSyncReceiptBtn').isVisible(),false);
                await r.keyboard.press('Escape');
                assert.equal(await r.locator('#syncReceipt').isVisible(),true);
                const reads=await r.evaluate(()=>fixture.requests.filter(request=>request.route.endsWith('/sync-status')).length);
                await r.evaluate(()=>{fixture.syncStates.ticktick={requested:true,status:'synced',retryable:false,taskId:'confirmed-task'};});
                await r.waitForFunction(()=>document.getElementById('ticktickSyncState').textContent==='Synchronized');
                assert.ok(await r.evaluate(()=>fixture.requests.filter(request=>request.route.endsWith('/sync-status')).length)>reads,'Read-only polling continues after explicit recovery');
                assert.equal(await r.evaluate(()=>fixture.requests.filter(request=>request.method==='POST').length),0);
            }
            await reopened.page.close();
            assert.deepEqual(sample.errors,[]);
        });
        await sample.page.close();
    }

    const dismissStorage=await popup({reducedMotion:'reduce'});
    await check('dismissal stays visible if local storage does not confirm persistence',async()=>{
        const p=dismissStorage.page;
        await p.evaluate(async()=>{
            await syncUI.saved('aaaaaaaaaaaaaaaaaaaaaaaa',{ticktick:{enabled:false},notion:{enabled:false}});
            fixture.originalStorageSet=chrome.storage.local.set;
            chrome.storage.local.set=(_value,callback)=>{callback?.();return Promise.resolve();};
        });
        await p.locator('#dismissSyncReceiptBtn').click();
        await p.waitForFunction(()=>document.getElementById('syncReceiptDetail').textContent.includes('Could not dismiss'));
        assert.equal(await p.locator('#syncReceipt').isVisible(),true);
        assert.equal(await p.evaluate(()=>fixture.values.knowvia_last_sync.dismissed),false);
        await p.evaluate(()=>{chrome.storage.local.set=fixture.originalStorageSet;});
        await p.locator('#dismissSyncReceiptBtn').click();
        await p.waitForFunction(()=>document.getElementById('syncReceipt').hidden);
        assert.equal(await p.evaluate(()=>fixture.values.knowvia_last_sync.dismissed),true);
        assert.deepEqual(dismissStorage.errors,[]);
    });
    await dismissStorage.page.close();

    for(const theme of ['light','dark']) for(const size of [{width:1270,height:889},{width:1000,height:650}]) {
        const sample=await popup({...size,theme,notionSelected:true});
        await check(`${theme} ${size.width}x${size.height}: first save row, edge progress and queued-to-final transition`,async()=>{
            const p=sample.page;
            await p.locator('#notionDestination').click();
            await p.locator('#connectTickTickFromSaveBtn').click();
            await p.locator('#projectSearchInput').fill('Read');
            await p.locator('#projectSearchInput').press('ArrowDown');await p.locator('#projectSearchInput').press('Enter');
            await p.evaluate(()=>{
                fixture.delay=800;
                fixture.syncStates={ticktick:{requested:true,status:'queued',retryable:false},notion:{requested:true,status:'queued',retryable:false}};
                const main=document.querySelector('.main-scroll');main.scrollTop=main.scrollHeight;
            });
            await p.locator('#saveArticleBtn').click();
            await p.waitForFunction(()=>document.getElementById('statusBar').classList.contains('status-bar--saving'));
            const initial=await p.evaluate(async()=>{
                const rect=selector=>document.querySelector(selector).getBoundingClientRect();
                const row=document.querySelector('#statusBar .sync-primary-step');
                for(let frame=0;frame<12;frame++) {
                    await new Promise(requestAnimationFrame);
                    const panel=rect('#statusBar'),icon=rect('#statusBar .sync-step-icon'),state=rect('#statusBar .sync-step-state'),bar=rect('#statusBar .status-progress'),footer=rect('#appFooter'),main=rect('.main-scroll'),save=rect('#saveActions'),tick=rect('[data-provider="ticktick"]');
                    if(panel.top<footer.top||panel.bottom>footer.bottom||main.bottom>footer.top+.5) throw new Error('Initial panel is not fully reserved in footer');
                    if(icon.height!==18||Math.abs((icon.top+icon.bottom-state.top-state.bottom)/2)>.5) throw new Error('Initial icon and status are not centered');
                    if(bar.top<icon.bottom+3) throw new Error('Initial progress bar collides with row');
                    if(tick.bottom>main.bottom+1) throw new Error('Previously visible TickTick row was clipped');
                    if(save.top-panel.bottom>9) throw new Error('Unexpected gap before Save');
                }
                const style=getComputedStyle(row),r=row.getBoundingClientRect();
                return {height:r.height,columns:style.gridTemplateColumns,color:getComputedStyle(row.querySelector('.sync-step-state')).color};
            });
            assert.equal(await p.locator('#statusBar .sync-primary-step').count(),1);
            assert.equal(await p.locator('#statusBar .sync-step-name').textContent(),'Knowvia');
            assert.equal(await p.locator('#statusBar .sync-step-state').textContent(),'In progress');
            assert.equal(await p.locator('#syncReceipt').isVisible(),false);
            assert.equal(await p.locator('#saveButtonLabel').textContent(),'Saving…');
            assert.doesNotMatch(await p.locator('#statusBar').innerText(),/Saving to Knowvia|Saving…/);
            assert.equal(await p.locator('#statusBar').getAttribute('role'),'status');
            assert.equal(await p.locator('#statusBar .sync-primary-step [role="status"], #statusBar .sync-primary-step [aria-live]').count(),0);
            assert.equal(await p.evaluate(()=>{
                const observer=new MutationObserver(()=>{});
                observer.observe(document.getElementById('statusTitle'),{childList:true,subtree:true});
                setStatus('Saving to Knowvia…','loading');
                const changes=observer.takeRecords().length;observer.disconnect();return changes;
            }),0,'Repeating the same loading message must not rewrite the live heading');
            await p.screenshot({path:path.join(output,`initial-save-${theme}-${size.height}.png`)});
            await p.waitForFunction(()=>!document.getElementById('syncReceipt').hidden);
            await p.waitForFunction(()=>!document.getAnimations().some(a=>a.effect?.target?.id==='appFooter'&&a.playState==='running'));
            assert.equal(await p.locator('#statusBar').isVisible(),false);
            assert.equal(await p.locator('#ticktickSyncState').textContent(),'Queued');
            assert.equal(await p.locator('#notionSyncState').textContent(),'Queued');
            const queuedBounds=await p.evaluate(()=>({bottom:document.querySelector('[data-provider="ticktick"]').getBoundingClientRect().bottom,footer:document.getElementById('appFooter').getBoundingClientRect().top}));
            assert.ok(queuedBounds.bottom<=queuedBounds.footer+1,'Visible destinations remain anchored during the initial queued transition');
            const confirmed=await p.locator('#syncReceipt .sync-primary-step').evaluate(el=>({height:el.getBoundingClientRect().height,columns:getComputedStyle(el).gridTemplateColumns}));
            assert.equal(confirmed.height,initial.height);
            assert.equal(confirmed.columns,initial.columns);
            await p.screenshot({path:path.join(output,`initial-to-queued-${theme}-${size.height}.png`)});
            await p.waitForFunction(()=>!document.getElementById('refreshSyncStatusBtn').disabled);
            await p.evaluate(()=>{fixture.delay=0;fixture.syncStates={ticktick:{requested:true,status:'synced',retryable:false,taskId:'confirmed-task'},notion:{requested:true,status:'synced',retryable:false,pageUrl:'https://www.notion.so/provider-confirmed-capture'}};});
            await p.locator('#refreshSyncStatusBtn').click();
            await p.waitForFunction(()=>document.getElementById('notionSyncState').textContent==='Synchronized');
            assert.equal(await p.locator('#openConfirmedNotionBtn').isVisible(),true);
            assert.equal(await p.locator('#dismissSyncReceiptBtn').isVisible(),true);
            assert.equal(await p.evaluate(()=>fixture.requests.filter(r=>r.method==='POST'&&r.route==='/content').length),1);
            await p.screenshot({path:path.join(output,`initial-to-final-${theme}-${size.height}.png`)});
            assert.deepEqual(sample.errors,[]);
        });
        await sample.page.close();
    }

    const polished=await popup({width:1000,height:800,notionSelected:true});
    await check("Source is a canonical validated field and provider tags align in both themes",async()=>{
        const p=polished.page;
        const sourceBounds=await p.locator('#url').boundingBox(), titleBounds=await p.locator('#title').boundingBox(), descriptionBounds=await p.locator('#rawText').boundingBox();
        assert.ok(sourceBounds.y>=titleBounds.y+titleBounds.height && sourceBounds.y<descriptionBounds.y);
        assert.equal(await p.locator('.v2-source, #sourceUrlDraft, #saveSourceBtn, #cancelSourceBtn').count(),0);
        const before=await p.evaluate(()=>fixture.requests.filter(r=>r.route==='/content').length);
        for(const invalid of ['javascript:alert(1)','https://user:pass@example.com/']) {
            await p.locator('#url').fill(invalid);await p.locator('#saveArticleBtn').click();
            assert.equal(await p.locator('#urlError').isVisible(),true);
            assert.equal(await p.locator('#url').getAttribute('aria-invalid'),'true');
        }
        assert.equal(await p.evaluate(()=>fixture.requests.filter(r=>r.route==='/content').length),before);
        await p.locator('#url').fill('https://example.com/refined?source=test');
        assert.equal(await p.locator('#urlError').isVisible(),false);
        assert.equal(await p.locator('#url').getAttribute('aria-invalid'),null);
        for(const theme of ['light','dark']) {
            await p.evaluate(theme=>document.documentElement.dataset.theme=theme,theme);
            const geometry=await p.evaluate(()=>{
                const rect=selector=>{const r=document.querySelector(selector).getBoundingClientRect();return {top:r.top,height:r.height};};
                return {list:rect('#projectPickerBtn'),tags:rect('#tagsField .tag-entry'),notion:rect('#chooseNotionSaveDestinationBtn'),notionTags:rect('.provider-tags .tag-entry'),listLabel:rect('#projectFieldLabel'),tagsLabel:rect('#tagsFieldLabel')};
            });
            assert.equal(geometry.list.top,geometry.tags.top);
            assert.equal(geometry.listLabel.top,geometry.tagsLabel.top);
            assert.equal(geometry.notion.top,geometry.notionTags.top);
            for(const key of ['list','tags','notion','notionTags']) assert.equal(geometry[key].height,36);
            assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
            await p.screenshot({path:path.join(output,`polished-idle-${theme}.png`)});
        }
        for(const id of ['tagInput','notionTagInput']){
            const input=await p.locator('#'+id).boundingBox();
            const label=await p.locator(`label[for="${id}"]`).boundingBox();
            assert.ok(label.y+label.height<=input.y);
        }
        const heights=await p.evaluate(()=>['tagInput','notionTagInput'].map(id=>document.getElementById(id).getBoundingClientRect().height));
        assert.equal(heights[0],heights[1]);
        await p.locator('#notionTagInput').fill('Distinct');await p.locator('#addNotionTagBtn').click();
        await p.locator('#notionTagInput').fill('Distinct');await p.locator('#notionTagInput').press('Enter');
        assert.equal(await p.locator('#notionTagChips .tag-chip').count(),1);
        assert.equal(await p.locator('#selectedTagsContainer .tag-chip').count(),0);
        await p.screenshot({path:path.join(output,'premium-source-and-tags.png')});
        assert.deepEqual(polished.errors,[]);
    });
    await polished.page.close();

    const waiting=await popup({width:400,height:800});
    await check("Save remains busy until both providers finish, with bounded unknown-result recovery",async()=>{
        const p=waiting.page;
        await p.evaluate(async()=>{
            fixture.syncStates={ticktick:{requested:true,status:'pending',retryable:false},notion:{requested:true,status:'pending',retryable:false}};
            await syncUI.saved('aaaaaaaaaaaaaaaaaaaaaaaa',{ticktick:{enabled:true},notion:{enabled:true}});
        });
        await p.waitForFunction(()=>document.getElementById('saveArticleBtn').getAttribute('aria-busy')==='true');
        await p.evaluate(()=>{fixture.syncStates.notion={requested:true,status:'synced',retryable:false};});
        await p.locator('#refreshSyncStatusBtn').click();
        assert.equal(await p.locator('#saveArticleBtn').getAttribute('aria-busy'),'true');
        await p.evaluate(()=>{fixture.syncStates.ticktick={requested:true,status:'failed',retryable:true};});
        await p.locator('#refreshSyncStatusBtn').click();
        await p.waitForFunction(()=>document.getElementById('saveArticleBtn').getAttribute('aria-busy')!=='true');
        assert.equal(await p.locator('#notionSyncRow').getAttribute('data-state'),'synced');
        assert.equal(await p.locator('#ticktickSyncRetry').isVisible(),true);
        assert.deepEqual(waiting.errors,[]);
    });
    await waiting.page.close();

    const imageFlow=await popup({width:1270,height:889,notionSelected:true});
    const ip=imageFlow.page;
    const imageFile={name:'Retained.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lXcAAAAASUVORK5CYII=','base64')};
    await check("automatic retention survives an image upload error without losing the capture",async()=>{
        await ip.locator('#imageFileInput').setInputFiles(imageFile);
        await ip.waitForFunction(()=>document.querySelectorAll('#imageGrid img').length===1);
        assert.equal(await ip.evaluate(()=>fixture.requests.some(r=>r.route==='/images/uploads')),false);
        assert.equal(await ip.locator('#imageGrid img').count(),1);
        assert.equal(await ip.locator('#saveArticleBtn').getAttribute('aria-busy'),null);
        await ip.evaluate(()=>{fixture.imageUploadError=true;});
        await ip.locator('#saveArticleBtn').click();
        await ip.waitForFunction(()=>!document.getElementById('imageError').hidden && document.getElementById('saveArticleBtn').getAttribute('aria-busy')!=='true');
        assert.equal(await ip.locator('#imageGrid img').count(),1);
        assert.match(await ip.locator('#title').inputValue(),/calmer/);
        assert.equal(await ip.evaluate(()=>fixture.requests.filter(r=>r.route==='/content').length),0);
    });
    await check("failed text save reuses verified uploads; global image controls remain fixed",async()=>{
        await ip.evaluate(()=>{fixture.imageUploadError=false;fixture.saveMode='error';});
        await ip.locator('#notionDestination').click();
        assert.equal(await ip.locator('.capture-extras #imageAttachments').count(),1);
        await ip.locator('#saveArticleBtn').click();
        await ip.waitForFunction(()=>document.getElementById('statusText').textContent.includes('Save unavailable'));
        const puts=await ip.evaluate(()=>fixture.requests.filter(r=>r.route==='r2-put').length);
        assert.equal(await ip.locator('#imageGrid img').count(),1);
        await ip.evaluate(()=>{fixture.saveMode='success';});
        await ip.locator('#saveArticleBtn').click();
        await ip.waitForFunction(()=>document.getElementById('statusText').textContent==='Saved to Knowvia.');
        assert.equal(await ip.evaluate(()=>fixture.requests.filter(r=>r.route==='r2-put').length),puts);
        const payload=await ip.evaluate(()=>fixture.requests.filter(r=>r.route==='/content').at(-1).body);
        assert.equal(payload.images.retain,true);assert.equal(payload.images.uploadIds.length,1);
        assert.equal(payload.destinations.notion.enabled,true);
        assert.equal(Object.hasOwn(payload,'ticktickOptions'),false);
        assert.equal(await ip.locator('#imageGrid img').count(),0);
        await ip.screenshot({path:path.join(output,'retained-images-confirmed.png')});
        assert.deepEqual(imageFlow.errors,[]);
    });
    await ip.close();


    const tempImageFlow=await popup({width:1000,height:800,notionSelected:true});
    await check("Notion-only images retain explicit temporary intent and survive destination changes",async()=>{
        const p=tempImageFlow.page;
        await p.locator('#imageFileInput').setInputFiles(imageFile);
        await p.waitForFunction(()=>document.querySelectorAll('#imageGrid img').length===1);
        await p.locator('#notionDestination').click();
        assert.equal(await p.locator('.capture-extras #imageAttachments').count(),1);
        await p.locator('#notionDestination').click();
        assert.equal(await p.locator('#imageGrid img').count(),1);
        assert.equal(await p.evaluate(()=>fixture.requests.some(r=>r.route==='/images/uploads')),false);
        await p.locator('#notionDestination').click();
        assert.equal(await p.locator('#retainImages').count(),0);
        await p.locator('#imageAttachments').scrollIntoViewIfNeeded();
        await p.screenshot({path:path.join(output,'notion-images-without-retention.png')});
        await p.locator('#saveArticleBtn').click();
        await p.waitForFunction(()=>document.getElementById('statusText').textContent==='Saved to Knowvia.');
        const payload=await p.evaluate(()=>fixture.requests.filter(r=>r.route==='/content').at(-1).body);
        assert.equal(payload.images.retain,true);assert.equal(payload.images.uploadIds.length,1);
        assert.equal(payload.images.notion,true);
        assert.equal(payload.destinations.notion.enabled,true);
        assert.equal(payload.destinations.ticktick.enabled,false);
        assert.equal(await p.locator('.image-save-result').isVisible(),false);
        assert.deepEqual(tempImageFlow.errors,[]);
    });
    await tempImageFlow.page.close();

    }
} finally { await browser.close(); }
console.log(`${checks} checks passed; ${failures.length} failed. Screenshots: ${output}`);
if (failures.length) process.exitCode = 1;
