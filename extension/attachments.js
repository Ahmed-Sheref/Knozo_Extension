/* Files stay local until explicit Save; only verified upload IDs enter content requests. */
(() =>
{
    const byId = id => document.getElementById(id);
    const input = byId("imageFileInput");
    const grid = byId("imageGrid");
    const error = byId("imageError");
    const { maximum, sizeLimit } = KnowviaImageLimits;
    const types = new Set(KnowviaImageLimits.types);
    let notionSelected = false;
    let pageImages = [], pageEpoch = 0, clipboardEmpty = false;
    const menu = document.createElement("div"); menu.className = "p13-image-menu"; menu.hidden = true;
    const addButton = document.createElement("button"); addButton.type = "button"; addButton.className = "p13-image-add"; addButton.textContent = "+ Add images"; addButton.setAttribute("aria-label", "Add images"); addButton.setAttribute("aria-expanded", "false");
    addButton.append(byId("imageCount"));
    const imageRow = document.createElement("div"); imageRow.className = "p13-image-row";
    const imageLabel = document.createElement("span"); imageLabel.className = "p13-image-label";
    imageRow.innerHTML = '<span class="p13-image-neutral"><svg viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-image"/></svg></span>';
    imageRow.append(imageLabel, addButton);
    const toolbar = document.querySelector("#imageAttachments .attachment-toolbar"); toolbar.hidden = true;
    const actions = document.querySelector("#imageAttachments .image-actions"); actions.hidden = true;
    const upload = byId("chooseImagesBtn"), pasteButton = byId("pasteImageBtn");
    const glyph = name => `<svg viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-${name}"/></svg>`;
    pasteButton.innerHTML = `${glyph("document")}<span>Paste from clipboard</span>`;
    upload.innerHTML = `${glyph("download")}<span>Upload an image</span>`;
    const choosePage = document.createElement("button"); choosePage.type = "button"; choosePage.innerHTML = `${glyph("image")}<span>Choose from the page</span><small>0</small>`; choosePage.disabled = true;
    for (const b of [pasteButton, choosePage, upload]) b.className = "p13-menu-option";
    const warning = document.createElement("div"); warning.className = "p13-clipboard-warning"; warning.textContent = "No image on the clipboard · copy an image first"; warning.hidden = true;
    const pagePicker = document.createElement("div"); pagePicker.className = "p13-page-picker"; pagePicker.hidden = true;
    menu.append(warning, pasteButton, choosePage, upload, pagePicker);
    toolbar.after(imageRow, menu);
    byId("imageAttachments").querySelectorAll(".attachment-help:not([id])").forEach(n => n.hidden = true);
    const closeMenu = () => { menu.hidden = true; pagePicker.hidden = true; addButton.setAttribute("aria-expanded", "false"); };
    addButton.addEventListener("click", () => { if (blocked()) return; if (!menu.hidden) { closeMenu(); return; } clipboardEmpty = false; warning.hidden = true; pasteButton.disabled = false; menu.hidden = false; pagePicker.hidden = true; addButton.setAttribute("aria-expanded", "true"); });
    async function loadPageImages(tabId) {
        const epoch = ++pageEpoch; pageImages = []; update();
        if (!Number.isInteger(tabId)) return;
        try { const response = await chrome.tabs.sendMessage(tabId, { type: "GET_PAGE_IMAGES" }); if (epoch === pageEpoch && response?.ok && Array.isArray(response.data)) { pageImages = response.data.filter(item => item && typeof item.url === "string" && typeof item.name === "string"); update(); } }
        catch { /* Restricted pages have no available page images. */ }
    }
    choosePage.addEventListener("click", () => {
        if (blocked() || !pageImages.length) return;
        pagePicker.replaceChildren(); pagePicker.hidden = false;
        for (const item of pageImages) {
            const b = document.createElement("button"); b.type = "button"; b.className = "p13-page-image"; b.textContent = item.name; b.title = item.name;
            b.addEventListener("click", async () => {
                if (blocked()) return; b.disabled = true;
                try {
                    const url = new URL(item.url); if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) throw new Error();
                    const response = await fetch(url.href, { credentials: "omit", redirect: "error", signal: AbortSignal.timeout(15000) });
                    if (!response.ok) throw new Error(); const type = (response.headers.get("content-type") || "").split(";")[0]; if (!types.has(type)) throw new Error();
                    const reader = response.body.getReader(); const chunks = []; let bytes = 0;
                    try { while (true) { const result = await reader.read(); if (result.done) break; bytes += result.value.length; if (bytes > sizeLimit) { await reader.cancel(); throw new Error(); } chunks.push(result.value); } } finally { reader.releaseLock(); }
                    await add([new File(chunks, item.name, { type })]); closeMenu();
                } catch { error.textContent = "Could not read this image. Choose another file."; error.hidden = false; }
                finally { b.disabled = false; }
            }); pagePicker.append(b);
        }
    });
    let api;
    let images = [];
    let generation = 0;
    let queue = Promise.resolve();
    const pendingUrls = new Set();
    const blocked = () => byId("saveArticleBtn").disabled || byId("appView").classList.contains("settings-active");
    const update = () =>
    {
        byId("imageCount").textContent = `${images.length} / ${maximum}`;
        grid.hidden = images.length === 0;
        imageLabel.textContent = images.length ? `${images.length} image${images.length === 1 ? "" : "s"} added${images.length === 1 && images[0].file.name.startsWith("Pasted image.") ? " · pasted just now" : ""}` : `No images added · ${pageImages.length} on the page`;
        choosePage.querySelector("small").textContent = String(pageImages.length);
        choosePage.disabled = pageImages.length === 0;
        addButton.disabled = images.length >= maximum;
        byId("notionImageOptions").hidden = !notionSelected || images.length === 0;
    };
    const remove = entry =>
    {
        images = images.filter(image => image !== entry);
        URL.revokeObjectURL(entry.url);
        if (entry.uploadId && api)
        {
            void api(`/images/${entry.uploadId}`, { method: "DELETE" }).catch(() =>
            {
                error.textContent = "The unused upload will be removed automatically.";
                error.hidden = false;
            });
        }
        entry.node.remove();
        error.hidden = true;
        update();
        addButton.focus();
    };
    const thumbnail = (file, url) =>
    {
        const node = document.createElement("figure");
        node.className = "image-thumbnail";
        node.setAttribute("role", "listitem");
        const image = new Image();
        image.alt = file.name;
        image.src = url;
        const caption = document.createElement("figcaption");
        caption.textContent = file.name;
        caption.title = file.name;
        const button = document.createElement("button");
        button.type = "button";
        button.className = "image-remove";
        button.setAttribute("aria-label", `Remove image ${file.name}`);
        button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><use href="#icon-close"/></svg>';
        const entry = { file, url, node };
        button.addEventListener("click", () => remove(entry));
        node.append(image, button, caption);
        images.push(entry);
        grid.append(node);
    };
    const add = files =>
    {
        const operation = generation;
        // Serial decoding reserves count slots even for overlapping selections.
        queue = queue.then(async () =>
        {
            const messages = [];
            for (const file of files)
            {
                if (operation !== generation) return;
                if (images.some(entry => entry.file.name === file.name && entry.file.size === file.size && entry.file.lastModified === file.lastModified)) continue;
                if (!types.has(file.type))
                {
                    messages.push(`${file.name}: use PNG, JPG, WebP, or GIF.`);
                    continue;
                }
                if (!file.size || file.size > sizeLimit)
                {
                    messages.push(`${file.name}: choose an image up to 5 MB.`);
                    continue;
                }
                if (images.length >= maximum)
                {
                    messages.push("You can preview up to 6 images. Remove one to add another.");
                    break;
                }
                let url;
                try
                {
                    url = URL.createObjectURL(file);
                    pendingUrls.add(url);
                    const image = new Image();
                    image.src = url;
                    await image.decode();
                    if (operation !== generation) return;
                    thumbnail(file, url);
                    pendingUrls.delete(url);
                    url = null;
                }
                catch
                {
                    if (operation === generation) messages.push(`${file.name}: could not read this image. Choose another file.`);
                }
                finally
                {
                    if (url && pendingUrls.delete(url)) URL.revokeObjectURL(url);
                }
            }
            if (operation !== generation) return;
            error.textContent = [...new Set(messages)].join(" ");
            error.hidden = messages.length === 0;
            update();
        });
        return queue;
    };
    const paste = event =>
    {
        if (blocked() || document.querySelector("dialog[open]")) return;
        const files = [...(event.clipboardData?.items || [])]
            .filter(item => item.kind === "file" && item.type.startsWith("image/"))
            .map(item => item.getAsFile()).filter(Boolean);
        // Ordinary text keeps its native insertion and selection behavior.
        if (!files.length) return;
        event.preventDefault();
        void add(files);
    };
    byId("chooseImagesBtn").addEventListener("click", () => input.click());
    let clipboardPending = false;
    byId("pasteImageBtn").addEventListener("click", async () =>
    {
        if (blocked() || clipboardPending) return;
        const operation = generation;
        const button = byId("pasteImageBtn");
        clipboardPending = true;
        button.disabled = true;
        button.setAttribute("aria-busy", "true");
        try
        {
            const entries = await navigator.clipboard.read();
            const files = [];
            for (const entry of entries)
            {
                const type = entry.types.find(value => types.has(value));
                if (type) files.push(new File([await entry.getType(type)], `Pasted image.${type.split("/")[1]}`, { type }));
            }
            if (operation !== generation) return;
            if (!files.length) throw new Error();
            await add(files);
            closeMenu();
        }
        catch
        {
            if (operation !== generation) return;
            clipboardEmpty = true; warning.hidden = false;
        }
        finally
        {
            clipboardPending = false;
            button.disabled = clipboardEmpty;
            button.removeAttribute("aria-busy");
        }
    });
    input.addEventListener("change", () =>
    {
        const files = [...input.files];
        input.value = "";
        if (!blocked()) void add(files).then(closeMenu);
    });
    byId("panelSave").addEventListener("paste", paste);
    const reset = () =>
    {
        generation++;
        for (const entry of images)
        {
            URL.revokeObjectURL(entry.url);
            entry.node.remove();
        }
        for (const url of pendingUrls) URL.revokeObjectURL(url);
        pendingUrls.clear();
        images = [];
        input.value = "";
        error.hidden = true;
        update();
    };
    byId("includeNotionImages").addEventListener("change", update);
    window.KnowviaImages = {
        reset,
        loadPageImages,
        count: () => images.length,
        refresh: selected => { notionSelected = selected; update(); },
        async prepare({ request, identity, verifyIdentity, notion })
        {
            await queue;
            if (!images.length) return null;
            const retain = true;
            const includeNotion = notion && byId("includeNotionImages").checked;
            api = request;
            const status = byId("imageUploadStatus");
            status.hidden = false;
            error.hidden = true;
            const uploadIds = [];
            try
            {
                for (const [index, entry] of images.entries())
                {
                    await verifyIdentity();
                    status.textContent = `Uploading image ${index + 1} of ${images.length}…`;
                    if (entry.identity !== identity)
                    {
                        entry.uploadId = null;
                        entry.verified = false;
                        entry.identity = identity;
                    }
                    if (!entry.uploadId)
                    {
                        const result = await request("/images/uploads", { method: "POST", body: JSON.stringify({ filename: entry.file.name, mimeType: entry.file.type, size: entry.file.size }) });
                        const upload = result.data;
                        const url = new URL(upload.uploadUrl);
                        if (url.protocol !== "https:" || !/^[a-f0-9]{24}$/i.test(upload.uploadId)) throw new Error("Image upload authorization could not be confirmed.");
                        entry.uploadId = upload.uploadId;
                        await verifyIdentity();
                        try
                        {
                            const response = await fetch(upload.uploadUrl, { method: "PUT", body: entry.file, headers: upload.headers,
                                credentials: "omit", redirect: "error", signal: AbortSignal.timeout(60000) });
                            if (!response.ok) throw new Error("Image upload failed. Try saving again.");
                        }
                        catch (failure)
                        {
                            entry.uploadId = null;
                            throw failure;
                        }
                    }
                    if (!entry.verified)
                    {
                        await verifyIdentity();
                        try
                        {
                            const result = await request(`/images/${entry.uploadId}/complete`, { method: "POST" });
                            if (!["uploaded", "attached"].includes(result.data?.status)) throw new Error("Image verification could not be confirmed.");
                            entry.verified = true;
                        }
                        catch (failure)
                        {
                            if ([400, 404, 409, 410].includes(failure.status)) entry.uploadId = null;
                            throw failure;
                        }
                    }
                    uploadIds.push(entry.uploadId);
                }
                status.textContent = "Images uploaded and verified. Saving content…";
                return { uploadIds, retain, notion: includeNotion };
            }
            catch (failure)
            {
                error.textContent = failure.status && failure.status < 500 ? failure.message : "Couldn't upload image. Try again.";
                error.hidden = false;
                throw Object.assign(failure, { fieldValidation: true });
            }
            finally
            {
                status.hidden = true;
            }
        }
    };
    update();
    window.addEventListener("pagehide", reset);
})();
