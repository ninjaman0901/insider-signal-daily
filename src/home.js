// Server-rendered dashboard content. All SEC/model text is escaped; no
// explanation is synthesized when enrichment is unavailable or incomplete.
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);

const explanationFields = ['why_it_matters_en', 'why_it_matters_zh', 'skeptic_rebuttal_en', 'skeptic_rebuttal_zh'];
const hasExplanations = (signal) => explanationFields.every((field) => typeof signal[field] === 'string' && signal[field].trim());
const numeric = (value) => Number.isFinite(Number(value)) ? Number(value) : 0;
const money = (value) => `$${(numeric(value) / 1e6).toFixed(2)}M`;
const shares = (value) => numeric(value).toLocaleString('en-US');

function scoreRing(score) {
  const value = Math.max(0, Math.min(100, numeric(score)));
  const circumference = 163.3638177;
  const offset = circumference * (1 - value / 100);
  return `<svg class="score-ring" viewBox="0 0 64 64" role="img" aria-label="Signal score ${value} out of 100">
    <circle class="score-ring-track" cx="32" cy="32" r="26"></circle>
    <circle class="score-ring-value" cx="32" cy="32" r="26" stroke-dasharray="${circumference}" stroke-dashoffset="${offset}"></circle>
    <text x="32" y="30" text-anchor="middle" class="score-ring-number">${value}</text>
    <text x="32" y="41" text-anchor="middle" class="score-ring-label">SCORE</text>
  </svg>`;
}

function explanationSection(title, en, zh) {
  return `<section class="explanation-section"><h4>${escapeHtml(title)}</h4>
    <p class="explanation-en" lang="en"><span class="lang">EN</span>${escapeHtml(en)}</p>
    <p class="explanation-zh" lang="zh-CN"><span class="lang">中文</span>${escapeHtml(zh)}</p>
  </section>`;
}

export function renderHomeStats(brief) {
  const signals = brief.signals || [];
  const enrichment = brief.ai_enrichment || {};
  const topScore = signals.length ? Math.max(...signals.map((signal) => numeric(signal.score))) : null;
  return `<section class="stat-strip" aria-label="Daily signal statistics">
    <div class="stat"><span class="stat-label">Filings scanned</span><strong>${escapeHtml(brief.scanned_count ?? 0)}</strong></div>
    <div class="stat"><span class="stat-label">Signals today</span><strong>${signals.length}</strong></div>
    <div class="stat"><span class="stat-label">Top score</span><strong>${topScore === null ? '—' : `${topScore}<small>/100</small>`}</strong></div>
    <div class="stat"><span class="stat-label">Step 5 enrichment</span><strong>${escapeHtml(enrichment.signals_enriched ?? 0)}<small>/${escapeHtml(enrichment.signals_requested ?? signals.length)}</small></strong></div>
  </section>`;
}

export function renderSignalCards(brief) {
  const status = brief.ai_enrichment?.status;
  const usable = status === 'enriched' || status === 'partial-enriched';
  const signals = brief.signals || [];
  if (!signals.length) {
    return `<div class="zero-state"><h3>No qualifying signals today</h3>
      <p>${escapeHtml(brief.zero_result_note_en)}</p>
      <p class="zero-note-zh" lang="zh-CN">${escapeHtml(brief.zero_result_note_zh)}</p>
    </div>`;
  }
  const statusLine = usable
    ? status === 'partial-enriched'
      ? '<p class="ai-status">AI explanations partial — deterministic brief retained for missing signals.</p>'
      : ''
    : '<p class="ai-status">AI explanations unavailable — rule-based brief</p>';
  const cards = signals.map((signal, index) => {
    const explanations = usable && hasExplanations(signal)
      ? `<div class="explanation-grid">
          ${explanationSection('Why it matters', signal.why_it_matters_en, signal.why_it_matters_zh)}
          ${explanationSection('Skeptic', signal.skeptic_rebuttal_en, signal.skeptic_rebuttal_zh)}
        </div>`
      : '';
    const explanationBlock = explanations && index === 0
      ? `<div class="explanations">${explanations}</div>`
      : explanations
        ? `<details class="explanations"><summary><span>Why it matters &amp; skeptic</span><span class="summary-lang">English / 中文</span></summary>${explanations}</details>`
        : '';
    const action = String(signal.action || '').toUpperCase();
    const actionClass = action === 'SELL' ? 'sell' : 'buy';
    const score = Math.max(0, Math.min(100, numeric(signal.score)));
    return `<article class="signal">
      <div class="signal-header">
        <div class="signal-title"><div class="ticker-line"><h3>${escapeHtml(signal.ticker)}</h3><span class="action ${actionClass}">${escapeHtml(action)}</span></div><p>${escapeHtml(signal.company)}</p></div>
        ${scoreRing(score)}
      </div>
      <p class="one-line">${escapeHtml(signal.one_line_en)}</p>
      <div class="signal-meta"><span>${escapeHtml(signal.insider_name)} · ${escapeHtml(signal.role)}</span><span><b>${shares(signal.shares)}</b> shares</span><span><b>$${numeric(signal.price).toFixed(2)}</b> / share</span><span><b>${money(signal.value_usd)}</b> value</span></div>
      <div class="score-bar" role="img" aria-label="Signal score ${score} out of 100"><span style="width:${score}%"></span></div>
      ${explanationBlock}
    </article>`;
  }).join('\n');
  return statusLine + cards;
}
