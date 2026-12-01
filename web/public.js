// Keep a text-only label if a local integration mark is unavailable.
for (const mark of document.querySelectorAll(".landing-mark")) {
    const hideMark = () => { mark.hidden = true; };
    mark.addEventListener("error", hideMark, { once: true });
    if (mark.complete && !mark.naturalWidth) hideMark();
}

const supportElements = Array.from(document.querySelectorAll("[data-support]"));
supportElements.forEach(element => { element.hidden = true; });

fetch("/web/api/public-config", { credentials: "omit" }).then(response => {
    if (!response.ok) throw new Error();
    return response.json();
}).then(config => {
    const money = value => new Intl.NumberFormat("en-US", { style: "currency", currency: config.prices.currency }).format(value);
    const price = document.getElementById("public-price");
    if (price) {
        price.textContent = `${money(config.prices.monthly)} / month`;
        if (Number.isFinite(config.prices.yearly) && config.prices.yearly > 0) {
            price.textContent += ` or ${money(config.prices.yearly)} / year (about ${money(config.prices.yearly / 12)} / month).`;
            if (Number.isFinite(config.prices.yearlySavingsPercent)) price.textContent += ` Save ${config.prices.yearlySavingsPercent}% with yearly.`;
        }
    }
    if (price && config.billingAvailable === false) price.textContent += " Paid subscriptions are coming soon. You can use the Free plan now.";
    const list = (id, texts) => {
        const element = document.getElementById(id);
        if (element) element.replaceChildren(...texts.map(text => {
            const item = document.createElement("li");
            item.textContent = text;
            return item;
        }));
    };
    const freeFeatures = ["Unlimited saves and word search", "Notion and TickTick sync", "Duplicate alert", `${config.free.summariesPerMonth} AI summaries per month`, `${config.free.askPerDay} Ask AI questions per day`];
    const proFeatures = ["AI summary on every saved article, with no limit", `${config.pro.askPerDay} Ask AI questions per day`, "Early access when new features are available"];
    list("public-free", freeFeatures);
    list("public-pro", proFeatures);
    list("landing-free", [freeFeatures[0], `${freeFeatures[1]} · ${freeFeatures[2]}`, ...freeFeatures.slice(3)]);
    list("landing-pro", proFeatures);
    const freePrice = document.getElementById("landing-free-price");
    const proPrice = document.getElementById("landing-pro-price");
    if (freePrice) freePrice.textContent = money(config.prices.free ?? 0);
    if (proPrice) proPrice.textContent = money(config.prices.monthly);
    const billingNote = document.getElementById("landing-billing-note");
    if (billingNote && config.billingAvailable === false) {
        billingNote.textContent = "Paid subscriptions are coming soon. You can use the Free plan now.";
        billingNote.hidden = false;
    }
    if (config.supportEmail) {
        for (const element of supportElements) {
            const link = document.createElement("a");
            link.href = `mailto:${config.supportEmail}`;
            link.textContent = config.supportEmail;
            element.replaceChildren(link);
            element.hidden = false;
        }
    }
}).catch(() => {});

const index = document.querySelector(".pub-index");
if (index && typeof IntersectionObserver === "function") {
    const links = Array.from(index.querySelectorAll('a[href^="#"]'));
    const sections = links.map(link => ({
        link,
        section: document.getElementById(decodeURIComponent(link.hash.slice(1)))
    })).filter(entry => entry.section);

    if (sections.length) {
        links.forEach(link => link.classList.toggle("active", link === sections[0].link));
        const observer = new IntersectionObserver(entries => {
            const visible = entries.filter(entry => entry.isIntersecting && entry.target.id);
            if (!visible.length) return;
            visible.sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
            const activeId = visible[0].target.id;
            links.forEach(link => link.classList.toggle("active", link.hash === `#${activeId}`));
        }, { rootMargin: "-20% 0px -70% 0px" });

        sections.forEach(({ section }) => observer.observe(section));
    }
}
