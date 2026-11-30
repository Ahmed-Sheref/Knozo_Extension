(function () {
    "use strict";
    document.addEventListener("DOMContentLoaded", () => {
        const root = document.getElementById("billing-settings");
        if (!root) return;
        const planGroup = root.closest(".settings-group");
        let owner = null;
        const dashboard = `${globalThis.KNOZO_DASHBOARD_ORIGIN}/web/#plan`;
        const header = document.querySelector("#appView .header-actions");
        const planButton = document.createElement("button");
        planButton.type = "button";
        planButton.id = "capture-plan-button";
        planButton.className = "capture-plan-button";
        planButton.textContent = "Plan";
        planButton.addEventListener("click", () => chrome.tabs.create({ url: dashboard }));
        header.prepend(planButton);
        const footerLink = document.getElementById("capture-plan-link");
        footerLink.href = dashboard;
        const paintPlan = data => {
            const pro = data?.plan === "pro";
            if (!data || pro) document.getElementById("summary-limit-notice").hidden = true;
            planButton.textContent = data ? pro ? "Pro" : "Go Pro" : "Plan";
            planButton.classList.toggle("is-pro", pro);
            footerLink.textContent = data ? data.status === "past_due" ? "Review billing" : pro ? "Manage plan" : "Explore Pro" : "View plan";
            let message = data ? pro ? "Pro plan" : `Free · Ask AI: ${data.usage.ask.used} of ${data.usage.ask.limit} used today` : "Open Plan to check your subscription.";
            const end = data?.renewsAt && new Date(data.renewsAt);
            if (pro && end && Number.isFinite(end.getTime())) message += ` · ${data.cancelAtPeriodEnd ? "Active until" : "Renews"} ${new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(end)}`;
            document.getElementById("capture-plan-status").textContent = message;
            let summaryLine = document.getElementById("capture-summary-usage");
            if (!summaryLine) { summaryLine = document.createElement("span"); summaryLine.id = "capture-summary-usage"; document.getElementById("capture-plan-status").after(summaryLine); }
            summaryLine.textContent = data && !pro ? `Summaries: ${data.usage.summaries.used} of ${data.usage.summaries.limit} used this month` : "";
        };
        const ui = createKnozoBillingUI({ root,
            dashboardUrl: dashboard,
            onSnapshot: paintPlan,
            request: async (path, options) => (await apiFetch(`/billing${path}`, options)).data,
            openExternal: url => chrome.tabs.create({ url }) });
        async function refresh() {
            const stored = await chrome.storage.local.get(["sk_userId", "sk_token", "sk_signed_in", "ticktick_userId", "ticktick_token"]);
            const auth = resolveAuthState(stored);
            if (owner !== auth.userId) { ui.reset(); owner = auth.userId; }
            root.hidden = !auth.isSignedIn;
            if (planGroup) planGroup.hidden = !auth.isSignedIn;
            if (auth.isSignedIn) await ui.refresh();
            else ui.reset();
        }
        window.addEventListener("focus", () => void refresh().catch(() => ui.reset()));
        window.addEventListener("knozo:plan-refresh", () => void refresh().catch(() => ui.reset()));
        document.querySelector("#summary-limit-notice a").href = dashboard;
        document.getElementById("tabSettings")?.addEventListener("click", () => void refresh().catch(() => ui.reset()));
        chrome.storage.onChanged.addListener(changes => {
            if (["sk_userId", "sk_token", "sk_signed_in"].some(key => changes[key])) {
                ui.reset(); void refresh().catch(() => ui.reset());
            }
        });
        void refresh().catch(() => ui.reset());
    });
})();
