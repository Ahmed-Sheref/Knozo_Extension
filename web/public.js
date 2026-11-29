fetch("/web/api/public-config", { credentials: "omit" }).then(response => { if (!response.ok) throw new Error(); return response.json(); }).then(config => {
    const money = value => new Intl.NumberFormat("en-US", { style: "currency", currency: config.prices.currency }).format(value);
    const price = document.getElementById("public-price");
    if (price) price.textContent = `${money(config.prices.monthly)} / month or ${money(config.prices.yearly)} / year (about ${money(config.prices.yearly / 12)} / month). Save ${config.prices.yearlySavingsPercent}% with yearly.`;
    if (price && config.billingAvailable === false) price.textContent += ' Paid subscriptions are coming soon. You can use the Free plan now.';
    const list = (id, texts) => { const el = document.getElementById(id); if (el) el.replaceChildren(...texts.map(text => { const li = document.createElement("li"); li.textContent = text; return li; })); };
    list("public-free", ["Unlimited saves and word search", "Notion and TickTick sync", "Duplicate alert", `${config.free.summariesPerMonth} AI summaries per month`, `${config.free.askPerDay} Ask AI questions per day`]);
    list("public-pro", ["AI summary on every saved article, with no limit", `${config.pro.askPerDay} Ask AI questions per day`, "Early access when new features are available"]);
    if (config.supportEmail) for (const el of document.querySelectorAll("[data-support]")) { const link = document.createElement("a"); link.href = `mailto:${config.supportEmail}`; link.textContent = config.supportEmail; el.replaceChildren(link); }
}).catch(() => {});
