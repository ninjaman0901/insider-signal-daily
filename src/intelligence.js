// Validated Step 5 one-line summaries for deterministic SEC intelligence records.
import { createHash } from 'node:crypto';
import { config } from './config.js';
import { parseArray, safeText, stepfunChat, stepfunFailure } from './stepfun.js';

const cache = new Map();
const inFlight = new Map();
const summaryFields = [['summary_en', 240], ['summary_zh', 120]];
const dropKeys = ['missing-item', 'id-mismatch', 'invented-number', 'over-length'];

function metadata(status, extra = {}) {
  return {
    provider: 'StepFun', model: config.stepfunModel, status,
    generated_at: new Date().toISOString(), latency_ms: 0,
    usage: { prompt_tokens: 0, completion_tokens: 0 },
    records_requested: 0, records_enriched: 0, attempts: 0,
    drop_reasons: Object.fromEntries(dropKeys.map((key) => [key, 0])),
    ...extra,
  };
}

function fingerprint(record) {
  return JSON.stringify(record);
}

function promptFor(records, kind) {
  const stakeRule = kind === 'activist stakes'
    ? 'Do not infer activist intent, coordination, market impact, or a missing stake percentage.'
    : 'Do not infer the business, market reaction, financial magnitude, or details beyond the supplied item labels.';
  return {
    system: `You summarize deterministic SEC EDGAR ${kind} records in English and Simplified Chinese.
Return ONLY a JSON array with EXACTLY one JSON item per input record, in the same order. Never omit, duplicate, or add items. No markdown or prose.
Each object must have exactly these keys: id, summary_en, summary_zh.
Copy id exactly from the corresponding input record.
summary_en must be at most 240 characters; summary_zh at most 120 characters.
Use only input facts. ${stakeRule}
Never give buy/sell advice, price targets, or predictions.
Inside ALL summary text, forbid ALL numerals, digits, dollar amounts, currency amounts, percentages, and share counts. Do not type any numeric character, even a value supplied in the input. Refer to size, role, and event type qualitatively only; deterministic fields already carry the numbers.`,
    user: JSON.stringify({ data_source: records[0].data_source, records }),
  };
}

async function requestBatch(entries, kind, retryNumber = 0) {
  const records = entries.map((entry) => entry.record);
  const prompt = promptFor(records, kind);
  const reminder = retryNumber
    ? `\nSTRICT RETRY ${retryNumber} OF 2: Return exactly ${records.length} JSON items, one for every supplied record, in the same order. Copy id exactly. Summary fields must contain no numerals, digits, currency amounts, percentages, or share counts, and must satisfy every length limit.`
    : '';
  const result = await stepfunChat([
    { role: 'system', content: prompt.system + reminder },
    { role: 'user', content: prompt.user },
  ]);
  const items = parseArray(result.content);
  const used = new Set();
  const enriched = new Map();
  const reasons = new Map();
  for (const entry of entries) {
    const found = items.findIndex((item, index) => !used.has(index) && item?.id === entry.record.id);
    if (found < 0) {
      reasons.set(entry.index, items.some((item) => item?.id !== undefined) ? 'id-mismatch' : 'missing-item');
      continue;
    }
    used.add(found);
    const item = items[found];
    const text = {};
    let reason = null;
    for (const [field, max] of summaryFields) {
      const checked = safeText(item[field], max);
      if (checked.reason) { reason = checked.reason; break; }
      text[field] = checked.text;
    }
    if (reason) reasons.set(entry.index, reason);
    else enriched.set(entry.index, text);
  }
  return { latencyMs: result.latencyMs, usage: result.usage, enriched, reasons };
}

async function requestSummarization(entries, kind) {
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
      const batch = await requestBatch(pending, kind, attempt);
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

export async function summarizeRecords(records, { kind, toInput, maxRecords = config.stepfunMaxSignals }) {
  const selected = records.slice(0, maxRecords).map((record, index) => ({ record: toInput(record), index }));
  if (!selected.length) return { records, ai_enrichment: metadata('skipped-zero-records') };
  if (!config.stepfunApiKey) {
    return { records, ai_enrichment: metadata('not-configured', { records_requested: selected.length }) };
  }
  const date = new Date().toISOString().slice(0, 10);
  const key = `${kind}:${date}:${createHash('sha256').update(JSON.stringify(selected.map((entry) => fingerprint(entry.record)))).digest('hex')}`;
  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < config.secCacheMs) {
    return applySummaries(records, cached.enrichment, cached.enriched);
  }
  if (!inFlight.has(key)) {
    const promise = requestSummarization(selected, kind).then((result) => {
      const drop_reasons = Object.fromEntries(dropKeys.map((dropKey) => [dropKey, 0]));
      for (const reason of result.reasons.values()) drop_reasons[reason]++;
      const status = result.enriched.size === selected.length ? 'enriched' : 'partial-enriched';
      const enrichment = metadata(status, {
        latency_ms: result.latencyMs, usage: result.usage,
        records_requested: selected.length, records_enriched: result.enriched.size,
        attempts: result.attempts, drop_reasons,
        ...(result.retryError ? { retry_error: result.retryError.error, retry_error_type: result.retryError.type } : {}),
      });
      cache.set(key, { at: Date.now(), enrichment, enriched: result.enriched });
      return { enrichment, enriched: result.enriched };
    }).catch((err) => {
      const reason = stepfunFailure(err);
      const enrichment = metadata(reason.status, {
        error: reason.error, records_requested: selected.length,
        attempts: err.attempts || 0, retry_error_type: reason.type,
      });
      cache.set(key, { at: Date.now(), enrichment, enriched: new Map() });
      return { enrichment, enriched: new Map() };
    }).finally(() => inFlight.delete(key));
    inFlight.set(key, promise);
  }
  const result = await inFlight.get(key);
  return applySummaries(records, result.enrichment, result.enriched);
}

function applySummaries(records, enrichment, enriched) {
  if (!enriched.size) return { records, ai_enrichment: { ...enrichment } };
  return {
    records: records.map((record, index) => enriched.has(index) ? { ...record, ...enriched.get(index) } : { ...record }),
    ai_enrichment: { ...enrichment },
  };
}

export function eventInput(event) {
  return {
    id: event.accession,
    company: event.company,
    ...(event.ticker ? { ticker: event.ticker } : {}),
    form_type: event.form_type,
    filed: event.filed,
    item_codes: event.item_codes,
    data_source: event.data_source,
  };
}

export function stakeInput(stake) {
  return {
    id: `${stake.accession}:${stake.filer}`,
    filer: stake.filer,
    subject_company: stake.subject_company,
    ...(stake.ticker ? { ticker: stake.ticker } : {}),
    form_type: stake.form_type,
    filed: stake.filed,
    ...(Number.isFinite(stake.stake_percent) ? { stake_percent: stake.stake_percent } : {}),
    data_source: stake.data_source,
  };
}

export async function enrichEvents(feed) {
  const events = (feed.events || []).map((event) => ({ ...event, data_source: feed.source }));
  const result = await summarizeRecords(events, { kind: 'Form 8-K events', toInput: eventInput });
  return { ...feed, data_source: feed.source, events: result.records, ai_enrichment: result.ai_enrichment };
}

export async function enrichStakes(feed) {
  const stakes = (feed.stakes || []).map((stake) => ({ ...stake, data_source: feed.source }));
  const result = await summarizeRecords(stakes, { kind: 'activist stakes', toInput: stakeInput });
  return { ...feed, data_source: feed.source, stakes: result.records, ai_enrichment: result.ai_enrichment };
}
