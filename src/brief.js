// Stable daily brief.json contract shared by the voice hotline and agent site.
// One entry per (ticker, insider) so shares/price/value are exact per person;
// score is the ticker-level signal score from sec.js.
import { formatUsd } from './format.js';

export function buildBrief(data, now = new Date()) {
  const signals = [];
  for (const s of data.signals || []) {
    const people = s.people?.length ? s.people : [{ name: (s.insiders || []).join('; '), roles: s.roles || [], shares: 0, price: 0, valueUsd: s.valueUsd }];
    for (const p of people) {
      const role = (p.roles || []).join(', ') || 'Insider';
      signals.push({
        ticker: s.ticker, company: s.company, insider_name: p.name, role,
        action: s.direction, shares: p.shares, price: p.price,
        value_usd: p.valueUsd, score: s.score,
        score_components: s.score_components || [{ key: 'total', label: 'Score', points: s.score, max: 100 }],
        cluster: s.cluster || { detected: false, count: 0, window_days: 14 },
        one_line_en: `${p.name} (${role}) ${s.direction === 'buy' ? 'bought' : 'sold'} ${p.shares.toLocaleString('en-US')} shares of ${s.ticker} for ${formatUsd(p.valueUsd)} — signal score ${s.score}/100.`,
        one_line_zh: `${p.name}（${role}）${s.direction === 'buy' ? '买入' : '卖出'} ${s.ticker} ${p.shares.toLocaleString('en-US')} 股，金额 ${formatUsd(p.valueUsd)}，信号分 ${s.score}/100。`,
      });
    }
  }
  signals.sort((a, b) => b.score - a.score || b.value_usd - a.value_usd);
  const by_ticker = {};
  for (const s of signals) (by_ticker[s.ticker] ||= []).push(s);
  const scanned = data.filingsScanned ?? 0;
  const brief = {
    date: now.toISOString().slice(0, 10),
    generated_at: now.toISOString(),
    source: 'SEC EDGAR Form 4',
    data_source: data.source, // live-edgar | snapshot (labelled fallback)
    scanned_count: scanned,
    signals, by_ticker,
  };
  if (!signals.length) {
    brief.zero_result_note_en = `Scanned ${scanned} Form 4 filings; no open-market insider buys or sales passed the noise filters today.`;
    brief.zero_result_note_zh = `已扫描 ${scanned} 份 Form 4 申报；今日没有通过噪音过滤的公开市场内部人买入或卖出。`;
  }
  return brief;
}
