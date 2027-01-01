import assert from 'node:assert';
import { readFile } from 'node:fs/promises';
import { renderEventCards, renderHeroSignal, renderHomeStats, renderSignalCards, renderStakeCards } from '../src/home.js';

const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
let passed = 0;
const check = (name, fn) => { fn(); passed++; console.log(`ok - ${name}`); };

const signal = {
  ticker: 'MOTN', company: 'Motion Co', score: 82, action: 'BUY', value_usd: 1_250_000,
  shares: 10_000, price: 125, insider_name: 'Alice Example', role: 'CEO',
  one_line_en: 'Alice Example bought open-market shares.', cluster: { detected: true, count: 2 },
  score_components: [
    { key: 'base', label: 'Base', points: 20, max: 20 },
    { key: 'value_size', label: 'Value size', points: 24, max: 30 },
    { key: 'role_weight', label: 'Role weight', points: 25, max: 25 },
    { key: 'cluster_bonus', label: 'Cluster bonus', points: 13, max: 20 },
  ],
};
const brief = {
  scanned_count: 7, data_source: 'test-edgar', signals: [signal, { ...signal, ticker: 'NEXT', score: 61 }],
  ai_enrichment: { status: 'not-configured', signals_enriched: 0 },
};

check('homepage template exposes reveal, score, count, nav, progress, and hero hooks', () => {
  assert.match(html, /data-reveal/);
  assert.match(html, /data-hero-panel/);
  assert.match(html, /data-scroll-progress/);
  assert.match(html, /data-nav-link="signals"/);
  assert.match(html, /data-nav-link="desk"/);
  assert.match(html, /id="signals-section"/);
  assert.match(html, /id="desk"/);
  assert.match(html, /class="section-head" data-reveal="replay"/);
  assert.match(html, /class="step" data-reveal="replay"/);
  assert.match(html, /class="proof-band" aria-labelledby="proof-title" data-reveal="replay"/);
  assert.match(html, /class="chat-panel" data-reveal="replay"/);
  assert.match(html, /class="quick" data-reveal="replay" data-motion-block/);
  assert.match(html, /id="chat" data-reveal="replay" data-motion-block/);
  assert.match(html, /class="proof-mini" data-reveal="replay"/);
  assert.match(html, /<footer data-reveal="replay">/);
});

check('reserve-zone reveals use 85/88 hysteresis, 550/450 timing, and 60/40 stagger', () => {
  assert.match(html, /translate3d\(0,16px,0\)/);
  assert.match(html, /\.motion-ready \.motion-target \{[^}]*transition:opacity \.45s ease-in,transform \.45s ease-in;[^}]*transition-delay:0ms;/);
  assert.match(html, /\.motion-ready \.motion-target\.is-revealed \{[^}]*transition:opacity \.55s ease-out,transform \.55s ease-out;[^}]*transition-delay:var\(--reveal-delay,0ms\);/);
  assert.match(html, /\.motion-ready \.is-instant,\.motion-ready \.is-instant \* \{ transition:none!important; \}/);
  assert.match(html, /let lastScrollY = window\.scrollY/);
  assert.match(html, /let scrollDirection = null/);
  assert.match(html, /function trackScrollDirection\(\)/);
  assert.match(html, /function reserveState\(/);
  assert.match(html, /const enterLine = viewportHeight \* 0\.85/);
  assert.match(html, /const exitLine = viewportHeight \* 0\.88/);
  assert.match(html, /revealObserver = new IntersectionObserver/);
  assert.match(html, /replayObserver = new IntersectionObserver/);
  assert.match(html, /threshold: 0, rootMargin: '0px 0px -15% 0px'/);
  assert.doesNotMatch(html, /threshold: \[0\.05, 0\.15\]/);
  assert.doesNotMatch(html, /rootMargin: '0px 0px -10% 0px'/);
  assert.match(html, /pendingInstant = true/);
  assert.match(html, /instantUntil = performance\.now\(\) \+ 1000/);
  assert.match(html, /reconcileMotion\(true\)/);
  assert.match(html, /collectMotionBlocks/);
  assert.match(html, /collectReplayTargets/);
  assert.match(html, /classList\.add\('motion-target'\)/);
  assert.match(html, /trackScrollDirection\(\); requestScrollTick\(\)/);
  assert.match(html, /--reveal-stagger:60ms/);
  assert.match(html, /--reveal-stagger:40ms/);
});

