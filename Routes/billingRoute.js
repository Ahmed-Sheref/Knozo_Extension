import express from "express";
import rateLimit from "express-rate-limit";
import requireAuth from "../middleware/requireAuth.js";
import { createBillingController } from "../Controllers/billingControl.js";

export function createBillingRouter({ service, authenticate = requireAuth, userId, protect = (_req, _res, next) => next() } = {})
{
    const router = express.Router();
    const controller = createBillingController({ service, userId });
    const limiter = rateLimit(
    {
        windowMs: 15 * 60 * 1000,
        limit: 15,
        standardHeaders: true,
        legacyHeaders: false,
        message: { status: "error", message: "Too many billing requests. Try again later." }
    });

    router.use((req, res, next) =>
    {
        res.set("Cache-Control", "no-store");
        next();
    });
    router.post("/checkout", authenticate, protect, limiter, controller.checkout);
    router.post("/portal", authenticate, protect, limiter, controller.portal);
    router.post('/reconcile', authenticate, protect, limiter, controller.reconcile);
    router.get("/status", authenticate, controller.status);
    router.get("/plan", authenticate, controller.plan);

    return router;
}

export default createBillingRouter();
