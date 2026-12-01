(function () {
if (window.__knozoBooted) return;
window.__knozoBooted = true;

"use strict";

const byId = id => document.getElementById(id);
const dates = new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric" });
let csrfToken = null;
let accountLoaded = false;
let busy = false;
let records = [];
let activeSource = "";
let activeDestination = "";
let lastDestinations = {};
let selectedId = null;
let readerEpoch = 0;
let readerController = null;
let lastReaderButton = null;
const PAGE_LIMIT = 20;
const FAVICONS_ENABLED = true;
const faviconUrl = host => "https://www.google.com/s2/favicons?domain=" + encodeURIComponent(host) + "&sz=64";
let pageNumber = 1;
let requestedPage = 1;
let totalPages = 0;
let totalRecords = null;
let pageLoaded = false;
let searchMode = false;
let searchPending = false;
let searchQuery = "";
let searchRecords = [];
let searchHasMore = false;
let searchHybrid = false;

function paintSemanticUsage(data) {
    const target = byId("semantic-status");
    if (!target) return;
    target.replaceChildren();
    const count = data?.usage?.semantic || (window.KnozoPlan?.semanticEnabled ? window.KnozoPlan.usage.semantic : null);
    if (data?.usage?.semantic && window.KnozoPlan) window.KnozoPlan.usage.semantic = data.usage.semantic;
    const badge = byId("search-mode-badge");
    if (badge) badge.hidden = data ? data.searchMode !== "hybrid" : !window.KnozoPlan?.semanticEnabled || !count || count.used >= count.limit;
    if (data?.note) {
        target.append(document.createTextNode(data.note));
        if (count?.window === "week") {
            const link = element("a", "", " Get 200 a day with Pro");
            link.href = "#plan";
            target.append(link);
        }
    } else if (count && Number.isFinite(count.used) && Number.isFinite(count.limit)) {
        target.textContent = `Meaning searches: ${count.used} of ${count.limit} used ${count.window === "week" ? "this week" : "today"}`;
    }
    target.hidden = !target.textContent;
}

let searchTimer = null;
let searchController = null;
let libraryController = null;
let viewEpoch = 0;
let currentView = "home";
let homeEpoch = 0;
let askEpoch = 0;
let libraryStarted = false;
let lastLibraryLoadAt = 0;
let homeMode = "search";

const viewLabels = {
    home: "Home",
    library: "Library",
    picks: "Weekly picks",
    plan: "Plan",
    settings: "Settings"
};

const viewIds = {
    home: "home",
    library: "library",
    picks: "weekly-picks",
    plan: "plan-page",
    settings: "settings-page"
};

function locationView() {
    return Object.hasOwn(viewIds, location.hash.slice(1)) ? location.hash.slice(1) : "home";
}

function showView(view, fromHistory = false)
{
    if (!Object.hasOwn(viewIds, view)) view = "home";
    const currentViewBefore = currentView;
    currentView = view;
    byId("home").hidden = view !== "home";
    byId("library").hidden = view !== "library";

    for (const [key, id] of Object.entries(viewIds)) byId(id).hidden = key !== view;

    for (const key of ["picks", "plan", "settings"]) {
        byId("nav-" + key).classList.toggle("active", key === view);
        byId("nav-" + key).setAttribute("aria-current", key === view ? "page" : "false");
    }

    document.body.classList.remove("navigation-open");
    byId("nav-menu").setAttribute("aria-expanded", "false");
    byId("nav-menu").setAttribute("aria-label", "Open navigation");

    if (window.innerWidth <= 650 && byId("sidebar-nav").contains(document.activeElement)) byId("nav-menu").focus();

    byId("sidebar-nav").inert = window.innerWidth <= 650;
    byId("feedback").hidden = true;
    byId("nav-home").classList.toggle("active", view === "home");
    byId("nav-home").setAttribute("aria-current", view === "home" ? "page" : "false");
    byId("all-saves").classList.toggle("active", view === "library" && !activeSource);
    byId("all-saves").setAttribute("aria-current", view === "library" ? "page" : "false");

    document.querySelector(".breadcrumb use").setAttribute("href", ({
        home: "#i-home",
        library: "#i-library",
        picks: "#i-sparkle",
        plan: "#i-card",
        settings: "#i-gear"
    })[view]);

    closeSources();
    byId("crumb-current").textContent = viewLabels[view];
    document.title = viewLabels[view] + " · Knozo";
    mobileReader(view === "library" && !byId("reader").hidden);

    if (!fromHistory && view !== currentViewBefore)
        history.pushState({ view }, "", view === "home" ? "/web/" : "/web/#" + view);

    window.dispatchEvent(new CustomEvent("knozo:view", { detail: { view } }));
}

window.addEventListener("popstate", event =>
{
    const view = Object.hasOwn(viewIds, event.state?.view) ? event.state.view : locationView();
    if (view === currentView) return;

    if (view === "library") {
        showView("library", true);
        void ensureLibrary();
    }
    else {
        showView(view, true);
        if (["home", "picks"].includes(view)) void fetchHome();
    }
});

async function ensureLibrary()
{
    if (busy) return;

    if (!libraryStarted)
    {
        libraryStarted = true;
        await load(1);
        return;
    }

    // A library opened a while ago can miss saves made since; reload it in
    // place and refresh the sidebar counts instead of waiting for a manual
    // refresh or a visit to home.
    if (Date.now() - lastLibraryLoadAt > 30000)
    {
        await load(requestedPage || pageNumber || 1);
        void refreshDestinations();
    }
}

async function openFromHome(id)
{
    showView("library");
    await ensureLibrary();
    void openReader(id);
}

function searchFromHome(query)
{
    showView("library");
    byId("search").value = query;
    scheduleSearch();
}

function daypartLabel()
{
    const now = new Date();
    const day = now.toLocaleDateString("en-US", { weekday: "long" }).toUpperCase();
    const hour = now.getHours();
    const part = hour < 5 ? "NIGHT" : hour < 12 ? "MORNING" : hour < 17 ? "AFTERNOON" : hour < 21 ? "EVENING" : "NIGHT";
    return day + " " + part;
}

function fallbackNode()
{
    return element("span", "favicon-fallback");
}

function faviconNode(host)
{
    if (!FAVICONS_ENABLED || typeof host !== "string" || !host || host === "No source link" || !/^[a-z0-9.-]+$/iu.test(host))
    {
        return fallbackNode();
    }

    const img = document.createElement("img");
    img.className = "favicon";
    img.alt = "";
    img.width = 20;
    img.height = 20;
    img.loading = "lazy";
    img.decoding = "async";
    img.referrerPolicy = "no-referrer";

    const fallback = () =>
    {
        if (img.isConnected) img.replaceWith(fallbackNode());
    };

    img.addEventListener("error", fallback, { once: true });

    img.addEventListener("load", () =>
    {
        if (img.naturalWidth < 8 || img.naturalHeight < 8) fallback();
    }, { once: true });

    img.src = faviconUrl(host);

    return img;
}

function groupLabel(createdAt, now = new Date())
{
    if (createdAt === null || createdAt === undefined || !Number.isFinite(new Date(createdAt).getTime())) return "UNDATED";

    const date = new Date(createdAt);
    const daysAgo = Math.floor((now.getTime() - date.getTime()) / 86400000);

    if (daysAgo >= 0 && daysAgo <= 7) return "THIS WEEK";
    if (daysAgo >= 8 && daysAgo <= 14) return "LAST WEEK";
    if (daysAgo >= 15 && date.getFullYear() === now.getFullYear() && date.getMonth() === now.getMonth()) return "EARLIER THIS MONTH";

    return new Intl.DateTimeFormat("en", { month: "long", year: "numeric" }).format(date).toUpperCase();
}

function relativeSavedDate(value, now = new Date())
{
    if (!validDate(value)) return null;

    const date = new Date(value);
    const days = Math.round((date.getTime() - now.getTime()) / 86400000);

    if (Math.abs(date.getTime() - now.getTime()) < 14 * 86400000)
    {
        return new Intl.RelativeTimeFormat("en", { numeric: "auto" }).format(days, "day");
    }

    return savedDate(value);
}

function homeCard(item)
{
    const row = element("li", "home-row");
    const main = element("div", "home-row-main");
    const title = element("h3", "home-item-title");
    const button = element("button", "home-title-button", displayTitle(item));

    button.type = "button";
    button.dir = "auto";
    button.addEventListener("click", () => void openFromHome(item.id));
    title.append(button);

    const metaParts = [sourceName(item)];

    if (Number.isFinite(item.readingMinutes) && item.readingMinutes >= 1)
    {
        metaParts.push(`${Math.ceil(item.readingMinutes)} min read`);
    }

    main.append(title, element("p", "home-row-meta", metaParts.join(" · ")));

    const actions = element("div", "home-row-actions");
    const read = element("button", "read-link", "Read");

    read.type = "button";
    read.addEventListener("click", () => void openFromHome(item.id));
    actions.append(read);

    const url = safeUrl(item.url);

    if (url)
    {
        const link = element("a", "source-link");

        link.href = url.href;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.setAttribute("aria-label", "Open source: " + displayTitle(item));
        link.append(icon("arrow"));

        link.addEventListener("click", () => void request("picks/" + encodeURIComponent(item.id) + "/opened", {
            method: "POST",
            headers: { "X-CSRF-Token": csrfToken }
        }).catch(() => {}));

        actions.append(link);
    }

    row.append(main, actions);

    return row;
}

function revisitCard(item)
{
    const card = element("button", "revisit-card");
    card.type = "button";
    card.addEventListener("click", () => void openFromHome(item.id));

    const text = element("div", "revisit-text");
    const meta = [sourceName(item)];

    if (Number.isFinite(item.readingMinutes) && item.readingMinutes >= 1)
    {
        meta.push(`${Math.ceil(item.readingMinutes)} min read`);
    }

    text.append(element("span", "pick-domain", meta.join(" · ")));

    const reason = typeof item.reason === "string" && item.reason.trim()
        ? item.reason
        : "Saved " + savedDate(item.createdAt);

    text.append(
        element("span", "pick-reason", reason),
        element("strong", "", displayTitle(item))
    );

    if (typeof item.summary === "string" && item.summary.trim())
    {
        text.append(element("span", "pick-summary", item.summary.trim()));
    }

    card.append(text, element("span", "read-now", "Read now"));

    return card;
}

function renderDestinations(destinations)
{
    lastDestinations = destinations;

    const list = byId("destinations-list");
    list.replaceChildren();

    const all = byId("dest-all");

    if (all)
    {
        all.setAttribute("aria-pressed", String(activeDestination === ""));
        all.classList.toggle("active", activeDestination === "");
    }

    for (const row of [
        { key: "notion", label: "Notion", icon: "notion" },
        { key: "ticktick", label: "TickTick", icon: "ticktick" }
    ])
    {
        const info = destinations[row.key] || {};
        const connected = info.connected === true;

        const item = element("button", "nav-item nav-destination" + (connected ? "" : " dim"));

        item.type = "button";
        item.disabled = !connected;
        item.setAttribute("aria-pressed", String(activeDestination === row.key));
        item.classList.toggle("active", activeDestination === row.key);
        item.append(icon(row.icon), element("span", "", row.label));

        if (connected && Number.isSafeInteger(info.count))
            item.append(element("span", "nav-count", String(info.count)));
        else
            item.append(element("span", "destination-state", connected ? "Connected" : "Not connected"));

        if (connected)
            item.addEventListener("click", () => setDestinationFilter(activeDestination === row.key ? "" : row.key));

        list.append(item);
    }
}

function setDestinationFilter(key)
{
    if (activeDestination === key) return;

    activeDestination = key;

    renderDestinations(lastDestinations);

    byId("search").value = "";
    searchMode = false;
    searchPending = false;
    searchQuery = "";
    activeSource = "";
    searchHybrid = false;

    paintSemanticUsage(null);

    if (currentView !== "library") showView("library");

    libraryStarted = true;

    void load(1);
}

function renderHome(data)
{
    const total = Number.isSafeInteger(data.total) ? data.total : 0;

    byId("nav-count").textContent = String(total);
    byId("home-total").textContent = `${total} saves in your library ·`;
    byId("home-total").hidden = total === 0;
    byId("home-library-line").hidden = total === 0;
    byId("home-daypart").textContent = daypartLabel();

    const chips = byId("home-chips");
    chips.replaceChildren();

    for (const tag of Array.isArray(data.tags) ? data.tags.slice(0, 6) : [])
    {
        const chip = element("button", "chip tag-chip", tag);
        chip.type = "button";
        chip.addEventListener("click", () => searchFromHome(tag));
        chips.append(chip);
    }

    const recent = Array.isArray(data.recent) ? data.recent.slice(0, 3) : [];

    byId("home-recent-section").hidden = recent.length === 0;

    const grid = byId("home-recent");
    grid.replaceChildren();

    for (const item of recent) grid.append(homeCard(item));

    // Weekly.js owns the deterministic unread picks; do not flash legacy random suggestions.
    const revisit = [];

    byId("home-revisit-section").hidden = false;

    const list = byId("home-revisit");

    list.replaceChildren();

    for (const item of revisit) list.append(revisitCard(item));

    if (!revisit.length)
        list.append(element("p", "picks-empty", "Nothing waiting. Save something and it will show up here."));

    byId("weekly-picks-list").replaceChildren(...revisit.map(revisitCard));
    byId("weekly-picks-empty").hidden = revisit.length > 0;
    byId("home-empty").hidden = total !== 0;

    renderDestinations(data.destinations || {});

    window.dispatchEvent(new Event("knozo:home"));
}

async function refreshDestinations()
{
    try
    {
        const result = await request("home");

        if (!result || !result.data || typeof result.data !== "object") return;

        if (Number.isSafeInteger(result.data.total))
            byId("nav-count").textContent = String(result.data.total);

        renderDestinations(result.data.destinations || {});
    }
    catch {
        /* Sidebar counts keep their last values; the next home visit refreshes them. */
    }
}

async function fetchHome()
{
    const epoch = ++homeEpoch;

    try
    {
        const result = await request("home");

        if (epoch !== homeEpoch) return;

        if (!result) {
            signedOut();
            return;
        }

        try {
            renderHome(result.data || {});
        }
        catch (renderError) {
            console.error("Knozo home render failed", renderError);
            feedback("Home could not be shown. Refresh the page to try again.");
        }
    }
    catch (error)
    {
        console.error("Knozo home request failed", {
            status: Number.isInteger(error?.status) ? error.status : null,
            name: typeof error?.name === "string" ? error.name : "Error",
            message: typeof error?.message === "string" ? error.message.slice(0, 200) : "Unknown error"
        });

        if (epoch === homeEpoch)
        {
            feedback("We couldn't open Home. Open Library or try again.");
            byId("retry").hidden = false;
        }
    }
    finally {
        if (epoch === homeEpoch) byId("loading").hidden = true;
    }
}

function cancelViewRequest()
{
    ++viewEpoch;

    clearTimeout(searchTimer);

    searchController?.abort();
    libraryController?.abort();
}

function icon(name)
{
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");

    svg.setAttribute("aria-hidden", "true");

    const use = document.createElementNS(svg.namespaceURI, "use");

    use.setAttribute("href", "#i-" + name);

    svg.append(use);

    return svg;
}

function element(tag, className, text)
{
    const node = document.createElement(tag);

    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;

    return node;
}

function feedback(message)
{
    byId("feedback").textContent = message;
    byId("feedback").hidden = !message;
}

function safeUrl(value)
{
    try
    {
        const url = new URL(value);

        return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password ? url : null;
    }
    catch {
        return null;
    }
}

const sourceName = item => safeUrl(item.url)?.hostname.replace(/^www\./, "") || "No source link";

function displayTitle(item)
{
    const title = typeof item.title === "string" ? item.title.trim() : "";

    if (!title || safeUrl(title))
        return safeUrl(item.url) ? "Saved from " + sourceName(item) : "Saved article";

    return title;
}

const validDate = value => value && Number.isFinite(new Date(value).getTime());
const savedDate = value => validDate(value) ? dates.format(new Date(value)) : "Date unavailable";

function mobileReader(active)
{
    const modal = active && matchMedia("(max-width: 900px)").matches;
    if (modal) closeSources();

    byId("reader").setAttribute("role", modal ? "dialog" : "complementary");

    if (modal)
        byId("reader").setAttribute("aria-modal", "true");
    else
        byId("reader").removeAttribute("aria-modal");

    for (const node of document.querySelectorAll(".sidebar,.topbar,.library-heading,.library-controls-row,.library-toolbar,#sources-section,.collection-heading,.collection,footer"))
        node.inert = modal;
}

function clearReader()
{
    window.dispatchEvent(new Event('knozo:reader-close'));

    ++readerEpoch;

    readerController?.abort();
    readerController = null;

    selectedId = null;

    byId("reader").hidden = true;
    byId("reader-body").hidden = true;

    for (const id of ["reader-title", "reader-domain", "reader-meta", "reader-text", "reader-summary"])
        byId(id).textContent = "";

    byId("reader-tags").replaceChildren();
    byId("reader-source").removeAttribute("href");
    byId("reader-source").hidden = true;

    mobileReader(false);

    for (const row of byId("items").children) {
        row.classList.remove("selected");
        row.querySelector(".item-title button")?.setAttribute("aria-expanded", "false");
    }
}

function signedOut()
{
    byId("loading").hidden = true;

    cancelViewRequest();

    ++askEpoch;

    byId("ask-answer").hidden = true;
    byId("ask-loading").hidden = true;
    byId("ask-text").textContent = "";
    byId("ask-sources").replaceChildren();
    byId("ask-sources").hidden = true;
    byId("ask-empty").hidden = true;
    byId("home-ask-send").disabled = false;

    searchMode = false;
    searchPending = false;
    searchQuery = "";
    searchRecords = [];
    busy = false;

    byId("loading").hidden = true;

    csrfToken = null;
    records = [];
    activeSource = "";
    activeDestination = "";
    pageNumber = 1;
    requestedPage = 1;
    totalPages = 0;
    totalRecords = null;
    pageLoaded = false;

    clearReader();

    byId("items").replaceChildren();
    byId("source-filters").replaceChildren();
    byId("search").value = "";
    closeSources();
    updateSourceCount(0);
    byId("nav-count").textContent = "-";
    byId("library").hidden = true;
    byId("home").hidden = true;

    for (const id of Object.values(viewIds))
        byId(id).hidden = true;

    byId("weekly-picks-list").replaceChildren();

    homeMode = "search";

    byId("home-title").textContent = "What are you looking for?";
    byId("home-search").hidden = false;
    byId("home-ask").hidden = true;
    byId("home-search").placeholder = "Search your library by words or meaning";
    byId("home-ask").placeholder = "Ask a question about your saved articles";
    byId("home-ask-send").hidden = false;
    byId("home-ask-send").textContent = "Search";
    byId("home-mode-search").setAttribute("aria-pressed", "true");
    byId("home-mode-ask").setAttribute("aria-pressed", "false");

    byId("home-library-line").hidden = true;
    byId("home-total").hidden = true;
    byId("home-total").textContent = "";

    byId("settings-account-name").textContent = "Sign in to view your account.";
    byId("settings-account-email").textContent = '';
    byId("settings-avatar").textContent = '';
    byId("settings-plan-badge").hidden = true;
    byId("settings-notion-pill").hidden = byId("settings-ticktick-pill").hidden = true;

    byId("home-recent").replaceChildren();
    byId("home-revisit").replaceChildren();
    byId("home-chips").replaceChildren();
    byId("destinations-list").replaceChildren();

    currentView = "home";
    libraryStarted = false;

    byId("logout").hidden = true;
    byId("connection-label").hidden = true;
    byId("account").hidden = true;

    accountLoaded = false;

    byId("welcome").hidden = false;

    updatePagination();
}

function updatePagination()
{
    byId("pagination").hidden = searchMode;
    byId("clear-search").hidden = !searchMode;
    byId("sort").disabled = searchMode;
    byId("sort-control").hidden = searchMode;
    byId("search-order").hidden = !searchMode;

    byId("previous-page").disabled = searchMode || busy || !pageLoaded || totalRecords === 0 || pageNumber <= 1;
    byId("next-page").disabled = searchMode || busy || !pageLoaded || pageNumber >= totalPages;
    byId("first-page").disabled = busy;

    byId("page-status").textContent = busy
        ? "Loading page " + requestedPage + "…"
        : !pageLoaded
            ? "Page unavailable"
            : totalRecords === 0
                ? "No pages"
                : pageNumber > totalPages
                    ? "Page out of range · " + totalPages + " available"
                    : "Page " + pageNumber + " of " + totalPages;

    byId("items").setAttribute("aria-busy", String(busy || searchPending));
}

async function loadAccount()
{
    if (accountLoaded) return;

    accountLoaded = true;

    const box = byId("account");

    try
    {
        const me = await request("me");

        if (byId("logout").hidden) return;

        const name = me && typeof me.data.name === "string" ? me.data.name : "";
        const email = me && typeof me.data.email === "string" ? me.data.email : "";
        const label = name || email;

        if (!label) {
            box.hidden = true;
            return;
        }

        byId("account-avatar").textContent = Array.from(label)[0].toLocaleUpperCase();
        byId("account-name").textContent = label;
        byId("settings-account-name").textContent = name;
        byId("settings-account-email").textContent = email;
        byId("settings-avatar").textContent = Array.from(name.trim())[0]?.toLocaleUpperCase() || '';
        byId("account-email").textContent = name ? email : "";
        byId("account-email").hidden = !(name && email);

        box.title = email || name;
        box.hidden = false;
    }
    catch {
        accountLoaded = false;
        box.hidden = true;
    }
}

async function request(path, options = {})
{
    const response = await fetch("/web/api/" + path, {
        ...options,
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error"
    });

    if (response.status === 401) return null;

    const result = await response.json().catch(() => null);

    if (!response.ok)
    {
        const message = typeof result?.message === "string"
            ? result.message
            : `Request failed (${response.status})`;

        throw Object.assign(new Error(message), {
            status: response.status,
            code: result?.code
        });
    }

    if (!result || result.status !== "success")
        throw new Error("Invalid response");

    return result;
}

function closeSources()
{
    byId("sources-section").hidden = true;
    byId("sources-toggle").setAttribute("aria-expanded", "false");
}

function updateSourceCount(count)
{
    byId("source-count").textContent = String(count);
    byId("sources-toggle-count").textContent = String(count);
    byId("sources-toggle").disabled = count === 0;
    if (!count) closeSources();
}

byId("sources-toggle").addEventListener("click", () => {
    const panel = byId("sources-section");
    const open = panel.hidden && !byId("sources-toggle").disabled;
    panel.hidden = !open;
    byId("sources-toggle").setAttribute("aria-expanded", String(open));
});

document.addEventListener("click", event => {
    if (!byId("sources-section").contains(event.target) && !byId("sources-toggle").contains(event.target)) closeSources();
});

document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !byId("sources-section").hidden) {
        closeSources();
        byId("sources-toggle").focus();
    }
});

