import express from "express";
import { createGoogleAuthService } from "../services/googleAuthService.js";

export const createGoogleAuthRouter = (dependencies = {}) =>
{
    const service = createGoogleAuthService(dependencies);
    const router = express.Router();

    const send = (res, result) => result.redirectUrl !== undefined ?
        res.redirect(result.redirectUrl) :
        res.status(result.statusCode).json(result.body);

    const startGoogleAuth = async (req, res) => send(res, await service.startGoogleAuth(req.query));

    router.get("/", startGoogleAuth);
    router.get("/auth", startGoogleAuth);
    router.get("/callback", async (req, res) => send(res, await service.completeGoogleAuth(req.query)));
    router.post("/exchange", async (req, res) => send(res, await service.exchangeAppCode(req.body)));

    return router;
};

export default createGoogleAuthRouter();
