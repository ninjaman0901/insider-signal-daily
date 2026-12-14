// Central config. Secrets come from the environment only — never hardcode.
export const config = {
  port: Number(process.env.PORT || 3000),

  // Linq (iMessage / RCS / SMS Partner API v3)
  linqNumber: (process.env.LINQ_NUMBER || '').trim(), // E.164, e.g. +14155550123
  linqApiKey: process.env.LINQ_API_KEY || '',
  linqWebhookSecret: process.env.LINQ_WEBHOOK_SECRET || '',
  linqApiBase: (process.env.LINQ_API_BASE || 'https://api.linqapp.com/api/partner/v3').replace(/\/$/, ''),

  // Nebius Token Factory (OpenAI-compatible)
  // Base URL: https://api.tokenfactory.nebius.com/v1
  nebiusApiKey: process.env.NEBIUS_API_KEY || '',
  nebiusModel: process.env.NEBIUS_MODEL || 'Qwen/Qwen3-30B-A3B-Instruct-2507',
  nebiusBaseUrl: (process.env.NEBIUS_BASE_URL || 'https://api.tokenfactory.nebius.com/v1').replace(/\/$/, ''),

  // SEC EDGAR (fair-access: descriptive UA with contact, <=10 req/s)
  secUserAgent:
    process.env.SEC_USER_AGENT ||
    'InsiderSignalDaily/2.0 (Merry Shipmas hackathon; contact ninjaman.0901@gmail.com)',
  secCacheMs: Number(process.env.SEC_CACHE_MS || 15 * 60 * 1000),
  secMaxFilings: Number(process.env.SEC_MAX_FILINGS || 40),
};
