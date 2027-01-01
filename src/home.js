// Server-rendered dashboard content. All SEC/model text is escaped; no
// explanation is synthesized when enrichment is unavailable or incomplete.
import { formatUsd } from './format.js';

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);

const explanationFields = ['why_it_matters_en', 'why_it_matters_zh', 'skeptic_rebuttal_en', 'skeptic_rebuttal_zh'];
const hasExplanations = (signal) => explanationFields.every((field) => typeof signal[field] === 'string' && signal[field].trim());
const numeric = (value) => Number.isFinite(Number(value)) ? Number(value) : 0;
const shares = (value) => numeric(value).toLocaleString('en-US');
const statusPill = (text, tone = 'neutral') => `<span class="status-pill ${tone}">${escapeHtml(text)}</span>`;

function scoreRing(score, action) {
  const value = Math.max(0, Math.min(100, numeric(score)));
  const band = String(action).toUpperCase() === 'SELL' ? 'sell' : 'buy';
  return `<svg class="score-ring" viewBox="0 0 80 80" role="progressbar" aria-label="Signal score" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${value}" data-score-band="${band}" data-animate="score">
    <circle class="score-ring-track" cx="40" cy="40" r="35" pathLength="100" stroke-width="8"></circle>
    <circle class="score-ring-value" cx="40" cy="40" r="35" pathLength="100" stroke-width="8" stroke-dasharray="100" style="--ring-offset:${100 - value}"></circle>
    <text x="40" y="39" text-anchor="middle" class="score-ring-number">${value}</text>
    <text x="40" y="52" text-anchor="middle" class="score-ring-label">SCORE</text>
  </svg>`;
}

function clusterBadge(signal) {
  return signal.cluster?.detected && signal.cluster.count >= 2
    ? `<span class="cluster-badge">Cluster buy ×${escapeHtml(signal.cluster.count)}</span>`
    : '';
}

function scoreBreakdown(signal) {
  const components = Array.isArray(signal.score_components) ? signal.score_components : [];
  if (!components.length) return '';
  const total = components.reduce((sum, component) => sum + numeric(component.points), 0);
  return `<div class="score-breakdown" data-animate="score" aria-label="Deterministic score breakdown">
    <div class="score-breakdown-head"><span>Score breakdown</span><b>${total} / ${escapeHtml(signal.score)}</b></div>
    ${components.map((component) => {
      const max = numeric(component.max);
      const width = max > 0 ? Math.max(0, Math.min(100, numeric(component.points) / max * 100)) : 0;
      return `<div class="score-component"><span>${escapeHtml(component.label)}</span><div class="score-component-track"><i style="width:${width}%"></i></div><b>${escapeHtml(component.points)}/${escapeHtml(component.max)}</b></div>`;
    }).join('')}
  </div>`;
}

function explanationSection(title, en, zh) {
  return `<section class="explanation-section"><h4>${escapeHtml(title)}</h4>
    <p class="explanation-en" lang="en"><span class="lang">EN</span>${escapeHtml(en)}</p>
    <p class="explanation-zh" lang="zh-CN"><span class="lang">中文</span>${escapeHtml(zh)}</p>
  </section>`;
}

function explanationGrid(signal) {
  return `<div class="explanation-grid">
    ${explanationSection('Why it matters', signal.why_it_matters_en, signal.why_it_matters_zh)}
    ${explanationSection('Skeptic', signal.skeptic_rebuttal_en, signal.skeptic_rebuttal_zh)}
  </div>`;
}

function enrichmentNotice(status, signals = []) {
  if (status === 'partial-enriched') return '<p class="ai-status">AI explanations partial — deterministic brief retained for missing signals.</p>';
  if (status !== 'enriched') return '<p class="ai-status">AI explanations unavailable — rule-based brief</p>';
  if (signals.some((signal) => !hasExplanations(signal))) {
    return '<p class="ai-status">AI explanations cover the requested top signals — deterministic brief retained for the rest.</p>';
  }
  return '';
}

