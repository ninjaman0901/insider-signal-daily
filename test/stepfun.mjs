// Step 5 tests use an ephemeral environment-only dummy key and mocked fetch.
// No real credentials or network requests are used.
import assert from 'node:assert';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

process.env.STEPFUN_API_KEY = randomUUID();
process.env.STEPFUN_MODEL = 'step-5';
process.env.STEPFUN_BASE_URL = 'https://stepfun.test/v1';
process.env.STEPFUN_REASONING_EFFORT = 'medium';
process.env.STEPFUN_MAX_SIGNALS = '5';
process.env.STEPFUN_MAX_TOKENS = '2000';
process.env.SEC_CACHE_MS = '50';

const { enrichBrief, stepfunChat, stepfunStatus } = await import('../src/stepfun.js');
const { enrichEvents, enrichStakes } = await import('../src/intelligence.js');
const { buildBrief } = await import('../src/brief.js');
const { renderSignalCards } = await import('../src/home.js');
const { config } = await import('../src/config.js');
const { handleMessage } = await import('../src/agent.js');
const { server, sanitizeLiveError } = await import('../src/server.js');
const originalFetch = globalThis.fetch;
const originalSetTimeout = globalThis.setTimeout;
const backoffDelays = [];
globalThis.setTimeout = (callback, delay, ...args) => {
  if (delay >= 2000) {
    backoffDelays.push(delay);
    return originalSetTimeout(callback, 0, ...args);
  }
  return originalSetTimeout(callback, delay, ...args);
};
let calls = 0;
let requests = [];
let handler;

globalThis.fetch = async (url, options) => {
  if (!options?.body) {
    const target = String(url);
    if (target.startsWith('http://127.0.0.1:') || target.startsWith('http://localhost:')) return originalFetch(url, options);
    throw new TypeError('SEC network disabled in tests');
  }
  calls++;
  requests.push({ url, options, body: JSON.parse(options.body) });
  if (handler) return handler(options);
  return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: '[]' } }], usage: { prompt_tokens: 11, completion_tokens: 22 } }) };
};

let passed = 0;
const check = (name, fn) => { fn(); passed++; console.log(`ok - ${name}`); };
const fixture = (count = 6) => buildBrief({
  source: 'test-edgar', filingsScanned: 40,
  signals: Array.from({ length: count }, (_, i) => ({
    ticker: `T${i}`, company: `Company ${i}`, score: 90 - i, valueUsd: 100000 + i,
    direction: i % 2 ? 'sell' : 'buy', roles: ['CEO'],
    people: [{ name: `Insider ${i}`, roles: ['CEO'], shares: 100 + i, price: 100, valueUsd: 100000 + i }],
  })),
});
const answer = (signal, overrides = {}) => ({
  ticker: signal.ticker, insider_name: signal.insider_name,
  why_it_matters_en: `The filing discloses a ${signal.action} by the named insider.`,
  why_it_matters_zh: '申报披露了具名内部人的交易。',
  skeptic_rebuttal_en: 'The amount may be small relative to unknown holdings, and footnotes may be incomplete.',
  skeptic_rebuttal_zh: '金额相对已知持仓可能较小，且脚注可能不完整。',
  ...overrides,
});
const respond = (items) => () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify(items) } }], usage: { prompt_tokens: 11, completion_tokens: 22 } }) });
const summaryAnswer = (record) => ({
  id: record.id,
  summary_en: 'The filing describes a material corporate event.',
  summary_zh: '申报披露了重要的公司事件。',
});
const deskResponder = (options) => {
  const payload = JSON.parse(JSON.parse(options.body).messages[1].content);
  const items = payload.signals ? payload.signals.map((signal) => answer(signal)) : payload.records.map((record) => summaryAnswer(record));
  return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify(items) } }], usage: { prompt_tokens: 7, completion_tokens: 9 } }) };
};

