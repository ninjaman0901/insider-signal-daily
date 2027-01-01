// StepFun Step 5 enrichment. Deterministic SEC facts go in; validated bilingual
// explanations come out. No news, market prices, holdings, or investment advice.
import { createHash } from 'node:crypto';
import { config } from './config.js';

let lastCall = null;
const cache = new Map(); // key -> { at, enrichment, signals }
const inFlight = new Map(); // key -> Promise<{ enrichment, signals }>

export function stepfunStatus() {
  return {
    provider: 'StepFun',
    baseUrl: config.stepfunBaseUrl,
    model: config.stepfunModel,
    configured: Boolean(config.stepfunApiKey),
    mode: config.stepfunApiKey ? 'stepfun' : 'rule-based-fallback',
    lastCall,
  };
}

export function stepfunFailure(error) {
  const type = error.status?.startsWith('fallback-http-')
    ? error.status.replace('fallback-', '')
    : error.status === 'fallback-timeout' ? 'timeout'
      : error.status === 'fallback-parse-error' ? 'parse' : 'network';
  return {
    status: error.status || 'fallback-parse-error',
    error: error.publicMessage || 'StepFun request failed',
    type,
  };
}

function retryAfterMs(value) {
  if (!value) return 0;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : 0;
}

// Returns { content, latencyMs, usage, model }; throws a safe classified error.
export async function stepfunChat(messages, { maxTokens = config.stepfunMaxTokens, reasoningEffort = config.stepfunReasoningEffort } = {}) {
  if (!config.stepfunApiKey) {
    const err = new Error('STEPFUN_API_KEY is not configured');
    err.status = 'not-configured';
    throw err;
  }
  const started = Date.now();
  try {
    const res = await fetch(`${config.stepfunBaseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${config.stepfunApiKey}`,
      },
      body: JSON.stringify({
        model: config.stepfunModel,
        messages,
        max_tokens: maxTokens,
        reasoning_effort: reasoningEffort,
      }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!res.ok) {
      const err = new Error(`StepFun HTTP ${res.status}`);
      err.status = `fallback-http-${res.status}`;
      if (res.status === 429 || res.status >= 500) {
        err.retryAfterMs = Math.min(10_000, retryAfterMs(res.headers?.get?.('retry-after')));
      }
      throw err;
    }
    const json = await res.json();
    const content = json?.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim()) throw new Error('StepFun returned no content');
    const result = {
      content,
      latencyMs: Date.now() - started,
      model: config.stepfunModel,
      usage: {
        prompt_tokens: json?.usage?.prompt_tokens ?? 0,
        completion_tokens: json?.usage?.completion_tokens ?? 0,
      },
    };
    lastCall = { at: new Date().toISOString(), latencyMs: result.latencyMs, model: result.model, usage: result.usage, ok: true };
    return result;
  } catch (err) {
    const parseFailure = err instanceof SyntaxError || /returned no content/i.test(String(err.message));
    const status = err.status || (err.name === 'TimeoutError' || err.name === 'AbortError'
      ? 'fallback-timeout' : parseFailure ? 'fallback-parse-error' : 'fallback-network-error');
    err.status = status;
    err.publicMessage = status === 'not-configured' ? 'STEPFUN_API_KEY is not configured' : `StepFun ${status}`;
    lastCall = { at: new Date().toISOString(), latencyMs: Date.now() - started, model: config.stepfunModel, usage: { prompt_tokens: 0, completion_tokens: 0 }, ok: false, error: err.publicMessage };
    throw err;
  }
}

const fields = [
  ['why_it_matters_en', 240], ['why_it_matters_zh', 120],
  ['skeptic_rebuttal_en', 240], ['skeptic_rebuttal_zh', 120],
];

function fingerprint(signal) {
  return JSON.stringify([signal.ticker, signal.insider_name, signal.shares, signal.value_usd, signal.score]);
}

// Explanations are qualitative: deterministic fields carry every number.
export function safeText(value, max) {
  if (typeof value !== 'string') return { reason: 'missing-item' };
  const text = value.trim();
  if (!text) return { reason: 'missing-item' };
  if (/\p{Nd}/u.test(text) || /\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|dozen)\b/i.test(text)) {
    return { reason: 'invented-number' };
  }
  if (text.length > max) return { reason: 'over-length' };
  return { text };
}

const pairKey = (item) => JSON.stringify([item?.ticker, item?.insider_name]);

