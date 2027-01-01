// Agent-discovery manifest for the read-only SEC intelligence API.
export function buildToolManifest(baseUrl = '') {
  const root = baseUrl.replace(/\/$/, '');
  const url = (path) => `${root}${path}`;
  return {
    name: 'insider-signal-daily',
    version: '2.0.0',
    description: 'Read-only SEC intelligence from Form 4 insider transactions, Form 8-K events, and SC 13D/13G ownership filings. Deterministic source fields are accompanied by validated Step 5 summaries when configured.',
    authentication: 'none',
    cors: '*',
    tools: [
      {
        name: 'get_brief',
        description: 'Ranked Form 4 signals with exact per-person transaction fields, deterministic score components, rolling fourteen-day cluster-buy metadata, bilingual one-liners, and validated Step 5 why-it-matters and skeptic explanations.',
        method: 'GET',
        path: '/api/brief.json',
        params: { type: 'object', properties: {}, additionalProperties: false },
        example_response_shape: {
          date: 'YYYY-MM-DD', data_source: 'live-edgar|snapshot', scanned_count: 0,
          signals: [{ ticker: 'ABCD', company: 'Issuer name', insider_name: 'Filer name', role: 'CEO', action: 'buy|sell', shares: 0, price: 0, value_usd: 0, score: 0, score_components: [{ key: 'base', label: 'Base', points: 0, max: 0 }], cluster: { detected: false, count: 0, window_days: 14 }, one_line_en: 'Deterministic English summary', one_line_zh: '确定性中文摘要', why_it_matters_en: 'Optional validated explanation', skeptic_rebuttal_zh: 'Optional validated rebuttal' }],
          ai_enrichment: { provider: 'StepFun', model: 'step-5', status: 'enriched|partial-enriched|not-configured|fallback-*', signals_requested: 0, signals_enriched: 0 },
        },
      },
      {
        name: 'get_events',
        description: 'Recent Form 8-K filings with issuer, ticker when available, filing date, accession, and SEC item codes mapped to plain-English labels, plus optional validated bilingual Step 5 summaries.',
        method: 'GET',
        path: '/api/events.json',
        params: { type: 'object', properties: {}, additionalProperties: false },
        example_response_shape: {
          source: 'live-edgar-events|snapshot-events', filingsScanned: 0,
          events: [{ accession: '0000000000-00-000000', form_type: '8-K', filed: 'YYYY-MM-DD', company: 'Issuer name', ticker: 'ABCD', item_codes: [{ code: '2.02', label: 'Results of operations and financial condition (earnings)' }], summary_en: 'Optional validated summary', summary_zh: '可选验证摘要' }],
          ai_enrichment: { provider: 'StepFun', model: 'step-5', status: 'enriched|partial-enriched|not-configured|fallback-*', records_requested: 0, records_enriched: 0 },
        },
      },
      {
        name: 'get_stakes',
        description: 'Recent SC 13D and SC 13G reporting-person filings with filer, subject issuer, accession, and stake percentage only when directly parseable from the SEC XML. Missing percentages are omitted, never inferred.',
        method: 'GET',
        path: '/api/stakes.json',
        params: { type: 'object', properties: {}, additionalProperties: false },
        example_response_shape: {
          source: 'live-edgar-stakes|snapshot-stakes', filingsScanned: 0,
          stakes: [{ accession: '0000000000-00-000000', form_type: 'SC 13D|SC 13G', filed: 'YYYY-MM-DD', filer: 'Reporting person', subject_company: 'Issuer name', ticker: 'ABCD', stake_percent: 0, summary_en: 'Optional validated summary', summary_zh: '可选验证摘要' }],
          ai_enrichment: { provider: 'StepFun', model: 'step-5', status: 'enriched|partial-enriched|not-configured|fallback-*', records_requested: 0, records_enriched: 0 },
        },
      },
    ],
    endpoints: {
      get_brief: url('/api/brief.json'),
      get_events: url('/api/events.json'),
      get_stakes: url('/api/stakes.json'),
      discovery: url('/api/tools.json'),
    },
  };
}
