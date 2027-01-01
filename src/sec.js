// Live SEC EDGAR Form 4 pipeline:
//   1. Atom feed of latest Form 4 filings (browse-edgar getcurrent)
//   2. Per-filing index.json -> ownership XML document
//   3. Parse non-derivative transactions, filter noise, score signals
// Cached in memory; on any failure the caller falls back to the labelled
// Dec 11 2026 snapshot (src/snapshot.js).
import { config } from './config.js';
import { SNAPSHOT } from './snapshot.js';
import { formatUsd } from './format.js';

const headers = { 'user-agent': config.secUserAgent, accept: 'application/json, text/xml, */*' };
let cache = null; // { at, data }

const tag = (xml, name) => {
  const m = xml.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`));
  return m ? m[1].trim().replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;|&apos;/g,"'") : '';
};
const value = (xml, name) => tag(tag(xml, name), 'value') || tag(xml, name);
const blocks = (xml, name) => [...xml.matchAll(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`, 'g'))].map((m) => m[1]);
const num = (s) => { const n = parseFloat(String(s).replace(/,/g, '')); return Number.isFinite(n) ? n : 0; };

// Transaction codes we drop as noise: M option exercise, F tax withholding,
// A grant/award, G gift, D disposition to issuer, I discretionary, J other,
// K equity swap, U tender, W will, X in-the-money exercise, Z trust.
const NOISE_CODES = new Set(['M', 'F', 'A', 'G', 'D', 'I', 'J', 'K', 'U', 'W', 'X', 'Z']);

export function parseForm4(xml) {
  const issuer = tag(xml, 'issuer');
  const owner = tag(xml, 'reportingOwner');
  const rel = tag(owner, 'reportingOwnerRelationship');
  const footnotes = blocks(tag(xml, 'footnotes'), 'footnote').join(' ');
  const roles = [];
  if (value(rel, 'isDirector') === '1' || value(rel, 'isDirector') === 'true') roles.push('Director');
  if (value(rel, 'isOfficer') === '1' || value(rel, 'isOfficer') === 'true')
    roles.push(value(rel, 'officerTitle') || 'Officer');
  if (value(rel, 'isTenPercentOwner') === '1' || value(rel, 'isTenPercentOwner') === 'true')
    roles.push('10% owner');
  const txns = blocks(xml, 'nonDerivativeTransaction').map((t) => {
    const coding = tag(t, 'transactionCoding');
    const amounts = tag(t, 'transactionAmounts');
    const shares = num(value(amounts, 'transactionShares'));
    const price = num(value(amounts, 'transactionPricePerShare'));
    return {
      code: value(coding, 'transactionCode'),
      shares, price, valueUsd: shares * price,
      acquiredDisposed: value(amounts, 'transactionAcquiredDisposedCode'),
      date: value(tag(t, 'transactionDate'), 'value') || value(t, 'transactionDate'),
    };
  });
  return {
    ticker: value(issuer, 'issuerTradingSymbol').toUpperCase(),
    company: value(issuer, 'issuerName'),
    insider: value(tag(owner, 'reportingOwnerId'), 'rptOwnerName'),
    roles,
    is10b51: /10b5-1/i.test(footnotes) || /10b5-1/i.test(xml),
    txns,
  };
}

function roleWeight(roles) {
  const r = roles.join(' ').toLowerCase();
  if (/chief executive|ceo|president/.test(r)) return 22;
  if (/chief financial|cfo/.test(r)) return 20;
  if (/chair/.test(r)) return 16;
  if (/10% owner/.test(r)) return 14;
  if (/director/.test(r)) return 12;
  if (/officer|chief|vp|vice/.test(r)) return 10;
  return 6;
}

