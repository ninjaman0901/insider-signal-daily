// Smoke test: boots the server on an ephemeral port and exercises every
// proof endpoint + the conversation flow. Run: npm test
import assert from 'node:assert';
import { server } from '../src/server.js';
import { scoreFilings, parseForm4 } from '../src/sec.js';

await new Promise((r) => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
const get = async (p) => { const r = await fetch(base + p); return { status: r.status, body: await r.json() }; };
const post = async (p, obj) => {
  const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(obj) });
  return { status: r.status, body: await r.json() };
};
let passed = 0;
const check = (name, fn) => { fn(); passed++; console.log(`ok - ${name}`); };

const health = await get('/api/health');
check('GET /api/health 200 ok', () => { assert.equal(health.status, 200); assert.equal(health.body.ok, true); });

const brain = await get('/api/brain');
check('GET /api/brain model + base url, no secret', () => {
  assert.match(brain.body.baseUrl, /api\.tokenfactory\.nebius\.com/);
  assert.ok(brain.body.model.length > 3);
  assert.ok(!JSON.stringify(brain.body).match(/sk-|Bearer/));
});

const page = await (await fetch(base + '/')).text();
check('GET / companion page with START button', () => {
  assert.match(page, /START/); assert.match(page, /Insider Signal Daily/);
});

const start = await post('/api/turns', { from: '+15550001111', text: 'START' });
check('POST /api/turns START -> brief reply', () => assert.match(start.body.reply, /Insider Signal Daily/));

const sub = await post('/api/turns', { from: '+15550001111', text: 'SUBSCRIBE' });
check('SUBSCRIBE states first-brief timing', () => assert.match(sub.body.reply, /first scheduled brief is .*08:00 ET/));

const stop = await post('/api/turns', { from: '+15550001111', text: 'STOP' });
check('STOP confirms opt-out semantics', () => assert.match(stop.body.reply, /unsubscribed/i));

const handoff = await post('/api/turns', { from: '+15550001111', text: 'HANDOFF' });
check('HANDOFF pauses agent', () => assert.match(handoff.body.reply, /Handed off/));

const turns = await get('/api/turns');
check('GET /api/turns oldest first, <=50', () => {
  assert.ok(turns.body.turns.length >= 5 && turns.body.turns.length <= 50);
  assert.ok(turns.body.turns[0].id < turns.body.turns.at(-1).id);
});

const hook = await post('/webhooks/linq', {
  api_version: 'v3', webhook_version: '2026-02-03', event_type: 'message.received', event_id: 'test-1',
  data: { id: 'm1', direction: 'inbound', chat: { id: 'chat-1' },
          sender_handle: { handle: '+15550002222', service: 'iMessage' },
          parts: [{ type: 'text', value: 'BRIEF' }] },
});
check('POST /webhooks/linq message.received -> reply', () => {
  assert.equal(hook.body.received, true); assert.match(hook.body.reply, /Insider Signal Daily/);
});

const briefZh = await get('/api/brief?lang=zh');
check('GET /api/brief?lang=zh Chinese brief', () => assert.match(briefZh.body.text, /信号|简报/));

// Scoring unit checks: cluster buy beats routine sale; noise codes dropped.
const filing = (ticker, insider, roles, code, usd, extra = {}) => ({
  ticker, company: ticker + ' Inc', insider, roles, is10b51: false, ...extra,
  txns: [{ code, shares: usd / 10, price: 10, valueUsd: usd, acquiredDisposed: code === 'P' ? 'A' : 'D' }],
});
const scored = scoreFilings([
  filing('AAA', 'Jane CEO', ['Chief Executive Officer'], 'P', 2_000_000),
  filing('AAA', 'John CFO', ['Chief Financial Officer'], 'P', 1_000_000),
  filing('BBB', 'Exec', ['Officer'], 'S', 12_000_000),
  filing('CCC', 'Exec', ['Officer'], 'M', 5_000_000), // option exercise: dropped
  filing('DDD', 'Exec', ['CEO'], 'P', 5_000_000, { is10b51: true }), // 10b5-1: dropped
]);
check('scoring: cluster buy top, noise/10b5-1 dropped', () => {
  assert.equal(scored[0].ticker, 'AAA');
  assert.ok(!scored.find((s) => s.ticker === 'CCC' || s.ticker === 'DDD'));
  assert.ok(scored.find((s) => s.ticker === 'BBB').score <= 45);
});

const parsed = parseForm4(`<ownershipDocument><issuer><issuerName>Acme</issuerName>
<issuerTradingSymbol>ACME</issuerTradingSymbol></issuer><reportingOwner>
<reportingOwnerId><rptOwnerName>Doe Jane</rptOwnerName></reportingOwnerId>
<reportingOwnerRelationship><isOfficer>1</isOfficer><officerTitle>Chief Executive Officer</officerTitle></reportingOwnerRelationship>
</reportingOwner><nonDerivativeTable><nonDerivativeTransaction>
<transactionCoding><transactionCode>P</transactionCode></transactionCoding>
<transactionAmounts><transactionShares><value>1000</value></transactionShares>
<transactionPricePerShare><value>25.5</value></transactionPricePerShare>
<transactionAcquiredDisposedCode><value>A</value></transactionAcquiredDisposedCode></transactionAmounts>
</nonDerivativeTransaction></nonDerivativeTable></ownershipDocument>`);
check('parseForm4 extracts ticker/insider/txn', () => {
  assert.equal(parsed.ticker, 'ACME'); assert.equal(parsed.txns[0].valueUsd, 25500);
});

console.log(`\n${passed} checks passed`);
server.close();
process.exit(0);
