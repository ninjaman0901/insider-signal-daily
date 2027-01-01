// Recent SEC EDGAR Form 8-K events with deterministic item-code labels.
import { config } from './config.js';
import { fetchText, getCompanyTickers, mapLimit, parseAtom } from './edgar.js';
import { eventItemLabel } from './event-items.js';
import { EVENTS_SNAPSHOT } from './intel-snapshot.js';

let cache = null;
let inFlight = null;

export function parseEventEntry(entry, tickers = new Map()) {
  const match = entry.title.match(/^8-K(?:\/A)?\s*-\s*(.*?)\s*\((\d+)\)/i);
  if (!match || !entry.accession) return null;
  const company = match[1].trim();
  const cik = match[2];
  const items = [...entry.summary.matchAll(/Item\s+(\d+\.\d+):\s*([^\n]+)/gi)]
    .map((item) => ({ code: item[1], label: eventItemLabel(item[1], item[2].trim()) }))
    .sort((a, b) => a.code.localeCompare(b.code, 'en', { numeric: true }));
  const ticker = tickers.get(String(Number(cik)));
  const labels = items.map((item) => item.label);
  return {
    accession: entry.accession,
    form_type: '8-K',
    filed: entry.filed,
    company,
    cik,
    ...(ticker ? { ticker } : {}),
    item_codes: items,
    url: entry.href,
    one_line_en: labels.length ? `${company} filed an 8-K covering ${labels.join('; ')}.` : `${company} filed an 8-K.`,
    one_line_zh: labels.length ? `${company} 提交了 8-K，涉及：${labels.join('；')}。` : `${company} 提交了 8-K。`,
  };
}

export async function fetchLiveEvents() {
  const atom = await fetchText('https://www.sec.gov/cgi-bin/browse-edgar?action=getcurrent&type=8-K&count=10&output=atom');
  const entries = parseAtom(atom);
  const tickers = await getCompanyTickers();
  const unique = [...new Map(entries.filter((entry) => entry.accession).map((entry) => [entry.accession, entry])).values()];
  const events = await mapLimit(unique.slice(0, config.secMaxEvents), 5, (entry) => parseEventEntry(entry, tickers));
  const cleaned = events.filter(Boolean).sort((a, b) => b.filed.localeCompare(a.filed) || a.accession.localeCompare(b.accession));
  if (unique.length && !cleaned.length) throw new Error('No Form 8-K filings could be parsed');
  return {
    source: 'live-edgar-events',
    asOf: new Date().toISOString(),
    label: `Live SEC EDGAR Form 8-K feed — ${cleaned.length} events, fetched ${new Date().toUTCString()}`,
    labelZh: `SEC EDGAR 实时 Form 8-K——${cleaned.length} 条事件`,
    filingsScanned: cleaned.length,
    events: cleaned,
  };
}

export async function getEvents({ force = false } = {}) {
  if (!force && cache && Date.now() - cache.at < config.secCacheMs) return cache.data;
  if (!force && inFlight) return inFlight;
  inFlight = (async () => {
    try {
      const data = await fetchLiveEvents();
      cache = { at: Date.now(), data };
      return data;
    } catch (err) {
      const data = { ...EVENTS_SNAPSHOT, liveError: String(err.message || err) };
      cache = { at: Date.now(), data };
      return data;
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}