// Model must emit only an array; accept a fenced array defensively, nothing else.
export function parseArray(content) {
  let text = content.trim();
  const fence = text.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fence) text = fence[1].trim();
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    err.status = 'fallback-parse-error';
    throw err;
  }
  if (!Array.isArray(parsed)) {
    const err = new Error('StepFun response is not an array');
    err.status = 'fallback-parse-error';
    throw err;
  }
  return parsed;
}

function promptFor(signals) {
  return {
    system: `You explain deterministic SEC EDGAR Form 4 insider-trading signals in English and Simplified Chinese.
Return ONLY a JSON array with EXACTLY one JSON item per input signal, in the same order. Never omit, duplicate, or add items. No markdown or prose.
Each object must have exactly these keys: ticker, insider_name, why_it_matters_en, why_it_matters_zh, skeptic_rebuttal_en, skeptic_rebuttal_zh.
ticker and insider_name must be copied identically from that input signal.
why_it_matters_en and skeptic_rebuttal_en: at most 240 characters each. why_it_matters_zh and skeptic_rebuttal_zh: at most 120 characters each.
Use only input facts. Never invent company business, price moves, holdings, motivations, or additional context.
Never give buy/sell advice, price targets, or predictions. Explain why the disclosed action may matter, not what the stock will do.
Flag every sell as a weak signal.
The skeptic rebuttal must give plausible alternative explanations: liquidity/diversification for sells; unknown relative size; possible incomplete footnotes; or single-day noise.
Inside ALL explanation text, forbid ALL numerals, digits, dollar amounts, currency amounts, percentages, and share counts. Do not type any numeric character, even a value supplied in the input. Refer to size, role, and clusters qualitatively only; the deterministic fields already carry the numbers.`,
    user: JSON.stringify({ data_source: signals[0].data_source, scanned_count: signals[0].scanned_count, signals }),
  };
}

function metadata(status, extra = {}) {
  return {
    provider: 'StepFun', model: config.stepfunModel, status,
    generated_at: new Date().toISOString(), latency_ms: 0,
    usage: { prompt_tokens: 0, completion_tokens: 0 },
    signals_requested: 0, signals_enriched: 0,
    attempts: 0,
    drop_reasons: { 'missing-item': 0, 'name-mismatch': 0, 'invented-number': 0, 'over-length': 0 },
    ...extra,
  };
}

async function requestBatch(entries, retryNumber = 0) {
  const selected = entries.map((entry) => entry.signal);
  const prompt = promptFor(selected);
  const reminder = retryNumber
    ? `\nSTRICT RETRY ${retryNumber} OF 2: Return exactly ${selected.length} JSON items, one for every supplied signal, in the same order. Copy ticker and insider_name exactly. Explanation fields must contain no numerals, digits, currency amounts, percentages, or share counts, and must satisfy every length limit.`
    : '';
  const result = await stepfunChat([
    { role: 'system', content: prompt.system + reminder },
    { role: 'user', content: prompt.user },
  ]);
  const items = parseArray(result.content);
  const used = new Set();
  const tickerCounts = new Map();
  for (const { signal } of entries) tickerCounts.set(signal.ticker, (tickerCounts.get(signal.ticker) || 0) + 1);
  const find = (signal) => {
    const exact = items.findIndex((item, index) => !used.has(index) && pairKey(item) === pairKey(signal));
    if (exact >= 0) return exact;
    if (tickerCounts.get(signal.ticker) === 1) {
      return items.findIndex((item, index) => !used.has(index) && item?.ticker === signal.ticker);
    }
    return -1;
  };
  const enriched = new Map();
  const reasons = new Map();
  for (const { signal, index } of entries) {
    const found = find(signal);
    if (found < 0) {
      const tickerExists = items.some((item) => item?.ticker === signal.ticker);
      reasons.set(index, tickerExists ? 'name-mismatch' : 'missing-item');
      continue;
    }
    used.add(found);
    const item = items[found];
    const text = {};
    let reason = null;
    for (const [key, max] of fields) {
      const checked = safeText(item[key], max);
      if (checked.reason) { reason = checked.reason; break; }
      text[key] = checked.text;
    }
    if (reason) reasons.set(index, reason);
    else enriched.set(index, text);
  }
  return { latencyMs: result.latencyMs, usage: result.usage, enriched, reasons };
}

