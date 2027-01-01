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
});

check('reveals animate only for bottom crossings in the matching scroll direction', () => {
  assert.match(html, /translate3d\(0,16px,0\)/);
  assert.match(html, /transition:opacity \.5s ease,transform \.5s ease/);
  assert.match(html, /\[data-reveal\] \{[^}]*transition-delay:0ms;/);
  assert.match(html, /\[data-reveal\]\.is-revealed \{[^}]*transition-delay:var\(--reveal-delay,0ms\);/);
  assert.match(html, /\.motion-ready \.is-instant,\.motion-ready \.is-instant \* \{ transition:none!important; \}/);
  assert.match(html, /let lastScrollY = window\.scrollY/);
  assert.match(html, /let scrollDirection = null/);
  assert.match(html, /function trackScrollDirection\(\)/);
  assert.match(html, /function viewportZone\(entry\)/);
  assert.match(html, /entry\.rootBounds\?\.top/);
  assert.match(html, /entry\.rootBounds\?\.bottom/);
  assert.match(html, /replayObserver = new IntersectionObserver/);
  assert.match(html, /threshold: \[0\.05, 0\.15\]/);
  assert.match(html, /rootMargin: '0px 0px -10% 0px'/);
  assert.match(html, /scrollDirection === 'down' && zone === 'below'\) element\.classList\.add\(visibleClass\)/);
  assert.match(html, /scrollDirection === 'up' && zone === 'below'\) element\.classList\.remove\(visibleClass\)/);
  assert.match(html, /else showInstant\(element, visibleClass\)/);
  assert.match(html, /trackScrollDirection\(\); requestScrollTick\(\)/);
  assert.match(html, /--reveal-stagger:40ms/);
});

check('directional state machine animates bottom crossings and makes top crossings instant', () => {
  const start = html.indexOf('  function viewportZone(entry)');
  const end = html.indexOf('  function startObservers()', start);
  assert.ok(start >= 0 && end > start);
  const source = html.slice(start, end);
  const harness = (direction) => {
    const frames = [];
    const factory = new Function('scrollDirection', 'window', 'requestAnimationFrame', `${source}\nreturn updateDirectionalTarget;`);
    const update = factory(direction, { innerHeight: 1000 }, (fn) => frames.push(fn));
    const classes = new Set();
    const element = { classList: {
      add: (...names) => names.forEach((name) => classes.add(name)),
      remove: (...names) => names.forEach((name) => classes.delete(name)),
    } };
    const run = (ratio, top, bottom, initial = []) => {
      classes.clear();
      initial.forEach((name) => classes.add(name));
      update({ target: element, intersectionRatio: ratio, boundingClientRect: { top, bottom }, rootBounds: { top: 0, bottom: 900 } }, 'is-revealed');
      return new Set(classes);
    };
    return { run, classes, frames };
  };

  const down = harness('down');
  assert.deepEqual(down.run(0.15, 850, 950), new Set(['is-revealed']));
  assert.deepEqual(down.run(0.04, -100, 50, ['is-revealed']), new Set(['is-revealed', 'is-instant']));
  down.frames.forEach((frame) => frame());
  assert.equal(down.classes.has('is-instant'), false);

  const up = harness('up');
  assert.deepEqual(up.run(0.04, 850, 950, ['is-revealed']), new Set());
  assert.deepEqual(up.run(0.15, -100, 50), new Set(['is-revealed', 'is-instant']));
  up.frames.forEach((frame) => frame());
  assert.equal(up.classes.has('is-instant'), false);

  assert.deepEqual(down.run(0.1, 850, 950), new Set());
  assert.deepEqual(down.run(0.1, 850, 950, ['is-revealed']), new Set(['is-revealed']));
});

check('score rings and breakdown bars use viewport-triggered sweep and fill hooks', () => {
  assert.match(html, /\.motion-ready \.score-ring:not\(\.is-animated\) \.score-ring-value \{ stroke-dashoffset:100; \}/);
  assert.match(html, /\.motion-ready \.score-bar:not\(\.is-animated\) span/);
  assert.match(html, /\.motion-ready \.score-breakdown:not\(\.is-animated\)/);
  assert.match(html, /transform:scaleX\(0\)/);
  assert.match(html, /data-animate="score"/);
  assert.match(html, /updateDirectionalTarget\(entry, 'is-animated'\)/);
  assert.match(html, /scoreObserver = new IntersectionObserver/);
  assert.match(html, /threshold: \[0\.05, 0\.15\], rootMargin: '0px 0px -10% 0px'/);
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
  assert.match(html, /if \(motionQuery\.matches \|\| !\('IntersectionObserver' in window\)\) return stopMotion\(\);/);
});

check('hero and stats stay visible while signals and desk rows use replay hooks', () => {
  assert.doesNotMatch(renderHeroSignal(brief), /data-reveal/);
  assert.doesNotMatch(renderHomeStats(brief), /data-reveal/);
  assert.match(renderHeroSignal(brief), /class="score-ring"[^>]+data-animate="score"/);
  assert.match(renderSignalCards(brief), /class="signal" data-reveal="replay"/);
  assert.match(renderSignalCards(brief), /class="score-breakdown" data-animate="score"/);
  assert.match(renderEventCards({ events: [{ company: 'Event Co', form_type: '8-K', filed: '2027-01-01', item_codes: [], one_line_en: 'Event filed.' }], ai_enrichment: { status: 'not-configured' } }), /class="event-row" data-reveal="replay"/);
  assert.match(renderStakeCards({ stakes: [{ subject_company: 'Stake Co', filer: 'Filer', form_type: 'SC 13D', filed: '2027-01-01', accession: 'x', one_line_en: 'Stake filed.' }], ai_enrichment: { status: 'not-configured' } }), /class="stakes-table-wrap" data-reveal/);
});

check('inline motion scripts parse as JavaScript', () => {
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length, 2);
  scripts.forEach(([, source]) => assert.doesNotThrow(() => new Function(source)));
});

console.log(`\n${passed} motion checks passed`);
