// Recent SEC EDGAR Schedule 13D/13G activist-stake filings.
import { config } from './config.js';
import { blocks, fetchPrimaryXml, fetchText, getCompanyTickers, mapLimit, parseAtom, tag } from './edgar.js';
import { STAKES_SNAPSHOT } from './intel-snapshot.js';

let cache = null;
let inFlight = null;

function parsePercent(raw) {
  const cleaned = String(raw || '').replace(/[%,]/g, '').trim();
  if (!cleaned) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) && value >= 0 && value <= 100 ? value : null;
}

export function parseStakeXml(xml, meta) {
  const submissionType = tag(xml, 'submissionType');
  const formType = submissionType.replace(/^SCHEDULE\s+/i, 'SC ');
  if (!/13[GD]/i.test(formType)) return [];
  const subjectCompany = tag(xml, 'issuerName');
  const subjectCik = tag(xml, 'issuerCIK') || tag(xml, 'issuerCik');
  if (!subjectCompany) return [];
  const is13G = /13G/i.test(formType);
  const people = is13G ? blocks(xml, 'coverPageHeaderReportingPersonDetails') : blocks(xml, 'reportingPersonInfo');
  const ticker = meta.tickers?.get(String(Number(subjectCik)));
  return people.map((person) => {
    const filer = tag(person, 'reportingPersonName');
    if (!filer) return null;
    const stakePercent = parsePercent(is13G ? tag(person, 'classPercent') : tag(person, 'percentOfClass'));
    return {
      accession: meta.accession,
      form_type: formType,
      filed: meta.filed,
      filer,
      subject_company: subjectCompany,
      subject_cik: subjectCik,
      ...(ticker ? { ticker } : {}),
      ...(stakePercent === null ? {} : { stake_percent: stakePercent }),
      url: meta.href,
      one_line_en: stakePercent === null
        ? `${filer} filed a ${formType} statement for ${subjectCompany}; stake percentage was not parseable.`
        : `${filer} reported a ${stakePercent}% stake in ${subjectCompany}.`,
      one_line_zh: stakePercent === null
        ? `${filer} 提交了针对 ${subjectCompany} 的 ${formType} 申报；持股比例无法解析。`
        : `${filer} 申报持有 ${subjectCompany} 的 ${stakePercent}% 股份。`,
    };
  }).filter(Boolean);
}

export async function fetchLiveStakes() {
  const urls = [
    'https://www.sec.gov/cgi-bin/browse-edgar?action=getcurrent&type=SC%2013D&count=10&output=atom',
    'https://www.sec.gov/cgi-bin/browse-edgar?action=getcurrent&type=SC%2013G&count=10&output=atom',
  ];
  const feeds = await Promise.all(urls.map((url) => fetchText(url)));
  const entries = feeds.flatMap((feed) => parseAtom(feed));
  const unique = [...new Map(entries.filter((entry) => entry.accession).map((entry) => [entry.accession, entry])).values()];
  const tickers = await getCompanyTickers();
  const groups = await mapLimit(unique.slice(0, config.secMaxStakes), 5, async (entry) => {
    try {
      const xml = await fetchPrimaryXml(entry.href);
      return parseStakeXml(xml, { ...entry, tickers });
    } catch {
      return [];
    }
  });
  const stakes = groups.flat().sort((a, b) => b.filed.localeCompare(a.filed) || a.accession.localeCompare(b.accession) || a.filer.localeCompare(b.filer));
  if (unique.length && !stakes.length) throw new Error('No SC 13D/13G filings could be parsed');
  return {
    source: 'live-edgar-stakes',
    asOf: new Date().toISOString(),
    label: `Live SEC EDGAR SC 13D/13G feed — ${stakes.length} reporting-person stakes, fetched ${new Date().toUTCString()}`,
    labelZh: `SEC EDGAR 实时 SC 13D/13G——${stakes.length} 条申报人持股记录`,
    filingsScanned: unique.length,
    stakes,
  };
}

export async function getStakes({ force = false } = {}) {
  if (!force && cache && Date.now() - cache.at < config.secCacheMs) return cache.data;
  if (!force && inFlight) return inFlight;
  inFlight = (async () => {
    try {
      const data = await fetchLiveStakes();
      cache = { at: Date.now(), data };
      return data;
    } catch (err) {
      const data = { ...STAKES_SNAPSHOT, liveError: String(err.message || err) };
      cache = { at: Date.now(), data };
      return data;
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}