function buildSources()
{
    byId("source-filters").replaceChildren();

    const counts = new Map();

    for (const item of searchMode ? searchRecords : records)
        counts.set(sourceName(item), (counts.get(sourceName(item)) || 0) + 1);

    updateSourceCount(counts.size);

    for (const [source, count] of [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])))
    {
        const button = element("button", "source-button");

        button.dataset.source = source;
        button.setAttribute("aria-pressed", String(activeSource === source));
        button.classList.toggle("active", activeSource === source);

        button.append(
            icon("globe"),
            element("span", "source-name", source),
            element("span", "source-number", String(count))
        );

        button.addEventListener("click", () => {
            activeSource = activeSource === source ? "" : source;
            closeSources();
            byId("sources-toggle").focus();

            clearReader();
            buildSources();
            renderItems();
        });

        byId("source-filters").append(button);
    }

    byId("all-saves").classList.toggle("active", currentView === "library" && !activeSource);
}

function renderItems()
{
    const base = searchMode ? searchRecords : records;

    const filtered = base.filter(item => !activeSource || sourceName(item) === activeSource);

    const mode = byId("sort").value;

    if (!searchMode) filtered.sort((a, b) =>
    {
        if (mode === "title")
            return displayTitle(a).localeCompare(displayTitle(b));

        const order = (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0);

        return mode === "oldest" ? -order : order;
    });

    const list = byId("items");

    list.replaceChildren();

    const groupByTime = !searchMode && mode === "newest";

    let previousGroup = null;

    for (const item of filtered)
    {
        if (groupByTime)
        {
            const label = groupLabel(item.createdAt);

            if (label !== previousGroup)
            {
                const group = element("li", "group-label", label);

                group.setAttribute("role", "presentation");
                list.append(group);

                previousGroup = label;
            }
        }

        const row = element("li", "saved-item");

        row.classList.toggle("selected", item.id === selectedId);
        row.dataset.contentId = item.id;

        const host = sourceName(item);
        const source = element("div", "card-source");

        if (host !== "No source link")
            source.append(faviconNode(host));

        const sourceMeta = element("div", "card-source-meta");
        const metaParts = [];

        if (Number.isFinite(item.readingMinutes) && item.readingMinutes >= 1)
        {
            metaParts.push(`${Math.ceil(item.readingMinutes)} min read`);
        }

        for (let index = 0; index < metaParts.length; index++)
        {
            if (index)
                sourceMeta.append(document.createTextNode(" · "));

            sourceMeta.append(document.createTextNode(metaParts[index]));
        }

        const relative = relativeSavedDate(item.createdAt);

        if (relative)
        {
            if (metaParts.length)
                sourceMeta.append(document.createTextNode(" · "));

            const date = element("time", "", relative);

            date.dateTime = new Date(item.createdAt).toISOString();
            date.title = new Date(item.createdAt).toLocaleString();

            sourceMeta.append(date);
        }

        source.append(sourceMeta);

        const title = element("h2", "item-title");

        const button = element("button", "", displayTitle(item));

        button.type = "button";
        button.dir = "auto";
        button.setAttribute("aria-controls", "reader");
        button.setAttribute("aria-expanded", String(item.id === selectedId));

        button.addEventListener("click", () =>
        {
            lastReaderButton = button;
            void openReader(item.id);
        });

        title.append(button);

        const content = element("div", "card-content");

        content.append(source, title);

        if (searchMode)
        {
            if (item.excerpt)
            {
                const excerpt = element("p", "item-excerpt", item.excerpt);

                excerpt.dir = "auto";

                content.append(excerpt);
            }

            content.append(
                element(
                    "span",
                    "match-badge",
                    item.matchType === "meaning" ? "Meaning match" : "Word match"
                )
            );
        }
        else if (typeof item.summary === "string" && item.summary.trim())
        {
            const summary = element("p", "item-summary", item.summary.trim());

            summary.dir = "auto";

            content.append(summary);
        }

        const footer = element("div", "card-footer");
        const read = element("button", "read-link", "Read");

        read.type = "button";

        read.addEventListener("click", () =>
        {
            lastReaderButton = button;
            void openReader(item.id);
        });

        const footerMeta = element("div", "card-footer-meta");
        const sent = [];

        if (item.synced?.notion === true)
            sent.push("Sent to Notion");

        if (item.synced?.ticktick === true)
            sent.push("Sent to TickTick");

        if (sent.length)
            footerMeta.append(element("span", "sync-status", sent.join(" and ")));

        const url = safeUrl(item.url);

        if (url)
        {
            const link = element("a", "source-link");

            link.href = url.href;
            link.target = "_blank";
            link.rel = "noopener noreferrer";
            link.setAttribute("aria-label", "Open source: " + displayTitle(item));
            link.append(icon("arrow"));

            footerMeta.append(link);
        }

        footer.append(read, footerMeta);

        row.append(content, footer);

        row.addEventListener("click", event =>
        {
            if (event.target.closest("a, button")) return;

            lastReaderButton = button;
            void openReader(item.id);
        });

        list.append(row);
    }

    byId("visible-count").textContent = String(filtered.length);

    byId("collection-title").firstChild.textContent = activeSource ||
        (searchMode
            ? "Search results "
            : activeDestination
                ? (activeDestination === "notion" ? "Notion saves " : "TickTick saves ")
                : "Page items ");

    byId("collection-note").textContent = searchMode
        ? (searchPending
            ? "Searching your library…"
            : (searchHybrid ? "Words + meaning: “" : "Words: “") + searchQuery + "”")
        : (activeDestination
            ? "Synced to " + (activeDestination === "notion" ? "Notion" : "TickTick")
            : "On this page");

    byId("search-order").textContent = searchHybrid ? "Best matches first" : "Best word matches";


    byId("empty").hidden = searchMode || !pageLoaded || totalRecords !== 0;

    byId("out-of-range").hidden = searchMode || !pageLoaded || totalRecords === 0 || records.length !== 0;

    byId("no-results").hidden = searchMode
        ? searchPending || filtered.length !== 0
        : records.length === 0 || filtered.length !== 0;

    byId("no-results-message").textContent = searchMode
        ? "Nothing found. Try different words."
        : "Try a different source.";

    byId("page-note").hidden = searchMode
        ? searchPending || searchRecords.length === 0
        : records.length === 0;

    byId("page-note").textContent = searchMode
        ? (searchHasMore
            ? "Showing the first " + searchRecords.length + " matches. More matches exist; refine your keywords."
            : searchRecords.length + " matches returned.")
        : records.length
            ? "Showing " + ((pageNumber - 1) * PAGE_LIMIT + 1) + "–" +
                ((pageNumber - 1) * PAGE_LIMIT + records.length) +
                " of " + totalRecords + " saves. Source filters apply to this page only."
            : "";

    if (selectedId && !filtered.some(item => item.id === selectedId))
        clearReader();
}

