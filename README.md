# Insider Signal Daily v2

SEC Form 4 insider-buying signals, filtered and scored, delivered over
iMessage. Merry Shipmas entry: **Linq** (main) + **StepFun Step 5** + **Shelled AI**
(power-ups). v2 fixes the v1 tester feedback: real START button to the Linq
number, live EDGAR data instead of a stale snapshot, model + latency badge,
explicit first-brief timing, clear STOP/HANDOFF semantics, no clipped bubbles.

## Demo

**YouTube demo (≤3 minutes):** _[Placeholder — demo link to be added; no URL yet.]_

## Provenance and this step

The SEC EDGAR Form 4 data, parsing, filtering, scoring, and delivery pipeline
pre-existed this step from a previous hackathon. The new **StepUp core built
with Step Code** is the runtime **Step 5 enrichment**: live bilingual
why-it-matters and skeptic-rebuttal explanations generated from the existing
deterministic SEC signals, with validation, caching, and honest fallbacks.

## How it works

1. **Data** — live SEC EDGAR Form 4 feed (`browse-edgar getcurrent` Atom →
   per-filing ownership XML), proper User-Agent, 15-min cache. If EDGAR is
   unreachable it falls back to the labelled **2026-12-11 snapshot** (never
   passed off as live).
2. **Scoring** — drops noise (option exercises `M`, tax withholding `F`,
   grants `A`, gifts `G`, 10b5-1 plans); scores open-market buys by size,
   insider role (CEO/CFO/Chair/Director/10% owner) and cluster buying.
   Sales are capped as weak signal.
3. **Brain** — **StepFun Step 5** generates live bilingual why-it-matters and
   skeptic explanations from deterministic SEC fields only (default model
   `step-5`, base URL `https://api.stepfun.ai/v1`, override with `STEPFUN_MODEL`
   and `STEPFUN_BASE_URL`). Responses are validated, cached for 15 minutes,
   and single-flight deduplicated. Without `STEPFUN_API_KEY` (or on a model
   error) briefs stay rule-based and say so honestly. Nebius is history only.
4. **Channel** — Linq Partner API v3 (`https://api.linqapp.com/api/partner/v3`):
   inbound `message.received` webhooks at `POST /webhooks/linq`
   (Standard Webhooks signature verified when `LINQ_WEBHOOK_SECRET` is set),
   replies sent back into the same chat. The companion page's big START
   button opens iMessage to `LINQ_NUMBER` with `START` pre-filled; if the
   number isn't configured yet the button shows an honest placeholder.

## Conversation (one task, end to end)

| Text | Result |
|---|---|
| `START` | Today's brief immediately, in-thread |
| `BRIEF` | Refreshed brief |
| `TEAM?` | Single-ticker detail |
| `SUBSCRIBE` / `订阅` | Daily brief Mon–Fri 08:00 ET; **first scheduled brief date is stated in the confirmation**, plus today's preview now |
| `STOP` / `退订` | Opts out immediately; confirmation is the last message; `START` rejoins (Linq also enforces STOP server-side) |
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
- `GET /api/brief?lang=en|zh` — today's brief + which path produced it
- `GET /api/brief.json` — deterministic signals plus validated Step 5 explanations
- `POST /webhooks/linq` — Linq inbound webhook (payload shape documented in `src/linq.js`)

## Run locally

```bash
cp .env.example .env   # optional; everything degrades honestly without keys
node src/server.js     # or: npm start   → http://localhost:3000
npm test               # smoke test: boots server, exercises all endpoints
npm run smoke          # original endpoint smoke test only
npm run test:stepfun   # mocked Step 5 validation, cache, and agent tests
```

No dependencies, no `npm install` needed (Node ≥ 18).

## Deploy (Luxor hosting)

The app is a single Node process listening on `$PORT`, with a `Dockerfile`
included — deploy it on Luxor Agent Cloud (Merry Shipmas Luxor power-up /
hosting credits) or any container host:

1. Push this folder to a public GitHub repo (see `src/config.js` and
   `src/stepfun.js` for the active provider and model).
2. Create the Luxor service from the repo/Dockerfile; set env vars from
   `.env.example` (`LINQ_NUMBER`, `LINQ_API_KEY`, `LINQ_WEBHOOK_SECRET`,
   `STEPFUN_API_KEY`, `SEC_USER_AGENT`). Keep the StepFun key only in the
   deployment environment; never in a file or repository.
3. In Linq, create a webhook subscription for `message.received` pointing at
   `https://<your-host>/webhooks/linq?version=2026-02-03` and copy the
   signing secret into `LINQ_WEBHOOK_SECRET`.
4. Verify: `curl https://<your-host>/api/health`, text START to the Linq
   number, screenshot the thread + `/api/turns` for the submission.

State (turns, subscribers) is in-memory — fine for the hackathon demo;
swap in a database before real users.

## Still needed from Noah

- Linq sandbox number + API key + webhook signing secret → set env vars,
  confirm the send-path in `src/linq.js` against the live account.
- StepFun deployment environment variable `STEPFUN_API_KEY`; never put the
  key in a file. Without it the app uses its labelled rule-based fallback.
- Public GitHub repo + Luxor deployment (public URL for judges).
- Shelled AI evidence link + notes (handled separately).

Not financial advice. Data: SEC EDGAR.
