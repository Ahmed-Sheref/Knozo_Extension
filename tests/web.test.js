import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createHash } from "node:crypto";
import WebSession from "../Models/WebSession.js";
import WebOAuthState from "../Models/WebOAuthState.js";
import { getGoogleAuthUrl } from "../auth/googleOAuth.js";
import { getWebConfig, hashWebToken, randomWebToken, readWebCookie, webCsrfToken, WEB_SESSION_SECONDS } from "../auth/webSecurity.js";
import { webFixture, startWebFixture } from "./helpers/webFixture.js";

function fixtureEnv(t, key, value)
{
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => {
        if (previous === undefined) delete process.env[key];
        else process.env[key] = previous;
    });
}

async function running(t, options)
{
    const f = webFixture(options);
    const http = await startWebFixture(f);
    t.after(http.close);
    return Object.assign(f, http);
}

async function login(f, previousToken)
{
    const start = await f.get("/web/auth/google");
    assert.equal(start.status, 302);
    const browserCookie = start.headers.getSetCookie()[0].split(";")[0];
    const state = new URL(start.headers.get("location")).searchParams.get("state");
    const cookie = [browserCookie, previousToken && `${f.settings.sessionCookie}=${previousToken}`].filter(Boolean).join("; ");
    const callback = await f.get(`/web/auth/google/callback?code=fixture-code&state=${state}`, { headers: { cookie } });
    const sessionCookie = callback.headers.getSetCookie().find(value => value.startsWith(`${f.settings.sessionCookie}=`));
    return { start, callback, browserCookie, state, sessionCookie, cookie: sessionCookie?.split(";")[0] };
}

test("web config requires exact explicit origin/callback and HTTPS outside local development", t => {
    fixtureEnv(t, "WEB_ORIGIN", "https://knowvia.example");
    fixtureEnv(t, "GOOGLE_WEB_REDIRECT_URI", "https://knowvia.example/web/auth/google/callback");
    assert.equal(getWebConfig().sessionCookie, "__Host-knowvia_web");
    for (const origin of ["https://knowvia.example/", "https://user@knowvia.example", "http://knowvia.example", "https://knowvia.example/path", "null", "ftp://knowvia.example"])
    {
        process.env.WEB_ORIGIN = origin;
        assert.throws(getWebConfig, /not configured/);
    }
    process.env.WEB_ORIGIN = "http://localhost:3000";
    process.env.GOOGLE_WEB_REDIRECT_URI = "http://localhost:3000/web/auth/google/callback";
    fixtureEnv(t, "NODE_ENV", "development");
    assert.equal(getWebConfig().secure, false);
    process.env.NODE_ENV = "production";
    assert.throws(getWebConfig, /not configured/);
});

test("cookie parser rejects duplicate, missing and malformed session capabilities", () => {
    const token = randomWebToken();
    const read = cookie => readWebCookie({ headers: { cookie } }, "__Host-knowvia_web");
    assert.equal(read(`other=value; __Host-knowvia_web=${token}`), token);
    for (const cookie of [undefined, "__Host-knowvia_web=bad", `__Host-knowvia_web=${token}; __Host-knowvia_web=${token}`, `prefix__Host-knowvia_web=${token}`]) assert.equal(read(cookie), null);
});

test("session is hashed, lasts exactly fourteen days, never slides, and rejects deleted users", async () => {
    const f = webFixture();
    const token = await f.sessionService.create("owner-a");
    const record = f.sessions.get(hashWebToken(token));
    assert.ok(record);
    assert.equal(JSON.stringify(record).includes(token), false);
    assert.equal(record.expiresAt.getTime(), Date.parse("2026-12-06T10:00:00Z"));
    assert.equal(WEB_SESSION_SECONDS, 1209600);
    f.advance((WEB_SESSION_SECONDS - 1) * 1000);
    assert.equal((await f.sessionService.resolve(token)).userId, "owner-a");
    assert.equal(record.expiresAt.getTime(), Date.parse("2026-12-06T10:00:00Z"));
    f.advance(1000);
    assert.equal(await f.sessionService.resolve(token), null);
    const other = await f.sessionService.create("owner-b");
    f.users.delete("owner-b");
    assert.equal(await f.sessionService.resolve(other), null);
});

test("web models hide capabilities and have expiry indexes without modifying content", async () => {
    assert.equal(WebSession.schema.path("tokenHash").options.select, false);
    assert.equal(WebOAuthState.schema.path("googleCodeVerifier").options.select, false);
    for (const Model of [WebSession, WebOAuthState])
    {
        assert.ok(Model.schema.indexes().some(([fields, options]) => fields.expiresAt === 1 && options.expireAfterSeconds === 0));
        await assert.rejects(new Model({}).validate());
    }
});