async function openReader(id)
{
    clearReader();

    selectedId = id;

    const epoch = readerEpoch;

    readerController = new AbortController();

    byId("reader").hidden = false;
    byId("reader-loading").hidden = false;
    byId("reader-error").hidden = true;

    for (const row of byId("items").children) {
        const selected = row.dataset.contentId === id;

        row.classList.toggle("selected", selected);
        row.querySelector(".item-title button")?.setAttribute("aria-expanded", String(selected));
    }

    mobileReader(true);

    if (matchMedia("(max-width: 900px)").matches)
        byId("reader-close").focus();

    try
    {
        const result = await request("contents/" + encodeURIComponent(id), {
            signal: readerController.signal
        });

        if (epoch !== readerEpoch) return;

        if (!result) {
            signedOut();
            return;
        }

        const item = result.data;

        if (!item || item.id !== id)
            throw new Error("Mismatched save");

        const url = safeUrl(item.url);

        byId("reader-title").textContent = displayTitle(item);
        byId("reader-domain").textContent = sourceName(item);
        byId("reader-meta").textContent = "Saved " + savedDate(item.createdAt);
        byId("reader-text").textContent = item.rawText || "There is no saved text for this item.";
        byId("reader-summary").textContent = item.summary || "";
        byId("reader-summary-section").hidden = !item.summary;

        if (item.summaryLimitReached && !item.summary) {
            byId("reader-summary").textContent = "Saved without a summary. Your monthly summary limit was reached. View Plan for your allowance and reset date.";
            byId("reader-summary-section").hidden = false;
        }

        byId("reader-tags").replaceChildren();

        for (const tag of (Array.isArray(item.tags) ? item.tags : []))
            byId("reader-tags").append(element("span", "reader-tag", tag));

        byId("reader-source").hidden = !url;

        if (url)
            byId("reader-source").href = url.href;

        byId("reader-body").hidden = false;

        window.dispatchEvent(new CustomEvent('knozo:reader', {
            detail: {
                item,
                csrfToken,
                campaign: openContent === id ? digestContext : null
            }
        }));

        void request("picks/" + encodeURIComponent(id) + "/opened", {
            method: "POST",
            headers: { "X-CSRF-Token": csrfToken }
        }).catch(() => {});
    }
    catch (error)
    {
        if (epoch === readerEpoch && error.name !== "AbortError")
            byId("reader-error").hidden = false;
    }
    finally {
        if (epoch === readerEpoch)
            byId("reader-loading").hidden = true;
    }
}