try {
  let brief = fixture();
  const zero = { ...brief, signals: [], by_ticker: {} };
  const zeroWithNotes = buildBrief({ source: 'test-edgar', filingsScanned: 40, signals: [] });
  const skipped = await enrichBrief(zero);
  check('zero signals skip model and preserve zero notes/source', () => {
    assert.equal(calls, 0);
    assert.equal(skipped.ai_enrichment.status, 'skipped-zero-signals');
    assert.equal(skipped.data_source, 'test-edgar');
    assert.deepEqual(skipped.signals, []);
    assert.equal(zeroWithNotes.zero_result_note_en, 'Scanned 40 Form 4 filings; no open-market insider buys or sales passed the noise filters today.');
    assert.equal(zeroWithNotes.zero_result_note_zh, '已扫描 40 份 Form 4 申报；今日没有通过噪音过滤的公开市场内部人买入或卖出。');
  });

  handler = () => new Promise((resolve) => setTimeout(() => resolve({
    ok: true, status: 200,
    json: async () => ({ choices: [{ message: { content: JSON.stringify(brief.signals.slice(0, 5).map((s) => answer(s))) } }], usage: { prompt_tokens: 11, completion_tokens: 22 } }),
  }), 10));
  const results = await Promise.all(Array.from({ length: 8 }, () => enrichBrief(brief)));
  const cached = await enrichBrief(brief);
  check('one batched call for top five; concurrent requests single-flight and cache', () => {
    assert.equal(calls, 1);
    assert.equal(results[0].ai_enrichment.signals_enriched, 5);
    assert.equal(cached.ai_enrichment.signals_enriched, 5);
    assert.equal(calls, 1);
    assert.ok(results[0].signals[0].why_it_matters_en);
    assert.equal(results[0].signals[0].by_ticker, undefined);
    assert.strictEqual(results[0].by_ticker.T0[0], results[0].signals[0]);
    assert.equal(results[0].signals[5].why_it_matters_en, undefined);
    const input = requests[0].body;
    assert.equal(input.model, 'step-5');
    assert.equal(input.max_tokens, 2000);
    assert.equal(input.reasoning_effort, 'medium');
    assert.match(input.messages[0].content, /EXACTLY one JSON item per input signal/);
    assert.match(input.messages[0].content, /forbid ALL numerals/);
    assert.equal(input.messages.length, 2);
    const payload = JSON.parse(input.messages[1].content);
    assert.equal(payload.signals.length, 5);
    assert.equal(payload.data_source, 'test-edgar');
    assert.equal(payload.scanned_count, 40);
    assert.deepEqual(Object.keys(payload.signals[0]).sort(), ['action', 'company', 'data_source', 'insider_name', 'price', 'role', 'scanned_count', 'score', 'shares', 'ticker', 'value_usd'].sort());
  });
  check('status includes latency, usage and no secret', () => {
    const status = stepfunStatus();
    assert.equal(status.provider, 'StepFun');
    assert.equal(status.lastCall.ok, true);
    assert.deepEqual(status.lastCall.usage, { prompt_tokens: 11, completion_tokens: 22 });
    assert.equal(typeof status.lastCall.latencyMs, 'number');
    assert.ok(!JSON.stringify(status).includes(process.env.STEPFUN_API_KEY));
  });

  const page = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
  const badgeSource = page.match(/function brainBadgeText\(brain\) \{[\s\S]*?\n\}/)?.[0];
  assert.ok(badgeSource, 'homepage badge formatter exists');
  const badgeText = vm.runInNewContext(`${badgeSource}; brainBadgeText;`);
  check('homepage badge uses actual provider, model, latency, and honest fallback', () => {
    assert.match(badgeText(stepfunStatus()), /step-5 via StepFun · last call \d+ ms/);
    assert.equal(badgeText({ configured: true, provider: 'Custom Provider', model: 'custom-model', lastCall: { ok: true, latencyMs: 4081 } }), 'custom-model via Custom Provider · last call 4081 ms');
    assert.equal(badgeText({ configured: true, provider: 'Custom Provider', model: 'custom-model', lastCall: { ok: false, latencyMs: 123 } }), 'custom-model via Custom Provider · last call failed 123 ms');
    assert.equal(badgeText({ configured: false, provider: 'Unused Provider', model: 'unused-model' }), 'rule-based fallback (no model configured)');
    assert.doesNotMatch(page, /Nebius Token Factory|Nebius power-up/);
    assert.doesNotMatch(page, /🧠|📡|🗂/);
    assert.match(page, /\.stat-label[^}]*font-size:12px/);
    assert.match(page, /\.stat strong[^}]*font-size:30px/);
    assert.match(page, /\.score-ring-track[^}]*stroke:rgba\(255,255,255,\.12\)/);
    assert.match(page, /\.score-ring circle[^}]*stroke-width:8/);
    assert.doesNotMatch(page, /animateCounts/);
  });

  const eventFeed = { source: 'test-edgar-events', events: [{
    accession: '0000000000-26-000001', form_type: '8-K', filed: '2026-12-31', company: 'Test Co', ticker: 'TEST',
    item_codes: [{ code: '2.02', label: 'Earnings' }], url: 'https://www.sec.gov/test', one_line_en: 'Test Co filed an earnings event.', one_line_zh: '测试公司提交了盈利事件。',
  }] };
  const beforeEventSummary = calls;
  handler = deskResponder;
  const [eventSummaryA, eventSummaryB] = await Promise.all([enrichEvents(eventFeed), enrichEvents(eventFeed)]);
  check('event summaries are batched, validated, cached, and single-flight', () => {
    assert.equal(calls - beforeEventSummary, 1);
    assert.equal(eventSummaryA.ai_enrichment.status, 'enriched');
    assert.equal(eventSummaryA.ai_enrichment.records_enriched, 1);
    assert.equal(eventSummaryA.events[0].summary_en, 'The filing describes a material corporate event.');
    assert.equal(eventSummaryB.events[0].summary_zh, '申报披露了重要的公司事件。');
    assert.match(requests.at(-1).body.messages[0].content, /Form 8-K events/);
    assert.match(requests.at(-1).body.messages[0].content, /forbid ALL numerals/);
  });

  handler = (options) => {
    const payload = JSON.parse(JSON.parse(options.body).messages[1].content);
    const items = payload.records.map((record) => ({ ...summaryAnswer(record), summary_en: 'A fabricated 75% move.' }));
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify(items) } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }) };
  };
  const invalidEventFeed = { ...eventFeed, events: [{ ...eventFeed.events[0], accession: '0000000000-26-000002' }] };
  const invalidSummary = await enrichEvents(invalidEventFeed);
  check('invented numerals in event summaries are dropped and reported', () => {
    assert.equal(invalidSummary.ai_enrichment.status, 'partial-enriched');
    assert.equal(invalidSummary.ai_enrichment.drop_reasons['invented-number'], 1);
    assert.equal(invalidSummary.events[0].summary_en, undefined);
    assert.ok(invalidSummary.events[0].one_line_en);
  });

  handler = (options) => {
    const payload = JSON.parse(JSON.parse(options.body).messages[1].content);
    const items = payload.records.map((record) => {
      const item = summaryAnswer(record);
      delete item.summary_zh;
      return item;
    });
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify(items) } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }) };
  };
  const missingFieldFeed = { ...eventFeed, events: [{ ...eventFeed.events[0], accession: '0000000000-26-000004' }] };
  const missingFieldSummary = await enrichEvents(missingFieldFeed);
  check('missing model fields are dropped instead of treated as valid summaries', () => {
    assert.equal(missingFieldSummary.ai_enrichment.status, 'partial-enriched');
    assert.equal(missingFieldSummary.ai_enrichment.drop_reasons['missing-item'], 1);
    assert.equal(missingFieldSummary.events[0].summary_en, undefined);
    assert.equal(missingFieldSummary.events[0].summary_zh, undefined);
  });

  handler = () => ({ ok: false, status: 402 });
  const creditFeed = { ...eventFeed, events: [{ ...eventFeed.events[0], accession: '0000000000-26-000003' }] };
  const creditFallback = await enrichEvents(creditFeed);
  check('credit/HTTP failures keep deterministic event output with honest status', () => {
    assert.equal(creditFallback.ai_enrichment.status, 'fallback-http-402');
    assert.equal(creditFallback.ai_enrichment.retry_error_type, 'http-402');
    assert.equal(creditFallback.events[0].summary_en, undefined);
    assert.ok(creditFallback.events[0].one_line_en);
  });

  brief = fixture(1);
  brief.signals[0].score = 71;
  handler = respond([
    { ...answer(brief.signals[0], { why_it_matters_en: 'A fabricated $999,999 amount.' }), ticker: 'WRONG' },
    { ...answer(brief.signals[0]), ticker: 'ALSO-WRONG', insider_name: 'Wrong Person' },
  ]);
  const invalid = await enrichBrief(brief);
  check('ticker + insider mismatches are dropped', () => {
    assert.equal(invalid.ai_enrichment.signals_enriched, 0);
    assert.equal(invalid.ai_enrichment.drop_reasons['missing-item'], 1);
  });

  brief = fixture(1);
  brief.signals[0].score = 72;
  handler = respond([answer(brief.signals[0], { skeptic_rebuttal_en: 'It could represent 75% of holdings.' })]);
  const percent = await enrichBrief(brief);
  check('unsupported percentage drops explanation, keeps deterministic line', () => {
    assert.equal(percent.ai_enrichment.signals_enriched, 0);
    assert.ok(percent.signals[0].one_line_en);
    assert.equal(percent.signals[0].skeptic_rebuttal_en, undefined);
  });

  brief = fixture(1);
  brief.signals[0].score = 73;
  handler = respond([answer(brief.signals[0], { why_it_matters_en: 'x'.repeat(241) })]);
  const long = await enrichBrief(brief);
  check('over-length explanations are dropped', () => assert.equal(long.ai_enrichment.signals_enriched, 0));

  brief = fixture(1);
  brief.signals[0].score = 78;
  handler = respond([answer(brief.signals[0], { why_it_matters_en: 'The disclosed score is 90 out of 100.' })]);
  const quotedNumber = await enrichBrief(brief);
  check('even input numerals are rejected inside explanations', () => {
    assert.equal(quotedNumber.ai_enrichment.signals_enriched, 0);
    assert.equal(quotedNumber.ai_enrichment.drop_reasons['invented-number'], 1);
  });

  brief = fixture(1);
  brief.signals[0].score = 79;
  handler = respond([answer(brief.signals[0], { skeptic_rebuttal_en: 'The insider may have sold three shares.' })]);
  const spelledNumber = await enrichBrief(brief);
  check('spelled-out share counts are also rejected', () => {
    assert.equal(spelledNumber.ai_enrichment.signals_enriched, 0);
    assert.equal(spelledNumber.ai_enrichment.drop_reasons['invented-number'], 1);
  });

  brief = fixture(3);
  brief.signals.forEach((signal, index) => { signal.score = 61 - index; });
  const beforeRetry = calls;
  handler = (options) => {
    const payload = JSON.parse(JSON.parse(options.body).messages[1].content);
    const items = calls === beforeRetry + 1 ? payload.signals.slice(0, 1) : payload.signals;
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify(items.map((s) => answer(s))) } }], usage: { prompt_tokens: 11, completion_tokens: 22 } }) };
  };
  const retried = await enrichBrief(brief);
  check('partial first response retries only missing signals and merges success', () => {
    assert.equal(calls - beforeRetry, 2);
    assert.equal(retried.ai_enrichment.status, 'enriched');
    assert.equal(retried.ai_enrichment.signals_requested, 3);
    assert.equal(retried.ai_enrichment.signals_enriched, 3);
    assert.equal(retried.ai_enrichment.attempts, 2);
    assert.deepEqual(retried.ai_enrichment.drop_reasons, { 'missing-item': 0, 'name-mismatch': 0, 'invented-number': 0, 'over-length': 0 });
    const retryPayload = JSON.parse(requests.at(-1).body.messages[1].content);
    assert.deepEqual(retryPayload.signals.map((s) => s.ticker), ['T1', 'T2']);
    assert.match(requests.at(-1).body.messages[0].content, /STRICT RETRY 1 OF 2/);
    assert.match(requests.at(-1).body.messages[0].content, /exactly 2 JSON items/);
    assert.deepEqual(retried.ai_enrichment.usage, { prompt_tokens: 22, completion_tokens: 44 });
  });

  brief = fixture(1);
  brief.signals[0].score = 60;
  const beforeTickerOnly = calls;
  handler = respond([answer(brief.signals[0], { insider_name: 'Incorrect Name' })]);
  const tickerOnly = await enrichBrief(brief);
  check('unique ticker falls back to ticker-only alignment', () => {
    assert.equal(calls - beforeTickerOnly, 1);
    assert.equal(tickerOnly.ai_enrichment.status, 'enriched');
    assert.equal(tickerOnly.ai_enrichment.signals_enriched, 1);
  });

  brief = fixture(5);
  brief.signals.forEach((signal, index) => { signal.score = 59 - index; });
  brief.signals[1].ticker = 'DUP';
  brief.signals[2].ticker = 'DUP';
  const dropItems = [
    answer(brief.signals[0]),
    answer(brief.signals[1], { insider_name: 'Wrong Person' }),
    answer(brief.signals[2], { why_it_matters_en: 'A fabricated 75% move.' }),
    answer(brief.signals[3], { why_it_matters_en: 'x'.repeat(241) }),
    answer(brief.signals[4], { ticker: 'UNKNOWN' }),
  ];
  const beforeDrops = calls;
  handler = respond(dropItems);
  const partial = await enrichBrief(brief);
  check('drop reasons count final causes and incomplete coverage is partial-enriched', () => {
    assert.equal(calls - beforeDrops, 3);
    assert.equal(partial.ai_enrichment.status, 'partial-enriched');
    assert.equal(partial.ai_enrichment.signals_requested, 5);
    assert.equal(partial.ai_enrichment.signals_enriched, 1);
    assert.equal(partial.ai_enrichment.attempts, 3);
    assert.deepEqual(partial.ai_enrichment.drop_reasons, { 'missing-item': 1, 'name-mismatch': 1, 'invented-number': 1, 'over-length': 1 });
    assert.ok(partial.signals.every((signal) => signal.one_line_en));
  });
  check('partial homepage cards show only validated explanations and disclose missing coverage', () => {
    const cards = renderSignalCards(partial);
    assert.match(cards, /AI explanations partial/);
    assert.equal((cards.match(/Why it matters/g) || []).length, 1);
    assert.equal((cards.match(/Skeptic/g) || []).length, 1);
    assert.equal((cards.match(/class="one-line"/g) || []).length, 5);
    assert.match(cards, /class="score-ring"/);
    assert.match(cards, /class="signal-meta"/);
  });

  brief = fixture(2);
  brief.signals.forEach((signal, index) => { signal.score = 80 - index; });
  const beforeNetwork = calls;
  backoffDelays.length = 0;
  let networkAttempts = 0;
  handler = (options) => {
    networkAttempts++;
    if (networkAttempts === 1) throw new TypeError('simulated network failure');
    const payload = JSON.parse(JSON.parse(options.body).messages[1].content);
    return { ok:true, status:200, json:async () => ({ choices:[{ message:{ content:JSON.stringify(payload.signals.map((signal) => answer(signal))) } }], usage:{ prompt_tokens:4, completion_tokens:5 } }) };
  };
  const networkRecovered = await enrichBrief(brief);
  check('network failure retries with backoff then merges successful explanations', () => {
    assert.equal(calls - beforeNetwork, 2);
    assert.equal(networkRecovered.ai_enrichment.status, 'enriched');
    assert.equal(networkRecovered.ai_enrichment.attempts, 2);
    assert.equal(backoffDelays.length, 1);
    assert.ok(backoffDelays[0] >= 2000 && backoffDelays[0] < 2250);
  });

  brief = fixture(1);
  brief.signals[0].score = 81;
  const beforeRateLimit = calls;
  backoffDelays.length = 0;
  let rateLimitAttempts = 0;
  handler = () => {
    rateLimitAttempts++;
    return rateLimitAttempts === 1
      ? { ok:false, status:429, headers:{ get:() => '7' } }
      : { ok:true, status:200, json:async () => ({ choices:[{ message:{ content:JSON.stringify([answer(brief.signals[0])]) } }], usage:{ prompt_tokens:4, completion_tokens:5 } }) };
  };
  const rateLimitRecovered = await enrichBrief(brief);
  check('HTTP 429 respects Retry-After, caps delay, and recovers', () => {
    assert.equal(calls - beforeRateLimit, 2);
    assert.equal(rateLimitRecovered.ai_enrichment.status, 'enriched');
    assert.equal(rateLimitRecovered.ai_enrichment.attempts, 2);
    assert.equal(backoffDelays.length, 1);
    assert.ok(backoffDelays[0] >= 7000 && backoffDelays[0] <= 10000);
  });

  brief = fixture(3);
  brief.signals.forEach((signal, index) => { signal.score = 82 + index; });
  const beforeAllFail = calls;
  let allFailAttempts = 0;
  handler = () => {
    allFailAttempts++;
    if (allFailAttempts > 1) throw new TypeError('simulated persistent network failure');
    return { ok:true, status:200, json:async () => ({ choices:[{ message:{ content:JSON.stringify([answer(brief.signals[0])]) } }], usage:{ prompt_tokens:4, completion_tokens:5 } }) };
  };
  const allFailed = await enrichBrief(brief);
  check('all retries failing keeps partial deterministic output with sanitized error type', () => {
    assert.equal(calls - beforeAllFail, 3);
    assert.equal(allFailed.ai_enrichment.status, 'partial-enriched');
    assert.equal(allFailed.ai_enrichment.signals_enriched, 1);
    assert.equal(allFailed.ai_enrichment.attempts, 3);
    assert.equal(allFailed.ai_enrichment.retry_error_type, 'network');
    assert.doesNotMatch(allFailed.ai_enrichment.retry_error, /Bearer|sk-|simulated/);
    assert.ok(allFailed.signals.slice(1).every((signal) => signal.one_line_en && !signal.why_it_matters_en));
  });

  brief = fixture(1);
  brief.signals[0].score = 74;
  handler = () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: 'not json' } }] }) });
  const parseError = await enrichBrief(brief);
  check('parse failure has explicit fallback status and type', () => {
    assert.equal(parseError.ai_enrichment.status, 'fallback-parse-error');
    assert.equal(parseError.ai_enrichment.retry_error_type, 'parse');
    assert.equal(parseError.ai_enrichment.attempts, 3);
  });

  brief = fixture(1);
  brief.signals[0].score = 75;
  handler = () => { throw Object.assign(new Error('timeout'), { name: 'TimeoutError' }); };
  const timeout = await enrichBrief(brief);
  check('timeout has explicit fallback status and type', () => {
    assert.equal(timeout.ai_enrichment.status, 'fallback-timeout');
    assert.equal(timeout.ai_enrichment.retry_error_type, 'timeout');
    assert.equal(timeout.ai_enrichment.attempts, 3);
  });

  brief = fixture(1);
  brief.signals[0].score = 76;
  handler = () => ({ ok: false, status: 429 });
  const httpError = await enrichBrief(brief);
  check('HTTP failure has explicit fallback status and type', () => {
    assert.equal(httpError.ai_enrichment.status, 'fallback-http-429');
    assert.equal(httpError.ai_enrichment.retry_error_type, 'http-429');
    assert.equal(httpError.ai_enrichment.attempts, 3);
  });

  await new Promise((resolve) => setTimeout(resolve, 60));
  brief = fixture(1);
  brief.signals[0].score = 77;
  handler = respond([answer(brief.signals[0])]);
  const beforeExpiry = calls;
  const expired = await enrichBrief(brief);
  check('cache expires after SEC_CACHE_MS', () => {
    assert.equal(expired.ai_enrichment.status, 'enriched');
    assert.equal(calls - beforeExpiry, 1);
  });

  handler = (options) => {
    const payload = JSON.parse(JSON.parse(options.body).messages[1].content);
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify(payload.signals.map((s) => answer(s))) } }], usage: { prompt_tokens: 7, completion_tokens: 9 } }) };
  };
  const startReply = await handleMessage('+15550007777', 'BRIEF');
  const ticker = startReply.match(/\d+\. ([A-Z]+)/)?.[1];
  assert.ok(ticker, 'enriched brief should include a ticker');
  const detailReply = await handleMessage('+15550007777', `${ticker}?`);
  check('agent uses enriched sentences, bounded length, visible source; detail has paragraphs', () => {
    assert.match(startReply, /Step 5 explanations/);
    assert.match(startReply, /Skeptic:/);
    assert.match(startReply, /Data:.*(?:snapshot|live-edgar)/);
    assert.ok(startReply.length <= 900);
    assert.match(detailReply, /The filing discloses/);
    assert.match(detailReply, /The amount may be small/);
    assert.match(detailReply, /Data:.*(?:snapshot|live-edgar)/);
  });
  const unknownTicker = await handleMessage('+15550007777', 'ZZZZZ?');
  check('unknown ticker returns honest not-found reply without throwing', () => {
    assert.match(unknownTicker, /not in the current signal list/);
    assert.match(unknownTicker, /(?:snapshot|live-edgar)/);
  });

  await new Promise((resolve) => server.listen(0, resolve));
  handler = deskResponder;
  const base = `http://127.0.0.1:${server.address().port}`;
  const health = await (await fetch(`${base}/api/health`)).json();
  const endpointBrief = await (await fetch(`${base}/api/brief.json`)).json();
  check('server brief endpoint enriches and health reports StepFun without key', () => {
    assert.equal(health.stepfunConfigured, true);
    assert.ok(!JSON.stringify(health).includes(process.env.STEPFUN_API_KEY));
    assert.equal(endpointBrief.ai_enrichment.provider, 'StepFun');
    assert.ok(endpointBrief.data_source);
    assert.ok(endpointBrief.signals.some((s) => s.why_it_matters_en));
    if (endpointBrief.live_error) {
      assert.ok(endpointBrief.live_error.length <= 500);
      assert.doesNotMatch(endpointBrief.live_error, /https?:\/\/|Bearer\s+\S+|@/);
    }
  });
  const previousCacheMs = config.secCacheMs;
  config.secCacheMs = 5000;
  const endpointEvents = await (await fetch(`${base}/api/events.json`)).json();
  const endpointStakes = await (await fetch(`${base}/api/stakes.json`)).json();
  check('events and stakes endpoints return validated bilingual summaries', () => {
    assert.equal(endpointEvents.ai_enrichment.status, 'enriched');
    assert.ok(endpointEvents.events.some((event) => event.summary_en && event.summary_zh));
    assert.equal(endpointStakes.ai_enrichment.status, 'enriched');
    assert.ok(endpointStakes.stakes.some((stake) => stake.summary_en && stake.summary_zh));
  });
  const beforeHomepage = calls;
  const homepage = await (await fetch(`${base}/`)).text();
  const repeatedBrief = await (await fetch(`${base}/api/brief.json`)).json();
  config.secCacheMs = previousCacheMs;
  check('homepage HTML includes enriched bilingual cards and reuses cached brief enrichment', () => {
    assert.equal(calls, beforeHomepage, 'homepage and repeated brief must not add model calls');
    assert.equal(repeatedBrief.ai_enrichment.status, 'enriched');
    const firstCard = homepage.match(/<article class="signal"[^>]*>[\s\S]*?<\/article>/)?.[0];
    assert.ok(firstCard, 'first signal card is server-rendered');
    assert.match(firstCard, /Why it matters/);
    assert.match(firstCard, /Skeptic/);
    assert.match(firstCard, /The filing discloses/);
    assert.match(firstCard, /The amount may be small/);
    assert.match(firstCard, /lang="en"/);
    assert.match(firstCard, /lang="zh-CN"/);
    assert.doesNotMatch(firstCard, /<details/, 'first signal explanations are visible without interaction');
    assert.match(homepage, /class="explanations"/);
    assert.match(homepage, /class="score-ring"/);
    assert.match(homepage, /class="stat-strip"/);
    assert.match(homepage, /class="hero-signal"/);
    assert.match(homepage, /viewBox="0 0 80 80"/);
    assert.match(homepage, /stroke-width="8"/);
    assert.match(homepage, /r="35"/);
    assert.match(homepage, /aria-valuemin="0" aria-valuemax="100"/);
    assert.match(homepage, /data-count="/);
    assert.match(homepage, /Data:.*filings scanned/);
    assert.match(homepage, /class="hero-coverage"/);
    assert.match(homepage, /class="proof-band"/);
    assert.match(homepage, /class="proof-mini"/);
    assert.match(homepage, /id="events"/);
    assert.match(homepage, /id="stakes"/);
    assert.match(homepage, /Step 5 summary/);
    assert.doesNotMatch(homepage, /animateCounts/);
    const hero = homepage.match(/<aside class="hero-signal"[\s\S]*?<\/aside>/)?.[0];
    assert.ok(hero, 'featured top signal is server-rendered');
    assert.ok(hero.includes(endpointBrief.signals[0].ticker));
    assert.ok(hero.includes('signal score'));
    assert.ok(!homepage.includes(`<h3>${endpointBrief.signals[0].ticker}</h3>`), 'featured signal is not duplicated in the list');
  });
  check('live_error sanitizer redacts URLs, credentials, email, and control characters', () => {
    const secret = randomUUID();
    const clean = sanitizeLiveError(`fetch failed https://example.test/path?token=${secret} Bearer ${secret} user@example.test\nsk-${secret}`);
    assert.ok(!clean.includes(secret));
    assert.ok(!clean.includes('user@example.test'));
    assert.doesNotMatch(clean, /https?:\/\/|\n/);
    assert.match(clean, /\[redacted\]/);
    assert.match(clean, /\[url\]/);
    assert.match(clean, /\[email\]/);
  });
  server.close();
} finally {
  globalThis.fetch = originalFetch;
  globalThis.setTimeout = originalSetTimeout;
}
console.log(`\n${passed} StepFun checks passed`);
