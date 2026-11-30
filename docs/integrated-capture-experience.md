# Integrated capture experience and cleanup scheduler repair

Implemented and verified locally on 2026-10-30. Existing unrelated working-tree changes were preserved. No production cleanup, provider write, destructive migration or server restart was performed by the verification scripts.

## Priority fix: cleanup warning loop

The screenshot's repeated 15-minute warnings came from the image-cleanup schedule. With installed node-cron 4.2.1, the Cairo fall-back transition reproduced a next match moving from `2026-10-29T21:00Z` backwards to `20:15Z`. Its missed-execution loop can therefore repeat indefinitely. This matches the [upstream fall-back issue](https://github.com/node-cron/node-cron/issues/624); it is not evidence that an upload failed.

`utils/imageCleanup.js` now schedules cleanup on a fixed 15-minute interval, preserving the immediate startup pass, no-overlap guard, safe errors, and stop/destroy controls. It does not replay local wall-clock slots after sleep or daylight-saving changes. The existing exported entry point remains compatible with Server.js. Weekly email and quiz schedules were not changed. A running backend must restart to load the fix.

## Capture and retention

Clutter came from overlapping old choices: a retention checkbox, permanent helper paragraphs, an extra Clipboard action, duplicate source actions, and separate success/link messages. These obsolete controls and associated state/listeners were removed from the active extension rather than hidden.

The form now has a single Source disclosure near the editor, followed by a compact global Images row with Add images, a count only when populated, local thumbnails and removal. Ctrl+V handles actual image paste; ordinary text paste is untouched. Type, size and count limits remain authoritative and show contextual errors. Matching file name/size/last-modified selections are not added twice. No image URL importer or backend external-URL fetch was introduced.

The modern extension explicitly sends `images: { uploadIds, retain: true, notion }`. The backend also defaults an omitted `retain` to true. Only verified owned uploads can be associated in the existing content transaction; no upload becomes permanently attached merely by being selected. Abandoned uploads remain subject to cleanup.

`Content.imageRetention` and `ImageAsset.retained` remain the persisted fields. Existing records are not migrated. Explicit legacy `retain: false` with Notion still follows the prior temporary-only recovery policy. This legacy behavior is unavailable in the modern capture UI. Retained assets are excluded from temporary cleanup.

Notion has one **Include images** checkbox when images are present and Notion is selected. It uses the global files, preserves the user's draft choice across platform toggles, and never causes image delivery when Notion is off. Inclusion false exports Notion text without image blocks while retaining images in Knowvia. Official upload/insertion, ordering, binding and retry claims remain intact. TickTick receives only its existing text NOTE payload.

## Save status

The footer is quiet before saving. The existing loading feedback covers real image transfer and Knowvia persistence. After confirmed persistence, one receipt tracks requested providers with indeterminate progress, short destination indicators and safe retry/check actions. There are no invented percentages or timer-based provider successes.

On full confirmation, **Saved successfully** and destination indicators replace repeated success sentences. No separate image-retention success message appears. Confirmed provider links are grouped inside **View saved content**, with keyboard Escape handling and outside-click dismissal. Notion retains its validated page link; TickTick retains the generic website/app entry action, not a guessed task/list URL.

Partial, uncertain and unavailable results preserve Knowvia success. A status GET failure cannot mark a provider failed or repeat its write. Polling remains bounded. New drafts move old receipts into Previous save, while content ID/session/epoch checks protect against stale updates. The cleared form cannot immediately submit the same capture again.

## Storage accounting

`services/imageUsageService.js` aggregates owner-scoped and global usage from image metadata: asset count, retained bytes, and reserved bytes for canonical copies plus live staging capabilities. Unfinished uploads reserve their declared size; deleted assets can retain a staging reservation until capability cleanup is confirmed. This is conservative tracked-object accounting, not a live bucket inventory.

