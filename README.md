# Knozo

**Capture knowledge. Return to it. Put it to use.**

Knozo is a Chrome extension and personal reading library for useful articles, selections, notes, and images. Save while browsing, keep a copy in your library, and optionally send it to Notion or TickTick. Find saved ideas later, ask questions about your material, and return to older reading.

[Open Knozo](https://knozo.tech/web/) · [Documentation](docs/README.md) · [Engineering review](docs/reviews/PRODUCTION_READINESS_2026-11-29.md)

![Knozo dashboard with recently saved articles and library search](docs/images/dashboard.png)

## Why Knozo exists

Saving a useful link is easy. Finding it again, remembering why you saved it, and doing something with it are harder. Knozo connects capture, a searchable personal library, optional external destinations, and a gentle return to older reading.

The Knozo library remains the primary saved copy. A failed Notion or TickTick sync keeps the saved content available and shows the destination's status for review.

## The experience

1. **Capture:** save article text, a selection, a note, and supported images from the extension.
2. **Choose destinations:** keep the item in Knozo and optionally send it to your connected Notion destination or TickTick list.
3. **Rediscover:** browse your library, filter by source, or search titles and saved content.
4. **Ask your library:** generate an answer from retrieved saved material. Arabic and English questions and content are supported; retrieval availability and relevance affect the answer.
5. **Return to reading:** preview older eligible articles, open them, mark them finished, or postpone them. Opening and finishing are separate actions.

| Capture and save feedback | Read and organize |
| --- | --- |
| ![Extension capture window and completed-save receipt](docs/images/extension.png) | ![Library with saved articles](docs/images/library.png) |

## Current capabilities

- Google sign-in and an account-scoped library.
- Text capture, tags, images, duplicate alerts, and durable save status.
- Optional Notion and TickTick synchronization with retry and uncertain-write handling.
- AI summaries and tag suggestions, with an output-language preference.
- Word search and Atlas semantic retrieval when the configured index is ready.
- Ask AI using retrieved saved context, with source links and usage limits.
- Weekly reading selection, HTML email preview, reading preferences, and signed return links.
- Light and dark themes, responsive dashboard views, and extension settings.

Telegram and scheduled learning quizzes have been retired from the current product.

## Weekly reading email

The implemented template contains titles, short summaries, reading times, selection reasons, and links back to Knozo. Eligibility starts after seven days by default, excludes finished or postponed items, and limits each selection to three articles. Previewing sends no email.

![Actual weekly email template with illustrative articles](docs/images/weekly-email.png)

Screenshots use synthetic account and article data. The email image is a rendered example, not proof of delivery. [Image provenance](docs/images/README.md).

## Release status

The application is deployed at **https://knozo.tech**, with the API at **https://knozo.tech/api/v1**. Hosting is operational; complete public-launch acceptance is pending. See the dated [engineering review](docs/reviews/PRODUCTION_READINESS_2026-11-29.md).

- Live checkout is deliberately unavailable until the real payment account is configured. Sandbox subscriptions do not grant production access.
- Automatic weekly delivery remains disabled; the email preview is operational.
- Google accepts the production callback URLs. Full owner sign-in and destination connection/save flows still need end-to-end acceptance.
- Production image-upload CORS preflight succeeds; an actual browser upload/save still needs acceptance.
- The extension has a production build but is not published in the Chrome Web Store.
- Public privacy and terms pages still require the owner's details and review.

## Product limits

Current code-defined limits, not a claim that paid subscriptions are available. Source: [config/plans.js](config/plans.js).

| Feature | Free | Pro configuration |
| --- | --- | --- |
| Saved articles and word search | Unlimited | Unlimited |
| AI summaries | 10 per month | Unlimited |
| Ask AI | 5 per day | 100 per day |
| Meaning search | 5 per week | 200 per day |
| Automatic weekly email | Preview only | Requires eligible subscription, opt-in, and operational delivery |

Configured prices are USD 4.99 monthly and USD 31.99 yearly. Real billing is deferred. Ask AI retrieval uses the Ask allowance independently of the separate meaning-search allowance. [Readiness repairs and remaining owner setup](docs/reviews/READINESS_REPAIRS_2026-11-29.md).

## Run locally

Requires **Node.js 24+**, npm, and a MongoDB replica set or Atlas connection for transactional features.

```sh
npm ci
```

Copy [.env.example](.env.example) to a private `.env` and supply your credentials. Keep local origins and OAuth callbacks separate from the production server environment. Never commit keys or database connection strings.

```sh
npm run dev
```

The local dashboard is normally `http://localhost:3000/web/`. Running the backend locally does not change an installed extension's API configuration.

## Build and load the extension

The checked-in extension configuration points to the deployed site. Build an explicit development copy to use localhost:

```sh
node scripts/build-extension.mjs development
node scripts/build-extension.mjs production
```

Outputs are created under `.tmp/artifacts`; existing output directories are not overwritten. An optional second argument selects a fresh output path within that directory. Production defaults to the root domain for both dashboard and API; explicit HTTPS origins can be supplied to the build.

Open `chrome://extensions`, enable Developer mode, and use **Load unpacked** for the intended build directory. Reload after changing configuration, then close and reopen the capture window. A production build must open `https://knozo.tech/web/`.

## Verify changes

```sh
npm test
npm run test:mongo
npm run format:backend:check
node scripts/verify-release-secrets.mjs
```

Some integration tests require a local `mongod`; the isolated Mongo runner uses temporary databases, not the production URI. Browser scripts require Playwright and Chrome. Recent full local results: **664 passing, four skipped** in the normal run; the four separate Mongo tests passed in the previously recorded isolated run. External-provider acceptance and the complete legacy browser harness are not all verified.

## Architecture and operations

Express and Mongoose serve the API and vanilla JavaScript dashboard. The MV3 extension uses explicit public API configuration. MongoDB stores account-scoped content and job state; Atlas provides semantic retrieval; Groq handles AI; Cloudflare R2 stores images; Resend handles email; Polar supplies the subscription adapter.

Production runs as one systemd-managed process behind Nginx with HTTPS. Releases use allowlisted artifacts, hashes, encrypted backups, and an atomic release link. GitHub Actions currently runs checks; pushing `develop` does **not** deploy or merge `master` automatically.

See the [documentation index](docs/README.md), [environment guide](docs/ENVIRONMENT_SETUP.md), [deployment record](docs/PRODUCTION_DEPLOYMENT_2026-11-29.md), and [recovery guide](docs/ROLLBACK_GUIDE.md).
