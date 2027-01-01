// Conversation brain: turns store, subscribers, brief generation, commands.
// One task end-to-end: text START -> get today's brief -> optionally
// SUBSCRIBE for the daily brief -> STOP / HANDOFF escape hatches.
import { getSignals } from './sec.js';
import { buildBrief } from './brief.js';
import { enrichBrief, stepfunStatus } from './stepfun.js';

export const turns = []; // {id, at, from, role: 'user'|'agent', text, channel}
const subscribers = new Map(); // from -> {lang, time, since, handoff}
let turnSeq = 0;

export function recordTurn(from, role, text, channel = 'web') {
  const turn = { id: ++turnSeq, at: new Date().toISOString(), from, role, text, channel };
  turns.push(turn);
  if (turns.length > 500) turns.splice(0, turns.length - 500);
  return turn;
}
export const lastTurns = (n = 50) => turns.slice(-n); // oldest first

const money = (v) => (v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : `$${Math.round(v / 1e3)}K`);

export function ruleBrief(data, lang = 'en') {
  const zh = lang === 'zh';
  const buys = data.signals.filter((s) => s.direction === 'buy');
  const sells = data.signals.filter((s) => s.direction !== 'buy');
  const main = (buys.length ? buys : sells).slice(0, 5);
  const lines = main.map((s, i) =>
    `${i + 1}. ${s.ticker} ${s.score}/100 · ${s.direction === 'buy' ? (zh ? '买入' : 'BUY') : (zh ? '卖出' : 'SELL')} ${money(s.valueUsd)} — ${zh ? s.whyZh : s.why}`);
  if (buys.length && sells.length) lines.push(zh
    ? `卖出动态（弱信号，仅供参考）：${sells.slice(0, 3).map((s) => `${s.ticker} ${money(s.valueUsd)}`).join('、')}`
    : `Sales activity (weak signal, context only): ${sells.slice(0, 3).map((s) => `${s.ticker} ${money(s.valueUsd)}`).join(', ')}`);
  const noBuys = !buys.length;
  const head = zh
    ? `📈 Insider Signal Daily（${data.labelZh}）\n已过滤期权行权/税务扣缴/10b5-1 等噪音。${noBuys ? '本批申报里没有公开市场买入信号，下面是卖出动态（弱信号）：' : '今日内部人买入信号：'}`
    : `📈 Insider Signal Daily (${data.label})\nNoise filtered: option exercises, tax withholding, 10b5-1 plans. ${noBuys ? 'No open-market buys in this batch — showing sales activity (weak signal):' : 'Top insider buys:'}`;
  const foot = zh
    ? '回复 TICKER?（如 TEAM?）看单票详情，SUBSCRIBE 订阅每日简报，STOP 退订，HANDOFF 转人工。非投资建议。'
    : 'Reply TICKER? (e.g. TEAM?) for detail, SUBSCRIBE for the daily brief, STOP to opt out, HANDOFF for a human. Not financial advice.';
  return [head, ...lines, foot].join('\n');
}

const firstSentence = (text) => (String(text || '').match(/[^.!?。！？]+[.!?。！？]?/u)?.[0] || '').trim();

function enrichedBrief(brief, data, lang) {
  const zh = lang === 'zh';
  const main = brief.signals.slice(0, 3);
  const source = `${zh ? '数据' : 'Data'}: ${zh ? data.labelZh : data.label} (${data.source})`;
  const foot = zh ? '非投资建议。' : 'Not financial advice.';
  const head = zh ? '📈 Insider Signal Daily — Step 5 解读' : '📈 Insider Signal Daily — Step 5 explanations';
  // Keep the source and disclaimer visible even when model prose is verbose.
  const max = 900 - source.length - foot.length - 2;
  const perSignal = Math.floor((max - (main.length - 1)) / Math.max(1, main.length));
  const clip = (text, length) => {
    const chars = [...text];
    return chars.length <= length ? text : `${chars.slice(0, Math.max(0, length - 1)).join('')}…`;
  };
  const lines = main.map((s, i) => {
    const heading = `${i + 1}. ${s.ticker} ${s.score}/100 · ${s.action === 'buy' ? (zh ? '买入' : 'BUY') : (zh ? '卖出（弱信号）' : 'SELL (weak signal)')}`;
    const why = clip(firstSentence(zh ? s.why_it_matters_zh : s.why_it_matters_en), Math.floor((perSignal - heading.length) / 2) - 12);
    const skeptic = clip(firstSentence(zh ? s.skeptic_rebuttal_zh : s.skeptic_rebuttal_en), Math.floor((perSignal - heading.length) / 2) - 12);
    return `${heading}\n${why}\n${zh ? '质疑' : 'Skeptic'}: ${skeptic}`;
  });
  return [head, ...lines, source, foot].join('\n');
}

// StepFun powers live explanations; deterministic ruleBrief remains the fallback.
export async function makeBrief(lang = 'en') {
  const data = await getSignals();
  const brief = await enrichBrief(buildBrief(data));
  const brain = stepfunStatus();
  if (brief.ai_enrichment.status !== 'enriched' || !brief.ai_enrichment.signals_enriched) {
    return {
      text: ruleBrief(data, lang), data, brief, brain, via: 'rule-based-fallback',
      fallbackReason: brief.ai_enrichment.error || brief.ai_enrichment.status,
    };
  }
  return {
    text: enrichedBrief(brief, data, lang), data, brief, brain,
    via: `stepfun:${brain.model}`, latencyMs: brief.ai_enrichment.latency_ms,
  };
}

