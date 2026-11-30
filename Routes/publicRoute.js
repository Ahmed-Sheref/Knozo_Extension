import express from "express";
import { fileURLToPath } from "node:url";
import { prices, free, pro } from "../config/plans.js";
import { polarBillingAvailable } from '../integrations/polar/polarClient.js';

const root = fileURLToPath(new URL("../web/", import.meta.url));

const router = express.Router();

for (const [route, file] of [
        ["/", "about.html"],
        ["/pricing", "pricing.html"],
        ["/privacy", "privacy.html"],
        ["/terms", "terms.html"],
        ["/web/about.html", "about.html"],
        ["/web/pricing.html", "pricing.html"],
        ["/web/privacy.html", "privacy.html"],
        ["/web/terms.html", "terms.html"],
        ["/web/public.js", "public.js"]
    ])
{
    router.get(route, (req, res) =>
    {
        res.set("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'");
        res.sendFile(file, { root });
    });
}

router.get("/web/api/public-config", (_req, res) =>
{
    const support = process.env.SUPPORT_EMAIL || "";

    res.json(
    {
        prices,
        free,
        pro,
        billingAvailable: polarBillingAvailable(),
        supportEmail: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(support) ? support : null
    });
});

export default router;
