// Server-rendered homepage cards. All model and SEC text is escaped; no
// explanation is synthesized when enrichment is unavailable or incomplete.
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);

const explanationFields = ['why_it_matters_en', 'why_it_matters_zh', 'skeptic_rebuttal_en', 'skeptic_rebuttal_zh'];
const hasExplanations = (signal) => explanationFields.every((field) => typeof signal[field] === 'string' && signal[field].trim());

function explanationSection(title, en, zh) {
  return `<section class="explanation-section"><h4>${escapeHtml(title)}</h4>
    <p class="explanation-en" lang="en"><span class="lang">EN</span>${escapeHtml(en)}</p>
    <p class="explanation-zh" lang="zh-CN"><span class="lang">中文</span>${escapeHtml(zh)}</p>
  </section>`;
}

export function renderSignalCards(brief) {
  const status = brief.ai_enrichment?.status;
  const usable = status === 'enriched' || status === 'partial-enriched';
  const signals = brief.signals || [];
  if (!signals.length) {
    return `<p class="sub">${escapeHtml(brief.zero_result_note_en)}</p>
      <p class="sub zero-note-zh" lang="zh-CN">${escapeHtml(brief.zero_result_note_zh)}</p>`;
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
    // The demo's first signal is open by default; later cards stay compact.
    const explanationBlock = explanations && index === 0
      ? `<div class="explanations">${explanations}</div>`
      : explanations
        ? `<details class="explanations"><summary>Why it matters &amp; skeptic · English / 中文</summary>${explanations}</details>`
        : '';
    return `<article class="signal">
      <b class="score">${escapeHtml(signal.score)}/100</b>
      <b>${escapeHtml(signal.ticker)}</b> ${escapeHtml(signal.company)}
      <span class="action">${escapeHtml(String(signal.action || '').toUpperCase())}</span>
      <p class="one-line">${escapeHtml(signal.one_line_en)}</p>
      ${explanationBlock}
    </article>`;
  }).join('\n');
  return statusLine + cards;
}
