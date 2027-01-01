// Shared, dependency-free SEC EDGAR fetching and parsing helpers.
import { config } from './config.js';

const headers = { 'user-agent': config.secUserAgent, accept: 'application/json, text/xml, */*' };
let tickerCache = null;
let tickerInFlight = null;

export function decodeXml(text) {
  return String(text || '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([\da-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)));
}

export function tag(xml, name) {
  const match = String(xml || '').match(new RegExp(`<(?:[\\w.-]+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:[\\w.-]+:)?${name}>`, 'i'));
  return match ? decodeXml(match[1]).trim() : '';
}

export function blocks(xml, name) {
  const pattern = new RegExp(`<(?:[\\w.-]+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/(?:[\\w.-]+:)?${name}>`, 'gi');
  return [...String(xml || '').matchAll(pattern)].map((match) => match[1]);
}

export function value(xml, name) {
  return tag(tag(xml, name), 'value') || tag(xml, name);
}

export async function fetchText(url, timeoutMs = 20_000) {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok) throw new Error(`SEC HTTP ${response.status} for ${url}`);
  return response.text();
}

export function parseAtom(atom) {
  return blocks(atom, 'entry').map((entry) => {
    const title = tag(entry, 'title');
    const href = (entry.match(/href="(https:\/\/www\.sec\.gov\/Archives\/[^"]+-index\.htm)"/) || [])[1] || '';
    const accession = (entry.match(/accession-number=([\d-]+)/) || [])[1] || '';
    const summary = decodeXml(tag(entry, 'summary'));
    const plainSummary = summary.replace(/<br\s*\/?\s*>/gi, '\n').replace(/<[^>]+>/g, ' ').replace(/[ \t]+/g, ' ').trim();
    const filed = (plainSummary.match(/Filed:\s*(\d{4}-\d{2}-\d{2})/i) || [])[1] || '';
    const formType = (entry.match(/<category[^>]*term="([^"]+)"/i) || [])[1] || '';
    return {
      title,
      href,
      accession,
      filed,
      updated: tag(entry, 'updated'),
      formType,
      summary: plainSummary,
    };
  });
}

export async function getCompanyTickers() {
  if (tickerCache && Date.now() - tickerCache.at < 24 * 60 * 60 * 1000) return tickerCache.map;
  if (tickerInFlight) return tickerInFlight;
  tickerInFlight = (async () => {
    try {
      const json = JSON.parse(await fetchText('https://www.sec.gov/files/company_tickers.json'));
      const map = new Map();
      for (const item of Object.values(json)) {
        if (item?.cik_str && item?.ticker) map.set(String(item.cik_str), String(item.ticker).toUpperCase());
      }
      tickerCache = { at: Date.now(), map };
    } catch {
      tickerCache = { at: Date.now(), map: new Map() };
    } finally {
      tickerInFlight = null;
    }
    return tickerCache.map;
  })();
  return tickerInFlight;
}

export async function fetchPrimaryXml(indexUrl) {
  const base = indexUrl.replace(/[^/]+-index\.htm$/, '');
  const index = JSON.parse(await fetchText(`${base}index.json`));
  const items = index?.directory?.item || [];
  const xmlItem = items.find((item) => /^primary_doc\.xml$/i.test(item.name))
    || items.find((item) => /\.xml$/i.test(item.name) && !/R\d+\.xml$/i.test(item.name));
  if (!xmlItem) throw new Error('No primary XML document found');
  return fetchText(base + xmlItem.name);
}

export async function mapLimit(items, limit, mapper) {
  const results = new Array(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      results[index] = await mapper(items[index], index);
    }
  });
  await Promise.all(workers);
  return results;
}
