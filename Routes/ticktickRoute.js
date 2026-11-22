import express from 'express';
import { createTickTickAuthService } from '../services/ticktickAuthService.js';

export const createTickTickAuthRouter = (dependencies = {}) =>
{
    const service = createTickTickAuthService(dependencies);
    const router = express.Router();

    const send = (res, result) => result.redirectUrl !== undefined ?
        res.redirect(result.redirectUrl) :
        res.status(result.statusCode).json(result.body);

    router.get('/auth', async (req, res) => send(res, await service.startAuth(req.query)));
    router.post('/auth/exchange', async (req, res) => send(res, await service.exchangeAppCode(req.body)));
    router.get('/callback', async (req, res) => send(res, await service.completeAuth(req.query)));

    return router;
};

export default createTickTickAuthRouter();
