// Insider Signal Daily v2 — dependency-light Node server (no npm install).
// Routes:
//   GET  /                  companion page (big START button -> iMessage)
//   GET  /api/health        200 liveness + config summary (no secrets)
//   GET  /api/turns         last 50 messages, oldest first
//   POST /api/turns         {from, text} -> {reply}  (web demo / testing)
//   GET  /api/brain         model id, provider, mode, last latency (no secrets)
//   GET  /api/signals       scored Form 4 signals (live EDGAR or snapshot)
//   GET  /api/events.json   recent Form 8-K events + validated Step 5 summaries
//   GET  /api/stakes.json   recent SC 13D/13G stakes + validated Step 5 summaries
//   GET  /api/brief?lang=   today's brief text (en|zh)
//   POST /webhooks/linq     Linq message.received webhook (alias /api/linq/webhook)
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { config } from './config.js';
import { getSignals } from './sec.js';
import { buildBrief } from './brief.js';
import { enrichBrief, stepfunStatus } from './stepfun.js';
import { renderShareCard, renderShareCardSvg } from './card.js';
import { buildToolManifest } from './tools.js';
import { getEvents } from './events.js';
import { getStakes } from './stakes.js';
import { enrichEvents, enrichStakes } from './intelligence.js';
import { renderEventCards, renderHeroSignal, renderHomeStats, renderSignalCards, renderStakeCards } from './home.js';
import { handleMessage, lastTurns, makeBrief, subscriberCount } from './agent.js';
import { parseLinqWebhook, sendLinqReply, verifyLinqSignature } from './linq.js';

const startedAt = Date.now();
const pageTemplate = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
const demoPage = await readFile(new URL('../public/demo.html', import.meta.url), 'utf8');

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);

function renderPage(data, brief, events, stakes) {
  const start = config.linqNumber
    ? `<a class="start" href="sms:${config.linqNumber}?&body=START"><svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3 3.5h10v7H8l-3.5 3v-3H3v-7Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>START on iMessage</a>`
    : `<a class="start disabled" aria-disabled="true">START on iMessage — coming soon</a>`;
  const note = config.linqNumber
    ? `Opens Messages addressed to ${config.linqNumber} with START pre-filled. First brief arrives in the thread immediately; subscribe for Mon–Fri 08:00 ET. Reply STOP any time to opt out, HANDOFF for a human.`
    : 'Linq number not configured yet (set LINQ_NUMBER) — the button activates automatically once the sandbox line is provisioned. The web demo below runs the same agent.';
  const dataBadge = data.source === 'live-edgar'
    ? `<svg viewBox="0 0 12 12" aria-hidden="true"><circle class="status-dot" cx="6" cy="6" r="3" style="fill:var(--buy)"/></svg>live EDGAR · ${brief.scanned_count} filings`
    : `<svg viewBox="0 0 12 12" aria-hidden="true"><circle class="status-dot" cx="6" cy="6" r="3"/></svg>snapshot ${escapeHtml(data.asOf || brief.date)}`;
  const source = `<p class="sub data-source" data-reveal="replay">Data: ${escapeHtml(brief.data_source)} · ${escapeHtml(brief.scanned_count)} filings scanned</p>`;
  const allLive = [data.source, events.source, stakes.source].every((source) => String(source).startsWith('live-edgar'));
  const allSnapshots = [data.source, events.source, stakes.source].every((source) => String(source).startsWith('snapshot'));
  const eyebrow = allLive ? 'SEC INTELLIGENCE · LIVE' : allSnapshots ? 'SEC INTELLIGENCE · SNAPSHOT' : 'SEC INTELLIGENCE · MIXED SOURCES';
  const coverage = `<div class="hero-coverage" aria-label="SEC desk coverage">
    <div><span>Form 4 signals</span><b>${brief.signals.length}</b></div>
    <div><span>8-K events</span><b>${events.events.length}</b></div>
    <div><span>13D/G stakes</span><b>${stakes.stakes.length}</b></div>
  </div>`;
  return pageTemplate.replace('<!--START_BUTTON-->', start)
    .replace('<!--HERO_CTA-->', start)
    .replace('<!--HERO_EYEBROW-->', eyebrow)
    .replace('<!--HERO_COVERAGE-->', coverage)
    .replace('<!--HERO_SIGNAL-->', renderHeroSignal(brief))
    .replace('<!--STATS-->', renderHomeStats(brief))
    .replace('<p class="note" id="start-note"></p>', `<p class="note" id="start-note">${note}</p>`)
    .replace('<span class="badge" id="data-badge">data: loading…</span>', `<span class="badge" id="data-badge">${dataBadge}</span>`)
    .replace('<div id="signals">Loading live SEC EDGAR Form 4 feed…</div>', `<div id="signals">${source}${renderSignalCards(brief, { skipFeaturedTicker: true })}</div>`)
    .replace('<div id="events">Loading SEC EDGAR Form 8-K feed…</div>', `<div id="events"><p class="data-source" data-reveal="replay">Data: ${escapeHtml(events.source)} · ${escapeHtml(events.filingsScanned)} filings scanned</p>${renderEventCards(events)}</div>`)
    .replace('<div id="stakes">Loading SEC EDGAR SC 13D/13G feed…</div>', `<div id="stakes"><p class="data-source" data-reveal="replay">Data: ${escapeHtml(stakes.source)} · ${escapeHtml(stakes.filingsScanned)} filings scanned</p>${renderStakeCards(stakes)}</div>`);
}

