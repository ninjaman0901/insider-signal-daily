// Insider Signal Daily v2 — dependency-light Node server (no npm install).
// Routes:
//   GET  /                  companion page (big START button -> iMessage)
//   GET  /api/health        200 liveness + config summary (no secrets)
//   GET  /api/turns         last 50 messages, oldest first
//   POST /api/turns         {from, text} -> {reply}  (web demo / testing)
//   GET  /api/brain         model id, provider, mode, last latency (no secrets)
//   GET  /api/signals       scored Form 4 signals (live EDGAR or snapshot)
//   GET  /api/brief?lang=   today's brief text (en|zh)
//   POST /webhooks/linq     Linq message.received webhook (alias /api/linq/webhook)
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { config } from './config.js';
import { getSignals } from './sec.js';
import { buildBrief } from './brief.js';
import { enrichBrief, stepfunStatus } from './stepfun.js';
import { renderHeroSignal, renderHomeStats, renderSignalCards } from './home.js';
import { handleMessage, lastTurns, makeBrief, subscriberCount } from './agent.js';
import { parseLinqWebhook, sendLinqReply, verifyLinqSignature } from './linq.js';

const startedAt = Date.now();
const pageTemplate = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
const demoPage = await readFile(new URL('../public/demo.html', import.meta.url), 'utf8');

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);

function renderPage(data, brief) {
  const start = config.linqNumber
    ? `<a class="start" href="sms:${config.linqNumber}?&body=START"><svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M3 3.5h10v7H8l-3.5 3v-3H3v-7Z" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>START on iMessage</a>`
    : `<a class="start disabled" aria-disabled="true">START on iMessage — coming soon</a>`;
  const note = config.linqNumber
    ? `Opens Messages addressed to ${config.linqNumber} with START pre-filled. First brief arrives in the thread immediately; subscribe for Mon–Fri 08:00 ET. Reply STOP any time to opt out, HANDOFF for a human.`
    : 'Linq number not configured yet (set LINQ_NUMBER) — the button activates automatically once the sandbox line is provisioned. The web demo below runs the same agent.';
  const dataBadge = data.source === 'live-edgar'
    ? `<svg viewBox="0 0 12 12" aria-hidden="true"><circle class="status-dot" cx="6" cy="6" r="3" style="fill:var(--buy)"/></svg>live EDGAR · ${brief.scanned_count} filings`
    : `<svg viewBox="0 0 12 12" aria-hidden="true"><circle class="status-dot" cx="6" cy="6" r="3"/></svg>snapshot ${escapeHtml(data.asOf || brief.date)}`;
  const source = `<p class="sub data-source">Data: ${escapeHtml(brief.data_source)} · ${escapeHtml(brief.scanned_count)} filings scanned</p>`;
  const eyebrow = data.source === 'live-edgar' ? 'SEC FORM 4 · LIVE' : 'SEC FORM 4 · SNAPSHOT';
  return pageTemplate.replace('<!--START_BUTTON-->', start)
    .replace('<!--HERO_CTA-->', start)
    .replace('<!--HERO_EYEBROW-->', eyebrow)
    .replace('<!--HERO_SIGNAL-->', renderHeroSignal(brief))
    .replace('<!--STATS-->', renderHomeStats(brief))
    .replace('<p class="note" id="start-note"></p>', `<p class="note" id="start-note">${note}</p>`)
    .replace('<span class="badge" id="data-badge">data: loading…</span>', `<span class="badge" id="data-badge">${dataBadge}</span>`)
    .replace('<div id="signals">Loading live SEC EDGAR Form 4 feed…</div>', `<div id="signals">${source}${renderSignalCards(brief, { skipFeaturedTicker: true })}</div>`);
}

async function getEnrichedData() {
  const data = await getSignals();
  return { data, brief: await enrichBrief(buildBrief(data)) };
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
      const { data, brief } = await getEnrichedData();
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      return res.end(renderPage(data, brief));
    }
    if (req.method === 'GET' && path === '/demo') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); return res.end(demoPage); }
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