check('reserve state animates bottom entry/exit and keeps top crossings instant', () => {
  const start = html.indexOf('  function reserveState(');
  const end = html.indexOf('  function reconcileMotion(', start);
  assert.ok(start >= 0 && end > start);
  const source = html.slice(start, end);
  const reserveState = new Function(`${source}\nreturn reserveState;`)();
  assert.deepEqual(reserveState({ visible: false }, { top: 840 }, 1000, 'down', false), { visible: true, changed: true, instant: false });
  assert.deepEqual(reserveState({ visible: false }, { top: 860 }, 1000, 'down', false), { visible: false, changed: false, instant: false });
  assert.deepEqual(reserveState({ visible: true }, { top: 860 }, 1000, 'up', false), { visible: true, changed: false, instant: false });
  assert.deepEqual(reserveState({ visible: true }, { top: 880 }, 1000, 'up', false), { visible: false, changed: true, instant: false });
  assert.deepEqual(reserveState({ visible: true }, { top: 900 }, 1000, 'up', false), { visible: false, changed: true, instant: false });
  assert.deepEqual(reserveState({ visible: false }, { top: -50 }, 1000, 'up', false), { visible: true, changed: true, instant: true });
  assert.deepEqual(reserveState({ visible: true }, { top: -50 }, 1000, 'down', false), { visible: true, changed: false, instant: false });
  assert.deepEqual(reserveState({ visible: false }, { top: 840 }, 1000, 'down', true), { visible: true, changed: true, instant: true });
});

check('motion sentinels follow the nearest motion target with a tall-element fallback', () => {
  const start = html.indexOf('  function motionSentinel(');
  const end = html.indexOf('  function setMotionVisible(', start);
  assert.ok(start >= 0 && end > start);
  const source = html.slice(start, end);
  const motionSentinel = new Function('window', `${source}\nreturn motionSentinel;`)({ innerHeight: 1000 });
  const heading = {};
  const first = {};
  const small = { getBoundingClientRect: () => ({ height: 500 }), querySelector: () => { throw new Error('small targets must not query'); } };
  const tall = { getBoundingClientRect: () => ({ height: 700 }), querySelector: () => heading, firstElementChild: first };
  const noHeading = { getBoundingClientRect: () => ({ height: 700 }), querySelector: () => null, firstElementChild: first };
  const fallback = { getBoundingClientRect: () => ({ height: 700 }), querySelector: () => null, firstElementChild: null };
  const child = { closest: () => tall };
  assert.equal(motionSentinel(small), small);
  assert.equal(motionSentinel(tall), heading);
  assert.equal(motionSentinel(noHeading), first);
  assert.equal(motionSentinel(fallback), fallback);
  assert.equal(motionSentinel(child), heading);
});

check('tall replay roots split into semantic sub-blocks while short groups keep nested targets', () => {
  const start = html.indexOf('  function isTallMotionElement(');
  const end = html.indexOf('  function motionOrder(', start);
  assert.ok(start >= 0 && end > start);
  const source = html.slice(start, end);
  const { collectMotionBlocks, collectReplayTargets } = new Function('window', `${source}\nreturn { collectMotionBlocks, collectReplayTargets };`)({ innerHeight: 1000 });
  const block = (height = 100, children = [], marked = [], nestedReplay = []) => ({
    getBoundingClientRect: () => ({ height }),
    children,
    contains: (child) => children.includes(child) || marked.includes(child),
    querySelectorAll: (selector) => selector === '[data-motion-block]' ? marked : selector === '[data-reveal="replay"]' ? nestedReplay : [],
    closest: () => null,
  });
  const header = block();
  const breakdown = block();
  const why = block();
  const skeptic = block();
  [header, breakdown, why, skeptic].forEach((item) => { item.closest = () => item; });
  const tallCard = block(800, [], [header, breakdown, why, skeptic]);
  assert.deepEqual(collectReplayTargets(tallCard), [header, breakdown, why, skeptic]);

  const childA = block();
  const childB = block();
  const tallFallback = block(800, [childA, childB]);
  assert.deepEqual(collectMotionBlocks(tallFallback), [childA, childB]);

  const head = block();
  const thread = block();
  const quick = block();
  const form = block();
  [head, thread, quick, form].forEach((item) => { item.closest = () => null; });
  const conversation = block(400, [], [], [head, thread, quick, form]);
  [head, thread, quick, form].forEach((item) => { item.closest = () => conversation; });
  assert.deepEqual(collectReplayTargets(conversation), [conversation, head, thread, quick, form]);
});