Authenticated `GET /api/v1/images/usage` returns only the owner's totals and limit. Upload initiation checks owner and global reserved bytes before authorization. Defaults are 1 GiB per owner and 8 GiB globally, configurable through `IMAGE_USER_STORAGE_BYTES` and `IMAGE_GLOBAL_STORAGE_BYTES`. Existing daily upload quotas and request/count/type/size limits remain.

Byte admission checks are **soft limits**: simultaneous authorizations can race. They do not constrain untracked objects, direct signed-URL reuse or usage outside Knowvia. Continue monitoring actual R2 usage and alerts; no zero-charge guarantee is made. Global totals are not exposed through the user endpoint. No new storage provider or billing feature was added.

## Files changed in this pass

| File | Change |
| --- | --- |
| `extension/popup.html` | Remove retention/Clipboard controls and permanent image instructions; compact Add images row. |
| `extension/attachments.js` | Automatic explicit retention, optional Notion inclusion, duplicate selection prevention and removal of obsolete state/listeners. |
| `extension/popup.js` | Remove obsolete retention-confirmation argument from the receipt call. |
| `extension/v2-layout.js` | Short Include images label, Source above Images, single source disclosure and removal of redundant copy. |
| `extension/sync-status.js` | Destination indicators, grouped opening actions, removal of redundant retention receipt state, safe menu interactions. |
| `extension/v2.css` | Compact image/capture layout, responsive result/actions styling and quiet idle footer. |
| `services/imageAssetService.js` | Default retention safely and check owner/global byte budgets before upload authorization. |
| `services/imageUsageService.js` | New owner/global tracked-storage accounting and configurable soft budgets. |
| `Routes/imageRoute.js` | Authenticated owner-only usage endpoint. |
| `.env.example` | Placeholder byte-budget settings and soft-limit note. |
| `utils/imageCleanup.js` | Replace DST-sensitive cleanup cron with elapsed-time scheduling. |
| `tests/imageCleanupScheduler.test.js` | New repeated-hour, overlap, stop and failure-recovery checks. |
| `tests/imageAssets.test.js` | Modern defaults, legacy compatibility, byte-budget admission and staging/retained accounting. |
| `tests/helpers/imageFixture.js` | Injected usage accounting for isolated image lifecycle tests. |
| `scripts/verify-extension-ui.mjs` | Automatic retention, compact receipts, grouped actions, duplicate clipboard and full UI regressions. |
| `scripts/verify-fidelity-native.mjs` | Native Ctrl+V, removed controls, automatic retention and measured one-screen default fit. |
| `docs/integrated-capture-experience.md` | This focused report. |

Swagger, general API documentation, authentication, credentials, provider task creation and weekly-delivery implementation files were not edited by this pass. Protected-file hashes matched the earlier local baseline for 20 existing files.

## Verification and limits

- Full backend suite: **457 tests, 453 passed, 4 optional dedicated MongoDB tests skipped, 0 failed**.
- Focused scheduler/image run: **16 passed**, including Cairo's repeated hour and no-overlap/failure recovery, with injected cleanup and fake timers; no live cleanup execution.
- Browser UI suite: **96 passed, 0 failed**, with mocked backend/provider APIs.
- Native Chrome MV3 checks: **passed**, with real extension/content script, chooser and native clipboard, using mocked backend/provider responses.
- Read-only real MongoDB audit: both global and owner usage aggregates matched independently summed existing asset records. No identities, keys, credentials or signed URLs were printed.
- Syntax checks and `git diff --check` passed. Screenshots reviewed include the initial 1270×889 capture, global thumbnails with Include images, 400px completed receipt and provider-action menu, plus light/dark and Settings regression captures.

Native assertions verify the normal 1270×889 initial capture fits without scrolling and the empty Images row is at most 40px high. Attached images, expanded source/options and small windows scroll naturally. The Save action stays in the fixed footer.

No new live authenticated provider save was performed for this pass. Restart the backend and reload the extension, then verify automatic retained-image retrieval with Notion inclusion on/off and with TickTick only. The direct TickTick task/list URL and future dashboard frontend remain unavailable. Existing historical records were not rewritten or deleted.