async function requestEnrichment(entries) {
  const enriched = new Map();
  const reasons = new Map();
  const backoffMs = [2000, 5000];
  let pending = entries;
  let latencyMs = 0;
  let usage = { prompt_tokens: 0, completion_tokens: 0 };
  let attempts = 0;
  let lastError = null;
  let retryError = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    attempts++;
    const started = Date.now();
    try {
      const batch = await requestBatch(pending, attempt);
      latencyMs += batch.latencyMs;
      usage = { prompt_tokens: usage.prompt_tokens + batch.usage.prompt_tokens, completion_tokens: usage.completion_tokens + batch.usage.completion_tokens };
      for (const [index] of batch.enriched) reasons.delete(index);
      for (const [index, text] of batch.enriched) enriched.set(index, text);
      for (const [index, reason] of batch.reasons) reasons.set(index, reason);
      pending = entries.filter((entry) => reasons.has(entry.index));
      lastError = null;
      retryError = null;
      if (!pending.length) break;
    } catch (err) {
      latencyMs += Date.now() - started;
      lastError = err;
      retryError = stepfunFailure(err);
      if (err.status === 'not-configured' || attempt === 2) {
        if (!enriched.size) { err.attempts = attempts; throw err; }
        break;
      }
    }
    if (attempt < 2) {
      const jitter = Math.floor(Math.random() * 250);
      const delay = lastError?.retryAfterMs
        ? Math.min(10_000, Math.max(backoffMs[attempt], lastError.retryAfterMs) + jitter)
        : backoffMs[attempt] + jitter;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  }
  return { enriched, reasons, latencyMs, usage, attempts, retryError };
}

export async function enrichBrief(brief) {
  const selected = (brief.signals || []).slice(0, config.stepfunMaxSignals).map((s) => ({
    ticker: s.ticker, company: s.company, insider_name: s.insider_name, role: s.role,
    action: s.action, shares: s.shares, price: s.price, value_usd: s.value_usd, score: s.score,
    data_source: brief.data_source, scanned_count: brief.scanned_count,
  }));
  if (!selected.length) {
    return { ...brief, ai_enrichment: metadata('skipped-zero-signals') };
  }
  const entries = selected.map((signal, index) => ({ signal, index }));
  if (!config.stepfunApiKey) {
    return { ...brief, ai_enrichment: metadata('not-configured', { signals_requested: selected.length }) };
  }
  const key = `${brief.date}:${createHash('sha256').update(JSON.stringify(selected.map(fingerprint))).digest('hex')}`;
  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < config.secCacheMs) {
    return applyEnrichment(brief, cached.enrichment, cached.signals);
  }
  if (!inFlight.has(key)) {
    const promise = requestEnrichment(entries).then((result) => {
      const drop_reasons = { 'missing-item': 0, 'name-mismatch': 0, 'invented-number': 0, 'over-length': 0 };
      for (const reason of result.reasons.values()) drop_reasons[reason]++;
      const status = result.enriched.size === selected.length ? 'enriched' : 'partial-enriched';
      result.enrichment = metadata(status, {
        latency_ms: result.latencyMs, usage: result.usage,
        signals_requested: selected.length, signals_enriched: result.enriched.size,
        attempts: result.attempts, drop_reasons,
        ...(result.retryError ? { retry_error: result.retryError.error, retry_error_type: result.retryError.type } : {}),
      });
      cache.set(key, { at: Date.now(), enrichment: result.enrichment, signals: result.enriched });
      return result;
    }).catch((err) => {
      const reason = stepfunFailure(err);
      const result = { enrichment: metadata(reason.status, { error: reason.error, signals_requested: selected.length, attempts: err.attempts || 0, retry_error_type: reason.type }), enriched: new Map() };
      cache.set(key, { at: Date.now(), enrichment: result.enrichment, signals: result.enriched });
      return result;
    })
      .finally(() => inFlight.delete(key));
    inFlight.set(key, promise);
  }
  const result = await inFlight.get(key);
  return applyEnrichment(brief, result.enrichment, result.enriched);
}

function applyEnrichment(brief, enrichment, enriched) {
  if (!enriched.size) return { ...brief, ai_enrichment: { ...enrichment } };
  const signals = brief.signals.map((signal, index) => {
    const text = enriched.get(index);
    return text ? { ...signal, ...text } : { ...signal };
  });
  const by_ticker = {};
  for (const signal of signals) (by_ticker[signal.ticker] ||= []).push(signal);
  return { ...brief, signals, by_ticker, ai_enrichment: { ...enrichment } };
}