// Retired Nebius rewrite path (kept as history, never invoked):
// const out = await nebiusChat([...]);
// return { text: out.text, data, brain: brainStatus(), via: `nebius:${out.model}` };

function nextBriefTime() {
  // Next weekday 08:00 America/New_York, described in plain terms.
  const now = new Date();
  const et = new Date(now.toLocaleString('en-US', { timeZone: 'America/New_York' }));
  const next = new Date(et); next.setHours(8, 0, 0, 0);
  if (next <= et) next.setDate(next.getDate() + 1);
  while ([0, 6].includes(next.getDay())) next.setDate(next.getDate() + 1);
  return next.toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) + ' 08:00 ET';
}

const isZh = (text, sub) => /[一-鿿]/.test(text) || sub?.lang === 'zh';

export async function handleMessage(from, rawText, channel = 'web') {
  const text = String(rawText || '').trim();
  recordTurn(from, 'user', text, channel);
  const sub = subscribers.get(from);
  const zh = isZh(text, sub);
  const upper = text.toUpperCase();
  let reply;

  if (upper === 'STOP' || upper === 'UNSUBSCRIBE' || text === '退订') {
    subscribers.delete(from);
    reply = zh
      ? '已退订：你不会再收到每日简报，本条是最后一条确认消息。想恢复随时回复 START。'
      : 'You are unsubscribed: no more daily briefs will be sent; this confirmation is the last message. Reply START any time to rejoin.';
  } else if (upper === 'HANDOFF' || text === '转人工') {
    subscribers.set(from, { ...(sub || { lang: zh ? 'zh' : 'en', time: '08:00 ET' }), handoff: true });
    reply = zh
      ? '已转人工：自动简报已暂停，Noah 会亲自回复你这条对话。回复 START 可恢复自动模式。'
      : 'Handed off: automated briefs are paused and Noah will reply personally in this thread. Reply START to resume the agent.';
  } else if (/^SUBSCRIBE\b/i.test(text) || text.startsWith('订阅')) {
    const lang = /中文|zh/i.test(text) ? 'zh' : zh ? 'zh' : 'en';
    subscribers.set(from, { lang, time: '08:00 ET', since: new Date().toISOString(), handoff: false });
    const brief = await makeBrief(lang);
    reply = (lang === 'zh'
      ? `订阅成功 ✅ 每日简报在美东时间 08:00（周一至周五）发送；第一期正式简报是 ${nextBriefTime()}。下面先送你今日简报预览：\n\n`
      : `Subscribed ✅ Daily briefs go out Mon–Fri 08:00 ET; your first scheduled brief is ${nextBriefTime()}. Here is today's preview right now:\n\n`) + brief.text;
  } else if (upper === 'START' || upper === 'HI' || upper === 'HELLO' || text === '开始') {
    if (sub?.handoff) subscribers.set(from, { ...sub, handoff: false });
    const brief = await makeBrief(zh ? 'zh' : 'en');
    reply = (zh
      ? '你好，我是 Insider Signal Daily：每天从 SEC Form 4 里挑出内部人买入信号发到你的 iMessage。这是今日简报：\n\n'
      : 'Hi, I am Insider Signal Daily — I scan SEC Form 4 filings and text you the insider-buying signals that matter. Here is today\'s brief:\n\n') + brief.text;
  } else if (upper === 'BRIEF' || text === '简报') {
    reply = (await makeBrief(zh ? 'zh' : 'en')).text;
  } else if (upper !== 'HELP' && text !== '帮助' && /^[A-Za-z]{1,5}\??$/.test(text) && text.length <= 6) {
    const ticker = upper.replace('?', '');
    const data = await getSignals();
    const result = await makeBrief(zh ? 'zh' : 'en');
    const s = result.brief.signals.find((x) => x.ticker === ticker);
    const source = `${zh ? '数据' : 'Data'}: ${zh ? data.labelZh : data.label} (${data.source})`;
    const explanations = result.via !== 'rule-based-fallback' && (zh ? s?.why_it_matters_zh : s?.why_it_matters_en)
      ? `\n${zh ? s.why_it_matters_zh : s.why_it_matters_en}\n${zh ? '质疑' : 'Skeptic'}: ${zh ? s.skeptic_rebuttal_zh : s.skeptic_rebuttal_en}`
      : `\n${zh ? s?.whyZh : s?.why}`;
    reply = s
      ? `${s.ticker} (${s.company}) — ${s.score}/100 · ${s.action.toUpperCase()} ${money(s.value_usd)}${explanations}\n${source}`
      : zh
        ? `${ticker} 不在当前信号列表里（${data.labelZh}；${data.source}）。回复 BRIEF 看全部信号。`
        : `${ticker} is not in the current signal list (${data.label}; ${data.source}). Reply BRIEF for all signals.`;
  } else if (upper === 'HELP' || text === '帮助') {
    reply = zh
      ? '命令：START 今日简报 · BRIEF 刷新简报 · TICKER? 单票详情 · SUBSCRIBE 订阅（首期为下一工作日 08:00 ET）· STOP 退订（立即生效，不再发送）· HANDOFF 转人工（暂停自动回复）'
      : 'Commands: START today\'s brief · BRIEF refresh · TICKER? detail · SUBSCRIBE daily brief (first one next weekday 08:00 ET) · STOP opt out immediately · HANDOFF pause the agent for a human';
  } else {
    reply = zh
      ? '没听懂。回复 START 看今日简报，HELP 看命令，HANDOFF 转人工。'
      : 'I did not catch that. Reply START for today\'s brief, HELP for commands, or HANDOFF for a human.';
  }
  recordTurn(from, 'agent', reply, channel);
  return reply;
}

export const subscriberCount = () => subscribers.size;