test("Google helper supports web callback while preserving the extension default", t => {
    fixtureEnv(t, "GOOGLE_CLIENT_ID", "fixture-client-id");
    fixtureEnv(t, "GOOGLE_CLIENT_SECRET", "fixture-client-secret");
    fixtureEnv(t, "GOOGLE_REDIRECT_URI", "https://knowvia.example/api/v1/auth/google/callback");
    const input = { state: "fixture-state", nonce: "fixture-nonce", codeChallenge: "fixture-challenge" };
    assert.equal(new URL(getGoogleAuthUrl(input)).searchParams.get("redirect_uri"), process.env.GOOGLE_REDIRECT_URI);
    const url = new URL(getGoogleAuthUrl({ ...input, redirectUri: "https://knowvia.example/web/auth/google/callback" }));
    assert.equal(url.searchParams.get("redirect_uri"), "https://knowvia.example/web/auth/google/callback");
    assert.equal(url.searchParams.get("code_challenge_method"), "S256");
    assert.equal(url.searchParams.get("nonce"), input.nonce);
});

test("OAuth stores hashed state/browser binding, PKCE and nonce; issues only an HttpOnly web cookie", async t => {
    const f = await running(t);
    const result = await login(f);
    assert.equal(result.callback.status, 302);
    assert.equal(result.callback.headers.get("location"), "/web/");
    assert.match(result.sessionCookie, /HttpOnly/);
    assert.match(result.sessionCookie, /Secure/);
    assert.match(result.sessionCookie, /SameSite=Lax/);
    assert.match(result.sessionCookie, /Path=\//);
    assert.match(result.sessionCookie, /Max-Age=1209600/);
    assert.doesNotMatch(result.sessionCookie, /Domain=/i);
    assert.equal(f.states.size, 0);
    assert.equal(f.sessions.size, 1);
    assert.equal(f.calls.exchanges[0].redirectUri, f.settings.callback);
    assert.equal(f.calls.verifications[0].expectedNonce, f.lastGoogle.nonce);
    assert.equal(createHash("sha256").update(f.calls.exchanges[0].codeVerifier).digest("base64url"), f.lastGoogle.codeChallenge);
    const response = await f.get("/web/api/session", { headers: { cookie: result.cookie } });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.deepEqual(Object.keys(body.data), ["csrfToken"]);
    assert.doesNotMatch(JSON.stringify(body), /owner-a|fixture-id-token/);
});

test("GET /web/api/me returns only display name, email and initial for the signed-in person", async t => {
    const f = await running(t);
    assert.equal((await f.get("/web/api/me")).status, 401);
    const result = await login(f);
    const response = await f.get("/web/api/me", { headers: { cookie: result.cookie } });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.deepEqual(body.data, { name: null, email: "same-email@example.test", initial: "S" });
    assert.doesNotMatch(JSON.stringify(body), /owner-a|csrf/i);
});

test("sessions keep the Google display name for /web/api/me and fall back to the account email", async () => {
    const f = webFixture();
    const named = await f.sessionService.create("owner-a", { name: "Ahmed Sheref", email: "ahmed@example.test" });
    assert.deepEqual((await f.sessionService.resolve(named)).profile, { name: "Ahmed Sheref", email: "ahmed@example.test" });
    f.users.set("owner-b", { userId: "owner-b", email: "stored@example.test" });
    const bare = await f.sessionService.create("owner-b");
    assert.deepEqual((await f.sessionService.resolve(bare)).profile, { name: null, email: "stored@example.test" });
});

test("OAuth rejects a different browser without consuming the legitimate state, then rejects replay", async () => {
    const f = webFixture();
    const started = await f.authService.begin(f.settings);
    const state = f.lastGoogle.state;
    const stored = f.stateRecord(state);
    assert.equal(stored.stateHash, hashWebToken(state));
    assert.equal(stored.browserHash, hashWebToken(started.browser));
    assert.equal(JSON.stringify(stored).includes(started.browser), false);
    const input = { query: { code: "fixture-code", state }, config: f.settings };
    assert.equal((await f.authService.complete({ ...input, browser: randomWebToken() })).error, "login_failed");
    assert.equal(f.calls.exchanges.length, 0);
    const result = await f.authService.complete({ ...input, browser: started.browser });
    assert.ok(result.token);
    assert.equal((await f.authService.complete({ ...input, browser: started.browser })).error, "login_failed");
    assert.equal(f.calls.exchanges.length, 1);
});

test("OAuth rejects expiry and invalid parameters before contacting Google", async () => {
    const f = webFixture();
    const started = await f.authService.begin(f.settings);
    const input = { browser: started.browser, config: f.settings, query: { state: f.lastGoogle.state, code: "fixture-code" } };
    for (const query of [{}, { ...input.query, error: "access_denied" }, { ...input.query, state: [input.query.state] }, { ...input.query, code: [] }])
        assert.equal((await f.authService.complete({ ...input, query })).error, "login_failed");
    f.advance(10 * 60 * 1000);
    assert.equal((await f.authService.complete(input)).error, "login_failed");
    assert.equal(f.calls.exchanges.length, 0);
});

test("unknown Google subject cannot claim an existing user by email or create a new account", async t => {
    const f = await running(t);
    f.setSubject("unlinked-google-subject");
    const result = await login(f);
    assert.equal(result.callback.headers.get("location"), "/web/?auth=account_not_linked");
    assert.equal(result.sessionCookie, undefined);
    assert.equal(f.sessions.size, 0);
    assert.equal(f.users.size, 2);
    assert.equal(f.identities.size, 2);
});

test("successful login rotates the previous web session", async t => {
    const f = await running(t);
    const old = await f.sessionService.create("owner-a");
    const result = await login(f, old);
    assert.ok(result.cookie);
    assert.equal(await f.sessionService.resolve(old), null);
    assert.equal(f.sessions.size, 1);
});

test("Google provider failure returns a fixed clean URL and creates no session", async t => {
    const f = await running(t);
    f.failProvider();
    const result = await login(f);
    assert.equal(result.callback.headers.get("location"), "/web/?auth=login_failed");
    assert.equal(result.sessionCookie, undefined);
    assert.equal(f.sessions.size, 0);
});

test("unauthenticated, forged and expired sessions are rejected before reading content", async t => {
    const f = await running(t);
    const expired = await f.sessionService.create("owner-a");
    f.advance(WEB_SESSION_SECONDS * 1000);
    for (const cookie of [undefined, `${f.settings.sessionCookie}=bad`, `${f.settings.sessionCookie}=${randomWebToken()}`, `${f.settings.sessionCookie}=${expired}`])
    {
        const response = await f.get("/web/api/contents", { headers: cookie ? { cookie } : {} });
        assert.equal(response.status, 401);
        assert.equal(response.headers.get("cache-control"), "no-store");
    }
    assert.equal(f.calls.finds.length, 0);
});

test("two accounts read only their own first twenty saves with minimal fields and stable descending order", async t => {
    const f = await running(t);
    for (const userId of ["owner-a", "owner-b"])
        for (let i = 0; i < 25; i++) f.records.push({
            _id: `${userId}-${String(i).padStart(2, "0")}`, userId,
            title: `${userId} article ${i}`, url: `https://example.test/${i}`,
            createdAt: new Date(2026, 0, i + 1), rawText: "private body", integrations: { private: true }
        });
    for (const userId of ["owner-a", "owner-b"])
    {
        const token = await f.sessionService.create(userId);
        const response = await f.get("/web/api/contents", { headers: { cookie: `${f.settings.sessionCookie}=${token}` } });
        assert.equal(response.status, 200);
        const body = await response.json();
        assert.equal(body.data.length, 20);
        assert.equal(body.data[0].title, `${userId} article 24`);
        assert.equal(body.data[19].title, `${userId} article 5`);
        assert.ok(body.data.every(item => item.title.startsWith(userId)));
        assert.deepEqual(Object.keys(body.data[0]), ["id", "title", "url", "createdAt"]);
    }
    assert.deepEqual(f.calls.finds, [{ userId: "owner-a" }, { userId: "owner-b" }]);
    assert.ok(f.calls.sorts.every(value => value.createdAt === -1 && value._id === -1));
    assert.deepEqual(f.calls.limits, [20, 20]);
    assert.deepEqual(f.calls.projections, ["_id title url createdAt", "_id title url createdAt"]);
});

test("web reads reject user-supplied owner/filter/pagination parameters", async t => {
    const f = await running(t);
    const token = await f.sessionService.create("owner-a");
    for (const query of ["userId=owner-b", "userId[$ne]=owner-a", "limit=1000", "page=2"])
    {
        const response = await f.get(`/web/api/contents?${query}`, { headers: { cookie: `${f.settings.sessionCookie}=${token}` } });
        assert.equal(response.status, 400);
    }
    assert.equal(f.calls.finds.length, 0);
});

test("logout requires same origin and CSRF, revokes server session, and expires cookie", async t => {
    const f = await running(t);
    const token = await f.sessionService.create("owner-a");
    const cookie = `${f.settings.sessionCookie}=${token}`;
    for (const headers of [{}, { Origin: "https://attacker.example", "X-CSRF-Token": webCsrfToken(token) }, { Origin: f.settings.origin, "X-CSRF-Token": "wrong" }])
    {
        const response = await f.get("/web/api/logout", { method: "POST", headers: { cookie, ...headers } });
        assert.equal(response.status, 403);
        assert.ok(await f.sessionService.resolve(token));
    }
    assert.equal((await f.get("/web/api/logout", { headers: { cookie } })).status, 404);
    const response = await f.get("/web/api/logout", { method: "POST", headers: { cookie, Origin: f.settings.origin, "X-CSRF-Token": webCsrfToken(token) } });
    assert.equal(response.status, 200);
    assert.match(response.headers.get("set-cookie"), /Max-Age=0/);
    assert.equal(await f.sessionService.resolve(token), null);
    assert.equal((await f.get("/web/api/contents", { headers: { cookie } })).status, 401);
});

test("web pages and assets are served with CSP and no-store, without CORS", async t => {
    const f = await running(t);
    for (const path of ["/web/", "/web/app.js", "/web/styles.css"])
    {
        const response = await f.get(path);
        assert.equal(response.status, 200);
        assert.equal(response.headers.get("cache-control"), "no-store");
        assert.equal(response.headers.get("referrer-policy"), "no-referrer");
        assert.equal(response.headers.get("x-frame-options"), "DENY");
        assert.match(response.headers.get("content-security-policy"), /frame-ancestors 'none'/);
        assert.equal(response.headers.get("access-control-allow-origin"), null);
    }
});

test("actual app mount keeps web cookies separate from extension Bearer authentication", async t => {
    fixtureEnv(t, "WEB_ORIGIN", "https://knowvia.example");
    fixtureEnv(t, "GOOGLE_WEB_REDIRECT_URI", "https://knowvia.example/web/auth/google/callback");
    fixtureEnv(t, "GROQ_API_KEY", "fixture-not-a-key");
    fixtureEnv(t, "RATE_LIMIT_ENABLED", "false");
    const { default: app } = await import("../index.js");
    const server = createServer(app);
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
    const origin = `http://127.0.0.1:${server.address().port}`;
    const extension = await fetch(`${origin}/api/v1/content`, {
        method: "POST", headers: { cookie: `__Host-knowvia_web=${randomWebToken()}`, "Content-Type": "application/json" },
        body: JSON.stringify({ title: "Must not save", rawText: "No extension JWT" })
    });
    assert.equal(extension.status, 401);
    assert.equal((await extension.json()).message, "Missing authorization token");
    const web = await fetch(`${origin}/web/api/contents`, { headers: { authorization: "Bearer fixture-token" } });
    assert.equal(web.status, 401);
    assert.equal((await web.json()).message, "Sign in to view your saved content.");
    assert.equal((await fetch(`${origin}/web/`)).status, 200);
});

test("reading a saved item enforces session ownership and never returns another account's content", async t => {
    const f = await running(t);
    const id = "123456789012345678901234";
    f.records.push({ _id: id, userId: "owner-a", title: "Saved note", rawText: "Private original text", summary: "Existing summary", tags: ["learning"], integrations: { private: true }, images: ["private-image"] });
    assert.equal((await f.get(`/web/api/contents/${id}`)).status, 401);
    const b = await f.sessionService.create("owner-b");
    const cookieB = `${f.settings.sessionCookie}=${b}`;
    const denied = await f.get(`/web/api/contents/${id}`, { headers: { cookie: cookieB } });
    assert.equal(denied.status, 404);
    assert.equal(JSON.stringify(await denied.json()).includes("Private original text"), false);
    const a = await f.sessionService.create("owner-a");
    const cookieA = `${f.settings.sessionCookie}=${a}`;
    const response = await f.get(`/web/api/contents/${id}`, { headers: { cookie: cookieA } });
    assert.equal(response.status, 200);
    const item = (await response.json()).data;
    assert.equal(item.rawText, "Private original text");
    assert.equal(item.summary, "Existing summary");
    assert.deepEqual(item.tags, ["learning"]);
    assert.equal(item.integrations, undefined);
    assert.equal(item.images, undefined);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal((await f.get(`/web/api/contents/${id}?userId=owner-b`, { headers: { cookie: cookieA } })).status, 400);
    assert.equal((await f.get("/web/api/contents/not-an-id", { headers: { cookie: cookieA } })).status, 404);
    assert.ok(f.calls.finds.every(query => query.userId === "owner-a" || query.userId === "owner-b"));
});

test("only approved extension brand assets are served to the web", async t => {
    const f = await running(t);
    for (const name of ["knowvia-approved-wordmark.png", "knowvia-wordmark-dark.svg", "knowvia-mark.svg", "header-bg.svg", "header-bg-dark.svg"])
        assert.equal((await f.get(`/web/assets/${name}`)).status, 200);
    for (const name of ["popup.js", "manifest.json", "background.js", "unknown.svg"])
        assert.equal((await f.get(`/web/assets/${name}`)).status, 404);
});
