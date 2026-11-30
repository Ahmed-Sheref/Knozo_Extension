
/* =========================================================================
   background.js — Knowvia Extension Service Worker
   ========================================================================= */

importScripts("api-config.js");
const API_BASE = globalThis.KNOZO_API_BASE;

let oauthInProgress = false;

// The action opens a standalone tall capture window that stays open while you work elsewhere.
let captureWindowId = null;
let captureWindowOpening = null;
let captureStorageWrite = Promise.resolve();
const CAPTURE_WINDOW_KEY = "knozoCaptureWindowId";

const persistCaptureWindow = () => {
  const id = captureWindowId;
  captureStorageWrite = captureStorageWrite.then(async () => {
    for (const storage of [chrome.storage?.session, chrome.storage?.local]) {
      if (!storage) continue;
      try { await storage.set({ [CAPTURE_WINDOW_KEY]: id }); }
      catch { /* Discovery by extension URL remains available if storage fails. */ }
    }
  });
  return captureStorageWrite;
};

const isCaptureWindow = win => {
  const popupUrl = chrome.runtime.getURL("popup.html");
  return win?.type === "popup" && win.tabs?.some(tab =>
    tab.url === popupUrl || tab.url?.startsWith(`${popupUrl}?`));
};

const recoverCaptureWindow = async () => {
  const candidates = [captureWindowId];
  for (const storage of [chrome.storage?.session, chrome.storage?.local]) {
    try { candidates.push((await storage?.get([CAPTURE_WINDOW_KEY]))?.[CAPTURE_WINDOW_KEY]); }
    catch { /* Try the fallback and discover open extension windows below. */ }
  }
  for (const id of new Set(candidates.filter(Number.isInteger))) {
    const existing = await chrome.windows.get(id, { populate: true }).catch(() => null);
    if (isCaptureWindow(existing)) return existing;
  }
  // Also covers extension reload, failed persistence and reused browser window IDs.
  const windows = await chrome.windows.getAll?.({ populate: true });
  return windows?.find(isCaptureWindow) || null;
};

const createOrFocusCaptureWindow = async () => {
  const existing = await recoverCaptureWindow();
  if (existing) {
    try {
      await chrome.windows.update(existing.id, { focused: true });
      captureWindowId = existing.id;
      await persistCaptureWindow();
      return;
    } catch { /* Closed between discovery and focus; create a replacement. */ }
  }
  captureWindowId = null;
  await persistCaptureWindow();

  const current = await chrome.windows.getLastFocused({ populate: true }).catch(() => null);
  const sourceTab = current?.tabs?.find((tab) => tab.active);
  const width = 460;
  const height = Number.isFinite(current?.height) ? Math.max(560, Math.min(860, Math.round(current.height * 0.84))) : 780;
  const createData = {
    url: Number.isInteger(sourceTab?.id) ? `popup.html?sourceTab=${sourceTab.id}` : "popup.html",
    type: "popup",
    width,
    height,
    focused: true
  };
  if (Number.isFinite(current?.left) && Number.isFinite(current?.width)) {
    createData.left = Math.max(0, Math.round(current.left + current.width - width - 12));
    createData.top = Number.isFinite(current?.top)
      ? Math.max(0, Math.round(current.top + (current.height - height) / 2))
      : 0;
  }
  const win = await chrome.windows.create(createData);
  captureWindowId = typeof win?.id === "number" ? win.id : null;
  await persistCaptureWindow();
};

const openCaptureWindow = () => {
  if (!captureWindowOpening) {
    captureWindowOpening = createOrFocusCaptureWindow().finally(() => {
      captureWindowOpening = null;
    });
  }
  return captureWindowOpening;
};

chrome.windows.onRemoved?.addListener((windowId) => {
  if (windowId === captureWindowId) {
    captureWindowId = null;
    void persistCaptureWindow();
  }
});
const requestCaptureWindow = () => openCaptureWindow().catch(() => {
  console.warn("[CAPTURE] Could not open capture window");
});
chrome.action.onClicked?.addListener(requestCaptureWindow);
const showKnowviaWindow = openCaptureWindow;
// Friendly texts for provider linking failures. The reason code itself stays
// in logs; the user only sees what to do next.
const linkFailureMessage = (provider, reason) =>
{
    const messages = {
        NOTION_LINK_CANCELLED: "Connection wasn't completed. Try again when you're ready.",
        TICKTICK_LINK_CANCELLED: "Connection wasn't completed. Try again when you're ready.",
        NOTION_ACCOUNT_CONFLICT: "This Notion workspace is already connected to a different Knozo account. Disconnect it there first, or authorize a different workspace.",
        TICKTICK_ACCOUNT_CONFLICT: `This ${provider} account is already connected to a different Knozo account. Disconnect it there first, then try again.`,
        GOOGLE_IDENTITY_REQUIRED: "Sign in with Google first, then connect.",
        LINK_USER_NOT_FOUND: "Sign in again, then connect.",
        NOTION_OAUTH_FAILED: `${provider} couldn't confirm the connection. Try again.`,
        TICKTICK_OAUTH_FAILED: `${provider} couldn't confirm the connection. Try again.`,
        NOTION_LINK_UNAVAILABLE: `${provider} connection is not available right now. Try again later.`,
        TICKTICK_LINK_UNAVAILABLE: `${provider} connection is not available right now. Try again later.`,
        TICKTICK_FINGERPRINT_UNAVAILABLE: `${provider} connection is not available right now. Try again later.`,
        TOKEN_ENCRYPTION_UNAVAILABLE: `${provider} connection is not available right now. Try again later.`,
        INVALID_LINK_PARAMETERS: `${provider} connection is not available right now. Try again later.`
    };
    return messages[reason] || "The connection didn't complete. Close this window and try again.";
};

