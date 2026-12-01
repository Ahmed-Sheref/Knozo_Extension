(function () {
    "use strict";
    const id = key => document.getElementById(key);
    const root = id("billing-web-panel");
    const searchModeBadge = nodeSearchBadge();
    function nodeSearchBadge() {
        const badge = document.createElement("span"); badge.id = "search-mode-badge"; badge.className = "match-badge";
        badge.textContent = "Words + meaning"; badge.hidden = true; document.querySelector(".library-hint").append(badge); return badge;
    }
    const logout = id("logout");
    let csrf, snapshot, epoch = 0, busy = false, interval = "yearly", timer, deadline = 0, lastReconcileAt = 0;
    let returning = new URLSearchParams(location.search).get("billing") === "return";
    const node = (tag, text, cls) => { const n = document.createElement(tag); n.textContent = text; if (cls) n.className = cls; return n; };
    const status = node("p", "Checking your plan…", "billing-status");
    const price = node("p", "", "plan-price");
    const priceNote = node("p", "", "billing-note");
    const features = node("ul", "", "plan-features");
    const heading = node("h2", "Your plan", "billing-heading");
    const currentMeta = node("p", "", "billing-current-meta");
    const upgrade = node("button", "Go Pro", "button button-primary"); upgrade.type = "button";
    const manage = node("button", "Manage plan", "button button-quiet billing-manage-button"); manage.type = "button";
    const refreshButton = node("button", "Refresh status", "button button-quiet"); refreshButton.type = "button";
    const actions = node("div", "", "billing-actions");
    actions.append(upgrade, manage, refreshButton);
    const manageNote = node("p", "Opens your secure billing portal.", "billing-note billing-manage-note");
    const early = node("p", "Early access is included in your Pro plan.", "early-access-note"); early.hidden = true;
    root.replaceChildren(heading, currentMeta, price, priceNote, features, status, actions, manageNote, early);
    const badge = document.querySelector(".plan-card-pro>.plan-label"); badge.textContent = "Most popular";
    const toggle = node("div", "", "plan-interval"); toggle.setAttribute("role", "group"); toggle.setAttribute("aria-label", "Billing interval");
    const toggles = {};
    for (const key of ["monthly", "yearly"]) {
        const b = node("button", key === "monthly" ? "Monthly" : "Yearly"); b.type = "button";
        b.addEventListener("click", () => { interval = key; paint(); }); toggles[key] = b; toggle.append(b);
    }
    const saving = node("span", "", "plan-savings"); toggle.append(saving);
    document.querySelector(".plan-layout").before(toggle);
    const usageBox = node("div", "", "plan-usage");
    id("sidebar-plan-status").after(usageBox);
    const askNote = node("p", "", "home-usage-note"); id("home-chips").after(askNote);
    const confirmation = node("p", "", "billing-confirmation"); confirmation.hidden = true; confirmation.setAttribute("role", "status");
    document.querySelector("#plan-page .page-heading").after(confirmation);
    const pro = () => snapshot?.plan === "pro";
    const money = value => new Intl.NumberFormat("en-US", { style: "currency", currency: snapshot.prices.currency }).format(value);
    function paint() {
        const needsAttention = snapshot?.status === "past_due";
        upgrade.disabled = busy || !snapshot || snapshot.billingAvailable === false || pro() || needsAttention;
        upgrade.textContent = interval === "monthly" ? "Upgrade to Monthly" : "Upgrade to Yearly";
        manage.disabled = busy || !snapshot || snapshot.billingAvailable === false;
        manage.hidden = !snapshot || !pro() && ["free", "incomplete"].includes(snapshot.status);
        manage.textContent = needsAttention ? "Review billing" : "Manage plan";
        manageNote.hidden = manage.hidden;
        manageNote.textContent = needsAttention
            ? "Open the secure billing portal to review your payment details."
            : "Open the secure billing portal to manage your subscription.";
        upgrade.hidden = !snapshot || pro() || needsAttention;
        refreshButton.disabled = busy;
        for (const key of Object.keys(toggles)) { toggles[key].setAttribute("aria-pressed", String(key === interval)); toggles[key].disabled = busy; }
        if (!snapshot) return;

        const limits = snapshot.limits;
        const date = snapshot.renewsAt && new Date(snapshot.renewsAt);
        const dateLabel = date && Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(date) : null;
        price.textContent = `${money(snapshot.prices[interval])} / ${interval === "yearly" ? "year" : "month"}`;
        priceNote.textContent = interval === "yearly" ? `about ${money(snapshot.prices.yearly / 12)} / month` : "Cancel anytime. Your saves stay yours.";
        saving.textContent = `Save ${snapshot.prices.yearlySavingsPercent}% with yearly`;
        const list = (target, items) => target.replaceChildren(...items.map(text => node("li", text)));
        list(id("free-plan-features"), ["Unlimited saves with images and word search", "Notion and TickTick sync", "Duplicate alert", `${limits.free.summariesPerMonth} AI summaries each month`, `${limits.free.askPerDay} Ask AI questions a day`, `${limits.free.semanticSearch.limit} meaning searches per ${limits.free.semanticSearch.window}`]);
        list(features, ["Everything in Free", "AI summary on every saved article, with no limit", `${limits.pro.askPerDay} Ask AI questions a day`, `${limits.pro.semanticSearch.limit} meaning searches per ${limits.pro.semanticSearch.window}`, "Weekly email: 3 articles worth reading (coming soon)", "Early access to new features"]);
        id("free-plan-current").textContent = pro() ? "Always available" : "Your current plan";
        heading.textContent = needsAttention ? "Billing needs attention" : pro() ? "Your Knozo Pro plan" : "Explore Knozo Pro";
        const currentInterval = snapshot.interval === "year" ? "Yearly" : snapshot.interval === "month" ? "Monthly" : "";
        const currentPrice = snapshot.interval === "year" ? money(snapshot.prices.yearly) : snapshot.interval === "month" ? money(snapshot.prices.monthly) : null;
        currentMeta.textContent = pro()
            ? `Current subscription · ${currentInterval || "Pro"} billing${currentPrice ? ` · ${currentPrice} / ${snapshot.interval === "year" ? "year" : "month"}` : ""}`
            : needsAttention
                ? `Payment issue${currentInterval ? ` · ${currentInterval.toLowerCase()} subscription` : ""}`
                : "Choose monthly or yearly billing to explore Pro.";
        early.hidden = !snapshot.earlyAccess;
        id("sidebar-plan-name").textContent = pro() ? "Pro plan" : "Free plan";
        id("sidebar-plan-name").classList.toggle("pro-badge", pro());
        id("top-plan").textContent = pro() ? "Pro" : "Go Pro"; id("top-plan").classList.toggle("is-pro", pro());
        id("sidebar-plan-status").textContent = pro() ? dateLabel ? `${snapshot.cancelAtPeriodEnd ? "Active until" : "Renews"} ${dateLabel}` : "Pro active" : "Your saves and sync stay free.";
        id("sidebar-plan-open").textContent = needsAttention ? "Review billing" : pro() ? "Manage plan" : "Go Pro";
        const ask = snapshot.usage.ask, summaries = snapshot.usage.summaries;
        const meter = node("progress", ""); meter.max = ask.limit; meter.value = ask.used; meter.setAttribute("aria-label", "Ask AI usage today");
        usageBox.replaceChildren(node("p", `Ask AI: ${ask.used} of ${ask.limit} used today`), meter, node("p", pro() ? "Summaries: unlimited" : `Summaries: ${summaries.used} of ${summaries.limit} used this month`));
        askNote.textContent = `Ask AI: ${ask.used} of ${ask.limit} used today`;
        status.dataset.state = needsAttention ? "past_due" : pro() ? "active" : snapshot.status === "expired" ? "expired" : "free";
        if (!busy) {
            if (pro()) status.textContent = snapshot.cancelAtPeriodEnd
                ? dateLabel ? `Cancellation scheduled. Pro stays active until ${dateLabel}.` : "Cancellation scheduled. Pro stays active until the paid period ends."
                : dateLabel ? `Pro active · Renews ${dateLabel}.` : "Pro active";
            else if (needsAttention) status.textContent = "Payment past due. Update your billing details to restore Pro access.";
            else if (snapshot.status === "expired") status.textContent = "Subscription expired. You are on the Free plan.";
            else if (snapshot.status === "incomplete") status.textContent = "Checkout is not complete yet. Finish payment, then refresh your plan.";
            else status.textContent = "You are on the Free plan.";
        }
        if (snapshot.environment === "sandbox") priceNote.textContent += " · Sandbox: test payments only";
        if (snapshot.billingAvailable === false) {
            upgrade.textContent = 'Subscriptions coming soon';
            status.textContent = 'Paid subscriptions are not available yet. Your Free plan is ready to use.';
        }
        window.KnozoPlan = snapshot;
        const searchHelp = id("search-help");
        if (searchHelp) searchHelp.textContent = snapshot.semanticEnabled ? "Search your saves by words and meaning together." : "Search by words in saved titles and content. Try React or البرمجة.";
        searchModeBadge.hidden = !snapshot.semanticEnabled || snapshot.usage.semantic.used >= snapshot.usage.semantic.limit;
        const semanticStatus = id("semantic-status");
        if (snapshot.semanticEnabled && semanticStatus && !id("search").value.trim()) {
            const semantic = snapshot.usage.semantic;
            semanticStatus.textContent = `Meaning searches: ${semantic.used} of ${semantic.limit} used ${semantic.window === "week" ? "this week" : "today"}`;
            semanticStatus.hidden = false;
        }
    }
    async function request(path, options = {}) {
        if (options.method === "POST") {
            const session = await fetch("/web/api/session", { credentials: "same-origin", cache: "no-store" });
            if (!session.ok) throw new Error(); csrf = (await session.json()).data.csrfToken;
        }
        const response = await fetch(`/web/api/billing${path}`, { ...options, credentials: "same-origin", redirect: "error", cache: "no-store", headers: { "Content-Type": "application/json", ...(options.method === "POST" ? { "X-CSRF-Token": csrf } : {}) } });
        if (!response.ok) { if (response.status === 401) reset(); throw new Error(); }
        return (await response.json()).data;
    }
    async function refresh({ reconcile = false } = {}) {
        if (busy || logout.hidden) return;
        const current = ++epoch;
        refreshButton.disabled = true;
        try {
            if(reconcile || returning && Date.now()-lastReconcileAt>=10000){
                lastReconcileAt=Date.now();
                try{await request('/reconcile',{method:'POST',body:'{}'});}
                catch{ /* Keep polling local verified facts; a return URL never grants Pro. */ }
                if(current!==epoch)return;
            }
            const data = await request("/plan");
            if (current !== epoch) return;
            snapshot = data; paint();
            if (returning) {
                confirmation.hidden = false;
                if (pro()) { returning = false; clearTimeout(timer); confirmation.textContent = "Thanks, you are Pro now"; }
                else if (Date.now() < deadline) { confirmation.textContent = "We are confirming your payment"; clearTimeout(timer); timer = setTimeout(refresh, 3000); }
                else { confirmation.textContent = "Confirmation is taking a little longer. Use Refresh status to check again."; }
            }
        } catch {
            if (current === epoch) {
                status.textContent = "Could not check your subscription. Use Refresh status to try again.";
                status.dataset.state = "error";
                if (returning && Date.now() < deadline) { clearTimeout(timer); timer = setTimeout(refresh, 3000); }
            }
        } finally {
            if (current === epoch) refreshButton.disabled = false;
        }
    }
    async function launch(action) {
        if (busy || !snapshot) return;
        const current = epoch; busy = true; paint();
        try {
            const result = await request(`/${action}`, { method: "POST", body: JSON.stringify(action === "checkout" ? { plan: interval } : {}) });
            if (current !== epoch) return;
            const url = new URL(result.url);
            if (url.origin !== (snapshot.environment === "production" ? "https://polar.sh" : "https://sandbox.polar.sh") || url.username || url.password) throw new Error();
            window.location.assign(url.href);
        } catch {
            if (current === epoch) status.textContent = "Could not open billing. Refresh your plan and try again.";
        } finally {
            if (current === epoch) {
                busy = false;
                upgrade.disabled = !snapshot || snapshot.billingAvailable === false || pro() || snapshot.status === "past_due";
                manage.disabled = !snapshot || snapshot.billingAvailable === false;
                refreshButton.disabled = !snapshot;
                for (const b of Object.values(toggles)) b.disabled = false;
            }
        }
    }
    function reset() {
        ++epoch; clearTimeout(timer); snapshot = null; csrf = null; busy = false; returning = false; lastReconcileAt=0; window.KnozoPlan = null;
        searchModeBadge.hidden = true;
        const semanticStatus = id("semantic-status"); if (semanticStatus) { semanticStatus.replaceChildren(); semanticStatus.hidden = true; }
        usageBox.replaceChildren(); askNote.textContent = ""; confirmation.hidden = true;
        status.textContent = "Sign in to check your plan."; status.dataset.state = "idle";
        heading.textContent = "Your plan";
        manageNote.hidden = true;
        paint();
    }
    upgrade.addEventListener("click", () => void launch("checkout"));
    manage.addEventListener("click", () => void launch("portal"));
    refreshButton.addEventListener("click", () => void refresh({reconcile:true}));
    window.addEventListener("knozo:view", event => { if (event.detail.view === "plan") void refresh(); });
    window.addEventListener("knozo:plan-refresh", () => void refresh());
    window.addEventListener("focus", () => void refresh()); window.addEventListener("pagehide", reset);
    const authChanged = () => {
        for (const key of ["billing-account", "sidebar-plan", "top-plan"]) id(key).hidden = logout.hidden;
        if (logout.hidden) { if (!returning) reset(); }
        else { if (returning) { deadline = Date.now() + 30000; id("nav-plan").click(); } void refresh(); }
    };
    new MutationObserver(authChanged).observe(logout, { attributes: true, attributeFilter: ["hidden"] });
    authChanged();
})();
