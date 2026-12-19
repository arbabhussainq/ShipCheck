# Decisions

Choices that differ from, or fill gaps in, the product requirements document (PRD).

1. **Accounts (overrides PRD 15.8 "no accounts").** The product owner asked for full accounts, modelled on Skinetic: register, email confirmation, sign in with lockout, forgot password with a 6-digit code, sessions, change password, sign out everywhere, delete account. Scans belong to an account and need a confirmed email.
2. **MERN, not Next.js.** MongoDB, Express 5, React 19 with Vite, Node. npm workspaces: `packages/shared` (Zod contracts, scoring, catalog), `apps/api`, `apps/web`.
3. **Crawl uses the rendered DOM.** Links are read after the page runs its JavaScript, so React, Vite and Lovable sites are crawled properly. No HTML-only parser.
4. **Pages are stored inside the scan document**; findings are their own collection. Both expire after `SCAN_RETENTION_DAYS` (TTL index); screenshot folders are swept hourly.
5. **No tokens in URLs.** Live progress (SSE) and report downloads use `fetch` with the `Authorization` header. Screenshots use short-lived signed links so `<img>` can load them.
6. **Social tags (SL-011) and security headers (SL-007) are checked on the homepage only.** Each missing header is its own finding, so the fix prompt is specific.
7. **SSRF protection** at every hop: DNS check before scanning, re-checked redirects in `safeFetch`, Playwright request interception, and a check of the server address each response came from.
8. **AI safety.** The AI writes text only; severity and score come from the catalog and tools. AI fix hints are filtered (`safeHint`) before they go into a prompt users paste into their own AI tools.
9. **A scan that tested nothing fails.** If the homepage can't be loaded, or a bot check blocks the test browser, the scan fails with a plain reason instead of showing a score.
10. **Badge worked example.** The PRD example scores 79 with high issues but no critical ones, which is **Almost ready** by the badge table.
11. **Google Gemini writes the explanations** (the PRD leaves the provider open). It uses Skinetic's Gemini client: models in `GEMINI_MODELS` are tried in order, unavailable or rate-limited ones are skipped, invalid JSON gets one repair retry, and after `GEMINI_TOTAL_BUDGET_MS` the catalog text is used.
12. **Sharing through Cloudflare** (`npm run share`): a named tunnel at `shipcheck.skinetic.tech` (a subdomain of the team's Skinetic domain, since ShipCheck has none), or a quick tunnel where that tunnel is not set up. A small Node server (`scripts/serve-web.mjs`) serves the built site with production security headers and forwards `/api` on the same origin, so cookies stay first-party. It passes on only Cloudflare's `CF-Connecting-IP` as the visitor address, so rate limits count per visitor and can't be dodged with a forged header. Quick tunnels hold back event streams until they end, so the live scan page asks for the scan every 3 seconds whenever no event has arrived for 5. Pages carry `Cache-Control: no-transform`, so Cloudflare does not inject its Web Analytics beacon (the CSP would block it, and it would track visitors).