async function load(page = requestedPage)
{
    if (busy) return;

    cancelViewRequest();

    const epoch = viewEpoch;

    libraryController = new AbortController();

    busy = true;
    requestedPage = page;
    pageLoaded = false;

    clearReader();

    records = [];

    byId("items").replaceChildren();
    byId("source-filters").replaceChildren();
    closeSources();
    updateSourceCount(0);
    byId("empty").hidden = true;
    byId("out-of-range").hidden = true;
    byId("no-results").hidden = true;
    byId("page-note").hidden = true;
    byId("loaded-count").textContent = "-";
    byId("nav-count").textContent = "-";
    byId("visible-count").textContent = "-";

    updatePagination();

    byId("loading").hidden = false;
    byId("loading-label").textContent = "Opening your library…";
    byId("retry").hidden = true;
    byId("logout").disabled = true;
    byId("refresh").disabled = true;

    feedback("");

    try
    {
        const session = await request("session", {
            signal: libraryController.signal
        });

        if (epoch !== viewEpoch) return;

        if (!session) {
            signedOut();
            return;
        }

        csrfToken = session.data.csrfToken;

        void request('reading-return', {
            method: 'POST',
            headers: { 'X-CSRF-Token': csrfToken }
        }).catch(() => {});

        byId("welcome").hidden = true;
        byId("library").hidden = false;
        byId("logout").hidden = false;
        byId("connection-label").hidden = false;

        void loadAccount();

        const result = await request(
            "library?page=" + page + "&limit=" + PAGE_LIMIT +
            (activeDestination ? "&destination=" + activeDestination : ""),
            { signal: libraryController.signal }
        );

        if (epoch !== viewEpoch) return;

        if (!result) {
            signedOut();
            return;
        }

        const data = result.data;

        if (!data ||
            !Array.isArray(data.items) ||
            data.items.length > PAGE_LIMIT ||
            !Number.isSafeInteger(data.total) ||
            data.total < 0 ||
            data.page !== page ||
            !Number.isSafeInteger(data.pages) ||
            data.pages !== Math.ceil(data.total / PAGE_LIMIT))
            throw new Error("Invalid library");

        records = data.items;
        totalRecords = data.total;
        totalPages = data.pages;
        pageNumber = data.page;
        pageLoaded = true;
        lastLibraryLoadAt = Date.now();

        if (!records.some(item => sourceName(item) === activeSource))
            activeSource = "";

        if (!activeDestination)
        {
            byId("loaded-count").textContent = String(totalRecords);
            byId("nav-count").textContent = String(totalRecords);
        }

        buildSources();
        renderItems();

        const firstVisible = byId("items").querySelector(".saved-item")?.dataset.contentId;
    }
    catch (error)
    {
        if (epoch !== viewEpoch || error.name === "AbortError") return;

        records = [];

        byId("items").replaceChildren();
        byId("empty").hidden = true;
        byId("no-results").hidden = true;

        feedback("We couldn't open your library. Please try again.");

        byId("retry").hidden = false;
    }
    finally
    {
        if (epoch !== viewEpoch) return;

        busy = false;

        byId("loading").hidden = true;
        byId("logout").disabled = false;
        byId("refresh").disabled = false;

        updatePagination();
    }
}