const hasSummary = (record) => ['summary_en', 'summary_zh'].every((field) => typeof record[field] === 'string' && record[field].trim());

function summaryNotice(status, records = []) {
  if (status === 'partial-enriched') return '<p class="ai-status">AI summaries partial — deterministic filings retained for missing records.</p>';
  if (status !== 'enriched') return '<p class="ai-status">AI summaries unavailable — deterministic filings only</p>';
  if (records.some((record) => !hasSummary(record))) {
    return '<p class="ai-status">AI summaries cover the requested top records — deterministic filings retained for the rest.</p>';
  }
  return '';
}

function summaryBlock(record, index) {
  const content = `<div class="explanation-grid summary-grid">${explanationSection('Step 5 summary', record.summary_en, record.summary_zh)}</div>`;
  return index === 0
    ? `<div class="explanations">${content}</div>`
    : `<details class="explanations"><summary><span>Step 5 summary</span><span class="summary-lang">English / 中文</span></summary>${content}</details>`;
}

export function renderEventCards(feed) {
  const events = feed.events || [];
  const status = feed.ai_enrichment?.status;
  const usable = status === 'enriched' || status === 'partial-enriched';
  if (!events.length) return '<div class="zero-state"><h3>No recent 8-K events</h3><p>The current EDGAR feed returned no Form 8-K filings.</p></div>';
  const cards = events.map((event, index) => `<article class="signal intel-card" data-reveal style="--i:${index}">
    <div class="signal-header">
      <div class="signal-title"><div class="ticker-line"><h3>${escapeHtml(event.company)}</h3>${event.ticker ? `<span class="ticker-pill">${escapeHtml(event.ticker)}</span>` : ''}</div><p>${escapeHtml(event.form_type)} · filed ${escapeHtml(event.filed)}</p></div>
      <span class="status-pill neutral">8-K</span>
    </div>
    <div class="item-list">${(event.item_codes || []).map((item) => `<span class="item-chip"><b>${escapeHtml(item.code)}</b> ${escapeHtml(item.label)}</span>`).join('')}</div>
    <p class="one-line">${escapeHtml(event.one_line_en)}</p>
    ${usable && hasSummary(event) ? summaryBlock(event, index) : ''}
  </article>`).join('\n');
  return summaryNotice(status, events) + cards;
}

export function renderStakeCards(feed) {
  const stakes = feed.stakes || [];
  const status = feed.ai_enrichment?.status;
  const usable = status === 'enriched' || status === 'partial-enriched';
  if (!stakes.length) return '<div class="zero-state"><h3>No recent activist stakes</h3><p>The current EDGAR feed returned no SC 13D or SC 13G filings.</p></div>';
  const cards = stakes.map((stake, index) => `<article class="signal intel-card" data-reveal style="--i:${index}">
    <div class="signal-header">
      <div class="signal-title"><div class="ticker-line"><h3>${escapeHtml(stake.subject_company)}</h3>${stake.ticker ? `<span class="ticker-pill">${escapeHtml(stake.ticker)}</span>` : ''}</div><p>${escapeHtml(stake.form_type)} · filed ${escapeHtml(stake.filed)}</p></div>
      <span class="status-pill ${Number.isFinite(stake.stake_percent) ? 'good' : 'neutral'}">${Number.isFinite(stake.stake_percent) ? `${escapeHtml(stake.stake_percent)}% stake` : 'Stake % unavailable'}</span>
    </div>
    <p class="one-line">${escapeHtml(stake.one_line_en)}</p>
    <div class="signal-meta"><span>Filer: <b>${escapeHtml(stake.filer)}</b></span><span>Accession: <b>${escapeHtml(stake.accession)}</b></span></div>
    ${usable && hasSummary(stake) ? summaryBlock(stake, index) : ''}
  </article>`).join('\n');
  return summaryNotice(status, stakes) + cards;
}

