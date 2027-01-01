// Real EDGAR filings observed while building the intelligence desk. These are
// used only when live EDGAR requests fail, and are always labelled as snapshots.
import { eventItemLabel } from './event-items.js';

const event = (accession, filed, company, cik, ticker, codes, url) => ({
  accession,
  form_type: '8-K',
  filed,
  company,
  cik,
  ...(ticker ? { ticker } : {}),
  item_codes: codes.map((code) => ({ code, label: eventItemLabel(code) })),
  url,
});

export const EVENTS_SNAPSHOT = {
  source: 'snapshot-events',
  asOf: '2026-12-31',
  label: 'Snapshot — SEC EDGAR Form 8-K filings of 2026-12-31 (live EDGAR unavailable)',
  labelZh: '快照 — 2026-12-31 的 SEC EDGAR Form 8-K 申报（实时 EDGAR 暂不可用）',
  filingsScanned: 5,
  events: [
    event('0001493152-26-059136', '2026-12-31', 'Eos Senolytix, Inc.', '0001574235', 'MTXL', ['1.01', '1.02', '2.01', '3.02', '3.03', '5.01', '5.02', '5.03', '7.01', '9.01'], 'https://www.sec.gov/Archives/edgar/data/1574235/000149315226059136/0001493152-26-059136-index.htm'),
    event('0001437749-26-040994', '2026-12-31', 'Patriot National Bancorp Inc', '0001098146', 'PNBK', ['7.01', '9.01'], 'https://www.sec.gov/Archives/edgar/data/1098146/000143774926040994/0001437749-26-040994-index.htm'),
    event('0001178913-26-005965', '2026-12-31', 'Silexion Therapeutics Corp', '0002022416', 'SLXN', ['8.01'], 'https://www.sec.gov/Archives/edgar/data/2022416/000117891326005965/0001178913-26-005965-index.htm'),
    event('0001493152-26-059133', '2026-12-31', 'Mangoceuticals, Inc.', '0001938046', 'MGRX', ['5.02', '5.07', '9.01'], 'https://www.sec.gov/Archives/edgar/data/1938046/000149315226059133/0001493152-26-059133-index.htm'),
    event('0001493152-26-059134', '2026-12-31', 'Sports Entertainment Gaming Global Corp', '0001673481', 'SEGG', ['3.01', '3.03', '5.03', '9.01'], 'https://www.sec.gov/Archives/edgar/data/1673481/000149315226059134/0001493152-26-059134-index.htm'),
  ],
};

const stake = (accession, filed, formType, filer, subjectCompany, subjectCik, ticker, stakePercent, url) => ({
  accession,
  form_type: formType,
  filed,
  filer,
  subject_company: subjectCompany,
  subject_cik: subjectCik,
  ...(ticker ? { ticker } : {}),
  ...(Number.isFinite(stakePercent) ? { stake_percent: stakePercent } : {}),
  url,
});

export const STAKES_SNAPSHOT = {
  source: 'snapshot-stakes',
  asOf: '2026-11-05',
  label: 'Snapshot — SEC EDGAR SC 13D/13G filings through 2026-11-05 (live EDGAR unavailable)',
  labelZh: '快照 — 截至 2026-11-05 的 SEC EDGAR SC 13D/13G 申报（实时 EDGAR 暂不可用）',
  filingsScanned: 2,
  stakes: [
    stake('0001104659-26-029492', '2026-03-17', 'SC 13D/A', 'Rothberg Jonathan M.', 'Butterfly Network, Inc.', '0001804176', 'BFLY', 1.6, 'https://www.sec.gov/Archives/edgar/data/1804176/000110465926029492/0001104659-26-029492-index.htm'),
    stake('0000315066-26-002909', '2026-11-05', 'SC 13G/A', 'FMR LLC', 'Cerebras Systems Inc.', '0002021728', 'CBRS', 17.8, 'https://www.sec.gov/Archives/edgar/data/2021728/000031506626002909/0000315066-26-002909-index.htm'),
  ],
};