function scheduleSearch()
{
    cancelViewRequest();

    const epoch = viewEpoch;

    busy = false;

    clearReader();

    activeSource = "";

    if (activeDestination) {
        activeDestination = "";
        renderDestinations(lastDestinations);
    }

    feedback("");

    byId("retry").hidden = true;
    byId("logout").disabled = false;
    byId("refresh").disabled = false;

    searchQuery = byId("search").value.replace(/\s+/gu, " ").trim();
    searchMode = Boolean(searchQuery);
    searchRecords = [];
    searchHasMore = false;
    searchHybrid = false;

    paintSemanticUsage(null);

    searchPending = searchMode;

    if (!searchMode) {
        byId("loading-label").textContent = "Opening your library…";
        void load(pageNumber);
        return;
    }

    byId("loading").hidden = false;
    byId("loading-label").textContent = "Searching your saves…";

    buildSources();
    renderItems();
    updatePagination();

    searchTimer = setTimeout(() => void runSearch(epoch, searchQuery), 300);
}

async function runSearch(epoch, q)
{
    if (epoch !== viewEpoch) return;

    searchController = new AbortController();

    try {
        const result = await request("search?q=" + encodeURIComponent(q) + "&limit=20", {
            signal: searchController.signal
        });

        if (epoch !== viewEpoch) return;

        if (!result) {
            signedOut();
            return;
        }

        const data = result.data;

        if (!data ||
            data.q !== q ||
            !Array.isArray(data.items) ||
            data.items.length > 20 ||
            typeof data.hasMore !== "boolean")
            throw new Error("Invalid search response");

        searchRecords = data.items;
        searchHasMore = data.hasMore;
        searchHybrid = data.searchMode === "hybrid";

        byId("search-help").textContent = searchHybrid
            ? "Search your saves by words and meaning together."
            : "Search by words in saved titles and content. Try React or البرمجة.";

        paintSemanticUsage(data);

        searchPending = false;

        buildSources();
        renderItems();
    }
    catch (error) {
        if (epoch !== viewEpoch || error.name === "AbortError") return;

        searchRecords = [];

        byId("items").replaceChildren();
        byId("no-results").hidden = true;

        feedback(error.status === 400
            ? error.message
            : "Search is unavailable. Please try again.");

        byId("collection-note").textContent = "Search unavailable";
        byId("retry").hidden = false;
    }
    finally {
        if (epoch === viewEpoch) {
            searchPending = false;
            byId("loading").hidden = true;
            updatePagination();
        }
    }
}