async function getEnrichedData() {
  const data = await getSignals();
  return { data, brief: await enrichBrief(buildBrief(data)) };
}

async function getEnrichedEvents() {
  const feed = await getEvents();
  const enriched = await enrichEvents(feed);
  if (feed.liveError) enriched.live_error = sanitizeLiveError(feed.liveError);
  return enriched;
}

async function getEnrichedStakes() {
  const feed = await getStakes();
  const enriched = await enrichStakes(feed);
  if (feed.liveError) enriched.live_error = sanitizeLiveError(feed.liveError);
  return enriched;
}

async function getDeskData() {
  const [data, eventFeed, stakeFeed] = await Promise.all([getSignals(), getEvents(), getStakes()]);
  const [brief, events, stakes] = await Promise.all([
    enrichBrief(buildBrief(data)), enrichEvents(eventFeed), enrichStakes(stakeFeed),
  ]);
  if (eventFeed.liveError) events.live_error = sanitizeLiveError(eventFeed.liveError);
  if (stakeFeed.liveError) stakes.live_error = sanitizeLiveError(stakeFeed.liveError);
  return { data, brief, events, stakes };
}

const json = (res, code, obj) => {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type' });
  res.end(JSON.stringify(obj, null, 2));
};
export function sanitizeLiveError(value) {
  return String(value)
    .replace(/\bBearer\s+\S+/gi, 'Bearer [redacted]')
    .replace(/\bsk-[A-Za-z0-9_-]+\b/g, '[redacted]')
    .replace(/([?&](?:api[_-]?key|token|key|secret|password)=)[^&\s]+/gi, '$1[redacted]')
    .replace(/https?:\/\/\S+/gi, '[url]')
    .replace(/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .trim().slice(0, 500);
}
const readBody = (req) => new Promise((resolve, reject) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
  req.on('error', reject);
});

