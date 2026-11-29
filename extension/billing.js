/* Read-only extension plan summary. Checkout and billing management live in the dashboard. */
(function()
{
    "use strict";
    globalThis.createKnozoBillingUI = ({ root, request, openExternal, dashboardUrl, onSnapshot = () => {} }) =>
    {
        let epoch = 0;
        const heading = document.createElement("h3");
        heading.className = "billing-heading";
        heading.textContent = "Your plan";
        const overview = document.createElement("div");
        overview.className = "billing-overview";
        const planName = document.createElement("strong");
        planName.className = "billing-plan-name";
        const planMeta = document.createElement("span");
        planMeta.className = "billing-plan-meta";
        overview.append(planName, planMeta);
        const status = document.createElement("p");
        status.className = "billing-status";
        status.setAttribute("role", "status");
        const usage = document.createElement("div");
        usage.className = "billing-usage";
        usage.setAttribute("aria-label", "Plan usage");
        const actions = document.createElement("div");
        actions.className = "billing-actions";
        const manage = document.createElement("button");
        manage.className = "billing-button billing-button--manage";
        manage.type = "button";
        manage.addEventListener("click", () => openExternal(dashboardUrl));
        const refreshButton = document.createElement("button");
        refreshButton.className = "billing-button billing-button--refresh";
        refreshButton.type = "button";
        refreshButton.textContent = "Refresh status";
        refreshButton.addEventListener("click", () => void refresh());
        actions.append(manage, refreshButton);
        const emailSettings = document.createElement("button");
        emailSettings.type = "button";
        emailSettings.className = "billing-email-button";
        emailSettings.textContent = "Weekly email settings";
        emailSettings.addEventListener("click", () => openExternal(dashboardUrl.replace(/#plan$/, "#settings")));
        const note = document.createElement("p");
        note.className = "billing-note";
        root.replaceChildren(overview, status, usage, actions, emailSettings);
        refreshButton.textContent = "Refresh";
        refreshButton.setAttribute("aria-label", "Refresh subscription status");
        refreshButton.title = "Refresh subscription status";
        const dateLabel = value =>
        {
            if (!value) return null;
            const date = new Date(value);
            if (!Number.isFinite(date.getTime())) return null;
            return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(date);
        };
        const money = (value, currency = "USD") =>
        {
            if (typeof value !== "number" || !Number.isFinite(value)) return null;
            try
            {
                return new Intl.NumberFormat(undefined,
                {
                    style: "currency",
                    currency,
                    maximumFractionDigits: 2
                }).format(value);
            }
            catch
            {
                return `${value.toFixed(2)} ${currency}`;
            }
        };
        const usageItem = text =>
        {
            const item = document.createElement("span");
            item.className = "billing-usage-item";
            const parts = text.split(" · ");
            const label = document.createElement("span");
            label.textContent = parts[0];
            const value = document.createElement("strong");
            value.textContent = parts.slice(1).join(" · ");
            item.append(label, value);
            return item;
        };
        const paint = data =>
        {
            const pro = data?.plan === "pro";
            const state = data?.status || (pro ? "active" : "free");
            const interval = data?.interval === "year" ? "yearly" : data?.interval === "month" ? "monthly" : "";
            const price = interval ? money(data?.prices?.[interval], data?.prices?.currency || "USD") : null;
            const renewal = dateLabel(data?.renewsAt);
            planName.textContent = state === "past_due" ? "Billing needs attention" : pro ? "Pro plan" : "Free plan";
            const billingMeta = [interval ? `${interval === "yearly" ? "Yearly" : "Monthly"} billing` : "", price ? `${price} / ${interval === "yearly" ? "year" : "month"}` : ""].filter(Boolean).join(" · ");
            planMeta.textContent = pro ? billingMeta : state === "past_due" ? billingMeta || "Previous subscription" : "";
            status.dataset.state = state;
            if (state === "past_due")
            {
                status.textContent = "Payment is past due. Review your billing details to restore Pro access.";
            }
            else if (pro && data.cancelAtPeriodEnd)
            {
                status.textContent = renewal ?
                    `Canceled · Pro active until ${renewal}` :
                    "Cancellation scheduled · Pro remains active through the current paid period.";
            }
            else if (pro)
            {
                status.textContent = renewal ? `Renews ${renewal}` : "Your Pro plan is active.";
            }
            else if (state === "expired")
            {
                status.textContent = "Your previous Pro subscription has ended. You are on the Free plan.";
            }
            else if (state === "incomplete")
            {
                status.textContent = "Your checkout is not complete yet. Refresh after finishing payment.";
            }
            else
            {
                status.textContent = "";
            }
            status.hidden = !status.textContent;
            const ask = data?.usage?.ask;
            const summaries = data?.usage?.summaries;
            const semantic = data?.usage?.semantic;
            const items = [];
            if (ask && Number.isFinite(ask.used) && Number.isFinite(ask.limit))
            {
                items.push(usageItem(`Ask AI · ${ask.used} of ${ask.limit} used today`));
            }
            if (summaries)
            {
                items.push(usageItem(summaries.limit === null ?
                    "AI summaries · Unlimited" :
                    `AI summaries · ${summaries.used} of ${summaries.limit} used this month`));
            }
            if (semantic && Number.isFinite(semantic.used) && Number.isFinite(semantic.limit))
            {
                const period = semantic.window === "day" ? "today" : "this week";
                items.push(usageItem(`Meaning search · ${semantic.used} of ${semantic.limit} used ${period}`));
            }
            usage.replaceChildren(...items);
            manage.textContent = state === "past_due" ? "Review billing" : pro ? "Manage plan" : "View plans";
            note.textContent = state === "past_due" ?
                "Opens your Knozo dashboard to review billing." :
                pro ?
                "Manage your subscription from your secure Knozo dashboard." :
                "Compare plans and explore Pro from your Knozo dashboard.";
        };
        const refresh = async () =>
        {
            const current = ++epoch;
            refreshButton.disabled = true;
            status.textContent = "Checking your plan…";
            status.hidden = false;
            status.dataset.state = "loading";
            try
            {
                const data = await request("/plan", { method: "GET" });
                if (current !== epoch) return;
                paint(data);
                onSnapshot(data);
            }
            catch
            {
                if (current === epoch)
                {
                    status.textContent = "Your plan could not be loaded. Open the dashboard or refresh to try again.";
                    status.dataset.state = "error";
                }
            }
            finally
            {
                if (current === epoch) refreshButton.disabled = false;
            }
        };
        const reset = () =>
        {
            ++epoch;
            planName.textContent = "Sign in to view your plan";
            planMeta.textContent = "";
            status.textContent = "Sign in to check your subscription.";
            status.dataset.state = "idle";
            usage.replaceChildren();
            manage.textContent = "View plans";
            note.textContent = "Your plan and billing details appear here after sign-in.";
            refreshButton.disabled = false;
            onSnapshot(null);
        };
        return { refresh, reset };
    };
})();