const startOAuthFlow = async (
{
    provider,
    redirectPath,
    authPath,
    exchangePath,
    storageValues,
    linking = false
}) =>
{
    const linkConfig = provider === "Notion"
        ? { path: "notion", origin: "https://api.notion.com", authorizePath: "/v1/oauth/authorize", marker: "notion_link" }
        : { path: "ticktick", origin: "https://ticktick.com", authorizePath: "/oauth/authorize", marker: "ticktick_link" };
    const session = linking ? await chrome.storage.local.get(["sk_token", "sk_userId"]) : null;
    if (linking && (typeof session.sk_token !== "string" || !session.sk_token.trim()))
    {
        throw new Error(`Sign in with Google before connecting ${provider}.`);
    }
    const [originalTab] = await chrome.tabs.query(
    {
        active: true,
        lastFocusedWindow: true
    });

    const originalWindowId = originalTab?.windowId;
    const originalTabId = originalTab?.id;
    const originalWindow = typeof originalWindowId === "number"
        ? await chrome.windows.get(originalWindowId).catch(() => null)
        : null;
    const redirectUri = chrome.identity.getRedirectURL(redirectPath);
    const clientNonce = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, "0")).join("");
    let verifier;
    let authUrl;
    if (linking)
    {
        const response = await fetch(`${API_BASE}/integrations/${linkConfig.path}/link`,
        {
            method: "POST",
            headers:
            {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${session.sk_token}`
            },
            redirect: "error",
            cache: "no-store",
            body: JSON.stringify({ redirect_uri: redirectUri, client_nonce: clientNonce })
        });
        if (!response.ok)
        {
            const messages = {
                400: `${provider} connection is not available right now. Try again later.`,
                401: "Your session expired. Sign in with Google again.",
                403: "Sign in with Google before connecting an integration.",
                409: `${provider} belongs to another account. No connection was replaced.`,
                503: `${provider} connection is not available right now. Try again later.`
            };
            throw Object.assign(new Error(messages[response.status] || `${provider} is unavailable. Please try again.`), { safeMessage: true });
        }
        const result = await response.json();
        const authorizationUrl = new URL(result?.data?.authorizationUrl);
        if (authorizationUrl.origin !== linkConfig.origin || authorizationUrl.pathname !== linkConfig.authorizePath ||
            authorizationUrl.username || authorizationUrl.password || authorizationUrl.hash)
        {
            throw new Error(`Invalid ${provider} authorization URL`);
        }
        authUrl = authorizationUrl.href;
    }
    else
    {
        verifier = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, "0")).join("");
        const challengeBuffer = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
        const codeChallenge = Array.from(new Uint8Array(challengeBuffer), byte => byte.toString(16).padStart(2, "0")).join("");
        authUrl = `${API_BASE}${authPath}?redirect_uri=${encodeURIComponent(redirectUri)}&client_nonce=${encodeURIComponent(clientNonce)}&code_challenge=${encodeURIComponent(codeChallenge)}`;
    }

    const resizeAuthWindow = (win) =>
    {
        if (win?.type !== "popup" || typeof win.id !== "number") return;

        chrome.windows.onCreated.removeListener(resizeAuthWindow);

        // Keep the provider window inside the originating browser window.
        const preferredWidth = 560;
        const preferredHeight = 700;
        const width = Math.min(preferredWidth, Math.max(320, (originalWindow?.width || 512) - 32));
        const height = Math.min(preferredHeight, Math.max(320, (originalWindow?.height || 648) - 48));
        const updateInfo = { width, height };

        if (Number.isFinite(originalWindow?.left) && Number.isFinite(originalWindow?.top) && Number.isFinite(originalWindow?.width) && Number.isFinite(originalWindow?.height))
        {
            updateInfo.left = Math.round(originalWindow.left + (originalWindow.width - width) / 2);
            updateInfo.top = Math.round(originalWindow.top + (originalWindow.height - height) / 2);
        }

        chrome.windows.update(win.id, updateInfo).catch((error) =>
        {
            console.warn("[OAUTH] Could not position authorization window:", error.message);
        });
    };

    chrome.windows.onCreated.addListener(resizeAuthWindow);

    let finalRedirectUrl;

    try
    {
        const authFlowPromise = chrome.identity.launchWebAuthFlow(
        {
            url: authUrl,
            interactive: true
        });

        finalRedirectUrl = await authFlowPromise;
    }
    finally
    {
        chrome.windows.onCreated.removeListener(resizeAuthWindow);
    }

    if (!finalRedirectUrl)
    {
        throw Object.assign(new Error("OAuth redirect URL was not received"), { oauthCode: 'OAUTH_EMPTY_CALLBACK' });
    }

    const url = new URL(finalRedirectUrl);
    const expectedUrl = new URL(redirectUri);

    if (url.origin !== expectedUrl.origin || url.pathname !== expectedUrl.pathname ||
        (linking && (url.username || url.password || url.hash)))
    {
        throw Object.assign(new Error("Unexpected OAuth redirect URL"), { oauthCode: 'OAUTH_REDIRECT_MISMATCH' });
    }

    if (linking)
    {
        const markerValue = url.searchParams.get(linkConfig.marker);
        const reason = url.searchParams.get("reason");
        const keysValid = [...url.searchParams.keys()].every(key => ["client_nonce", linkConfig.marker, "reason"].includes(key));
        if (url.searchParams.getAll("client_nonce").length !== 1 ||
            url.searchParams.get("client_nonce") !== clientNonce ||
            url.searchParams.getAll(linkConfig.marker).length !== 1 ||
            !keysValid)
        {
            throw Object.assign(new Error(`Invalid ${provider} linking callback`), { oauthCode: 'OAUTH_CALLBACK_INVALID' });
        }
        // A provider-side failure comes back as marker=error with a safe reason.
        if (markerValue === "error")
        {
            throw Object.assign(new Error(linkFailureMessage(provider, reason)), { safeMessage: true });
        }
        if (markerValue !== "connected" || reason !== null)
        {
            throw Object.assign(new Error(`Invalid ${provider} linking callback`), { oauthCode: 'OAUTH_CALLBACK_INVALID' });
        }
        const currentSession = await chrome.storage.local.get(["sk_token", "sk_userId"]);
        if (currentSession.sk_token !== session.sk_token || currentSession.sk_userId !== session.sk_userId)
        {
            throw Object.assign(new Error(`Application session changed; connect ${provider} again.`), { oauthCode: 'OAUTH_SESSION_CHANGED' });
        }
        // A reconnect may select another account. Discard its predecessor's lists.
        await chrome.storage.local.set({
            ...(provider === "TickTick" ? {
                ticktick_connected: true,
                ticktick_projects: [],
                ticktick_selectedProjectId: ""
            } : {}),
            sk_auth_ui: { provider, status: "success", updatedAt: Date.now() }
        });
    }
    else
    {
        const exchangeCode = url.searchParams.get("exchange_code");
        const returnedNonce = url.searchParams.get("client_nonce");

        if (!exchangeCode || returnedNonce !== clientNonce)
        {
            throw new Error("Invalid OAuth callback parameters");
        }

        const response = await fetch(`${API_BASE}${exchangePath}`,
        {
            method: "POST",
            headers:
            {
                "Content-Type": "application/json"
            },
            body: JSON.stringify(
            {
                exchange_code: exchangeCode,
                verifier
            })
        });

        if (!response.ok)
        {
            throw new Error(`${provider} exchange failed: HTTP ${response.status}`);
        }

        const result = await response.json();
        const userId = result?.data?.userId;
        const token = result?.data?.token;

        if (!userId || !token)
        {
            throw new Error("Invalid OAuth exchange response");
        }

        await chrome.storage.local.set(storageValues(
        {
            userId,
            token
        }));

        await chrome.storage.local.set({
            sk_auth_ui: { provider, status: "success", updatedAt: Date.now() }
        });
    }
    console.log(`[OAUTH] ${provider} completed successfully`);

    if (typeof originalWindowId === "number")
    {
        try
        {
            await chrome.windows.update(originalWindowId, { focused: true });

            if (typeof originalTabId === "number")
            {
                await chrome.tabs.update(originalTabId, { active: true });
            }
        }
        catch (error)
        {
            console.warn("[OAUTH] Could not restore original browser tab:", error.message);
        }
    }

    try
    {
        await showKnowviaWindow();
        await chrome.action.setBadgeText({ text: "" });
    }
    catch (error)
    {
        console.warn("[OAUTH] Could not reopen action popup:", error.message);
        await chrome.action.setBadgeBackgroundColor({ color: "#16A34A" });
        await chrome.action.setBadgeText({ text: "✓" });
    }
};

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) =>
{
    if (message.action === "getConnectionState")
    {
        sendResponse({ pending: oauthInProgress });
        return false;
    }
    const isGoogle = message.action === "startGoogleAuth";
    const isTickTick = message.action === "startTickTickAuth";
    const isNotion = message.action === "startNotionAuth";
    const provider = isGoogle ? "Google" : isNotion ? "Notion" : "TickTick";

    if (!isGoogle && !isTickTick && !isNotion) return;

    if (oauthInProgress)
    {
        sendResponse({ error: "Sign-in is already in progress." });
        return false;
    }

    oauthInProgress = true;
    let responseSent = false;

    (async () =>
    {
        await chrome.storage.local.set({
            sk_auth_ui: { provider, status: "pending", updatedAt: Date.now() }
        });
        sendResponse({ started: true });
        responseSent = true;

        if (isGoogle)
        {
            await startOAuthFlow(
            {
                provider: "Google",
                redirectPath: "google",
                authPath: "/auth/google/auth",
                exchangePath: "/auth/google/exchange",
                storageValues: ({ userId, token }) => (
                {
                    sk_userId: userId,
                    sk_token: token,
                    sk_signed_in: true
                })
            });
            return;
        }

        await startOAuthFlow(
        {
            provider,
            redirectPath: isNotion ? "notion" : "ticktick",
            linking: true
        });
    })().catch(async (error) =>
    {
        // Provider errors can contain callback URLs. Persist only controlled UI text.
        const cancelled =
            /cancel|closed|did not approve|denied|access_denied/i.test(
                error.message || ""
            );
        const networkDown =
            /failed to fetch|networkerror|load failed/i.test(
                error.message || ""
            );

        // Store only a bounded, controlled diagnosis. Provider errors may contain
        // authorization URLs or credentials and must never be logged verbatim.
        const callbackCodes = new Set(['OAUTH_EMPTY_CALLBACK', 'OAUTH_REDIRECT_MISMATCH', 'OAUTH_CALLBACK_INVALID', 'OAUTH_SESSION_CHANGED']);
        const diagnosticCode = callbackCodes.has(error.oauthCode) ? error.oauthCode :
            error.safeMessage ? 'OAUTH_PROVIDER_REJECTED' : cancelled ? 'OAUTH_CANCELLED' :
            networkDown ? 'OAUTH_NETWORK_FAILED' : /authorization page could not be loaded/i.test(error.message || '') ? 'OAUTH_PAGE_LOAD_FAILED' : 'OAUTH_FLOW_FAILED';
        console.warn('[OAUTH] Connection failed', { provider, code: diagnosticCode });

        await chrome.storage.local.set({
            sk_auth_ui: {
                provider,
                status: "error",
                code: diagnosticCode,
                message: error.safeMessage ? error.message : networkDown
                    ? "Couldn't reach the Knozo server. Check your internet connection and that the server is running, then try again."
                    : cancelled
                    ? "Connection cancelled. Try again when you're ready."
                    : `${provider} didn't finish connecting. Close the connection window and try again.`,
                updatedAt: Date.now()
            }
        });
        // The action popup closes when a provider window gains focus.
        await showKnowviaWindow().catch(() => {});

        if (!responseSent)
        {
            sendResponse({ error: "Could not open the connection window. Please try again." });
        }
    }).finally(() =>
    {
        oauthInProgress = false;
    });

    return true;
});

// ─── Context Menu ────────────────────────────────────────────────────────────

chrome.runtime.onInstalled?.addListener(() => {
  chrome.contextMenus.create({
    id:       "save-to-ticktick",
    title:    "Capture with Knozo",
    contexts: ["selection", "page"],
  });
});

chrome.contextMenus?.onClicked.addListener((info, tab) => {
  if (info.menuItemId !== "save-to-ticktick") return;

  void requestCaptureWindow();
  // Ask content script for properly formatted selected text + page metadata
  chrome.tabs.sendMessage(tab.id, { type: "GET_PAGE_CONTEXT" }, (response) => {
    const text      = response?.ok && response.data.selectedText
      ? response.data.selectedText
      : info.selectionText || "";
    const pageTitle = response?.ok && response.data.title
      ? response.data.title
      : tab.title || "";

    chrome.storage.local.set({
      ticktick_context_data: {
        text,
        url:   tab.url  || "",
        title: pageTitle,
      },
    });
  });
});
