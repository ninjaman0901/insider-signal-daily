// Linq Partner API v3 integration (iMessage / RCS / SMS).
// Docs: https://docs.linqapp.com — base https://api.linqapp.com/api/partner/v3
//
// Inbound webhook envelope (message.received):
// {
//   "api_version": "v3",
//   "webhook_version": "2026-02-03",
//   "event_type": "message.received",
//   "event_id": "uuid",
//   "data": {
//     "id": "message-uuid",
//     "direction": "inbound",
//     "chat": { "id": "chat-uuid", "is_group": false },
//     "sender_handle": { "handle": "+14155550123", "service": "iMessage" },
//     "parts": [{ "type": "text", "value": "START" }],
//     "sent_at": "2026-12-14T15:00:00Z"
//   }
// }
// Deliveries are signed with Standard Webhooks headers
// (webhook-id / webhook-timestamp / webhook-signature) when a signing
// secret is configured on the subscription; we verify if
// LINQ_WEBHOOK_SECRET is set. NOTE: Linq enforces STOP opt-out itself —
// after a recipient texts STOP, sends are rejected (403) unless
// override_optout is set on a single courtesy message; we never override.
import crypto from 'node:crypto';
import { config } from './config.js';

const seenEvents = new Set();

export function verifyLinqSignature(rawBody, headers) {
  if (!config.linqWebhookSecret) return true; // not configured: accept (dev/sandbox)
  const id = headers['webhook-id'];
  const ts = headers['webhook-timestamp'];
  const sig = headers['webhook-signature'];
  if (!id || !ts || !sig) return false;
  const secret = config.linqWebhookSecret.startsWith('whsec_')
    ? Buffer.from(config.linqWebhookSecret.slice(6), 'base64')
    : Buffer.from(config.linqWebhookSecret);
  const expected = crypto.createHmac('sha256', secret).update(`${id}.${ts}.${rawBody}`).digest('base64');
  return sig.split(' ').some((part) => {
    const given = part.replace(/^v1,/, '');
    return given.length === expected.length &&
      crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
  });
}

// Normalise a Linq webhook payload -> { from, text, chatId, eventId } | null
export function parseLinqWebhook(payload) {
  if (!payload || payload.event_type !== 'message.received') return null;
  const d = payload.data || {};
  if (d.direction && d.direction !== 'inbound') return null;
  const text = (d.parts || []).filter((p) => p.type === 'text').map((p) => p.value).join('\n').trim();
  const from = d.sender_handle?.handle || d.from || '';
  if (!from || !text) return null;
  const eventId = payload.event_id || d.id || null;
  if (eventId) {
    if (seenEvents.has(eventId)) return null; // dedupe retries
    seenEvents.add(eventId);
    if (seenEvents.size > 1000) seenEvents.clear();
  }
  return { from, text, chatId: d.chat?.id || d.chat_id || null, eventId };
}

// Send a reply back into the same Linq chat. No-ops (with a log line) when
// LINQ_API_KEY is unset, so the webhook still works end-to-end in sandbox
// testing via /api/turns. Verify the exact send path against your Linq
// account docs before the live demo; LINQ_API_BASE is overridable.
export async function sendLinqReply(chatId, text) {
  if (!config.linqApiKey || !chatId) {
    console.log(`[linq] reply not sent (apiKey=${Boolean(config.linqApiKey)} chatId=${chatId}): ${text.slice(0, 80)}…`);
    return { sent: false, reason: 'not-configured' };
  }
  try {
    const res = await fetch(`${config.linqApiBase}/chats/${chatId}/messages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${config.linqApiKey}` },
      body: JSON.stringify({ parts: [{ type: 'text', value: text }] }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`Linq HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    return { sent: true };
  } catch (err) {
    console.error('[linq] send failed:', err.message);
    return { sent: false, reason: String(err.message || err) };
  }
}