export const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const path = url.pathname;
    if (req.method === 'OPTIONS') { res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type' }); return res.end(); }

    if (req.method === 'GET' && path === '/') {
      const { data, brief, events, stakes } = await getDeskData();
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return res.end(renderPage(data, brief, events, stakes));
    }
    if (req.method === 'GET' && path === '/demo') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(demoPage); }
    const cardMatch = path.match(/^\/card\/([A-Za-z0-9.-]+?)(\.svg)?$/);
    if (req.method === 'GET' && cardMatch) {
      const ticker = decodeURIComponent(cardMatch[1]).toUpperCase();
      const { brief } = await getEnrichedData();
      const signal = brief.signals.find((item) => item.ticker === ticker);
      if (!signal) {
        res.writeHead(404, { 'content-type': 'text/html; charset=utf-8' });
        return res.end('<!doctype html><html lang="en"><meta charset="utf-8"><title>Signal not found</title><body><h1>Signal not found</h1><p>No current Form 4 signal exists for this ticker.</p><a href="/">Return to Insider Signal Daily</a></body></html>');
      }
      const host = req.headers.host || `localhost:${config.port}`;
      const baseUrl = config.publicBaseUrl || `http://${host}`;
      const cardUrl = `${baseUrl}/card/${encodeURIComponent(ticker)}`;
      if (cardMatch[2]) {
        res.writeHead(200, { 'content-type': 'image/svg+xml; charset=utf-8', 'access-control-allow-origin': '*' });
        return res.end(renderShareCardSvg(signal, brief));
      }
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return res.end(renderShareCard(signal, brief, cardUrl));
    }
    if (req.method === 'GET' && path === '/api/health') {
      const data = await getSignals();
      return json(res, 200, {
        ok: true, service: 'insider-signal-daily', version: '2.0.0',
        uptimeSec: Math.round((Date.now() - startedAt) / 1000),
        dataSource: data.source, filingsScanned: data.filingsScanned,
        linqConfigured: Boolean(config.linqNumber && config.linqApiKey),
        nebiusConfigured: Boolean(config.nebiusApiKey),
        stepfunConfigured: Boolean(config.stepfunApiKey),
        subscribers: subscriberCount(),
      });
    }
    if (req.method === 'GET' && path === '/api/brain') return json(res, 200, stepfunStatus());
    if (req.method === 'POST' && path === '/api/brain') {
      const body = JSON.parse(await readBody(req) || '{}');
      const reply = await handleMessage(body.from || 'brain-tester', body.text || 'START', 'web');
      return json(res, 200, { ...stepfunStatus(), reply });
    }
    if (req.method === 'GET' && (path === '/api/brief.json' || path === '/brief.json')) {
      const { data, brief } = await getEnrichedData();
      if (data.liveError) brief.live_error = sanitizeLiveError(data.liveError);
      return json(res, 200, brief);
    }
    if (req.method === 'GET' && path === '/api/signals') return json(res, 200, await getSignals());
    if (req.method === 'GET' && path === '/api/events.json') return json(res, 200, await getEnrichedEvents());
    if (req.method === 'GET' && path === '/api/stakes.json') return json(res, 200, await getEnrichedStakes());
    if (req.method === 'GET' && path === '/api/tools.json') {
      const host = req.headers.host || `localhost:${config.port}`;
      return json(res, 200, buildToolManifest(config.publicBaseUrl || `http://${host}`));
    }
    if (req.method === 'GET' && path === '/api/brief') {
      const lang = url.searchParams.get('lang') === 'zh' ? 'zh' : 'en';
      const brief = await makeBrief(lang);
      return json(res, 200, { lang, via: brief.via, fallbackReason: brief.fallbackReason ?? null, latencyMs: brief.latencyMs ?? null, text: brief.text, dataSource: brief.data.source });
    }
    if (req.method === 'GET' && path === '/api/turns') {
      return json(res, 200, { turns: lastTurns(5).map((t) => ({ ...t, from: String(t.from).replace(/\+?\d[\d\s-]{6,}\d/g, '[redacted]').replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[redacted]') })) });
    }
    if (req.method === 'POST' && path === '/api/turns') {
      const body = JSON.parse(await readBody(req) || '{}');
      if (!body.text) return json(res, 400, { error: 'text is required' });
      const reply = await handleMessage(body.from || 'web-demo', body.text, 'web');
      return json(res, 200, { reply });
    }
    if (req.method === 'POST' && (path === '/webhooks/linq' || path === '/api/linq/webhook')) {
      const raw = await readBody(req);
      if (!verifyLinqSignature(raw, req.headers)) return json(res, 401, { error: 'bad signature' });
      const parsed = parseLinqWebhook(JSON.parse(raw || '{}'));
      if (!parsed) return json(res, 200, { received: true, ignored: true });
      const reply = await handleMessage(parsed.from, parsed.text, 'linq');
      const send = await sendLinqReply(parsed.chatId, reply);
      // Linq ignores the response body; reply is included for sandbox testing.
      return json(res, 200, { received: true, reply, sent: send.sent });
    }
    return json(res, 404, { error: 'not found', path });
  } catch (err) {
    console.error(err);
    return json(res, 500, { error: String(err.message || err) });
  }
});

if (import.meta.url === `file://${process.argv[1]}`) {
  server.listen(config.port, () => {
    console.log(`Insider Signal Daily v2 on http://localhost:${config.port}`);
    console.log(`Linq number: ${config.linqNumber || '(unset — placeholder START button)'}`);
    console.log(`Brain: ${stepfunStatus().mode} · model ${config.stepfunModel} · ${config.stepfunBaseUrl}`);
  });
}
