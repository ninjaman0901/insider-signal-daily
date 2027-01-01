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
  return `<div class="score-breakdown" data-animate="score" data-motion-block aria-label="Deterministic score breakdown">
    <div class="score-breakdown-head"><span>Score breakdown</span><b>${total} / ${escapeHtml(signal.score)}</b></div>
    ${components.map((component) => {
      const max = numeric(component.max);
      const width = max > 0 ? Math.max(0, Math.min(100, numeric(component.points) / max * 100)) : 0;
      return `<div class="score-component"><span>${escapeHtml(component.label)}</span><div class="score-component-track"><i style="width:${width}%"></i></div><b>${escapeHtml(component.points)}/${escapeHtml(component.max)}</b></div>`;
    }).join('')}
  </div>`;
}

function explanationSection(title, en, zh) {
  return `<section class="explanation-section" data-motion-block><h4>${escapeHtml(title)}</h4>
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
  if (status === 'partial-enriched') return '<p class="ai-status" data-reveal="replay">AI explanations partial — deterministic brief retained for missing signals.</p>';
  if (status !== 'enriched') return '<p class="ai-status" data-reveal="replay">AI explanations unavailable — rule-based brief</p>';
  if (signals.some((signal) => !hasExplanations(signal))) {
    return '<p class="ai-status" data-reveal="replay">AI explanations cover the requested top signals — deterministic brief retained for the rest.</p>';
  }
  return '';
}

const hasSummary = (record) => ['summary_en', 'summary_zh'].every((field) => typeof record[field] === 'string' && record[field].trim());

function summaryNotice(status, records = []) {
  if (status === 'partial-enriched') return '<p class="feed-notice" data-reveal="replay">AI summaries partial — deterministic filings retained for missing records.</p>';
  if (status !== 'enriched') return '<p class="feed-notice" data-reveal="replay">AI summaries unavailable — deterministic filings only</p>';
  if (records.some((record) => !hasSummary(record))) {
    return '<p class="feed-notice" data-reveal="replay">AI summaries cover the requested top records — deterministic filings retained for the rest.</p>';
  }
  return '';
}

function eventSummary(record) {
  if (!hasSummary(record)) return '';
  return `<div class="event-summary" data-motion-block>
    <span class="event-summary-label">Step 5 summary</span>
    <p lang="en">${escapeHtml(record.summary_en)}</p>
    <p class="event-summary-zh" lang="zh-CN">${escapeHtml(record.summary_zh)}</p>
  </div>`;
}

export function renderEventCards(feed) {
  const events = feed.events || [];
  const status = feed.ai_enrichment?.status;
  if (!events.length) return '<div class="timeline-empty" data-reveal="replay">No recent 8-K events in the current EDGAR feed.</div>';
  const rows = events.map((event, index) => {
    const filingLink = event.url ? `<a class="filing-link" href="${escapeHtml(event.url)}" target="_blank" rel="noopener noreferrer" aria-label="Open filing for ${escapeHtml(event.company)}"><svg viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M6 3H3v10h10v-3M9 3h4v4M13 3 6 10" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg></a>` : '';
    return `<article class="event-row" data-reveal="replay" style="--i:${Math.min(index, 8)}">
      <time class="event-date" datetime="${escapeHtml(event.filed)}">${escapeHtml(event.filed)}</time>
      <span class="event-dot" aria-hidden="true"></span>
      <div class="event-content">
        <div class="event-heading" data-motion-block>
          <div class="event-company">${event.ticker ? `<span class="event-ticker">${escapeHtml(event.ticker)}</span>` : ''}<h4>${escapeHtml(event.company)}</h4></div>
          ${filingLink}
        </div>
        ${(event.item_codes || []).length ? `<div class="item-list" data-motion-block aria-label="8-K item types">${event.item_codes.map((item) => `<span class="item-chip"><b>${escapeHtml(item.code)}</b> ${escapeHtml(item.label)}</span>`).join('')}</div>` : ''}
        <p class="event-one-line" data-motion-block>${escapeHtml(event.one_line_en)}</p>
        ${eventSummary(event)}
      </div>
    </article>`;
  }).join('\n');
  return summaryNotice(status, events) + `<div class="event-timeline">${rows}</div>`;
}

