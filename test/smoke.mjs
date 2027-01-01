// Smoke test: boots the server on an ephemeral port and exercises every
// proof endpoint + the conversation flow. Run: npm test
import assert from 'node:assert';
// Smoke tests exercise the deterministic no-key path, never a real provider.
delete process.env.STEPFUN_API_KEY;
delete process.env.STEPFUN_MODEL;
delete process.env.STEPFUN_BASE_URL;
delete process.env.STEPFUN_REASONING_EFFORT;
delete process.env.STEPFUN_MAX_SIGNALS;
delete process.env.STEPFUN_MAX_TOKENS;
const { server } = await import('../src/server.js');
const { buildBrief } = await import('../src/brief.js');
const { renderEventCards, renderSignalCards, renderStakeCards } = await import('../src/home.js');
const { scoreFilings, parseForm4 } = await import('../src/sec.js');

await new Promise((r) => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
const originalFetch = globalThis.fetch;
globalThis.fetch = (url, options) => {
  const target = String(url);
  if (target.startsWith('http://127.0.0.1:') || target.startsWith('http://localhost:')) return originalFetch(url, options);
  return Promise.reject(new TypeError('SEC network disabled in smoke test'));
};
const get = async (p) => { const r = await fetch(base + p); return { status: r.status, body: await r.json() }; };
const post = async (p, obj) => {
  const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(obj) });
  return { status: r.status, body: await r.json() };
};
let passed = 0;
const check = (name, fn) => { fn(); passed++; console.log(`ok - ${name}`); };

const health = await get('/api/health');
check('GET /api/health 200 ok', () => { assert.equal(health.status, 200); assert.equal(health.body.ok, true); assert.equal(health.body.stepfunConfigured, false); });

const brain = await get('/api/brain');
check('GET /api/brain model + base url, no secret', () => {
  assert.match(brain.body.baseUrl, /api\.stepfun\.ai\/v1/);
  assert.equal(brain.body.provider, 'StepFun');
  assert.equal(brain.body.model, 'step-5');
  assert.ok(!JSON.stringify(brain.body).match(/sk-|Bearer/));
});