function clearFilters()
{
    const hadDestination = activeDestination !== "";

    activeSource = "";
    activeDestination = "";

    renderDestinations(lastDestinations);

    byId("search").value = "";

    if (searchMode || searchPending) {
        scheduleSearch();
        return;
    }

    if (hadDestination) {
        void load(1);
        return;
    }

    clearReader();
    buildSources();
    renderItems();
}

byId("all-saves").addEventListener("click", () => {
    if (currentView !== "library") {
        showView("library");
        void ensureLibrary();
        return;
    }

    clearFilters();
});

byId("nav-home").addEventListener("click", () => {
    showView("home");
    void fetchHome();
});

for (const view of ["picks", "plan", "settings"])
    byId("nav-" + view).addEventListener("click", () => {
        if (byId("logout").hidden) {
            byId("welcome").hidden = false;
            return;
        }

        showView(view);

        if (view === "picks") void fetchHome();
    });

const openPlan = () => byId("nav-plan").click();

byId("sidebar-plan-open").addEventListener("click", openPlan);
byId("top-plan").addEventListener("click", openPlan);

byId('picks-open-library').addEventListener('click', () => byId('all-saves').click());

byId('settings-library').addEventListener('click', async () => {
    const epoch = viewEpoch;

    const panel = byId('connections-panel');

    panel.hidden = false;

    const status = byId('connections-status');

    status.textContent = 'Checking connected apps…';

    byId('settings-notion-pill').hidden = byId('settings-ticktick-pill').hidden = true;

    try {
        const result = await request('home');

        if (!result || epoch !== viewEpoch) return;

        const state = result.data.destinations;

        byId('settings-notion-pill').hidden = !state?.notion?.connected;
        byId('settings-ticktick-pill').hidden = !state?.ticktick?.connected;

        status.textContent = `Notion: ${state?.notion?.connected ? 'destination selected' : 'no destination selected'}. TickTick: ${state?.ticktick?.connected ? 'connected' : 'not connected'}.`;
    }
    catch {
        if (epoch === viewEpoch)
            status.textContent = 'Connection status unavailable. Open extension Settings to refresh your connections.';
    }

    panel.scrollIntoView({
        block: 'nearest',
        behavior: 'smooth'
    });
});

