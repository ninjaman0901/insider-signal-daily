import assert from 'node:assert';
import { buildBrief } from '../src/brief.js';
import { detectClusterBuys, scoreFilings } from '../src/sec.js';
import { renderHeroSignal, renderSignalCards } from '../src/home.js';
import { renderShareCard, renderShareCardSvg } from '../src/card.js';
import { buildToolManifest } from '../src/tools.js';

let passed = 0;
const check = (name, fn) => { fn(); passed++; console.log(`ok - ${name}`); };
const filing = (ticker, insider, roles, code, usd, date, extra = {}) => ({
  ticker, company: `${ticker} Inc`, insider, roles, is10b51: false, ...extra,
  txns: [{ code, shares: usd / 10, price: 10, valueUsd: usd, acquiredDisposed: code === 'P' ? 'A' : 'D', date }],
});
const sumPoints = (signal) => signal.score_components.reduce((sum, component) => sum + component.points, 0);

const clusterFilings = [
  filing('CLST', 'Alice', ['CEO'], 'P', 2_000_000, '2026-12-01'),
  filing('CLST', 'Bob', ['CFO'], 'P', 1_000_000, '2026-12-10'),
  filing('CLST', 'Alice', ['CEO'], 'P', 500_000, '2026-12-11'),
  filing('CLST', 'Carol', ['Director'], 'P', 100_000, '2026-12-25'),
  filing('FAR', 'Dan', ['CEO'], 'P', 2_000_000, '2026-12-01'),
  filing('FAR', 'Eve', ['CFO'], 'P', 2_000_000, '2026-12-20'),
  filing('BND', 'A', ['CEO'], 'P', 500_000, '2027-01-01'),
  filing('BND', 'B', ['CFO'], 'P', 500_000, '2027-01-15'),
  filing('OUT', 'A', ['CEO'], 'P', 500_000, '2027-01-01'),
  filing('OUT', 'B', ['CFO'], 'P', 500_000, '2027-01-16'),
  filing('DUP', 'Alice', ['CEO'], 'P', 500_000, '2026-12-01'),
  filing('DUP', 'Alice', ['CEO'], 'P', 500_000, '2026-12-11'),
  filing('NOIS', 'Sam', ['CEO'], 'P', 9_000_000, '2026-12-01', { is10b51: true }),
];
const clusters = detectClusterBuys(clusterFilings);

check('cluster detection counts unique insiders in an inclusive fourteen-day window', () => {
  assert.equal(clusters.get('CLST').detected, true);
  assert.equal(clusters.get('CLST').count, 2);
  assert.deepEqual(clusters.get('CLST').insiders, ['Alice', 'Bob']);
  assert.equal(clusters.get('CLST').window_days, 14);
  assert.equal(clusters.get('FAR').detected, false);
  assert.equal(clusters.get('BND').detected, true);
  assert.equal(clusters.get('BND').count, 2);
  assert.equal(clusters.get('OUT').detected, false);
  assert.equal(clusters.get('DUP').count, 1);
  assert.equal(clusters.get('DUP').detected, false);
  assert.equal(clusters.has('NOIS'), false);
});

const scored = scoreFilings(clusterFilings);
check('score components sum exactly for buys and weak sells', () => {
  assert.ok(scored.length > 0);
  for (const signal of scored) {
    assert.equal(sumPoints(signal), signal.score);
    assert.ok(signal.score_components.every((component) => Number.isInteger(component.points) && component.points >= 0));
  }
  const cluster = scored.find((signal) => signal.ticker === 'CLST');
  assert.ok(cluster.score_components.find((component) => component.key === 'cluster_bonus').points > 0);
  const sale = scoreFilings([filing('SELL', 'Seller', ['CEO'], 'S', 12_000_000, '2026-12-01')])[0];
  assert.ok(sale.score <= 45);
  assert.equal(sumPoints(sale), sale.score);
});

const brief = buildBrief({ source: 'test-edgar', filingsScanned: clusterFilings.length, signals: scored }, new Date('2027-01-01T00:00:00.000Z'));
check('brief propagates transparent score and cluster metadata to each signal', () => {
  assert.ok(brief.signals.every((signal) => sumPoints(signal) === signal.score));
  assert.ok(brief.signals.some((signal) => signal.cluster.detected && signal.cluster.count === 2));
});

check('homepage cards and hero show labeled score bars and cluster badges', () => {
  const cards = renderSignalCards(brief);
  const hero = renderHeroSignal(brief);
  assert.match(cards, /Score breakdown/);
  assert.match(cards, /Cluster buy ×2/);
  assert.match(cards, /Role weight/);
  assert.match(cards, /Value size/);
  assert.match(hero, /Score breakdown/);
  assert.match(hero, /Cluster buy ×2/);
});

const sample = brief.signals.find((signal) => signal.cluster.detected) || brief.signals[0];
const cardUrl = 'https://example.test/card/CLST';
check('standalone share card includes OG metadata, ring, value, and bilingual why', () => {
  const html = renderShareCard(sample, brief, cardUrl);
  assert.match(html, /property="og:title"/);
  assert.match(html, /property="og:image"/);
  assert.match(html, /name="twitter:card"/);
  assert.match(html, /class="ring"/);
  assert.match(html, /class="why zh"/);
  assert.match(html, /Cluster buy ×2/);
  assert.match(html, /Data: test-edgar/);
  const svg = renderShareCardSvg(sample, brief);
  assert.match(svg, /<svg/);
  assert.match(svg, /Source: test-edgar/);
});

check('tools manifest describes brief, events, and stakes with params and response shapes', () => {
  const manifest = buildToolManifest('https://example.test/');
  assert.deepEqual(manifest.tools.map((tool) => tool.name), ['get_brief', 'get_events', 'get_stakes']);
  for (const tool of manifest.tools) {
    assert.equal(tool.method, 'GET');
    assert.equal(tool.params.type, 'object');
    assert.ok(tool.description.length > 20);
    assert.equal(typeof tool.example_response_shape, 'object');
  }
  assert.equal(manifest.endpoints.get_brief, 'https://example.test/api/brief.json');
  assert.equal(manifest.cors, '*');
});

console.log(`\n${passed} phase 2 checks passed`);
