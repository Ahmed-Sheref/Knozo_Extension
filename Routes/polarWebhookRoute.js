import express from "express";
import { createPolarWebhookController } from "../Controllers/polarWebhookControl.js";

export function createPolarWebhookRouter(options)
{
    const router = express.Router();

    router.post("/polar", express.raw({ type: "application/json", limit: "256kb", inflate: false }), createPolarWebhookController(options));
    router.use((error, req, res, next) =>
    {
        // Raw parser errors never reach a logger containing the signed body.
        return res.status(error.type === "entity.too.large" ? 413 : 400).json({ status: "error", message: "Invalid billing webhook." });
    });

    return router;
}

export default createPolarWebhookRouter();
