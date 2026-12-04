# Store extension sign-in — 2026-12-04

The owner confirmed that the published Chrome Web Store extension, version 2.3.0, has ID `akdjbmlbghlajjfjoijoagmilnllfmoe`. Production allowed only the earlier development identity `pabojmfoajbibllkmoccbjmjmncigpjb`.

Before the fix, the store identity received HTTP 400 `Unauthorized redirect URI` at the Google start endpoint and HTTP 403 `Origin is not allowed` when its extension origin was supplied. These rejections happened before Google authentication. The server itself was healthy; this diagnosis does not assume anything about the Google account's age or organization.

Production configuration was backed up privately and updated atomically to add the exact store origin and its `google`, `notion`, and `ticktick` Chromium redirect paths. Existing identities were preserved. The application was restarted and readiness returned healthy.

After the change, the store identity received HTTP 302 to `accounts.google.com`, both with and without an explicit Origin header. An unrelated extension identity still received HTTP 403. Completing Google consent and signing into the account must still be confirmed by the owner; the probe did not impersonate a Google account or complete OAuth.

No wildcard origins were added, no local environment change is required for store users, and no manifest key, ZIP, account, or saved article was modified. Existing uncommitted manifest/store-package changes were left untouched. A protected copy of the preceding server environment is kept at `/etc/knozo/knozo.env.before-store-identity`.

For future releases, obtain the actual published extension ID from Chrome Web Store and compare it with both `EXTENSION_ORIGINS` and `ALLOWED_EXTENSION_REDIRECT_URIS`. Changing a development manifest's public key changes its identity; loading the source successfully does not prove the store build is authorized by production.
