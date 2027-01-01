// Fallback snapshot from v1 (SEC Form 4 filings of Fri 2026-12-11).
// Used ONLY when live EDGAR fetching fails, and always labelled as a
// snapshot with its date — never presented as live data.
export const SNAPSHOT = {
  source: 'snapshot',
  asOf: '2026-12-11',
  label: 'Snapshot — SEC Form 4 filings of 2026-12-11 (live EDGAR unavailable)',
  labelZh: '快照 — 2026-12-11 的 SEC Form 4 申报（实时 EDGAR 暂不可用）',
  filingsScanned: 125,
  signals: [
    { ticker: 'TEAM', company: 'Atlassian', score: 88, valueUsd: 7_700_000, direction: 'buy',
      insiders: ['multiple insiders (cluster)'], roles: ['cluster buy'],
      why: 'Cluster buying by several insiders in the same window — the strongest Form 4 pattern.',
      whyZh: '多名内部人在同一窗口集中买入——Form 4 里最强的信号形态。' },
    { ticker: 'UEC', company: 'Uranium Energy', score: 84, valueUsd: 1_500_000, direction: 'buy',
      insiders: ['CEO', 'CFO'], roles: ['CEO', 'CFO'],
      why: 'CEO and CFO both bought on the open market (~$1.50M combined).',
      whyZh: 'CEO 与 CFO 双双在公开市场买入（合计约 $1.50M）。' },
    { ticker: 'KOD', company: 'Kodiak Sciences', score: 72, valueUsd: 1_500_000, direction: 'buy',
      insiders: ['insider'], roles: ['insider buy'],
      why: 'Open-market purchase of ~$1.50M.',
      whyZh: '公开市场买入约 $1.50M。' },
    { ticker: 'ETON', company: 'Eton Pharmaceuticals', score: 68, valueUsd: 400_000, direction: 'buy',
      insiders: ['insider'], roles: ['insider buy'],
      why: 'Open-market purchase of ~$400.0K.',
      whyZh: '公开市场买入约 $400.0K。' },
    { ticker: 'GE', company: 'GE Aerospace', score: 30, valueUsd: 12_600_000, direction: 'sell',
      insiders: ['executive'], roles: ['option exercise + sale'],
      why: 'Routine option exercise and sale (~$12.60M) — filtered as low-signal compensation activity.',
      whyZh: '常规期权行权后卖出（约 $12.60M）——属薪酬类低信号活动，已降权。' },
  ],
};
