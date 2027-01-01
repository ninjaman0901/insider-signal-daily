import assert from 'node:assert';
import { formatUsd } from '../src/format.js';
import { buildBrief } from '../src/brief.js';
import { renderHeroSignal, renderHomeStats, renderSignalCards } from '../src/home.js';
import { ruleBrief } from '../src/agent.js';
import { scoreFilings } from '../src/sec.js';
import { SNAPSHOT } from '../src/snapshot.js';

let passed = 0;
const check = (name, fn) => { fn(); passed++; console.log(`ok - ${name}`); };
const cases = [
  [0, '$0'], [590, '$590'], [9999, '$9,999'], [10_000, '$10.0K'],
  [10_500, '$10.5K'], [400_000, '$400.0K'], [999_999, '$1000.0K'],
  [10_350, '$10.4K'], [1_005_000, '$1.01M'],
  [1_000_000, '$1000.0K'], [1_000_001, '$1.00M'], [1_500_000, '$1.50M'],
  [12_600_000, '$12.60M'],
];
const fixture = (value) => ({
  source: 'test-edgar', filingsScanned: 1,
  signals: [{ ticker: 'DSS', company: 'Dollar Test Co', score: 80, valueUsd: value, direction: 'buy', roles: ['CEO'],
    people: [{ name: 'Test Insider', roles: ['CEO'], shares: 1, price: value, valueUsd: value }] }],
});

check('USD formatter uses exact dollars, K, and M tiers at raw-value boundaries', () => {
  for (const [value, expected] of cases) assert.equal(formatUsd(value), expected);
  assert.equal(formatUsd('590'), '$590');
  assert.equal(formatUsd(-1), '—');
  assert.equal(formatUsd('not-a-number'), '—');
});

