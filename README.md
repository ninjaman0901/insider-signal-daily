# Insider Signal Daily

An SEC intelligence desk for **who's buying**, **what happened**, and **who's pushing**: Form 4 insider signals, Form 8-K events, and SC 13D/G activist stakes, ranked, explained, and delivered as an honest daily brief (English / 中文), on the web and over iMessage.

**Live:** https://insider-signal-daily.onrender.com

Built for the **StepUp Hackathon 2026 (Agents track, solo)** in **Step Code CLI** sessions, and powered at runtime by **StepFun Step 5**.

## Demo

**Demo video (2:05):** https://youtu.be/DCzCWhdj-xc — Who's Buying? AI Reads SEC Filings So You Don't Have To (StepUp Hackathon 2026)

## Provenance and this step

The SEC EDGAR Form 4 data, parsing, filtering, scoring, and delivery pipeline pre-existed this step from a previous hackathon. The new **StepUp core built with Step Code** is the runtime **Step 5 enrichment**: live bilingual why-it-matters and skeptic-rebuttal explanations plus event/stake summaries, with validation, caching, retries, and honest fallbacks. Form 8-K and SC 13D/G feeds, transparent score components, rolling cluster detection, share cards, and the agent tool surface are new in this phase.

## The problem

SEC filings are public but unreadable. Form 4, Form 8-K, and SC 13D/G arrive as raw XML and dense legal text, buried in noise trades — option exercises, tax withholding, grants, gifts, and pre-planned 10b5-1 sales that look like conviction but are not. Retail readers and agent users do not need more raw filings; they need a ranked, explained, honest brief: what actually matters today, why, what a skeptic would say back, and what the data does *not* support.

## What Step 5 does (and doesn't)

The division of labour is strict:

- **Deterministic code owns every number and score.** Parsing, filtering, ranking, score components, cluster detection, percentages, and dates are computed from SEC fields in code. The model never invents, adjusts, or re-ranks them.
- **Step 5 writes the explanation layer.** For each Form 4 signal it writes a bilingual (English / 中文) why-it-matters note and a skeptic rebuttal; for 8-K events and 13D/G stakes it writes one-line bilingual summaries — all from deterministic SEC fields only.
- **Output is validated before it is shown.** Responses are checked for exact-N coverage (one explanation per requested record, no extras, no duplicates), and any invented numeral is rejected. Records that fail validation are dropped with recorded `drop_reasons`, never silently patched.
- **Partial is labelled partial.** If only some records enrich successfully, the response says so (`ai_enrichment.status: "partial"`, with counts) instead of passing off incomplete coverage as complete.
- **Zero-signal days skip the model.** When there is nothing to explain, no model call is made and the brief says plainly that there were no qualifying signals.

| | With Step 5 | Without Step 5 |
|---|---|---|
| Scores and ranking | Deterministic, identical | Deterministic, identical |
| Signal explanations | Bilingual why-it-matters + skeptic rebuttal per signal | Deterministic one-liners only |
| 8-K / 13D/G summaries | Validated one-line bilingual summaries | No event/stake summaries |
| Honesty labels | `enriched` / `partial` with counts and `drop_reasons` | Labelled deterministic fallback |

Without Step 5 the product still works — same scores, same ranking — but it only reports; with Step 5 it explains and argues back. That explanation layer, with validation that keeps it honest, is the StepUp core.

## Two inputs, verified

Two distinct SEC inputs run through Step 5 end to end on the live deployment:

1. **Input 1 — Form 4 insider signals.** Live EDGAR Form 4 filings are filtered and scored deterministically; the top-ranked signal (and the rest of the ranked list) is enriched by Step 5 with a bilingual why-it-matters explanation and skeptic rebuttal, shown on the homepage signal cards and in `GET /api/brief.json`. Try it: https://insider-signal-daily.onrender.com and `GET /api/signals`.
2. **Input 2 — Form 8-K events.** Recent 8-K filings are labelled by item type in code, then summarised in one bilingual line each by Step 5 at `GET /api/events.json`. When enrichment covers only part of the list, the response is labelled `partial` with exact counts rather than presented as complete.

SC 13D/G activist stakes (`GET /api/stakes.json`) follow the same pattern, and when the feed returns no qualifying stakes the section stays honestly empty — no invented filers, percentages, or summaries.

**89 checks** guard this behaviour across the test suites run by `npm test`: the endpoint smoke test (`npm run smoke`), mocked Step 5 validation/cache/agent tests (`npm run test:stepfun`), and mocked EDGAR parser and snapshot-fallback tests (`npm run test:intel`).

## Built with Step Code

This was built in real **Step Code CLI sessions** (model `step-5`), phase by phase:

- the Step 5 enrichment module (validation, exact-N coverage, `drop_reasons`, caching, retries, single-flight deduplication);
- the SEC desk expansion (Form 8-K events and SC 13D/G stakes alongside Form 4);
- transparent score breakdowns and rolling cluster detection;
- share cards (`/card/:ticker`) with OG metadata;
- the agent tools manifest (`/api/tools.json`);
- the homepage redesign, motion, and layout.

Acceptance for each phase was the same: the full test suite passing plus live verification against the deployed site and its JSON endpoints before moving on. Edge cases were designed for explicitly: **zero-signal days** (model skipped, honest empty brief), **partial enrichment** (labelled, counted, with `drop_reasons`), and **EDGAR unreachable** (each feed falls back to a labelled snapshot of real filings, never passed off as live).

## Roles