// Reuse the sidebar's rendered entitlement; no additional plan request.
const syncSettingsPlan = () => {
    byId('settings-plan-badge').hidden =
        byId('logout').hidden ||
        !byId('sidebar-plan-name').classList.contains('pro-badge');
};

new MutationObserver(syncSettingsPlan).observe(byId('sidebar-plan-name'), {
    attributes: true,
    attributeFilter: ['class']
});

syncSettingsPlan();

byId("settings-signout").addEventListener("click", () => byId("logout").click());

byId("home-recent-section").after(byId("home-revisit-section"));

const seePicks = element("button", "home-link", "See all weekly picks");

seePicks.type = "button";

seePicks.addEventListener("click", () => byId("nav-picks").click());

byId("home-revisit-section").querySelector(".home-section-head").append(seePicks);

byId("nav-menu").addEventListener("click", () => {
    const open = document.body.classList.toggle("navigation-open");

    byId("nav-menu").setAttribute("aria-expanded", String(open));

    byId("nav-menu").setAttribute(
        "aria-label",
        open ? "Close navigation" : "Open navigation"
    );

    byId("sidebar-nav").inert = !open && window.innerWidth <= 650;

    if (open)
        byId("nav-home").focus();
});

window.addEventListener("resize", () => {
    byId("sidebar-nav").inert =
        window.innerWidth <= 650 &&
        !document.body.classList.contains("navigation-open");
});

document.addEventListener("click", event => {
    if (
        document.body.classList.contains("navigation-open") &&
        !byId("sidebar-nav").contains(event.target) &&
        !byId("nav-menu").contains(event.target)
    )
        byId("nav-menu").click();
});

byId("sidebar-nav").inert = window.innerWidth <= 650;

document.addEventListener("keydown", event => {
    if (
        event.key === "Escape" &&
        document.body.classList.contains("navigation-open")
    ) {
        byId("nav-menu").click();
        byId("nav-menu").focus();
    }
});

function setHomeMode(mode) {
    homeMode = mode;

    byId("home-search").hidden = mode !== "search";
    byId("home-ask").hidden = mode !== "ask";

    byId("home-ask-send").hidden = false;

    byId("home-title").textContent = mode === "search"
        ? "What are you looking for?"
        : "Ask your library";

    byId("home-search").placeholder = "Search your library by words or meaning";

    byId("home-ask").placeholder = "Ask a question about your saved articles";

    byId("home-ask-send").textContent = mode === "search"
        ? "Search"
        : "Ask";

    byId("home-mode-search").setAttribute(
        "aria-pressed",
        String(mode === "search")
    );

    byId("home-mode-ask").setAttribute(
        "aria-pressed",
        String(mode === "ask")
    );

    byId(mode === "search" ? "home-search" : "home-ask").focus();
}

byId("home-mode-search").addEventListener("click", () => setHomeMode("search"));

byId("home-mode-ask").addEventListener("click", () => setHomeMode("ask"));

byId("library-mode-ask").addEventListener("click", () => {
    showView("home");
    setHomeMode("ask");
});

byId("dest-all").addEventListener("click", () => setDestinationFilter(""));

byId("home-open-library").addEventListener("click", () => {
    showView("library");
    void ensureLibrary();
});

byId("home-search").addEventListener("keydown", event => {
    if (event.key !== "Enter") return;

    event.preventDefault();

    const query = byId("home-search").value.replace(/\s+/gu, " ").trim();

    if (query)
        searchFromHome(query);
});

byId("home-ask-form").addEventListener("submit", async event =>
{
    event.preventDefault();

    if (homeMode === "search") {
        const query = byId("home-search").value.replace(/\s+/gu, " ").trim();

        if (query)
            searchFromHome(query);

        return;
    }

    const question = byId("home-ask").value.replace(/\s+/gu, " ").trim();

    if (!question) return;

    const epoch = ++askEpoch;

    const answerBox = byId("ask-answer");
    const loading = byId("ask-loading");
    const answerText = byId("ask-text");
    const sources = byId("ask-sources");
    const empty = byId("ask-empty");
    const send = byId("home-ask-send");

    answerBox.hidden = false;
    loading.hidden = false;
    answerText.hidden = true;
    answerText.textContent = "";
    sources.hidden = true;
    sources.replaceChildren();
    empty.hidden = true;
    send.disabled = true;

    try
    {
        const result = await request("ask", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ question })
        });

        if (epoch !== askEpoch) return;

        if (!result)
        {
            signedOut();
            return;
        }

        const data = result.data || {};

        loading.hidden = true;

        if (data.answer === null)
        {
            empty.hidden = false;
            return;
        }

        answerText.textContent =
            typeof data.answer === "string" && data.answer.trim()
                ? data.answer
                : "Ask is unavailable. Try again.";

        answerText.hidden = false;

        const sourceItems = Array.isArray(data.sources)
            ? data.sources
            : [];

        if (sourceItems.length)
        {
            for (const source of sourceItems)
            {
                const sourceButton = element(
                    "button",
                    "ask-source",
                    typeof source.title === "string" && source.title.trim()
                        ? source.title
                        : "Saved article"
                );

                sourceButton.type = "button";

                sourceButton.addEventListener("click", () =>
                {
                    if (typeof source.id === "string" && source.id)
                    {
                        void openFromHome(source.id);
                    }
                });

                sources.append(sourceButton);
            }

            sources.hidden = false;
        }
    }
    catch (error)
    {
        if (epoch !== askEpoch) return;

        loading.hidden = true;

        answerText.textContent = error?.code === 'ASK_RETRIEVAL_UNAVAILABLE'
            ? (/\p{Script=Arabic}/u.test(question)
                ? 'البحث بالمعنى غير متاح حاليًا. جرّب تاني بعد شوية؛ لم يُخصم السؤال من حصتك.'
                : 'Meaning search is unavailable. Try again shortly. This question did not use your allowance.')
            : error?.code === "ASK_LIMIT_REACHED"
                ? "You used today's Ask AI questions. Try tomorrow or view Pro."
                : error?.status === 429
                    ? "Too many questions. Try again shortly."
                    : error?.status === 400
                        ? "Try a shorter question about your saves."
                        : "Ask AI is unavailable. Try again.";

        answerText.hidden = false;

        if (error?.code === "ASK_LIMIT_REACHED") {
            const link = element("button", "ask-source", "See Pro");

            link.type = "button";

            link.addEventListener("click", () => byId("nav-plan").click());

            sources.replaceChildren(link);
            sources.hidden = false;
        }
    }
    finally
    {
        if (epoch === askEpoch)
        {
            window.dispatchEvent(new Event("knozo:plan-refresh"));
            send.disabled = false;
        }
    }
});

