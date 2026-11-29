import imageRouter from "./Routes/imageRoute.js";
import express from "express";
import { originSecurity } from './middleware/originSecurity.js';
import healthRouter from './Routes/healthRoute.js';
import contentRouter from "./Routes/contentRoute.js";
import ticktickRouter from "./Routes/ticktickRoute.js";
import googleAuthRouter from "./Routes/googleAuthRoute.js";
import ticktickLinkRouter from "./Routes/ticktickLinkRoute.js";
import notionLinkRouter from "./Routes/notionLinkRoute.js";
import notionContentRouter from "./Routes/notionContentRoute.js";
import settingsRouter from './Routes/userRoute.js';
import { installRateLimiting } from './middleware/rateLimiter.js';
import { notFound, globalErrorHandler, requestLogger } from './middleware/errorMiddleware.js';
import { setupSwagger } from './swagger/UI/swagger-ui.js';
import requireAuth from "./middleware/requireAuth.js";
import webRouter from "./Routes/webRoute.js";
import billingRouter from "./Routes/billingRoute.js";
import polarWebhookRouter from "./Routes/polarWebhookRoute.js";
import emailWebhookRouter from './Routes/emailWebhookRoute.js';
import publicRouter from "./Routes/publicRoute.js";
import { createWeeklyRouter } from "./Routes/weeklyRoute.js";

const app = express();

if (process.env.NODE_ENV === 'production')
{
    app.set('trust proxy', 'loopback');
}

app.use(originSecurity());

app.use('/health', healthRouter);

// Signature verification must receive the original bytes before express.json().
app.use("/api/v1/webhooks", polarWebhookRouter);

app.use('/api/v1/webhooks', emailWebhookRouter);

// Request logging (optional but helpful)
// Body parsing middleware
app.use(express.json({ limit: '10mb' }));

app.use(express.urlencoded({ extended: true, limit: '10mb' }));

app.use(requestLogger);

setupSwagger(app);

installRateLimiting(app);

app.use("/web", webRouter);

app.use(publicRouter);

app.use("/api/v1/billing", billingRouter);

app.use("/api/billing", billingRouter);

app.use("/api/web", createWeeklyRouter());

app.use('/api/v1/ticktick', ticktickRouter);

app.use('/api/v1/auth/google', googleAuthRouter);

app.use('/api/v1/integrations/ticktick', ticktickLinkRouter);

app.use('/api/v1/integrations/notion', notionLinkRouter);

app.use('/api/v1/integrations/notion', notionContentRouter);

app.use("/api/v1/images", imageRouter);

app.use('/api/v1/User', requireAuth, settingsRouter);

app.use("/api/v1/content", requireAuth, contentRouter);

app.use(notFound);

app.use(globalErrorHandler);

export default app;
