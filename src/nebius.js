// Nebius Token Factory client — OpenAI-compatible chat completions.
// Base URL: https://api.tokenfactory.nebius.com/v1
// Active model (override with NEBIUS_MODEL): Qwen/Qwen3-30B-A3B-Instruct-2507
// The API key is read from NEBIUS_API_KEY only. Without a key (Builder
// Program approval pending) callers must degrade to rule-based output and
// say so — see brainStatus().
import { config } from './config.js';

let lastCall = null; // { at, latencyMs, model, ok, error? }

export function brainStatus() {
  return {
    provider: 'Nebius Token Factory',
    baseUrl: config.nebiusBaseUrl,
    model: config.nebiusModel,
    configured: Boolean(config.nebiusApiKey),
    mode: config.nebiusApiKey ? 'nebius' : 'rule-based-fallback',
    note: config.nebiusApiKey
      ? 'Briefs are summarised by the model above; latency of the last call is shown.'
      : 'NEBIUS_API_KEY not set (Builder Program application not approved; Nebius power-up dropped) — briefs are rule-based, no model call is made.',
    lastCall,
  };
}

// Returns { text, latencyMs, model } or null when unconfigured / on error.
export async function nebiusChat(messages, { maxTokens = 500, temperature = 0.3 } = {}) {
  if (!config.nebiusApiKey) return null;
  const started = Date.now();
  try {
    const res = await fetch(`${config.nebiusBaseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${config.nebiusApiKey}`,
      },
      body: JSON.stringify({ model: config.nebiusModel, messages, max_tokens: maxTokens, temperature }),
      signal: AbortSignal.timeout(30_000),
    });
    const latencyMs = Date.now() - started;
    if (!res.ok) throw new Error(`Nebius HTTP ${res.status}`);
    const json = await res.json();
    const text = json?.choices?.[0]?.message?.content?.trim();
    if (!text) throw new Error('Nebius returned no content');
    lastCall = { at: new Date().toISOString(), latencyMs, model: config.nebiusModel, ok: true };
    return { text, latencyMs, model: config.nebiusModel };
  } catch (err) {
    lastCall = { at: new Date().toISOString(), latencyMs: Date.now() - started, model: config.nebiusModel, ok: false, error: String(err.message || err) };
    return null;
  }
}