check('brief, hero, and cards share display formatting while raw values stay numeric', () => {
  for (const [value, expected] of cases) {
    const data = fixture(value);
    const before = JSON.stringify(data);
    const brief = buildBrief(data, new Date('2027-01-01T00:00:00.000Z'));
    assert.equal(brief.signals[0].value_usd, value);
    assert.match(brief.signals[0].one_line_en, new RegExp(expected.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    assert.match(brief.signals[0].one_line_zh, new RegExp(expected.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    assert.ok(renderSignalCards(brief).includes(`<b>${expected}</b> value`));
    assert.ok(renderHeroSignal(brief).includes(`<b>${expected}</b> value`));
    assert.equal(JSON.stringify(data), before, 'input data is not mutated');
  }
  const small = renderSignalCards(buildBrief(fixture(590)));
  assert.match(small, /\$590/);
  assert.doesNotMatch(small, /\$0\.00M|\$1K/);
});

check('buildBrief remains deterministic for a fixed timestamp', () => {
  const now = new Date('2027-01-01T12:00:00.000Z');
  assert.deepEqual(buildBrief(fixture(590), now), buildBrief(fixture(590), now));
});

check('rule-based briefs use the same formatter for buys and sales', () => {
  for (const [value, expected] of cases) {
    const data = fixture(value);
    data.label = 'Test feed'; data.labelZh = '测试数据';
    assert.ok(ruleBrief(data, 'en').includes(expected));
    assert.ok(ruleBrief(data, 'zh').includes(expected));
  }
  const mixed = fixture(590);
  mixed.signals.push({ ticker: 'SELL', company: 'Sell Co', score: 40, valueUsd: 1_500_000, direction: 'sell', roles: ['CEO'], insiders: ['Seller'], why: 'Sale', whyZh: '卖出' });
  assert.match(ruleBrief(mixed, 'en'), /SELL \$1\.50M/);
});

check('SEC scoring prose uses compact display values and preserves numeric values', () => {
  const scored = scoreFilings([{ ticker: 'DSS', company: 'Dollar Test Co', insider: 'Test Insider', roles: ['CEO'], is10b51: false,
    txns: [{ code: 'P', shares: 59, price: 10, valueUsd: 590, acquiredDisposed: 'A' }] }]);
  assert.equal(scored[0].valueUsd, 590);
  assert.equal(scored[0].people[0].valueUsd, 590);
  assert.match(scored[0].why, /\$590/);
  assert.match(scored[0].whyZh, /\$590/);
  assert.doesNotMatch(scored[0].why, /\$0\.00M/);
});

check('snapshot prose uses the same tiers without changing snapshot numbers', () => {
  assert.match(SNAPSHOT.signals[1].why, /\$1\.50M/);
  assert.match(SNAPSHOT.signals[3].why, /\$400\.0K/);
  assert.match(SNAPSHOT.signals[4].why, /\$12\.60M/);
  assert.equal(SNAPSHOT.signals[3].valueUsd, 400_000);
});

check('hero and mosaic stats preserve zero, fallback, and partial honesty', () => {
  const zero = buildBrief({ source: 'snapshot', filingsScanned: 0, signals: [] });
  zero.ai_enrichment = { status: 'skipped-zero-signals', signals_enriched: 0, signals_requested: 0 };
  const zeroHero = renderHeroSignal(zero);
  assert.match(zeroHero, /No qualifying signals/);
  assert.match(zeroHero, /Scanned 0 Form 4 filings/);
  assert.doesNotMatch(zeroHero, /class="score-ring"/);
  assert.match(renderHomeStats(zero), /No signals/);

  const fallback = buildBrief(fixture(590));
  fallback.ai_enrichment = { status: 'not-configured', signals_enriched: 0, signals_requested: 1 };
  assert.match(renderHeroSignal(fallback), /AI explanations unavailable — rule-based brief/);
  assert.doesNotMatch(renderHeroSignal(fallback), /class="explanations"/);
  assert.match(renderHomeStats(fallback), /Rule based/);

  const partial = buildBrief(fixture(590));
  partial.ai_enrichment = { status: 'partial-enriched', signals_enriched: 0, signals_requested: 1 };
  assert.match(renderHomeStats(partial), /Partial/);
  assert.match(renderSignalCards(partial), /AI explanations partial/);
});

check('unknown per-share prices are not presented as zero', () => {
  const brief = buildBrief({ source: 'snapshot', filingsScanned: 1, signals: [{
    ticker: 'UNK', company: 'Unknown Price', score: 50, valueUsd: 590, direction: 'buy', roles: ['Insider'], insiders: ['Insider'],
  }] });
  assert.match(renderSignalCards(brief), /<b>—<\/b> \/ share/);
  assert.doesNotMatch(renderSignalCards(brief), /\$0\.00 \/ share/);
});

check('featured ticker is not duplicated and clustered coverage is disclosed', () => {
  const brief = buildBrief({ source: 'test-edgar', filingsScanned: 2, signals: [{
    ticker: 'CLUST', company: 'Cluster Co', score: 80, valueUsd: 200, direction: 'buy', roles: ['CEO'],
    people: [
      { name: 'Insider One', roles: ['CEO'], shares: 1, price: 100, valueUsd: 100 },
      { name: 'Insider Two', roles: ['CEO'], shares: 1, price: 100, valueUsd: 100 },
    ],
  }] });
  brief.ai_enrichment = { status: 'enriched', signals_enriched: 2, signals_requested: 2 };
  const cards = renderSignalCards(brief, { skipFeaturedTicker: true });
  assert.doesNotMatch(cards, /<article class="signal"/);
  assert.match(cards, /CLUST has 2 insider signals/);
  assert.match(cards, /full breakdown is in brief\.json/);
});

check('sell-only and mixed signal stats are labeled honestly', () => {
  const sellOnly = buildBrief({ source: 'test-edgar', filingsScanned: 1, signals: [{
    ticker: 'SELL', company: 'Sell Co', score: 40, valueUsd: 590, direction: 'sell', roles: ['CEO'], insiders: ['Seller'],
  }] });
  sellOnly.ai_enrichment = { status: 'not-configured', signals_enriched: 0, signals_requested: 1 };
  assert.match(renderHomeStats(sellOnly), /Sell signals/);
  assert.doesNotMatch(renderHomeStats(sellOnly), />Qualified</);

  const mixed = buildBrief({ source: 'test-edgar', filingsScanned: 2, signals: [
    { ticker: 'BUY', company: 'Buy Co', score: 70, valueUsd: 590, direction: 'buy', roles: ['CEO'], insiders: ['Buyer'] },
    { ticker: 'SELL', company: 'Sell Co', score: 40, valueUsd: 590, direction: 'sell', roles: ['CEO'], insiders: ['Seller'] },
  ] });
  mixed.ai_enrichment = { status: 'not-configured', signals_enriched: 0, signals_requested: 2 };
  assert.match(renderHomeStats(mixed), /Mixed/);
});

check('enrichment stats use all-signal coverage rather than requested subset', () => {
  const brief = buildBrief({ source: 'test-edgar', filingsScanned: 6, signals: Array.from({ length: 6 }, (_, index) => ({
    ticker: `T${index}`, company: `Co ${index}`, score: 80 - index, valueUsd: 590, direction: 'buy', roles: ['CEO'], insiders: [`Insider ${index}`],
  })) });
  brief.ai_enrichment = { status: 'enriched', signals_enriched: 5, signals_requested: 5 };
  brief.signals.slice(0, 5).forEach((signal) => {
    signal.why_it_matters_en = 'A qualitative explanation.';
    signal.why_it_matters_zh = '定性解释。';
    signal.skeptic_rebuttal_en = 'An alternative explanation.';
    signal.skeptic_rebuttal_zh = '另一种解释。';
  });
  const stats = renderHomeStats(brief);
  assert.match(stats, /<span data-count="5">5<\/span><small>\/6<\/small>/);
  assert.match(stats, /Partial/);
  assert.doesNotMatch(stats, /Complete/);
  assert.match(renderSignalCards(brief), /cover the requested top signals/);
});

console.log(`\n${passed} formatting checks passed`);