export function renderStakeCards(feed) {
  const stakes = feed.stakes || [];
  if (!stakes.length) return '<div class="stakes-empty" data-reveal="replay">No recent SC 13D or SC 13G filings in the current feed.</div>';
  const rows = stakes.map((stake) => {
    const filer = stake.url
      ? `<a href="${escapeHtml(stake.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(stake.filer)}</a>`
      : escapeHtml(stake.filer);
    const stakePercent = Number.isFinite(stake.stake_percent)
      ? `${escapeHtml(stake.stake_percent)}%`
      : '<span class="muted" aria-label="Stake percentage unavailable">—</span>';
    return `<tr>
      <td>${filer}</td>
      <td><span class="stake-subject">${escapeHtml(stake.subject_company)}</span><span class="stake-meta">${stake.ticker ? `${escapeHtml(stake.ticker)} · ` : ''}${escapeHtml(stake.form_type)}</span></td>
      <td class="num">${stakePercent}</td>
      <td class="num"><time datetime="${escapeHtml(stake.filed)}">${escapeHtml(stake.filed)}</time></td>
    </tr>`;
  }).join('\n');
  return `<div class="stakes-table-wrap" data-reveal="replay">
    <table class="stakes-table" aria-label="Recent activist stakes">
      <thead><tr><th scope="col">Filer</th><th scope="col">Subject</th><th scope="col" class="num">Stake %</th><th scope="col" class="num">Filed</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
  </div>`;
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
    <div class="stat stat-filings" style="--i:0"><span class="stat-label">Filings scanned</span><strong><span data-count="${numeric(brief.scanned_count)}">${escapeHtml(brief.scanned_count ?? 0)}</span></strong>${statusPill(live ? 'Live EDGAR' : 'Snapshot', live ? 'good' : 'neutral')}</div>
    <div class="stat stat-signals" style="--i:1"><span class="stat-label">Signals today</span><strong><span data-count="${signals.length}">${signals.length}</span></strong>${signalPill}</div>
    <div class="stat stat-score" style="--i:2"><span class="stat-label">Top score</span><strong>${topScore === null ? '—' : `<span data-count="${topScore}">${topScore}</span><small>/100</small>`}</strong>${statusPill(topScore === null ? 'No signal' : 'Top ranked', 'neutral')}</div>
    <div class="stat stat-enrichment" style="--i:3"><span class="stat-label">Step 5 enrichment</span><strong><span data-count="${enrichedCount}">${escapeHtml(enrichment.signals_enriched ?? 0)}</span><small>/${signals.length}</small></strong>${enrichmentPill}</div>
  </section>`;
}

export function renderHeroSignal(brief) {
  const signal = (brief.signals || [])[0];
  if (!signal) {
    return `<aside class="hero-signal hero-zero"><p class="eyebrow">Today’s scan</p><h2>No qualifying signals</h2><p>${escapeHtml(brief.zero_result_note_en)}</p><p class="zero-note-zh" lang="zh-CN">${escapeHtml(brief.zero_result_note_zh)}</p></aside>`;
  }
  const usable = ['enriched', 'partial-enriched'].includes(brief.ai_enrichment?.status) && hasExplanations(signal);
  const action = String(signal.action || '').toUpperCase();
  return `<aside class="hero-signal" aria-label="Top signal">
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
    return `<div class="zero-state" data-reveal="replay"><h3>No qualifying signals today</h3>
      <p>${escapeHtml(brief.zero_result_note_en)}</p>
      <p class="zero-note-zh" lang="zh-CN">${escapeHtml(brief.zero_result_note_zh)}</p>
    </div>`;
  }
  const featuredTicker = allSignals[0]?.ticker;
  const hiddenCount = skipFeaturedTicker ? allSignals.filter((signal) => signal.ticker === featuredTicker).length : 0;
  const signals = skipFeaturedTicker ? allSignals.filter((signal) => signal.ticker !== featuredTicker) : allSignals;
  const featuredNote = hiddenCount > 1
    ? `<p class="continuation-note" data-reveal="replay">${escapeHtml(featuredTicker)} has ${hiddenCount} insider signals; the full breakdown is in brief.json.</p>`
    : '';
  if (!signals.length) {
    return hiddenCount > 1
      ? featuredNote
      : '<p class="continuation-note" data-reveal="replay">The top signal is featured above. No additional qualifying signals today.</p>';
  }
  const cards = signals.map((signal, index) => {
    const explanations = usable && hasExplanations(signal) ? explanationGrid(signal) : '';
    const explanationBlock = explanations && index === 0
      ? `<div class="explanations">${explanations}</div>`
      : explanations
        ? `<details class="explanations"><summary data-motion-block><span>Why it matters &amp; skeptic</span><span class="summary-lang">English / 中文</span></summary>${explanations}</details>`
        : '';
    const action = String(signal.action || '').toUpperCase();
    const actionClass = action === 'SELL' ? 'sell' : 'buy';
    const score = Math.max(0, Math.min(100, numeric(signal.score)));
    return `<article class="signal" data-reveal="replay" style="--i:${index}">
      <div class="signal-header" data-motion-block>
        <div class="signal-title"><div class="ticker-line"><h3>${escapeHtml(signal.ticker)}</h3><span class="action ${actionClass}">${escapeHtml(action)}</span>${clusterBadge(signal)}</div><p>${escapeHtml(signal.company)}</p></div>
        ${scoreRing(score, signal.action)}
      </div>
      <p class="one-line" data-motion-block>${escapeHtml(signal.one_line_en)}</p>
      <div class="signal-meta" data-motion-block><span>${escapeHtml(signal.insider_name)} · ${escapeHtml(signal.role)}</span><span><b>${shares(signal.shares)}</b> shares</span><span><b>${numeric(signal.price) > 0 ? `$${numeric(signal.price).toFixed(2)}` : '—'}</b> / share</span><span><b>${formatUsd(signal.value_usd)}</b> value</span></div>
      <div class="score-bar" data-score-band="${actionClass}" data-animate="score" data-motion-block role="progressbar" aria-label="Signal score" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${score}"><span style="width:${score}%"></span></div>
      ${scoreBreakdown(signal)}
      ${explanationBlock || `<p class="ai-status" data-motion-block>${escapeHtml(enrichmentNotice(status, allSignals).replace(/<[^>]+>/g, ''))}</p>`}
    </article>`;
  }).join('\n');
  return enrichmentNotice(status, allSignals) + featuredNote + cards;
}
