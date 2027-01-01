import assert from 'node:assert';
import { parseAtom } from '../src/edgar.js';
import { getEvents, parseEventEntry } from '../src/events.js';
import { getStakes, parseStakeXml } from '../src/stakes.js';
import { EVENTS_SNAPSHOT, STAKES_SNAPSHOT } from '../src/intel-snapshot.js';

let passed = 0;
const check = (name, fn) => { fn(); passed++; console.log(`ok - ${name}`); };
const originalFetch = globalThis.fetch;
globalThis.fetch = async () => { throw new TypeError('SEC network disabled in intelligence tests'); };

try {
  const atom = `<feed><entry><title>8-K - Test Co (0000001234) (Filer)</title><link rel="alternate" href="https://www.sec.gov/Archives/edgar/data/1234/0000001234-26-000001-index.htm"/><summary>&lt;b&gt;Filed:&lt;/b&gt; 2026-12-31 &lt;br&gt;Item 2.02: Results of operations &lt;br&gt;Item 5.02: Officer changes</summary><category term="8-K"/><id>urn:tag:sec.gov,2008:accession-number=0000001234-26-000001</id></entry></feed>`;
  const entry = parseAtom(atom)[0];
  const event = parseEventEntry(entry, new Map([['1234', 'TEST']]));
  check('8-K Atom parser extracts company, ticker, filing date, and labelled items', () => {
    assert.equal(event.company, 'Test Co');
    assert.equal(event.ticker, 'TEST');
    assert.equal(event.filed, '2026-12-31');
    assert.deepEqual(event.item_codes, [
      { code: '2.02', label: 'Results of operations and financial condition (earnings)' },
      { code: '5.02', label: 'Departure or election of directors or certain officers' },
    ]);
  });

  const stake13d = `<edgarSubmission><headerData><submissionType>SCHEDULE 13D/A</submissionType></headerData><formData><coverPageHeader><issuerInfo><issuerName>Test Issuer</issuerName><issuerCIK>0000001234</issuerCIK></issuerInfo></coverPageHeader><reportingPersons><reportingPersonInfo><reportingPersonName>Test Filer</reportingPersonName><percentOfClass>7.4</percentOfClass></reportingPersonInfo></reportingPersons></formData></edgarSubmission>`;
  const stake13g = `<edgarSubmission><headerData><submissionType>SCHEDULE 13G</submissionType></headerData><formData><coverPageHeader><issuerInfo><issuerName>Other Issuer</issuerName><issuerCIK>0000005678</issuerCIK></issuerInfo></coverPageHeader><coverPageHeaderReportingPersonDetails><reportingPersonName>Other Filer</reportingPersonName><classPercent>12.5%</classPercent></coverPageHeaderReportingPersonDetails></formData></edgarSubmission>`;
  const meta = { accession: '0000000000-26-000001', filed: '2026-12-31', href: 'https://www.sec.gov/test', tickers: new Map([['1234', 'TEST'], ['5678', 'OTHR']]) };
  check('SC 13D/G parser extracts filer, subject, ticker, and only parseable percentages', () => {
    const first = parseStakeXml(stake13d, meta)[0];
    assert.equal(first.filer, 'Test Filer');
    assert.equal(first.subject_company, 'Test Issuer');
    assert.equal(first.ticker, 'TEST');
    assert.equal(first.stake_percent, 7.4);
    const second = parseStakeXml(stake13g, meta)[0];
    assert.equal(second.filer, 'Other Filer');
    assert.equal(second.stake_percent, 12.5);
    const missing = parseStakeXml(stake13d.replace('<percentOfClass>7.4</percentOfClass>', ''), meta)[0];
    assert.ok(!Object.hasOwn(missing, 'stake_percent'));
    assert.match(missing.one_line_en, /not parseable/);
  });

  const events = await getEvents({ force: true });
  const stakes = await getStakes({ force: true });
  check('EDGAR failures fall back to labelled real snapshots with sanitized reasons', () => {
    assert.equal(events.source, EVENTS_SNAPSHOT.source);
    assert.equal(events.events.length, EVENTS_SNAPSHOT.events.length);
    assert.ok(events.liveError);
    assert.equal(stakes.source, STAKES_SNAPSHOT.source);
    assert.equal(stakes.stakes.length, STAKES_SNAPSHOT.stakes.length);
    assert.ok(stakes.liveError);
    assert.ok(stakes.stakes.every((stake) => !Object.hasOwn(stake, 'stake_percent') || Number.isFinite(stake.stake_percent)));
  });
} finally {
  globalThis.fetch = originalFetch;
}

console.log(`\n${passed} intelligence checks passed`);