check('score rings and breakdown bars use viewport-triggered sweep and fill hooks', () => {
  assert.match(html, /\.motion-ready \.score-ring:not\(\.is-animated\) \.score-ring-value \{ stroke-dashoffset:100; \}/);
  assert.match(html, /\.motion-ready \.score-bar:not\(\.is-animated\) span/);
  assert.match(html, /\.motion-ready \.score-breakdown:not\(\.is-animated\)/);
  assert.match(html, /transform:scaleX\(0\)/);
  assert.match(html, /data-animate="score"/);
  assert.match(html, /reserveState\(record, rect, window\.innerHeight, scrollDirection, instant\)/);
  assert.match(html, /scoreObserver = new IntersectionObserver/);
  assert.match(html, /threshold: 0, rootMargin: '0px 0px -15% 0px'/);
  assert.match(html, /transition:stroke-dashoffset \.45s ease-in/);
  assert.match(html, /transition:stroke-dashoffset \.55s ease-out/);
  assert.match(html, /transition:transform \.45s ease-in/);
  assert.match(html, /transition:transform \.55s ease-out/);
});

check('stat count-up stores the exact server value and finishes on that value', () => {
  assert.match(html, /element\.dataset\.countFinal = element\.textContent\.trim\(\)/);
  assert.match(html, /element\.textContent = '0'/);
  assert.match(html, /requestAnimationFrame\(tick\)/);
  assert.match(html, /element\.textContent = String\(Math\.round\(target \* eased\)\)/);
  assert.match(html, /element\.textContent = element\.dataset\.countFinal \?\? element\.dataset\.count \?\? '0'/);
  assert.match(html, /dataset\.counted === 'true'/);
  assert.match(html, /dataset\.counted = 'true'/);
  const stats = renderHomeStats(brief);
  assert.equal((stats.match(/data-count="/g) || []).length, 4);
  assert.match(stats, /data-count="7">7<\/span>/);
  assert.match(stats, /data-count="82">82<\/span>/);
});

check('sticky nav, progress hairline, parallax, hover lift, and active pills are wired', () => {
  assert.match(html, /position:sticky; top:0/);
  assert.match(html, /\.topbar\.is-scrolled::before \{ opacity:1; \}/);
  assert.match(html, /scrollTop > 40/);
  assert.match(html, /progressBar\.style\.transform = `scaleX\(\$\{progress\}\)`/);
  assert.match(html, /Math\.min\(12, Math\.max\(0, scrollTop \* 0\.04\)\)/);
  assert.match(html, /translate3d\(0,-2px,0\)/);
  assert.match(html, /aria-current', 'location/);
  assert.match(html, /html \{ scroll-behavior:smooth; \}/);
  assert.match(html, /\{ passive: true \}/);
});

check('reduced motion disables animation, smooth scrolling, progress, and parallax', () => {
  assert.match(html, /@media \(prefers-reduced-motion:reduce\)/);
  assert.match(html, /animation:none!important/);
  assert.match(html, /transition:none!important/);
  assert.match(html, /scroll-behavior:auto!important/);
  assert.match(html, /\.scroll-progress \{ display:none; \}/);
  assert.match(html, /\.hero-panel \{ transform:none!important; will-change:auto; \}/);
  assert.match(html, /\.motion-ready \.motion-target \{ opacity:1!important; transform:none!important; \}/);
  assert.match(html, /if \(motionQuery\.matches \|\| !\('IntersectionObserver' in window\)\) return stopMotion\(\);/);
});

check('hero and stats stay visible while signals and desk rows use replay hooks', () => {
  assert.doesNotMatch(renderHeroSignal(brief), /data-reveal/);
  assert.doesNotMatch(renderHomeStats(brief), /data-reveal/);
  assert.match(renderHeroSignal(brief), /class="score-ring"[^>]+data-animate="score"/);
  assert.match(renderSignalCards(brief), /class="signal" data-reveal="replay"/);
  assert.match(renderSignalCards(brief), /class="score-breakdown" data-animate="score" data-motion-block/);
  assert.match(renderEventCards({ events: [{ company: 'Event Co', form_type: '8-K', filed: '2027-01-01', item_codes: [], one_line_en: 'Event filed.' }], ai_enrichment: { status: 'not-configured' } }), /class="event-row" data-reveal="replay"/);
  assert.match(renderStakeCards({ stakes: [{ subject_company: 'Stake Co', filer: 'Filer', form_type: 'SC 13D', filed: '2027-01-01', accession: 'x', one_line_en: 'Stake filed.' }], ai_enrichment: { status: 'not-configured' } }), /class="stakes-table-wrap" data-reveal/);
});

check('inline motion scripts parse as JavaScript', () => {
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length, 2);
  scripts.forEach(([, source]) => assert.doesNotThrow(() => new Function(source)));
});

console.log(`\n${passed} motion checks passed`);
