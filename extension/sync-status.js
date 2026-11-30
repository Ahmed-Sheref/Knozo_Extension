
/* Read-only polling never starts a provider write. Explicit retries use the
   backend's persisted intent and claims, not current popup destination toggles. */
(() =>
{
    const KEY = "knowvia_last_sync";
    const labels = {
        not_requested: "Not requested",
        queued: "Waiting",
        pending: "Sending…",
        synced: "Done",
        failed: "Failed",
        partial: "Partly saved",
        uncertain: "Needs review",
        unknown: "Checking status"
    };
    const safeNotion = KnowviaProviderLinks.notion;
    globalThis.KnowviaSync = {
        create(deps)
        {
            const section = document.getElementById("syncReceipt");
            const previous = document.getElementById("previousSave");
            const footer = document.getElementById("appFooter");
            const detail = document.getElementById("syncReceiptDetail");
            section.querySelector(".primary-save-result").textContent = labels.synced;
            const refresh = document.getElementById("refreshSyncStatusBtn");
            const heading = document.createElement("strong");
            heading.id = "syncProgressHeading";
            heading.setAttribute("role", "status");
            section.prepend(heading);
            const stepMeta = document.createElement("small"); stepMeta.className = "p13-step-meta"; heading.append(stepMeta);
            const homeLink = document.createElement("a"); homeLink.className = "p13-open-home"; homeLink.target = "_blank"; homeLink.rel = "noopener"; homeLink.textContent = "Open in knozo"; homeLink.hidden = true; section.append(homeLink);
            section.querySelector(".sync-step-name").textContent = "Added to My knozo collection";
            section.querySelector(".sync-primary-step .sync-step-icon").replaceWith(Object.assign(document.createElement("span"), {className:"sync-step-icon p13-done", innerHTML:'<svg viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-check"/></svg>'}));
            const dismiss = document.createElement("button");
            dismiss.type = "button";
            dismiss.id = "dismissSyncReceiptBtn";
            dismiss.className = "icon-button";
            dismiss.setAttribute("aria-label", "Dismiss save result");
            dismiss.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-close"/></svg>';
            section.prepend(dismiss);
            const openTickTick = document.createElement("button");
            openTickTick.type = "button";
            openTickTick.id = "openConfirmedTickTickBtn";
            openTickTick.className = "text-button";
            openTickTick.textContent = "Open TickTick";
            openTickTick.title = "Open the TickTick app. A verified direct task link is unavailable.";
            for (const provider of ["notion", "ticktick"])
            {
                const row = document.getElementById(`${provider}SyncRow`);
                const name = row.firstElementChild;
                name.className = "sync-step-name";
                name.textContent = provider === "notion" ? "Notion" : "TickTick";
                const icon = document.createElement("span");
                icon.className = `sync-step-icon ${provider}-logo`;
                icon.setAttribute("aria-hidden", "true");
                icon.innerHTML = `<svg viewBox="0 0 24 24"><use href="#icon-${provider}"/></svg>`;
                row.prepend(icon);
                const state = document.getElementById(`${provider}SyncState`);
                state.classList.add("sync-step-state");
                state.setAttribute("role", "status");
                state.setAttribute("aria-live", "polite");
                row.append(provider === "notion" ? document.getElementById("openConfirmedNotionBtn") : openTickTick);
            }
            section.querySelector("#ticktickSyncRow").before(section.querySelector("#notionSyncRow"));
            let receipt = null,
                timer = null,
                busy = false,
                epoch = 0,
                polls = 0;
            const cooldown = {
                ticktick: 0,
                notion: 0
            };
            const current = async identity =>
            {
                const owner = await deps.getOwner();
                return owner.isSignedIn && identity?.userId === owner.userId && identity.session === owner.session;
            };
            let statusUnavailable = false;
            let historical = false;
            let notice = "";
            const cooldownTimers = new Set();
            const requested = state => state?.requested === true && state.status !== "not_requested";
            const retryable = state => requested(state) && state.retryable === true && ["failed", "partial"].includes(state.status);
            const canDismiss = () => receipt?.data && !busy &&
                [receipt.data.ticktick, receipt.data.notion].filter(requested).every(state =>
                    ["synced", "failed", "partial", "uncertain"].includes(state.status) &&
                    ![state.textStatus, state.imageStatus].some(status => ["queued", "pending"].includes(status)));
            const persist = target => deps.writeLocal(KEY, {
                userId: target.owner.userId,
                contentId: target.contentId,
                destinations: target.destinations,
                landingNames: target.landingNames,
                providerCopiesUnchanged: target.providerCopiesUnchanged === true,
                preservedProviders: target.preservedProviders || [],
                dismissed: target.dismissed === true,
                reviewRequired: target.reviewRequired === true
            });
            let dismissal = null;
            const asPrevious = () =>
            {
                if (!receipt || historical || receipt.dismissed) return;
                epoch++;
                clearTimeout(timer);
                busy = false;
                historical = true;
                previous.hidden = false;
                previous.open = false;
                previous.append(section);
                render();
            };
            const render = () =>
            {
                section.hidden = !receipt || receipt.dismissed === true;
                footer.classList.toggle("result-dismissed", receipt?.dismissed === true);
                dismiss.hidden = !canDismiss();
                dismiss.disabled = Boolean(dismissal);
                refresh.disabled = busy;
                refresh.textContent = busy ? "Checking…" : "Check status";
                const states = [receipt?.data?.ticktick, receipt?.data?.notion].filter(requested);
                const active = states.some(state => ["queued", "pending"].includes(state.status));
                const attention = states.some(state => ["failed", "partial", "uncertain"].includes(state.status));
                const complete = receipt?.data && states.every(state => state.status === "synced");
                // A failed status request or exhausted polling budget
                // must not lock the main Save button indefinitely.
                const shouldHoldSave =
                    active && !statusUnavailable && polls <= 12;

                deps.onProgress?.(
                    Boolean(receipt && !historical && shouldHoldSave)
                );
                heading.textContent = statusUnavailable ? "Saved · check sync status" : active ? "Saving page" : attention ? "Saved · some copies need attention" : complete ? "Saved" : "Saved · checking copies…";
                const done = states.filter(state => state.status === "synced").length + 1;
                stepMeta.textContent = active ? `step ${Math.min(done + 1, states.length + 1)} of ${states.length + 1}` : complete && !historical ? "just now" : "";
                heading.append(stepMeta);
                homeLink.hidden = !complete;
                if (receipt?.contentId) homeLink.href = `${globalThis.KNOZO_DASHBOARD_ORIGIN}/web/?content=${encodeURIComponent(receipt.contentId)}`;
                if (!historical && complete) deps.onResult?.(true);
                section.dataset.progress = statusUnavailable ? "unknown" : active ? "pending" : attention ? "attention" : "complete";
                openTickTick.hidden = !KnowviaProviderLinks.ticktick(receipt?.data?.ticktick);
                refresh.hidden = !statusUnavailable && states.every(state => state.status === "synced" || state === receipt?.data?.ticktick && retryable(state));
                const needsReview = states.some(state => state.status === "uncertain");
                const preservedLabels = (receipt?.preservedProviders || []).map(provider => provider === "notion" ? "Notion" : provider === "ticktick" ? "TickTick" : "").filter(Boolean);
                const preservedCopyNote = receipt?.providerCopiesUnchanged && preservedLabels.length ?
                    `Copy updated · ${preservedLabels.join(" and ")} kept.` : "";
                detail.hidden = !notice && !needsReview && !preservedCopyNote;
                if (!notice && !needsReview && preservedCopyNote) detail.textContent = preservedCopyNote;
                for (const provider of ["ticktick", "notion"])
                {
                    const state = receipt?.data?.[provider];
                    const row = document.getElementById(`${provider}SyncRow`);
                    const text = document.getElementById(`${provider}SyncState`);
                    const retry = document.getElementById(`${provider}SyncRetry`);
                    row.hidden = !requested(state);
                    row.dataset.state = state?.status || "unknown";
                    const providerLabel = provider === "notion" ? "Notion" : "TickTick";
                    row.querySelector(".sync-step-name").textContent = state?.status === "synced" ? `Sent to ${providerLabel}` : state?.status === "pending" ? `Sending to ${providerLabel}` : `Send to ${providerLabel}`;
                    row.querySelector(".sync-step-icon").innerHTML = state?.status === "synced" ? '<svg viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-check"/></svg>' : state?.status === "pending" ? '<span class="p13-spinner"></span>' : '<span class="p13-step-dot"></span>';
                    text.textContent = state?.status === "synced" ? receipt?.landingNames?.[provider] || labels.synced : state ? labels[state.status] || "Status unavailable" : "";
                    retry.textContent = "Retry"; retry.setAttribute("aria-label", `Retry ${providerLabel}`);
                    if (provider === "notion")
                    {
                        if (state?.imageStatus === "expired") text.textContent = `${labels.partial} · images expired`;
                        else if (state?.imageStatus === "failed") text.textContent = `${state.textStatus === "synced" ? labels.partial : labels.failed} · images need attention`;
                        else if (state?.imageStatus === "pending" && state?.textStatus === "synced") text.textContent = `${labels.pending} · images`;
                        else if (state?.imageStatus === "uncertain") text.textContent = `${labels.uncertain} · images`;
                    }
                    retry.hidden = !retryable(state) || statusUnavailable;
                    retry.disabled = busy || deps.isBlocked() || cooldown[provider] > Date.now();
                }
                const open = document.getElementById("openConfirmedNotionBtn");
                open.hidden = !requested(receipt?.data?.notion) || receipt?.data?.notion?.status !== "synced" || !safeNotion(receipt?.data?.notion?.pageUrl);
                window.KnowviaV2?.sync(receipt?.data || null);
            };
            const read = async () =>
            {
                if (!receipt || busy || historical && !previous.open) return;
                const operation = epoch,
                    target = receipt;
                if (!await current(target.owner) || operation !== epoch || busy) return;
                clearTimeout(timer);
                busy = true;
                render();
                try
                {
                    const result = await deps.apiFetch(`/content/${target.contentId}/sync-status`,
                    {
                        timeoutMs: 10000
                    });
                    if (operation !== epoch || !await current(target.owner)) return;
                    if (result.data?.contentId !== target.contentId || !result.data?.ticktick || !result.data?.notion) throw new Error("Synchronization status could not be confirmed.");
                    receipt.data = result.data;
                    statusUnavailable = false;
                    notice = "";
                    const needsReview = [result.data.ticktick, result.data.notion].some(state => state.status === "uncertain");
                    detail.textContent = needsReview ? "A copy may already exist. Check the destination before retrying." :
                        "Export status";
                    void persist(target).catch(() => {});
                    const active = [result.data.ticktick, result.data.notion].some(state => ["queued", "pending"].includes(state.status));
                    if (active && polls++ < 12) timer = setTimeout(() => void read(), 1500);
                    else if (active)
                    {
                        notice = "Sync is still pending. Check status later.";
                        detail.textContent = notice;
                    }
                }
                catch (error)
                {
                    if (operation === epoch)
                    {
                        statusUnavailable = true;
                        notice = "Sync status unavailable.";
                        detail.textContent = notice;
                    }
                }
                finally
                {
                    if (operation === epoch)
                    {
                        busy = false;
                        render();
                    }
                }
            };
            const retry = async provider =>
            {
                if (busy || deps.isBlocked() || !retryable(receipt?.data?.[provider]) || statusUnavailable) return;
                const target = receipt,
                    operation = epoch;
                if (!await current(target.owner) || operation !== epoch || busy || deps.isBlocked()) return;
                if (cooldown[provider] > Date.now()) return;
                clearTimeout(timer);
                receipt.data[provider] = {
                    ...receipt.data[provider],
                    status: "pending",
                    retryable: false,
                    ...(provider === "notion" && receipt.data[provider].imageStatus ? { imageStatus: "pending" } : {})
                };
                busy = true;
                render();
                try
                {
                    const path = provider === "notion" ? `/integrations/notion/sync/${target.contentId}` : `/content/${target.contentId}/sync/ticktick`;
                    await deps.apiFetch(path,
                    {
                        method: "POST",
                        timeoutMs: 75000
                    });
                }
                catch (error)
                {
                    if (operation === epoch)
                    {
                        notice = `${provider === "notion" ? "Notion" : "TickTick"} retry could not be confirmed. Check status before retrying.`;
                        detail.textContent = notice;
                        if (error.status === 429)
                        {
                            cooldown[provider] = Date.now() + Math.min(3600, Math.max(1, error.retryAfter || 5)) * 1000;
                            const cooldownTimer = setTimeout(() =>
                            {
                                cooldownTimers.delete(cooldownTimer);
                                render();
                            }, cooldown[provider] - Date.now() + 30);
                            cooldownTimers.add(cooldownTimer);
                        }
                    }
                }
                finally
                {
                    if (operation === epoch)
                    {
                        busy = false;
                        polls = 0;
                        render();
                        await read();
                    }
                }
            };
            refresh.addEventListener("click", () =>
            {
                if (receipt?.dismissed)
                {
                    receipt.dismissed = false;
                    receipt.reviewRequired = false;
                    dismissal?.animation?.cancel();
                    void persist(receipt).catch(() => {});
                }
                polls = 0;
                void read();
            });
            const dismissResult = async () =>
            {
                if (dismissal || section.hidden || !canDismiss()) return;
                const target = receipt;
                if (!await current(target.owner) || target !== receipt || dismissal || !canDismiss()) return;
                const operation = {};
                dismissal = operation;
                dismiss.disabled = true;
                target.dismissed = true;
                target.reviewRequired = [target.data.ticktick, target.data.notion].filter(requested)
                    .some(state => ["failed", "partial", "uncertain"].includes(state.status) ||
                        [state.textStatus, state.imageStatus].some(status => ["failed", "partial", "uncertain", "expired"].includes(status)));
                try
                {
                    await persist(target);
                    const stored = await deps.readLocal(KEY);
                    if (stored?.userId !== target.owner.userId || stored.contentId !== target.contentId || stored.dismissed !== true)
                        throw new Error("Dismissal was not persisted.");
                }
                catch
                {
                    target.dismissed = false;
                    if (target === receipt) { notice = "Could not dismiss this result. Try again."; detail.textContent = notice; }
                    if (dismissal === operation) dismissal = null;
                    render();
                    return;
                }
                if (!matchMedia("(prefers-reduced-motion: reduce)").matches && target === receipt)
                {
                    operation.animation = section.animate([{ opacity: 1 }, { opacity: 0, transform: "translateY(3px)" }], { duration: 120, easing: "ease-out" });
                    await operation.animation.finished.catch(() => {});
                }
                if (dismissal === operation) dismissal = null;
                if (target !== receipt || !target.dismissed) return;
                previous.open = false;
                previous.hidden = !target.reviewRequired;
                render();
                const save = document.getElementById("saveArticleBtn");
                (save.disabled ? document.getElementById("title") : save).focus({ preventScroll: true });
            };
            dismiss.addEventListener("click", () => void dismissResult());
            document.addEventListener("keydown", event =>
            {
                if (event.key !== "Escape" || event.defaultPrevented || section.hidden || !canDismiss() ||
                    document.querySelector('dialog[open], [aria-expanded="true"]')) return;
                event.preventDefault();
                void dismissResult();
            });
            openTickTick.addEventListener("click", () =>
            {
                const url = KnowviaProviderLinks.ticktick(receipt?.data?.ticktick);
                if (!url) return;
                void chrome.tabs.create({ url }).catch(() =>
                {
                    notice = "Could not open TickTick.";
                    detail.textContent = notice;
                    render();
                });
            });
            for (const provider of ["ticktick", "notion"]) document.getElementById(`${provider}SyncRetry`).addEventListener("click", () => void retry(provider));
            document.getElementById("openConfirmedNotionBtn").addEventListener("click", () =>
            {
                const url = receipt?.data?.notion?.status === "synced" && safeNotion(receipt.data.notion.pageUrl);
                if (url) chrome.tabs.create(
                {
                    url
                }).catch(() =>
                {
                    notice = "Could not open Notion. Try again.";
                    detail.textContent = notice;
                    render();
                });
            });
            previous.addEventListener("toggle", () =>
            {
                // Collapsing a dismissed result is presentation only; it must
                // not interrupt any existing read-only status work.
                if (receipt?.dismissed && !previous.open) return;
                if (receipt?.dismissed && previous.open)
                {
                    receipt.dismissed = false;
                    receipt.reviewRequired = false;
                    historical = true;
                    previous.append(section);
                    void persist(receipt).catch(() => {});
                    render();
                    polls = 0;
                    void read();
                    return;
                }
                if (!historical) return;
                if (previous.open) { polls = 0; void read(); }
                else clearTimeout(timer);
            });
            window.addEventListener("pagehide", () =>
            {
                epoch++;
                dismissal?.animation?.cancel();
                clearTimeout(timer);
                for (const timeout of cooldownTimers) clearTimeout(timeout);
                cooldownTimers.clear();
            });
            return {
                previous: asPrevious,
                async saved(contentId, destinations, initialStatus = null, landingNames = {}, options = {})
                {
                    if (!/^[a-f0-9]{24}$/i.test(contentId)) return;
                    const operation = ++epoch;
                    const owner = await deps.getOwner();
                    if (operation !== epoch || !owner.isSignedIn) return;
                    clearTimeout(timer);
                    busy = false;
                    polls = 0;
                    statusUnavailable = false;
                    notice = "";
                    historical = false;
                    dismissal?.animation?.cancel();
                    dismissal = null;
                    previous.hidden = true;
                    previous.open = false;
                    footer.append(section);
                    receipt = {
                        contentId,
                        owner,
                        destinations,
                        landingNames,
                        providerCopiesUnchanged: options.providerCopiesUnchanged === true,
                        preservedProviders: Array.isArray(options.preservedProviders) ? options.preservedProviders : [],
                        data: destinations ? Object.fromEntries(["ticktick", "notion"].map(provider => [provider, {
                            requested: Boolean(destinations[provider]?.enabled),
                            status: destinations[provider]?.enabled ? "queued" : "not_requested",
                            retryable: false
                        }])) : null
                    };
                    if (initialStatus?.contentId === contentId && initialStatus.ticktick && initialStatus.notion)
                        receipt.data = initialStatus;
                    detail.textContent = "Checking sync status…";
                    render();
                    void persist(receipt).catch(() => {});
                    if (Object.values(receipt.data || {}).some(requested))
                    {
                        void read();
                    }
                },
                async restore()
                {
                    const stored = await deps.readLocal(KEY),
                        owner = await deps.getOwner();
                    if (receipt || !owner.isSignedIn || stored?.userId !== owner.userId || !/^[a-f0-9]{24}$/i.test(stored.contentId)) return;
                    receipt = { contentId: stored.contentId, owner, destinations: stored.destinations, landingNames: stored.landingNames,
                        providerCopiesUnchanged: stored.providerCopiesUnchanged === true,
                        preservedProviders: Array.isArray(stored.preservedProviders) ? stored.preservedProviders : [], data: null,
                        dismissed: stored.dismissed === true, reviewRequired: stored.reviewRequired === true };
                    if (receipt.dismissed)
                    {
                        historical = true;
                        previous.hidden = !receipt.reviewRequired;
                        previous.open = false;
                        previous.append(section);
                        render();
                    }
                    else asPrevious();
                },
                reset()
                {
                    epoch++;
                    dismissal?.animation?.cancel();
                    dismissal = null;
                    clearTimeout(timer);
                    receipt = null;
                    historical = false;
                    notice = "";
                    previous.hidden = true;
                    previous.open = false;
                    footer.append(section);
                    statusUnavailable = false;
                    busy = false;
                    render();
                }
            };
        }
    };
})();
