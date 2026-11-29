// Isolated in-memory models. Never loads dotenv or opens a MongoDB connection.
import express from "express";
import { createWebRouter } from "../../Routes/webRoute.js";
import { createWebSessionService } from "../../services/webSessionService.js";
import { createWebAuthService } from "../../services/webAuthService.js";
import { createWebContentService } from "../../services/webContentService.js";
import { createWebSearchService } from "../../services/webSearchService.js";
import { hashWebToken } from "../../auth/webSecurity.js";
import { rankPicks } from "../../services/picksService.js";

export function webFixture({ secure = true, contentsModel, integrationsConnected = false, billingService, weeklyServices, askService } = {})
{
    let clock = new Date("2026-11-22T10:00:00.000Z");
    const now = () => new Date(clock);
    const settings = {
        origin: secure ? "https://knowvia.example" : "http://127.0.0.1",
        callback: secure ? "https://knowvia.example/web/auth/google/callback" : "http://127.0.0.1/web/auth/google/callback",
        secure,
        sessionCookie: secure ? "__Host-knowvia_web" : "knowvia_web_dev",
        oauthCookie: secure ? "__Host-knowvia_web_oauth" : "knowvia_web_oauth_dev"
    };
    const users = new Map([["owner-a", { userId: "owner-a" }], ["owner-b", { userId: "owner-b" }]]);
    const identities = new Map([["google-a", "owner-a"], ["google-b", "owner-b"]]);
    const sessions = new Map();
    const states = new Map();
    const records = [];
    const calls = { finds: [], counts: [], skips: [], projections: [], sorts: [], limits: [], exchanges: [], verifications: [] };
    const Users = {
        findOne: ({ userId }) => ({ select: async () => users.get(userId) || null })
    };
    const Session = {
        async create(record) { sessions.set(record.tokenHash, { ...record }); },
        async findOne(query) {
            const record = sessions.get(query.tokenHash);
            return record && record.expiresAt > query.expiresAt.$gt ? record : null;
        },
        async deleteOne({ tokenHash }) { sessions.delete(tokenHash); }
    };
    const States = {
        async create(record) { states.set(record.stateHash, { ...record }); },
        findOneAndDelete(query) {
            return { select: async () => {
                const record = states.get(query.stateHash);
                if (!record || record.browserHash !== query.browserHash || record.redirectUri !== query.redirectUri || record.expiresAt <= query.expiresAt.$gt) return null;
                states.delete(query.stateHash);
                return record;
            } };
        }
    };
    const Contents = {
        async countDocuments(filter) {
            calls.counts.push(filter);
            return records.filter(record => record.userId === filter.userId).length;
        },
        findOne(filter) {
            calls.finds.push(filter);
            return {
                select(value) { calls.projections.push(value); return this; },
                async lean() { return records.find(record => String(record._id) === filter._id && record.userId === filter.userId) || null; }
            };
        },
        find(filter) {
            calls.finds.push(filter);
            let limit;
            let skip = 0;
            return {
                sort(value) { calls.sorts.push(value); return this; },
                skip(value) { calls.skips.push(value); skip = value; return this; },
                limit(value) { calls.limits.push(value); limit = value; return this; },
                maxTimeMS() { return this; },
                select(value) { calls.projections.push(value); return this; },
                async lean() {
                    // Simple fixture word matching only. Actual MongoDB linguistic
                    // behavior is verified by webSearchMongo.integration.test.js.
                    const words = filter.$text?.$search.toLocaleLowerCase().split(" ");
                    return records.filter(record => record.userId === filter.userId && (!words || words.some(word =>
                        ((record.title || "") + " " + (record.rawText || "")).toLocaleLowerCase().match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu)?.includes(word))))
                        .sort((a, b) => b.createdAt - a.createdAt || String(b._id).localeCompare(String(a._id)))
                        .slice(skip, skip + limit);
                }
            };
        }
    };
    const sessionService = createWebSessionService({ Session, Users, now });
    const contentService = createWebContentService({ Contents: contentsModel || Contents });
    const searchService = createWebSearchService({ Contents: contentsModel || Contents });
    let lastGoogle;
    let googleSubject = "google-a";
    let providerFailure = false;
    const authService = createWebAuthService({
        Users,
        Identities: { async findOne({ provider, providerSubject }) {
            const userId = provider === "google" && identities.get(providerSubject);
            return userId ? { userId } : null;
        } },
        States, sessionService, now,
        googleUrl(input) {
            lastGoogle = input;
            const url = new URL(secure ? "https://accounts.google.com/o/oauth2/v2/auth" : `${settings.origin}/fixture/google`);
            url.searchParams.set("state", input.state);
            return url.href;
        },
        async exchangeCode(input) {
            calls.exchanges.push(input);
            if (providerFailure) throw new Error("fixture provider failure");
            return "fixture-id-token";
        },
        async verifyIdentity(input) {
            calls.verifications.push(input);
            return { providerSubject: googleSubject, email: "same-email@example.test" };
        }
    });
    const app = express();
    app.use(express.json());
    const languages = new Map();
    app.use("/web", createWebRouter({ authService, sessionService, contentService, searchService, billingService:billingService?{reconcile:async()=>({reconciled:0}),...billingService}:undefined,
        preferenceService: { get: async userId => ({ aiOutputLanguage: languages.get(userId) || null }), update: async (userId, body) => { languages.set(userId, body.aiOutputLanguage); return body; } },
        weeklyServices:{ analytics:{record:async()=>{}}, readingPreferencesService:{get:async()=>({language:'en',timezone:'UTC'}),update:async(_user,body)=>body},
            readingService:{transition:async(userId,id,action)=>({contentId:id,finishedAt:action==='finished'?new Date():null,snoozedUntil:action==='snoozed'?new Date(Date.now()+14*86400000):null})},
            ...(weeklyServices||{picksService:{getPicks:async userId=>rankPicks(records.filter(r=>r.userId===userId)),opened:async()=>{}},preferencesService:{get:async()=>({eligible:false,pro:false,weeklyEmailEnabled:false,timezone:"UTC",verifiedEmail:false}),update:async()=>({eligible:false})},emailService:{sendToUser:async()=>({sent:false})}})},
        ticktickProjects: { listProjects: async () => ({ connected: integrationsConnected }) },
        notionDestinations: { getSelection: async () => ({ destination: integrationsConnected ? {} : null }) },
        config: () => settings, askService }));
    return {
        app, settings, users, identities, sessions, states, records, calls, sessionService, authService, contentService, searchService,
        advance(ms) { clock = new Date(clock.getTime() + ms); },
        setSubject(value) { googleSubject = value; },
        failProvider(value = true) { providerFailure = value; },
        get lastGoogle() { return lastGoogle; },
        stateRecord(state) { return states.get(hashWebToken(state)); }
    };
}

export async function startWebFixture(fixture)
{
    const server = await new Promise((resolve, reject) => {
        const listener = fixture.app.listen(0, "127.0.0.1", () => resolve(listener));
        listener.on("error", reject);
    });
    const origin = `http://127.0.0.1:${server.address().port}`;
    if (!fixture.settings.secure)
    {
        fixture.settings.origin = origin;
        fixture.settings.callback = `${origin}/web/auth/google/callback`;
    }
    return {
        origin,
        get: (path, options = {}) => fetch(`${origin}${path}`, { redirect: "manual", ...options }),
        close: () => new Promise((resolve, reject) => {
            server.close(error => error ? reject(error) : resolve());
            server.closeAllConnections();
        })
    };
}
