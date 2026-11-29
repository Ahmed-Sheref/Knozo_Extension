import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { errorHandler, AppError } from "../utils/errorHandler.js";

test("error boundary returns numeric operational and database statuses without logging error payloads", t => {
    const logs = [];
    t.mock.method(console, "error", (...args) => logs.push(args));
    for (const [error, expected] of [
        [new AppError("Review the selection", 409), 409],
        [Object.assign(new Error("private-token private-content"), { status: 502 }), 502],
        [Object.assign(new Error("duplicate"), { code: 11000, keyValue: { title: "private-content" } }), 409],
        [Object.assign(new Error("bad value"), { name: "CastError", path: "_id", value: "bad" }), 400]
    ]) {
        const res = { status(value) { this.code = value; return this; }, json(value) { this.body = value; return this; } };
        errorHandler(error, { method: "POST", path: "/test" }, res, () => {});
        assert.equal(res.code, expected);
        assert.ok(!JSON.stringify(res.body).includes("private-token"));
    }
    assert.ok(!JSON.stringify(logs).includes("private-content"));
    assert.ok(!JSON.stringify(logs).includes("private-token"));
});

test("web routes load without an AI key and optional AI fails safely", () => {
    const env = { ...process.env };
    delete env.GROQ_API_KEY;
    const source = `await import('./Routes/webRoute.js'); const {default: analyze} = await import('./ai/generativeAI.js');
        try { await analyze('Original captured content'); process.exitCode = 1; }
        catch (error) { if(error.message !== 'AI analysis is unavailable') process.exitCode = 1; }`;
    const result = spawnSync(process.execPath, ["--input-type=module", "-e", source], { env, encoding: "utf8", windowsHide: true });
    assert.equal(result.status, 0, result.stderr);
});

// Telegram is retired: verify its controls and runtime imports cannot return.
test("Telegram removal keeps the existing detached capture and authentication entry points", async () => {
    const fs = await import("node:fs/promises");
    const server = await fs.readFile(new URL("../Server.js", import.meta.url), "utf8");
    const app = await fs.readFile(new URL("../index.js", import.meta.url), "utf8");
    const popup = await fs.readFile(new URL("../extension/popup.js", import.meta.url), "utf8");
    const html = await fs.readFile(new URL("../extension/popup.html", import.meta.url), "utf8");
    assert.doesNotMatch(server, /telegramBot|startWeeklyQuizCron/);
    assert.doesNotMatch(app, /telegramRouter|\/api\/v1\/telegram/);
    assert.doesNotMatch(popup, /telegram|quiz-preferences/i);
    assert.doesNotMatch(html, /telegram/i);
    assert.match(popup, /startGoogleAuth/);
    assert.match(html, /saveArticleBtn/);
});