const page = await (await fetch(base + '/')).text();
check('GET / exposes progressive motion hooks and reduced-motion bypass', () => {
  assert.match(page, /data-reveal/);
  assert.match(page, /data-count="/);
  assert.match(page, /data-animate="score"/);
  assert.match(page, /data-motion-block/);
  assert.match(page, /class="chat-panel" data-reveal="replay"/);
  assert.match(page, /class="quick" data-reveal="replay" data-motion-block/);
  assert.match(page, /id="chat" data-reveal="replay" data-motion-block/);
  assert.match(page, /<footer data-reveal="replay">/);
  assert.match(page, /data-scroll-progress/);
  assert.match(page, /data-hero-panel/);
  assert.match(page, /prefers-reduced-motion:reduce/);
  assert.match(page, /IntersectionObserver/);
});
check('GET / companion page with START button', () => {
  assert.match(page, /START/); assert.match(page, /Insider Signal Daily/);
  assert.match(page, /brain\.provider/); assert.match(page, /no model configured/);
  assert.match(page, /class="stat-strip"/);
  assert.match(page, /View brief\.json/);
  assert.match(page, /class="proof-links"/);
  assert.match(page, /class="hero-signal"/);
  assert.match(page, /class="hero-coverage"/);
  assert.match(page, /class="proof-band"/);
  assert.match(page, /class="proof-mini"/);
  assert.match(page, /class="how-it-works"/);
  assert.match(page, /id="events"/);
  assert.match(page, /id="stakes"/);
  assert.match(page, /AI summaries unavailable — deterministic filings only/);
  assert.doesNotMatch(page, /animateCounts/);
  assert.match(page, /data-count="/);
  assert.match(page, /aria-valuenow="/);
  assert.doesNotMatch(page, /Nebius Token Factory|Nebius power-up/);
  if (page.includes('<article class="signal"')) {
    assert.match(page, /AI explanations unavailable — rule-based brief/);
    assert.doesNotMatch(page, /class="explanations"/);
  } else {
    assert.match(page, /no open-market insider buys or sales passed the noise filters today/);
  }
});

const eventsResponse = await fetch(base + '/api/events.json');
const eventsJson = await eventsResponse.json();
check('GET /api/events.json returns CORS snapshot fallback without fake summaries', () => {
  assert.equal(eventsResponse.status, 200);
  assert.equal(eventsResponse.headers.get('access-control-allow-origin'), '*');
  assert.equal(eventsJson.source, 'snapshot-events');
  assert.equal(eventsJson.ai_enrichment.status, 'not-configured');
  assert.ok(eventsJson.events.length > 0);
  assert.ok(eventsJson.events.every((event) => event.item_codes.length && !event.summary_en));
  assert.ok(eventsJson.live_error);
  assert.doesNotMatch(eventsJson.live_error, /https?:\/\/|Bearer|sk-/);
});

const stakesResponse = await fetch(base + '/api/stakes.json');
const stakesJson = await stakesResponse.json();
check('GET /api/stakes.json returns CORS snapshot fallback and omits unparseable stakes', () => {
  assert.equal(stakesResponse.status, 200);
  assert.equal(stakesResponse.headers.get('access-control-allow-origin'), '*');
  assert.equal(stakesJson.source, 'snapshot-stakes');
  assert.equal(stakesJson.ai_enrichment.status, 'not-configured');
  assert.ok(stakesJson.stakes.length > 0);
  assert.ok(stakesJson.stakes.every((stake) => stake.filer && stake.subject_company && !stake.summary_en));
  assert.ok(stakesJson.stakes.every((stake) => !Object.hasOwn(stake, 'stake_percent') || Number.isFinite(stake.stake_percent)));
  assert.ok(stakesJson.live_error);
});

const toolsResponse = await fetch(base + '/api/tools.json');
const toolsJson = await toolsResponse.json();
check('GET /api/tools.json exposes CORS agent tool manifest', () => {
  assert.equal(toolsResponse.status, 200);
  assert.equal(toolsResponse.headers.get('access-control-allow-origin'), '*');
  assert.deepEqual(toolsJson.tools.map((tool) => tool.name), ['get_brief', 'get_events', 'get_stakes']);
  assert.ok(toolsJson.tools.every((tool) => tool.description && tool.params && tool.example_response_shape));
});

const shareResponse = await fetch(base + '/card/TEAM');
const shareHtml = await shareResponse.text();
check('GET /card/:ticker returns standalone OG signal card', () => {
  assert.equal(shareResponse.status, 200);
  assert.match(shareResponse.headers.get('content-type'), /text\/html/);
  assert.match(shareHtml, /property="og:title"/);
  assert.match(shareHtml, /property="og:image"/);
  assert.match(shareHtml, /class="ring"/);
  assert.match(shareHtml, /class="why zh"/);
  assert.match(shareHtml, /TEAM/);
});
const shareSvg = await fetch(base + '/card/TEAM.svg');
const shareSvgBody = await shareSvg.text();
check('GET /card/:ticker.svg returns standalone OG image', () => {
  assert.equal(shareSvg.status, 200);
  assert.match(shareSvg.headers.get('content-type'), /image\/svg\+xml/);
  assert.match(shareSvgBody, /<svg/);
});

const fallbackEvents = renderEventCards({ events: [{ company: 'Test Co', form_type: '8-K', filed: '2026-12-31', item_codes: [{ code: '2.02', label: 'Earnings' }], one_line_en: 'Test Co filed an earnings event.' }], ai_enrichment: { status: 'not-configured' } });
const fallbackStakes = renderStakeCards({ stakes: [{ subject_company: 'Test Issuer', filer: 'Test Filer', form_type: 'SC 13D', filed: '2026-12-31', accession: 'test', one_line_en: 'Test Filer reported a stake.' }], ai_enrichment: { status: 'not-configured' } });
check('homepage event timeline and stake table fallback never invent AI summaries', () => {
  assert.match(fallbackEvents, /AI summaries unavailable — deterministic filings only/);
  assert.match(fallbackEvents, /Test Co filed an earnings event/);
  assert.match(fallbackEvents, /class="event-timeline"/);
  assert.match(fallbackEvents, /class="event-row" data-reveal="replay"/);
  assert.match(fallbackEvents, /class="event-heading" data-motion-block/);
  assert.doesNotMatch(fallbackEvents, /class="signal intel-card"/);
  assert.doesNotMatch(fallbackEvents, /Step 5 summary|class="explanations"/);
  assert.match(fallbackStakes, /class="stakes-table"/);
  assert.match(fallbackStakes, /class="stakes-table-wrap" data-reveal="replay"/);
  assert.match(fallbackStakes, /aria-label="Stake percentage unavailable"/);
  assert.doesNotMatch(fallbackStakes, /class="signal intel-card"/);
  assert.doesNotMatch(fallbackStakes, /Step 5 summary|class="explanations"/);
});

const fallbackBrief = buildBrief({ source: 'snapshot', filingsScanned: 1, signals: [{
  ticker: 'TEST', company: 'Test Co', score: 50, valueUsd: 590, direction: 'buy', roles: ['CEO'],
  people: [{ name: 'Test Insider', roles: ['CEO'], shares: 1, price: 590, valueUsd: 590 }],
}] });
fallbackBrief.ai_enrichment = { status: 'not-configured' };
const fallbackCards = renderSignalCards(fallbackBrief);
check('homepage fallback cards keep deterministic one-liner and never invent explanations', () => {
  assert.match(fallbackCards, /AI explanations unavailable — rule-based brief/);
  assert.match(fallbackCards, /Test Insider/);
  assert.match(fallbackCards, /<b>\$590<\/b> value/);
  assert.doesNotMatch(fallbackCards, /\$0\.00M|\$1K/);
  assert.doesNotMatch(fallbackCards, /Why it matters|Skeptic|class="explanations"/);
});
const zeroCards = renderSignalCards(buildBrief({ source: 'snapshot', filingsScanned: 0, signals: [] }));
check('homepage zero-signal cards preserve existing bilingual zero-result notes', () => {
  assert.match(zeroCards, /Scanned 0 Form 4 filings; no open-market insider buys or sales passed the noise filters today\./);
  assert.match(zeroCards, /已扫描 0 份 Form 4 申报；今日没有通过噪音过滤的公开市场内部人买入或卖出。/);
  assert.doesNotMatch(zeroCards, /AI explanations unavailable/);
});

const start = await post('/api/turns', { from: '+15550001111', text: 'START' });
check('POST /api/turns START -> brief reply', () => {
  assert.match(start.body.reply, /Insider Signal Daily/);
  assert.ok(!JSON.stringify(start.body).match(/sk-|Bearer/));
});

const sub = await post('/api/turns', { from: '+15550001111', text: 'SUBSCRIBE' });
check('SUBSCRIBE states first-brief timing', () => assert.match(sub.body.reply, /first scheduled brief is .*08:00 ET/));

const stop = await post('/api/turns', { from: '+15550001111', text: 'STOP' });
check('STOP confirms opt-out semantics', () => assert.match(stop.body.reply, /unsubscribed/i));

const handoff = await post('/api/turns', { from: '+15550001111', text: 'HANDOFF' });
check('HANDOFF pauses agent', () => assert.match(handoff.body.reply, /Handed off/));

const turns = await get('/api/turns');
check('GET /api/turns oldest first, <=50', () => {
  assert.ok(turns.body.turns.length >= 5 && turns.body.turns.length <= 50);
  assert.ok(turns.body.turns[0].id < turns.body.turns.at(-1).id);
});

const hook = await post('/webhooks/linq', {
  api_version: 'v3', webhook_version: '2026-02-03', event_type: 'message.received', event_id: 'test-1',
  data: { id: 'm1', direction: 'inbound', chat: { id: 'chat-1' },
          sender_handle: { handle: '+15550002222', service: 'iMessage' },
          parts: [{ type: 'text', value: 'BRIEF' }] },
});
check('POST /webhooks/linq message.received -> reply', () => {
  assert.equal(hook.body.received, true); assert.match(hook.body.reply, /Insider Signal Daily/);
});

const briefZh = await get('/api/brief?lang=zh');
check('GET /api/brief?lang=zh Chinese brief', () => assert.match(briefZh.body.text, /信号|简报/));
check('GET /api/brief uses honest rule fallback without key', () => assert.equal(briefZh.body.via, 'rule-based-fallback'));

const briefJson = await get('/api/brief.json');
check('GET /api/brief.json deterministic source and enrichment metadata', () => {
  assert.equal(briefJson.status, 200);
  assert.ok(briefJson.body.data_source);
  assert.ok(['not-configured', 'skipped-zero-signals'].includes(briefJson.body.ai_enrichment.status));
  assert.equal(briefJson.body.ai_enrichment.status, briefJson.body.signals.length ? 'not-configured' : 'skipped-zero-signals');
  assert.equal(briefJson.body.ai_enrichment.signals_requested, briefJson.body.signals.length);
  assert.equal(briefJson.body.ai_enrichment.signals_enriched, 0);
  assert.deepEqual(Object.keys(briefJson.body.ai_enrichment.drop_reasons).sort(), ['invented-number', 'missing-item', 'name-mismatch', 'over-length']);
  assert.ok(briefJson.body.signals.every((s) => s.one_line_en && !s.why_it_matters_en));
  assert.ok(!JSON.stringify(briefJson.body).match(/sk-|Bearer/));
});

// Scoring unit checks: cluster buy beats routine sale; noise codes dropped.
const filing = (ticker, insider, roles, code, usd, extra = {}) => ({
  ticker, company: ticker + ' Inc', insider, roles, is10b51: false, ...extra,
  txns: [{ code, shares: usd / 10, price: 10, valueUsd: usd, acquiredDisposed: code === 'P' ? 'A' : 'D' }],
});
const scored = scoreFilings([
  filing('AAA', 'Jane CEO', ['Chief Executive Officer'], 'P', 2_000_000),
  filing('AAA', 'John CFO', ['Chief Financial Officer'], 'P', 1_000_000),
  filing('BBB', 'Exec', ['Officer'], 'S', 12_000_000),
  filing('CCC', 'Exec', ['Officer'], 'M', 5_000_000), // option exercise: dropped
  filing('DDD', 'Exec', ['CEO'], 'P', 5_000_000, { is10b51: true }), // 10b5-1: dropped
]);
check('scoring: cluster buy top, noise/10b5-1 dropped', () => {
  assert.equal(scored[0].ticker, 'AAA');
  assert.ok(!scored.find((s) => s.ticker === 'CCC' || s.ticker === 'DDD'));
  assert.ok(scored.find((s) => s.ticker === 'BBB').score <= 45);
});

const parsed = parseForm4(`<ownershipDocument><issuer><issuerName>Acme</issuerName>
<issuerTradingSymbol>ACME</issuerTradingSymbol></issuer><reportingOwner>
<reportingOwnerId><rptOwnerName>Doe Jane</rptOwnerName></reportingOwnerId>
<reportingOwnerRelationship><isOfficer>1</isOfficer><officerTitle>Chief Executive Officer</officerTitle></reportingOwnerRelationship>
</reportingOwner><nonDerivativeTable><nonDerivativeTransaction>
<transactionCoding><transactionCode>P</transactionCode></transactionCoding>
<transactionAmounts><transactionShares><value>1000</value></transactionShares>
<transactionPricePerShare><value>25.5</value></transactionPricePerShare>
<transactionAcquiredDisposedCode><value>A</value></transactionAcquiredDisposedCode></transactionAmounts>
</nonDerivativeTransaction></nonDerivativeTable></ownershipDocument>`);
check('parseForm4 extracts ticker/insider/txn', () => {
  assert.equal(parsed.ticker, 'ACME'); assert.equal(parsed.txns[0].valueUsd, 25500);
});

console.log(`\n${passed} checks passed`);
server.close();
globalThis.fetch = originalFetch;
process.exit(0);