export function renderHomeStats(brief) {
  const signals = brief.signals || [];
  const enrichment = brief.ai_enrichment || {};
  const topScore = signals.length ? Math.max(...signals.map((signal) => numeric(signal.score))) : null;
  const live = brief.data_source === 'live-edgar';
  const hasBuy = signals.some((signal) => String(signal.action).toUpperCase() !== 'SELL');
  const hasSell = signals.some((signal) => String(signal.action).toUpperCase() === 'SELL');
  const signalPill = !signals.length ? statusPill('No signals', 'neutral')
    : hasBuy && hasSell ? statusPill('Mixed', 'neutral')
      : hasBuy ? statusPill('Buy signals', 'good') : statusPill('Sell signals', 'warn');
  const enrichmentStatus = enrichment.status || 'not-configured';
  const enrichedCount = numeric(enrichment.signals_enriched);
  const coverageComplete = signals.length > 0 && enrichedCount >= signals.length;
  const enrichmentPill = coverageComplete ? statusPill('Complete', 'good')
    : enrichmentStatus === 'partial-enriched' ? statusPill('Partial', 'warn')
      : enrichedCount > 0 ? statusPill('Partial', 'warn')
        : signals.length ? statusPill('Rule based', 'neutral') : statusPill('No signals', 'neutral');
  return `<section class="stat-strip" data-stats aria-label="Daily signal statistics">
    <div class="stat stat-filings" data-reveal style="--i:0"><span class="stat-label">Filings scanned</span><strong><span data-count="${numeric(brief.scanned_count)}">${escapeHtml(brief.scanned_count ?? 0)}</span></strong>${statusPill(live ? 'Live EDGAR' : 'Snapshot', live ? 'good' : 'neutral')}</div>
    <div class="stat stat-signals" data-reveal style="--i:1"><span class="stat-label">Signals today</span><strong><span data-count="${signals.length}">${signals.length}</span></strong>${signalPill}</div>
    <div class="stat stat-score" data-reveal style="--i:2"><span class="stat-label">Top score</span><strong>${topScore === null ? '—' : `<span data-count="${topScore}">${topScore}</span><small>/100</small>`}</strong>${statusPill(topScore === null ? 'No signal' : 'Top ranked', 'neutral')}</div>
    <div class="stat stat-enrichment" data-reveal style="--i:3"><span class="stat-label">Step 5 enrichment</span><strong><span data-count="${enrichedCount}">${escapeHtml(enrichment.signals_enriched ?? 0)}</span><small>/${signals.length}</small></strong>${enrichmentPill}</div>
  </section>`;
}

export function renderHeroSignal(brief) {
  const signal = (brief.signals || [])[0];
  if (!signal) {
    return `<aside class="hero-signal hero-zero" data-reveal style="--i:0"><p class="eyebrow">Today’s scan</p><h2>No qualifying signals</h2><p>${escapeHtml(brief.zero_result_note_en)}</p><p class="zero-note-zh" lang="zh-CN">${escapeHtml(brief.zero_result_note_zh)}</p></aside>`;
  }
  const usable = ['enriched', 'partial-enriched'].includes(brief.ai_enrichment?.status) && hasExplanations(signal);
  const action = String(signal.action || '').toUpperCase();
  return `<aside class="hero-signal" data-reveal style="--i:0" aria-label="Top signal">
    <div class="hero-signal-head"><span class="eyebrow">Top signal · ${escapeHtml(brief.data_source)}</span>${statusPill(action === 'SELL' ? 'Weak signal' : 'Qualified', action === 'SELL' ? 'warn' : 'good')}</div>
    <div class="signal-header"><div class="signal-title"><div class="ticker-line"><h2>${escapeHtml(signal.ticker)}</h2><span class="action ${action === 'SELL' ? 'sell' : 'buy'}">${escapeHtml(action)}</span>${clusterBadge(signal)}</div><p>${escapeHtml(signal.company)}</p></div>${scoreRing(signal.score, signal.action)}</div>
    <p class="one-line">${escapeHtml(signal.one_line_en)}</p>
    <div class="hero-signal-meta"><span><b>${formatUsd(signal.value_usd)}</b> value</span><span><b>${shares(signal.shares)}</b> shares</span><span>${escapeHtml(signal.insider_name)}</span></div>
    ${scoreBreakdown(signal)}
    ${usable ? `<div class="explanations">${explanationGrid(signal)}</div>` : `<p class="ai-status">${escapeHtml(enrichmentNotice(brief.ai_enrichment?.status).replace(/<[^>]+>/g, ''))}</p>`}
  </aside>`;
}