byId("clear-filters").addEventListener("click", clearFilters);

byId("search").addEventListener("input", scheduleSearch);

byId("clear-search").addEventListener("click", () => {
    byId("search").value = "";
    scheduleSearch();
    byId("search").focus();
});

byId("sort").addEventListener("change", renderItems);

byId("reader-close").addEventListener("click", () => {
    clearReader();
    lastReaderButton?.focus();
});

byId("reader-retry").addEventListener("click", () => {
    if (selectedId)
        void openReader(selectedId);
});

for (const mode of ["grid", "list"])
    byId(mode + "-view").addEventListener("click", () => {

        byId("items").classList.toggle("list-view", mode === "list");

        byId("grid-view").setAttribute(
            "aria-pressed",
            String(mode === "grid")
        );

        byId("list-view").setAttribute(
            "aria-pressed",
            String(mode === "list")
        );
    });

function setTheme(dark)
{
    document.documentElement.dataset.theme = dark ? "dark" : "light";

    byId("theme-toggle").setAttribute(
        "aria-label",
        "Switch to " + (dark ? "light" : "dark") + " theme"
    );

    byId("theme-toggle").replaceChildren(icon(dark ? "sun" : "moon"));
}

setTheme(matchMedia("(prefers-color-scheme: dark)").matches);

byId("theme-toggle").addEventListener("click", () =>
    setTheme(document.documentElement.dataset.theme !== "dark")
);

byId("retry").addEventListener("click", () =>
    ["home", "picks"].includes(currentView)
        ? void fetchHome()
        : searchMode
            ? scheduleSearch()
            : void load(requestedPage)
);

byId("refresh").addEventListener("click", () =>
{
    if (currentView === "home") {
        void fetchHome();
        return;
    }

    if (searchMode) {
        scheduleSearch();
        return;
    }

    void load(pageNumber);

    void refreshDestinations();
});

byId("previous-page").addEventListener("click", () => {
    if (
        !searchMode &&
        !busy &&
        pageLoaded &&
        pageNumber > 1 &&
        totalRecords > 0
    ) {
        activeSource = "";
        byId("search").value = "";
        void load(pageNumber - 1);
    }
});

byId("next-page").addEventListener("click", () => {
    if (
        !searchMode &&
        !busy &&
        pageLoaded &&
        pageNumber < totalPages
    ) {
        activeSource = "";
        byId("search").value = "";
        void load(pageNumber + 1);
    }
});

byId("first-page").addEventListener("click", () => {
    activeSource = "";
    byId("search").value = "";
    void load(1);
});

byId("logout").addEventListener("click", async () => {
    if (busy) return;

    busy = true;

    cancelViewRequest();

    byId("search").disabled = true;
    byId("logout").disabled = true;

    feedback("");

    try {
        await request("logout", {
            method: "POST",
            headers: {
                "X-CSRF-Token": csrfToken
            }
        });

        signedOut();
    }
    catch {
        feedback("Couldn't sign out. Please try again.");
    }
    finally {
        busy = false;

        byId("logout").disabled = false;
        byId("search").disabled = false;
    }
});

document.addEventListener("keydown", event => {
    if (byId("reader").hidden) return;

    if (event.key === "Escape") {
        clearReader();
        lastReaderButton?.focus();
    }

    if (
        event.key === "Tab" &&
        byId("reader").getAttribute("aria-modal") === "true"
    ) {
        const nodes = [...byId("reader").querySelectorAll("button,a[href]")]
            .filter(node => node.getClientRects().length && !node.disabled);

        const first = nodes[0];
        const last = nodes.at(-1);

        if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last?.focus();
        }
        else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first?.focus();
        }
    }
});

window.addEventListener("resize", () =>
    mobileReader(!byId("reader").hidden)
);

window.addEventListener("pagehide", signedOut);

window.addEventListener("pageshow", event => {
    if (event.persisted) {
        if (currentView === "home")
            void fetchHome();
        else
            void load(pageNumber || 1);
    }
});

const bootParams = new URLSearchParams(location.search);

const loginError = bootParams.get("auth");

const openContent = /^[a-f0-9]{24}$/i.test(bootParams.get("content") || "")
    ? bootParams.get("content")
    : null;

const digestContext =
    /^[a-f0-9]{24}$/i.test(bootParams.get('digest') || '') &&
    /^[A-Za-z0-9_-]{43}$/.test(bootParams.get('signature') || '')
        ? {
            id: bootParams.get('digest'),
            signature: bootParams.get('signature')
        }
        : null;

if (openContent) {
    const params = new URLSearchParams({
        content: openContent
    });

    if (digestContext) {
        params.set('digest', digestContext.id);
        params.set('signature', digestContext.signature);
    }

    document.querySelector('.signin-google').href =
        '/web/auth/google?returnTo=' +
        encodeURIComponent('/web/?' + params.toString());
}

const bootView = openContent ? "library" : locationView();

if (location.search)
    history.replaceState(
        { view: bootView },
        "",
        bootView === "home" ? "/web/" : "/web/#" + bootView
    );
else
    history.replaceState({ view: bootView }, "");

async function boot()
{
    try
    {
        const session = await request("session");

        if (!session) {
            signedOut();
            return;
        }

        csrfToken = session.data.csrfToken;

        byId("welcome").hidden = true;
        byId("logout").hidden = false;
        byId("connection-label").hidden = false;

        void loadAccount();

        if (openContent)
        {
            showView("library", true);
            await ensureLibrary();
            void openReader(openContent);
        }
        else if (bootView === "library")
        {
            showView("library", true);
            await ensureLibrary();
        }
        else
        {
            showView(bootView, true);

            if (["home", "picks"].includes(bootView))
                void fetchHome();
            else
                byId("loading").hidden = true;
        }
    }
    catch (bootError)
    {
        byId("loading").hidden = true;

        if (bootError && bootError.status === 503)
            feedback("Sign-in isn't available right now. Please try again later.");
        else
            feedback("We couldn't reach the Knozo server. Check that it is running, then try again.");

        byId("retry").hidden = false;
    }
}

void boot().then(() => {
    if (loginError === "account_not_linked")
        feedback("This Google account isn't connected to Knozo. Sign in with the account linked in your extension.");
    else if (loginError)
        feedback("Google sign-in wasn't completed. Please try again.");
});

})();
