import assert from 'node:assert';
import { readFile } from 'node:fs/promises';
import { renderEventCards, renderHeroSignal, renderHomeStats, renderSignalCards, renderStakeCards } from '../src/home.js';

const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
let passed = 0;
const check = (name, fn) => { fn(); passed++; console.log(`ok - ${name}`); };

const event = {
  company: 'Wire Co', ticker: 'WIRE', form_type: '8-K', filed: '2027-01-01', accession: 'x',
  url: 'https://www.sec.gov/Archives/edgar/data/1/test-index.htm',
  item_codes: [{ code: '2.02', label: 'Earnings' }], one_line_en: 'Wire Co filed an earnings event.',
  summary_en: 'Wire Co reported results and kept guidance unchanged.',
  summary_zh: 'Wire Co 公布业绩并维持指引不变。',
};
const stake = {
  filer: 'Example Filer', subject_company: 'Wire Co', ticker: 'WIRE', form_type: 'SC 13D',
  filed: '2027-01-01', accession: 'x', url: 'https://www.sec.gov/Archives/edgar/data/1/test-index.htm',
  stake_percent: 7.4, one_line_en: 'Example Filer reported a stake.',
};

check('8-K feed renders as a timeline wire with expanded summaries and filing links', () => {
  const wire = renderEventCards({ events: [event], ai_enrichment: { status: 'enriched' } });
  assert.match(wire, /class="event-timeline"/);
  assert.match(wire, /class="event-row" data-reveal="replay"/);
  assert.match(wire, /class="event-dot"/);
  assert.match(wire, /class="filing-link"/);
  assert.match(wire, /class="item-chip"/);
  assert.match(wire, /Wire Co filed an earnings event/);
  assert.match(wire, /Wire Co reported results and kept guidance unchanged/);
  assert.match(wire, /Wire Co 公布业绩并维持指引不变/);
  assert.doesNotMatch(wire, /class="signal intel-card"|<details/);
});

check('13D/G feed renders a tabular table and empty state omits the table entirely', () => {
  const table = renderStakeCards({ stakes: [stake], ai_enrichment: { status: 'not-configured' } });
  assert.match(table, /class="stakes-table"/);
  assert.match(table, /<th scope="col">Filer<\/th>/);
  assert.match(table, /<th scope="col">Subject<\/th>/);
  assert.match(table, /<th scope="col" class="num">Stake %<\/th>/);
  assert.match(table, /<th scope="col" class="num">Filed<\/th>/);
  assert.match(table, /class="num">7\.4%<\/td>/);
  assert.doesNotMatch(table, /class="signal intel-card"/);
  const empty = renderStakeCards({ stakes: [], ai_enrichment: { status: 'not-configured' } });
  assert.match(empty, /class="stakes-empty"/);
  assert.doesNotMatch(empty, /<table|<th|stakes-table/);
});

check('how-it-works uses numbered horizontal steps without boxes', () => {
  assert.match(html, /class="how-it-works"/);
  assert.match(html, /class="steps"/);
  assert.match(html, /class="step-number">01<\/span>/);
  assert.match(html, /class="step-number">02<\/span>/);
  assert.match(html, /class="step-number">03<\/span>/);
  assert.match(html, /\.steps::before/);
  assert.match(html, /grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
});

check('proof band uses coverage counts and a mono endpoint row instead of hero stats', () => {
  assert.match(html, /class="proof-band"/);
  assert.match(html, /class="proof-metrics"/);
  assert.match(html, /SEC filing feeds/);
  assert.match(html, /Agent tools/);
  assert.match(html, /Summary languages/);
  assert.match(html, /Inspector links/);
  assert.doesNotMatch(html, /Proof, not promises[\s\S]*?Top score/);
  assert.match(html, /class="proof-links"/);
  assert.match(html, /\/api\/tools\.json/);
});

check('conversation keeps asymmetric bubbles but removes outer card chrome and fake samples', () => {
  assert.match(html, /class="chat-panel"/);
  assert.match(html, /class="chat-panel" data-reveal="replay"/);
  assert.match(html, /class="chat-head" data-reveal="replay" data-motion-block/);
  assert.match(html, /id="thread" data-reveal="replay" data-motion-block/);
  assert.match(html, /class="quick" data-reveal="replay" data-motion-block/);
  assert.match(html, /id="chat" data-reveal="replay" data-motion-block/);
  assert.match(html, /class="empty-chat"/);
  assert.doesNotMatch(html, /chat-samples|Example interaction/);
  assert.match(html, /\.chat-panel \{[^}]*border:0;[^}]*border-radius:0;/);
  assert.match(html, /\.bubble\.agent \{[^}]*max-width:100%;[^}]*background:transparent;[^}]*border:0;/);
  assert.match(html, /\.bubble\.user \{[^}]*margin-left:auto;/);
});