- **Solo builder — Noah Baiwo:** product and engineering.
- **Step Code:** lead developer workflow — the CLI sessions in which the StepUp core was designed, implemented, and verified.
- **Step 5 (StepFun):** runtime model — writes the validated bilingual explanation layer described above.

## How it works

1. **Data** — live SEC EDGAR Form 4, Form 8-K, and SC 13D/13G feeds, proper User-Agent, 15-minute caches, and single-flight feed requests. If EDGAR is unreachable each feed falls back to a labelled snapshot of real filings (never passed off as live).
2. **Scoring** — drops noise (option exercises `M`, tax withholding `F`, grants `A`, gifts `G`, 10b5-1 plans); scores open-market buys by size, insider role (CEO/CFO/Chair/Director/10% owner) and cluster buying. Sales are capped as weak signal.
3. **Brain** — **StepFun Step 5** generates live bilingual why-it-matters and skeptic explanations for Form 4, plus bilingual one-line summaries for top 8-K events and activist stakes, from deterministic SEC fields only (default model `step-5`, base URL `https://api.stepfun.ai/v1`, override with `STEPFUN_MODEL` and `STEPFUN_BASE_URL`). Responses are validated, forbid invented numerals, cached for 15 minutes, retried for missing records, and single-flight deduplicated. Without `STEPFUN_API_KEY` (or on a model error) output stays deterministic and says so honestly.
4. **Channel** — iMessage delivery via the Linq Partner API v3 (`https://api.linqapp.com/api/partner/v3`): inbound `message.received` webhooks at `POST /webhooks/linq` (Standard Webhooks signature verified when `LINQ_WEBHOOK_SECRET` is set), replies sent back into the same chat. The companion page's big START button opens iMessage to `LINQ_NUMBER` with `START` pre-filled; if the number isn't configured yet the button shows an honest placeholder.

## Conversation (one task, end to end)

| Text | Result |
|---|---|
| `START` | Today's brief immediately, in-thread |
| `BRIEF` | Refreshed brief |
| `TEAM?` | Single-ticker detail |
| `SUBSCRIBE` / `订阅` | Daily brief Mon–Fri 08:00 ET; **first scheduled brief date is stated in the confirmation**, plus today's preview now |
| `STOP` / `退订` | Opts out immediately; confirmation is the last message; `START` rejoins |
| `HANDOFF` / `转人工` | Pauses the agent, flags the thread for Noah to reply personally; `START` resumes |
| `HELP` / `帮助` | Command list |

English and 中文 briefs are both supported (`SUBSCRIBE 中文`, or just text in Chinese).

## Proof endpoints

- `GET /` — companion page: START button, model + latency badge, live signals, web demo chat
- `GET /api/health` — 200, data source, config summary (no secrets)
- `GET /api/turns` — last 50 messages, oldest first
- `POST /api/turns` — `{from, text}` → `{reply}` (same brain as iMessage; for testing)
- `GET /api/brain` — provider, base URL, active model id, mode, last-call latency (no secrets)
- `GET /api/signals` — scored signals with source label
- `GET /api/events.json` — recent Form 8-K events, item labels, and validated Step 5 summaries
- `GET /api/stakes.json` — recent SC 13D/13G reporting-person stakes and validated Step 5 summaries
- `GET /api/brief?lang=en|zh` — today's brief + which path produced it
- `GET /api/brief.json` — deterministic signals plus validated Step 5 explanations
- `GET /card/:ticker` — standalone screenshot-friendly signal card with OG metadata
- `GET /api/tools.json` — agent-discovery manifest for brief, events, and stakes
- `POST /webhooks/linq` — Linq inbound webhook (payload shape documented in `src/linq.js`)

## For agents

Start with `GET /api/tools.json`. It describes three read-only tools: `get_brief` (`/api/brief.json`), `get_events` (`/api/events.json`), and `get_stakes` (`/api/stakes.json`), including descriptions, parameter schemas, and example response shapes. All endpoints allow CORS and require no API key. Raw SEC values remain separate from optional validated Step 5 summaries; always preserve `data_source`/`source`, `ai_enrichment.status`, and any `live_error` when relaying results. Missing stake percentages are omitted, not estimated. Treat all output as information, not financial advice.

## Run locally

```bash
cp .env.example .env   # optional; everything degrades honestly without keys
node src/server.js     # or: npm start   → http://localhost:3000
npm test               # 89 checks: boots server, exercises all endpoints
npm run smoke          # original endpoint smoke test only
npm run test:stepfun   # mocked Step 5 validation, cache, and agent tests
npm run test:intel     # mocked EDGAR parser and snapshot-fallback tests
```

No dependencies, no `npm install` needed (Node ≥ 18).

## Deploy

The live site runs on **Render's free tier** (https://insider-signal-daily.onrender.com) from this repo, using the included `render.yaml` / `Dockerfile`. The app is a single Node process listening on `$PORT`, so any container host works:

1. Push this folder to a public GitHub repo.
2. Create the Render (free) web service from the repo; set env vars from `.env.example` (`LINQ_NUMBER`, `LINQ_API_KEY`, `LINQ_WEBHOOK_SECRET`, `STEPFUN_API_KEY`, `SEC_USER_AGENT`). Keep the StepFun key only in the deployment environment; never in a file or repository.
3. Create a webhook subscription for `message.received` pointing at `https://<your-host>/webhooks/linq?version=2026-02-03` and copy the signing secret into `LINQ_WEBHOOK_SECRET`.
4. Verify: `curl https://<your-host>/api/health` and open the homepage to see live signals with Step 5 explanations.

State (turns, subscribers) is in-memory — fine for the hackathon demo; swap in a database before real users.

Not financial advice. Data: SEC EDGAR.