// Group filings by ticker, keep open-market buys (P) as primary signal and
// open-market sales (S) as low-score context. Drop noise codes + 10b5-1.
export function scoreFilings(filings) {
  const byTicker = new Map();
  for (const f of filings) {
    if (!f.ticker) continue;
    for (const t of f.txns) {
      if (NOISE_CODES.has(t.code) || f.is10b51 || t.valueUsd <= 0) continue;
      if (t.code !== 'P' && t.code !== 'S') continue;
      const key = f.ticker;
      if (!byTicker.has(key))
        byTicker.set(key, { ticker: f.ticker, company: f.company, buyUsd: 0, sellUsd: 0, buyers: new Map(), sellers: new Map() });
      const g = byTicker.get(key);
      const bucket = t.code === 'P' ? g.buyers : g.sellers;
      if (t.code === 'P') g.buyUsd += t.valueUsd; else g.sellUsd += t.valueUsd;
      if (!bucket.has(f.insider)) bucket.set(f.insider, { name: f.insider, roles: f.roles, usd: 0, shares: 0 });
      const person = bucket.get(f.insider); person.usd += t.valueUsd; person.shares += t.shares;
    }
  }
  const signals = [];
  for (const g of byTicker.values()) {
    const isBuy = g.buyUsd >= g.sellUsd && g.buyUsd > 0;
    const people = [...(isBuy ? g.buyers : g.sellers).values()];
    const total = isBuy ? g.buyUsd : g.sellUsd;
    if (!people.length || total <= 0) continue;
    let score = 30 + Math.min(30, Math.log10(total) * 4); // size
    score += Math.max(...people.map((p) => roleWeight(p.roles))); // best role
    if (isBuy && people.length >= 2) score += 12 + Math.min(10, (people.length - 2) * 5); // cluster
    if (!isBuy) score = Math.min(score, 45); // sales are weak signal
    score = Math.round(Math.max(5, Math.min(97, score)));
    const roundedTotal = Math.round(total);
    const names = people.map((p) => `${p.name}${p.roles.length ? ` (${p.roles.join(', ')})` : ''}`);
    signals.push({
      ticker: g.ticker, company: g.company, score,
      valueUsd: roundedTotal, direction: isBuy ? 'buy' : 'sell',
      insiders: names, roles: [...new Set(people.flatMap((p) => p.roles))],
      people: people.map((p) => ({ name: p.name, roles: p.roles, shares: Math.round(p.shares), price: p.shares ? +(p.usd / p.shares).toFixed(4) : 0, valueUsd: Math.round(p.usd) })),
      why: isBuy
        ? `${people.length > 1 ? `Cluster buy: ${people.length} insiders` : 'Open-market buy'} totalling ${formatUsd(roundedTotal)} (${names.join('; ')}).`
        : `Open-market sale of ${formatUsd(roundedTotal)} (${names.join('; ')}) — sales are a weaker signal than buys.`,
      whyZh: isBuy
        ? `${people.length > 1 ? `${people.length} 名内部人集中买入` : '公开市场买入'}，合计 ${formatUsd(roundedTotal)}（${names.join('；')}）。`
        : `公开市场卖出 ${formatUsd(roundedTotal)}（${names.join('；')}）——卖出信号弱于买入。`,
    });
  }
  return signals.sort((a, b) => b.score - a.score).slice(0, 8);
}

async function fetchText(url) {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`SEC HTTP ${res.status} for ${url}`);
  return res.text();
}

export async function fetchLiveSignals() {
  const atom = await fetchText(
    'https://www.sec.gov/cgi-bin/browse-edgar?action=getcurrent&type=4&count=100&output=atom');
  // Dedupe by accession number (feed has one entry per party).
  const seen = new Map();
  for (const entry of blocks(atom, 'entry')) {
    const href = (entry.match(/href="(https:\/\/www\.sec\.gov\/Archives\/[^"]+-index\.htm)"/) || [])[1];
    const acc = (entry.match(/accession-number=([\d-]+)/) || [])[1];
    if (href && acc && !seen.has(acc)) seen.set(acc, href);
  }
  const indexUrls = [...seen.values()].slice(0, config.secMaxFilings);
  const filings = [];
  const queue = [...indexUrls];
  await Promise.all(Array.from({ length: 5 }, async () => {
    while (queue.length) {
      const indexUrl = queue.shift();
      try {
        const base = indexUrl.replace(/[^/]+-index\.htm$/, '');
        const index = JSON.parse(await fetchText(`${base}index.json`));
        const items = index?.directory?.item || [];
        const xmlItem = items.find((i) => /\.xml$/i.test(i.name) && !/R\d+\.xml$/i.test(i.name));
        if (!xmlItem) continue;
        filings.push(parseForm4(await fetchText(base + xmlItem.name)));
      } catch { /* skip individual filing failures */ }
    }
  }));
  if (!filings.length) throw new Error('No Form 4 filings could be parsed');
  return {
    source: 'live-edgar',
    asOf: new Date().toISOString(),
    label: `Live SEC EDGAR Form 4 feed — ${filings.length} filings scanned, fetched ${new Date().toUTCString()}`,
    labelZh: `SEC EDGAR 实时 Form 4——已扫描 ${filings.length} 份申报`,
    filingsScanned: filings.length,
    signals: scoreFilings(filings),
  };
}

// Cached accessor; falls back to the labelled snapshot on failure.
export async function getSignals({ force = false } = {}) {
  if (!force && cache && Date.now() - cache.at < config.secCacheMs) return cache.data;
  try {
    const data = await fetchLiveSignals();
    cache = { at: Date.now(), data };
    return data;
  } catch (err) {
    const data = { ...SNAPSHOT, liveError: String(err.message || err) };
    cache = { at: Date.now(), data };
    return data;
  }
}