export function renderSignalCards(brief, { skipFeaturedTicker = false } = {}) {
  const status = brief.ai_enrichment?.status;
  const usable = status === 'enriched' || status === 'partial-enriched';
  const allSignals = brief.signals || [];
  if (!allSignals.length) {
    return `<div class="zero-state"><h3>No qualifying signals today</h3>
      <p>${escapeHtml(brief.zero_result_note_en)}</p>
      <p class="zero-note-zh" lang="zh-CN">${escapeHtml(brief.zero_result_note_zh)}</p>
    </div>`;
  }
  const featuredTicker = allSignals[0]?.ticker;
  const hiddenCount = skipFeaturedTicker ? allSignals.filter((signal) => signal.ticker === featuredTicker).length : 0;
  const signals = skipFeaturedTicker ? allSignals.filter((signal) => signal.ticker !== featuredTicker) : allSignals;
  const featuredNote = hiddenCount > 1
    ? `<p class="continuation-note">${escapeHtml(featuredTicker)} has ${hiddenCount} insider signals; the full breakdown is in brief.json.</p>`
    : '';
  if (!signals.length) {
    return hiddenCount > 1
      ? featuredNote
      : '<p class="continuation-note">The top signal is featured above. No additional qualifying signals today.</p>';
  }
  const cards = signals.map((signal, index) => {
    const explanations = usable && hasExplanations(signal) ? explanationGrid(signal) : '';
    const explanationBlock = explanations && index === 0
      ? `<div class="explanations">${explanations}</div>`
      : explanations
        ? `<details class="explanations"><summary><span>Why it matters &amp; skeptic</span><span class="summary-lang">English / 中文</span></summary>${explanations}</details>`
        : '';
    const action = String(signal.action || '').toUpperCase();
    const actionClass = action === 'SELL' ? 'sell' : 'buy';
    const score = Math.max(0, Math.min(100, numeric(signal.score)));
    return `<article class="signal" data-reveal style="--i:${index}">
      <div class="signal-header">
        <div class="signal-title"><div class="ticker-line"><h3>${escapeHtml(signal.ticker)}</h3><span class="action ${actionClass}">${escapeHtml(action)}</span>${clusterBadge(signal)}</div><p>${escapeHtml(signal.company)}</p></div>
        ${scoreRing(score, signal.action)}
      </div>
      <p class="one-line">${escapeHtml(signal.one_line_en)}</p>
      <div class="signal-meta"><span>${escapeHtml(signal.insider_name)} · ${escapeHtml(signal.role)}</span><span><b>${shares(signal.shares)}</b> shares</span><span><b>${numeric(signal.price) > 0 ? `$${numeric(signal.price).toFixed(2)}` : '—'}</b> / share</span><span><b>${formatUsd(signal.value_usd)}</b> value</span></div>
      <div class="score-bar" data-score-band="${actionClass}" data-animate="score" role="progressbar" aria-label="Signal score" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${score}"><span style="width:${score}%"></span></div>
      ${scoreBreakdown(signal)}
      ${explanationBlock}
    </article>`;
  }).join('\n');
  return enrichmentNotice(status, allSignals) + featuredNote + cards;
}