check('motion keeps early opaque nav, reserve-zone hysteresis, sticky sidebar, and one-time counts', () => {
  assert.match(html, /scrollTop > 40/);
  assert.match(html, /replayObserver/);
  assert.match(html, /threshold: 0, rootMargin: '0px 0px -15% 0px'/);
  assert.match(html, /trackScrollDirection/);
  assert.match(html, /viewportHeight \* 0\.85/);
  assert.match(html, /viewportHeight \* 0\.88/);
  assert.match(html, /collectMotionBlocks/);
  assert.match(html, /collectReplayTargets/);
  assert.match(html, /classList\.add\('motion-target'\)/);
  assert.match(html, /data-motion-block/);
  assert.match(html, /pendingInstant/);
  assert.match(html, /\.desk-sidebar \{ position:sticky;/);
  assert.match(html, /dataset\.counted === 'true'/);
  assert.match(html, /dataset\.counted = 'true'/);
});

check('390px layout stacks timeline rows, scrolls the table, and disables sticky sidebar', () => {
  assert.match(html, /\.event-row \{ grid-template-columns:24px minmax\(0,1fr\);/);
  assert.match(html, /\.event-content \{ grid-column:2; grid-row:2; \}/);
  assert.match(html, /\.stakes-table \{[^}]*min-width:560px;/);
  assert.match(html, /\.desk-sidebar \{ position:static; \}/);
});

check('hero, stat strip, and insider signal cards keep their existing presentation hooks', () => {
  const brief = {
    scanned_count: 4, data_source: 'test-edgar', signals: [{
      ticker: 'KEEP', company: 'Keep Co', score: 75, action: 'BUY', value_usd: 1000, shares: 10,
      price: 100, insider_name: 'Alice', role: 'CEO', one_line_en: 'Alice bought shares.',
      score_components: [{ key: 'base', label: 'Base', points: 20, max: 20 }], cluster: { detected: false, count: 0 },
    }],
    ai_enrichment: { status: 'not-configured', signals_enriched: 0 },
  };
  assert.match(renderHeroSignal(brief), /class="hero-signal"/);
  assert.doesNotMatch(renderHeroSignal(brief), /data-reveal/);
  assert.match(renderHomeStats(brief), /class="stat-strip"/);
  assert.doesNotMatch(renderHomeStats(brief), /data-reveal/);
  const cards = renderSignalCards(brief);
  assert.match(cards, /class="signal" data-reveal="replay"/);
  assert.match(cards, /class="signal-header" data-motion-block/);
  assert.match(cards, /class="score-breakdown" data-animate="score" data-motion-block/);
  assert.match(cards, /class="one-line" data-motion-block/);
  assert.doesNotMatch(cards, /event-row|stakes-table|proof-band/);
});

check('source, notice, empty, proof, and footer content all carry replay coverage', () => {
  assert.match(html, /class="proof-mini" data-reveal="replay"/);
  assert.match(html, /<footer data-reveal="replay">/);
  assert.match(html, /class="proof-metrics" data-motion-block/);
  assert.match(html, /class="proof-links" data-motion-block/);
  const emptySignals = renderSignalCards({ signals: [], zero_result_note_en: 'None.', zero_result_note_zh: '无。' });
  assert.match(emptySignals, /class="zero-state" data-reveal="replay"/);
  const emptyStakes = renderStakeCards({ stakes: [] });
  assert.match(emptyStakes, /class="stakes-empty" data-reveal="replay"/);
  const notice = renderEventCards({ events: [], ai_enrichment: { status: 'not-configured' } });
  assert.match(notice, /class="timeline-empty" data-reveal="replay"/);
});

console.log(`\n${passed} layout checks passed`);
