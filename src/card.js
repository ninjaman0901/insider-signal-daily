// Standalone share cards for deterministic SEC Form 4 signals.
import { formatUsd } from './format.js';

const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]);
const escapeXml = escapeHtml;
const short = (value, max = 120) => {
  const text = String(value || '');
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
};

function ring(score, action) {
  const value = Math.max(0, Math.min(100, Number(score) || 0));
  const color = String(action).toUpperCase() === 'SELL' ? '#E5484D' : '#2FBF71';
  const circumference = 2 * Math.PI * 52;
  return `<svg class="ring" viewBox="0 0 128 128" role="img" aria-label="Signal score ${value} out of 100">
    <circle cx="64" cy="64" r="52" fill="none" stroke="rgba(255,255,255,.12)" stroke-width="10"></circle>
    <circle cx="64" cy="64" r="52" fill="none" stroke="${color}" stroke-width="10" stroke-linecap="round" stroke-dasharray="${circumference}" stroke-dashoffset="${circumference * (1 - value / 100)}" transform="rotate(-90 64 64)"></circle>
    <text x="64" y="62" text-anchor="middle" class="ring-number">${value}</text>
    <text x="64" y="82" text-anchor="middle" class="ring-label">SCORE</text>
  </svg>`;
}

export function renderShareCard(signal, brief, cardUrl) {
  const action = String(signal.action || '').toUpperCase();
  const title = `${signal.ticker} ${action} — SEC Form 4 signal`;
  const description = `${signal.company}: ${signal.one_line_en} Source: ${brief.data_source}.`;
  const cluster = signal.cluster?.detected && signal.cluster.count >= 2
    ? `<span class="pill cluster">Cluster buy ×${escapeHtml(signal.cluster.count)}</span>` : '';
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<meta property="og:type" content="website"><meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:description" content="${escapeHtml(description)}"><meta property="og:url" content="${escapeHtml(cardUrl)}">
<meta property="og:image" content="${escapeHtml(cardUrl)}.svg"><meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${escapeHtml(title)}"><meta name="twitter:description" content="${escapeHtml(description)}"><meta name="twitter:image" content="${escapeHtml(cardUrl)}.svg">
<style>
:root{color-scheme:dark}*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#08090A;color:#F4F4F5;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;padding:24px}.card{width:min(720px,100%);padding:32px;border:1px solid rgba(255,255,255,.12);border-radius:20px;background:#101114}.top{display:flex;justify-content:space-between;gap:24px;align-items:center}.eyebrow{color:#B0B4BC;font-size:11px;font-weight:700;letter-spacing:.14em;text-transform:uppercase}.ticker{margin:6px 0 2px;font-size:40px;letter-spacing:-.04em}.company{color:#B0B4BC;margin:0}.pill{display:inline-block;padding:3px 9px;border:1px solid;border-radius:999px;font-size:11px;font-weight:800;margin-top:10px}.buy{color:#2FBF71}.sell{color:#E5484D}.cluster{color:#AEB6FF;border-color:rgba(94,106,210,.4);margin-left:6px}.ring{width:128px;height:128px;flex:none}.ring-number{fill:#F4F4F5;font-size:34px;font-weight:700}.ring-label{fill:#B0B4BC;font-size:10px;letter-spacing:1px}.why{margin:26px 0 18px;font-size:17px;line-height:1.55}.zh{color:#B0B4BC;font-size:14px}.meta{display:flex;flex-wrap:wrap;gap:8px 20px;padding:16px 0;border-top:1px solid rgba(255,255,255,.08);border-bottom:1px solid rgba(255,255,255,.08);color:#C2C5CB;font-size:13px;font-variant-numeric:tabular-nums}.source{margin:16px 0 0;color:#B0B4BC;font-size:12px}.back{display:inline-block;margin-top:18px;color:#F4F4F5;font-size:12px}@media(max-width:520px){.card{padding:20px}.ring{width:96px;height:96px}.ticker{font-size:32px}.why{font-size:15px}}
</style></head><body><main class="card">
<div class="top"><div><p class="eyebrow">Insider Signal Daily · SEC EDGAR</p><h1 class="ticker">${escapeHtml(signal.ticker)}</h1><p class="company">${escapeHtml(signal.company)}</p><span class="pill ${action === 'SELL' ? 'sell' : 'buy'}">${escapeHtml(action)}${action === 'SELL' ? ' · weak signal' : ''}</span>${cluster}</div>${ring(signal.score, signal.action)}</div>
<p class="why">${escapeHtml(signal.one_line_en)}</p><p class="why zh" lang="zh-CN">${escapeHtml(signal.one_line_zh)}</p>
<div class="meta"><span>${escapeHtml(signal.insider_name)} · ${escapeHtml(signal.role)}</span><span>${escapeHtml(Number(signal.shares).toLocaleString('en-US'))} shares</span><span>${escapeHtml(formatUsd(signal.value_usd))} value</span></div>
<p class="source">Data: ${escapeHtml(brief.data_source)} · ${escapeHtml(brief.scanned_count)} Form 4 filings scanned · ${escapeHtml(brief.date)}</p>
<a class="back" href="/">View the full SEC intelligence desk →</a>
</main></body></html>`;
}

export function renderShareCardSvg(signal, brief) {
  const action = String(signal.action || '').toUpperCase();
  const color = action === 'SELL' ? '#E5484D' : '#2FBF71';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" role="img" aria-label="${escapeXml(`${signal.ticker} ${action} signal score ${signal.score}`)}">
<rect width="1200" height="630" fill="#08090A"/><rect x="40" y="40" width="1120" height="550" rx="28" fill="#101114" stroke="#FFFFFF" stroke-opacity=".12"/>
<text x="90" y="115" fill="#B0B4BC" font-family="sans-serif" font-size="22" font-weight="700" letter-spacing="3">INSIDER SIGNAL DAILY · SEC EDGAR FORM 4</text>
<text x="90" y="235" fill="#F4F4F5" font-family="sans-serif" font-size="92" font-weight="700">${escapeXml(signal.ticker)}</text>
<rect x="94" y="270" width="${action === 'SELL' ? 220 : 110}" height="48" rx="24" fill="none" stroke="${color}" stroke-width="2"/><text x="115" y="303" fill="${color}" font-family="sans-serif" font-size="24" font-weight="700">${escapeXml(action)}</text>
<text x="90" y="385" fill="#F4F4F5" font-family="sans-serif" font-size="30">${escapeXml(short(signal.company, 58))}</text>
<text x="90" y="445" fill="#C2C5CB" font-family="sans-serif" font-size="24">${escapeXml(signal.insider_name)} · ${escapeXml(formatUsd(signal.value_usd))} · ${escapeXml(Number(signal.shares).toLocaleString('en-US'))} shares</text>
<text x="90" y="525" fill="#B0B4BC" font-family="sans-serif" font-size="20">${escapeXml(short(signal.one_line_en, 88))}</text>
<circle cx="1010" cy="280" r="105" fill="none" stroke="#FFFFFF" stroke-opacity=".12" stroke-width="16"/><circle cx="1010" cy="280" r="105" fill="none" stroke="${color}" stroke-width="16" stroke-linecap="round" stroke-dasharray="659.73" stroke-dashoffset="${659.73 * (1 - Math.max(0, Math.min(100, Number(signal.score) || 0)) / 100)}" transform="rotate(-90 1010 280)"/>
<text x="1010" y="300" text-anchor="middle" fill="#F4F4F5" font-family="sans-serif" font-size="72" font-weight="700">${escapeXml(signal.score)}</text><text x="1010" y="340" text-anchor="middle" fill="#B0B4BC" font-family="sans-serif" font-size="20">SCORE</text>
<text x="90" y="565" fill="#B0B4BC" font-family="sans-serif" font-size="18">Source: ${escapeXml(brief.data_source)} · Not financial advice</text></svg>`;
}
