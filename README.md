# ShipCheck

Paste a link; get a score, a badge, and plain-language fixes for phones, speed, accessibility and security. Tools find, AI explains.

## Run it

Needs Node 22+, MongoDB 8 installed locally (`mongod`), and Playwright's Chromium, installed inside the project so the API finds it however it is started:

```powershell
$env:PLAYWRIGHT_BROWSERS_PATH='0'; npx playwright install chromium
```

`.env` sets `PLAYWRIGHT_BROWSERS_PATH=0` so the API looks there.

```
npm install
npm run dev
```

- Web: http://localhost:5190
- API: http://localhost:4100 (proxied under `/api`)
- MongoDB: a local replica set on port 27019, data in `.data/db`
- Emails in development go to `.data/mail`; read them at http://localhost:5190/dev/mail

Copy `.env.example` to `.env`. Optional keys: `PAGESPEED_API_KEY` (Google's keyless quota runs out quickly) and `GEMINI_API_KEY` (Google Gemini; without it explanations use the catalog text, English only). For real emails (verification, reset codes) set `MAIL_DRIVER=smtp` and the `SMTP_*` values.

## Share it (judges, demos)

```
npm run share
```

Builds the site and puts it on **https://shipcheck.skinetic.tech** through ShipCheck's own Cloudflare tunnel (named `shipcheck`, config in `~/.cloudflared/shipcheck.yml`, separate from Skinetic's `config.yml`). It runs in production mode: real emails, email links pointing at the public address, security headers on. `npm run dev` must be stopped first (same ports).

- The laptop must stay on, awake and online. Ctrl+C stops it.
- `npm run share -- --no-build` skips the build when nothing changed.
- `npm run share -- --quick` uses a random `trycloudflare.com` address instead (no account needed). The same happens automatically on a machine without `~/.cloudflared/shipcheck.yml`.
- It also answers on http://localhost:5190 for use on the laptop itself.
- Pages are sent with `Cache-Control: no-transform` so Cloudflare does not inject its Web Analytics script (on for the skinetic.tech zone).

## Deploy

One server (AWS EC2) with Docker Compose: MongoDB, the app, a Cloudflare tunnel and nightly backups. Step by step in [docs/deploy.md](docs/deploy.md).

## Test

```
npm test
```

API tests start an in-memory MongoDB using the installed `mongod`.

## Layout

- `packages/shared`: Zod contracts, issue catalog, scoring, URL rules (used by both apps)
- `apps/api`: Express API, auth, scan engine (Playwright, axe-core, PageSpeed, link checker), AI explainer, PDF reports
- `apps/web`: React app (Vite, Tailwind v4) in the Sunny pop design system
- `docs/decisions.md`: choices that differ from the PRD
