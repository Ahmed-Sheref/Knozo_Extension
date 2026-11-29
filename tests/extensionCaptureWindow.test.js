import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

const source = await readFile(new URL("../extension/background.js", import.meta.url), "utf8");
const popupUrl = "chrome-extension://test/popup.html";
const key = "knozoCaptureWindowId";
function browser({ sessionAvailable = true, storageFails = false } = {})
{
    const windows = new Map();
    const local = {}, session = {}, created = [], focused = [];
    let nextId = 10, failCreate = false, closeOnFocus = false;
    const area = values => ({
        get: async () => { if (storageFails) throw new Error("storage unavailable"); return { ...values }; },
        set: async update => { if (storageFails) throw new Error("storage unavailable"); Object.assign(values, update); }
    });
    const restart = () => {
        const handlers = {};
        const chrome = {
            runtime: { getURL: () => popupUrl, onMessage: { addListener() {} }, onInstalled: { addListener: fn => { handlers.installed = fn; } } },
            storage: { local: area(local), ...(sessionAvailable ? { session: area(session) } : {}) },
            action: { onClicked: { addListener: fn => { handlers.open = fn; } } },
            contextMenus: { create() {}, onClicked: { addListener() {} } },
            windows: {
                get: async id => { if (!windows.has(id)) throw new Error("closed"); return windows.get(id); },
                getAll: async () => [...windows.values()],
                getLastFocused: async () => ({ width: 1200, height: 900, left: 0, top: 0, tabs: [{ id: 7, active: true }] }),
                update: async id => {
                    if (closeOnFocus) { closeOnFocus = false; windows.delete(id); throw new Error("closed during focus"); }
                    if (!windows.has(id)) throw new Error("closed");
                    focused.push(id);
                },
                create: async data => {
                    if (failCreate) { failCreate = false; throw new Error("cannot create"); }
                    const win = { id: nextId++, type: data.type, tabs: [{ url: new URL(data.url, popupUrl).href }] };
                    windows.set(win.id, win); created.push(data); return win;
                },
                onRemoved: { addListener: fn => { handlers.removed = fn; } }
            }
        };
        runInNewContext(source, { chrome, importScripts() {}, console: { warn() {} }, URL });
        return handlers;
    };
    return { restart, windows, local, session, created, focused,
        failNextCreate: () => { failCreate = true; }, closeOnFocus: () => { closeOnFocus = true; } };
}

test("manifest retains the detached popup architecture", async () => {
    const manifest = JSON.parse(await readFile(new URL("../extension/manifest.json", import.meta.url), "utf8"));
    assert.equal(manifest.action.default_popup, undefined);
    assert.equal(manifest.side_panel, undefined);
    assert.equal(manifest.permissions.includes("sidePanel"), false);
    assert.equal(source.includes("chrome.sidePanel"), false);
});
for (const sessionAvailable of [true, false])
test(`concurrent clicks and worker restart reuse one popup (session=${sessionAvailable})`, async () => {
    const b = browser({ sessionAvailable }); let h = b.restart();
    await Promise.all(Array.from({ length: 15 }, () => h.open()));
    assert.equal(b.created.length, 1); assert.equal(b.created[0].type, "popup");
    assert.equal(b.created[0].url, "popup.html?sourceTab=7");
    const id = b.local[key];
    if (sessionAvailable) assert.equal(b.session[key], id);
    h = b.restart(); await h.open();
    assert.equal(b.created.length, 1); assert.equal(b.focused.at(-1), id);
});
test("closing clears storage and permits reopening", async () => {
    const b = browser(); const h = b.restart(); await h.open(); const id = b.local[key];
    b.windows.delete(id); h.removed(id); await new Promise(resolve => setImmediate(resolve));
    assert.equal(b.local[key], null); assert.equal(b.session[key], null);
    await h.open(); assert.equal(b.created.length, 2);
});
test("browser restart rejects stale and reused IDs belonging to another popup", async () => {
    const b = browser(); await b.restart().open();
    b.windows.set(b.local[key], { id: b.local[key], type: "popup", tabs: [{ url: "https://accounts.google.com/" }] });
    await b.restart().open(); assert.equal(b.created.length, 2); assert.equal(b.focused.length, 0);
    b.windows.clear(); await b.restart().open(); assert.equal(b.created.length, 3);
});
test("extension reload discovers an existing popup after storage loss", async () => {
    const b = browser({ storageFails: true }); await b.restart().open(); await b.restart().open();
    assert.equal(b.created.length, 1); assert.equal(b.focused.length, 1);
});
test("close between discovery and focus creates one replacement", async () => {
    const b = browser(); const h = b.restart(); await h.open(); b.closeOnFocus();
    await Promise.all([h.open(), h.open()]); assert.equal(b.created.length, 2); assert.equal(b.windows.size, 1);
});
test("a failed opening does not poison subsequent clicks", async () => {
    const b = browser(); const h = b.restart(); b.failNextCreate(); await h.open();
    assert.equal(b.created.length, 0); await h.open(); assert.equal(b.created.length, 1);
});
