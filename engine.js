// Iterate engine. No dependencies. Runs in the browser (and in Node for tests).
// Flow: optional first draft -> independent reviews -> minimal edits to flagged lines only -> repeat -> final check.

export const PROVIDERS = {
  anthropic: { label: 'Claude', company: 'Anthropic', defaultModel: 'claude-opus-5-5', keyHint: 'sk-ant-...' },
  openai: { label: 'ChatGPT', company: 'OpenAI', defaultModel: 'gpt-6.2-sol', keyHint: 'sk-...' },
  google: { label: 'Gemini', company: 'Google', defaultModel: 'gemini-3.8-flash', keyHint: 'AIza...' },
};

// Models the providers have switched off, and what each provider says to use instead.
// A saved setting that still names one of these is moved to its replacement.
// gpt-5 was shut down on 11 Dec 2026; gemini-2.5-pro on 1 Dec 2026.
export const RETIRED = {
  'gpt-5': 'gpt-6.2-sol',
  'gpt-5-2025-08-07': 'gpt-6.2-sol',
  'gemini-2.5-pro': 'gemini-3.8-flash',
};

export function modelFor(id, saved) {
  const m = (saved || '').trim();
  return RETIRED[m] || m || PROVIDERS[id].defaultModel;
}

export const MODES = {
  quick: { label: 'Quick', rounds: 1, allReviewers: false, finalCheck: false, effort: 'low',
    blurb: 'One reviewer, one pass. For everyday replies.' },
  refined: { label: 'Refined', rounds: 2, allReviewers: true, finalCheck: true, effort: 'medium',
    blurb: 'Every reviewer reads it separately, up to two passes, then a final check.' },
  high: { label: 'High stakes', rounds: 3, allReviewers: true, finalCheck: true, effort: 'high',
    blurb: 'Deeper review, up to three passes. For negotiations, proposals and disputes.' },
};

export const DEFAULT_RULES = [
  'Write the way a person writes to someone they respect. Plain words, normal sentences.',
  'No em dashes. No bullet points unless the other person used them.',
  'Do not open with a compliment or "I hope you are well". Do not close by offering to answer questions.',
  'Do not promise, agree or imply anything that my notes do not say.',
  'Do not sound eager or grateful for the attention. Calm and direct.',
  'Keep it as short as it can be while still answering what they asked.',
].join('\n');

// ---------- Local checks: phrases that give a machine-written email away ----------

const TELLS = [
  [/—/g, 'Em dash. A common giveaway.'],
  [/\bI hope this (email|message|note) finds you well\b/gi, 'Stock opener.'],
  [/\bI hope you(?:'re| are) (doing )?well\b/gi, 'Stock opener.'],
  [/\bthank you for reaching out\b/gi, 'Stock opener.'],
  [/\bthanks for reaching out\b/gi, 'Stock opener.'],
  [/\bI wanted to reach out\b/gi, 'Stock phrase.'],
  [/\b(?:please )?(?:do not|don't) hesitate to\b/gi, 'Stock closer.'],
  [/\bplease let me know if you have any (?:further |other )?questions\b/gi, 'Stock closer.'],
  [/\bI(?:'d| would) be (?:more than )?happy to\b/gi, 'Stock phrase.'],
  [/\bwe(?:'d| would) be (?:more than )?happy to\b/gi, 'Stock phrase.'],
  [/\b(?:I'm|I am|we're|we are) (?:so |really |truly )?(?:excited|thrilled|delighted) to\b/gi, 'Reads as put on.'],
  [/\bdelve\b/gi, 'Rare in real email.'],
  [/\bleverag(?:e|es|ed|ing)\b/gi, 'Corporate filler.'],
  [/\bseamless(?:ly)?\b/gi, 'Corporate filler.'],
  [/\brobust\b/gi, 'Corporate filler.'],
  [/\bstreamlin(?:e|es|ed|ing)\b/gi, 'Corporate filler.'],
  [/\bsynerg(?:y|ies)\b/gi, 'Corporate filler.'],
  [/\bgame[- ]chang(?:er|ing)\b/gi, 'Hype.'],
  [/\bunlock(?:s|ed|ing)? (?:the |your |new |real |true )?(?:potential|value|growth|opportunit)/gi, 'Hype.'],
  [/\belevate\b/gi, 'Hype.'],
  [/\btestament to\b/gi, 'Stock phrase.'],
  [/\b(?:ever[- ]evolving|fast[- ]paced|today's) (?:landscape|world|market)\b/gi, 'Stock phrase.'],
  [/\bnavigat(?:e|ing) (?:the|this|these) (?:landscape|complexit|challenge)/gi, 'Stock phrase.'],
  [/\bit(?:'s| is) worth noting\b/gi, 'Filler.'],
  [/\brest assured\b/gi, 'Stock phrase.'],
  [/\bmoving forward\b/gi, 'Filler.'],
  [/\b(?:touch base|circle back)\b/gi, 'Office jargon.'],
  [/\bexplore what that could look like\b/gi, 'Vague.'],
  [/(?:^|\n)\s*(?:Additionally|Furthermore|Moreover),/g, 'Essay connective.'],
  [/(?:^|\n)\s*(?:Certainly|Absolutely|Great question)[!,.]/g, 'Chatbot opener.'],
  [/\bnot (?:just|only) [^.?!\n]{2,60}?,? but (?:also )?/gi, '"Not just X, but Y" construction.'],
  [/\bI (?:completely |totally |fully )?understand (?:your|the) (?:concern|frustration)s?\b/gi, 'Scripted empathy.'],
];

export function detectTells(text, bannedWords = []) {
  const found = [];
  const push = (m, why) => {
    const quote = m[0].replace(/^\s+/, '');
    if (quote && !found.some((f) => f.quote === quote)) found.push({ quote, why });
  };
  for (const [re, why] of TELLS) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text))) { push(m, why); if (!re.global) break; }
  }
  for (const w of bannedWords) {
    const word = String(w || '').trim();
    if (!word) continue;
    const re = new RegExp(escapeRe(word), 'gi');
    let m;
    while ((m = re.exec(text))) push(m, 'On your own list of words to avoid.');
  }
  return found;
}

// ---------- Helpers ----------

function escapeRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

// Find where a model's quote sits in the draft, forgiving quote marks and whitespace.
export function locate(text, quote) {
  if (!quote) return null;
  const q = String(quote).trim().replace(/^["“”']+|["“”']+$/g, '').replace(/…$|\.\.\.$/, '').trim();
  if (!q) return null;
  let i = text.indexOf(q);
  if (i >= 0) return { start: i, end: i + q.length, text: q };
  const pattern = escapeRe(q)
    .replace(/\s+/g, '\\s+')
    .replace(/['‘’]/g, "['‘’]")
    .replace(/["“”]/g, '["“”]');
  try {
    const m = new RegExp(pattern, 'i').exec(text);
    if (m) return { start: m.index, end: m.index + m[0].length, text: m[0] };
  } catch { /* fall through */ }
  return null;
}

export function parseJson(raw) {
  if (!raw) throw new Error('Empty reply');
  let s = String(raw).trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const a = s.indexOf('{');
  const b = s.lastIndexOf('}');
  if (a < 0 || b <= a) throw new Error('The reply was not in the expected format');
  return JSON.parse(s.slice(a, b + 1));
}

function tidy(text) {
  return text
    .replace(/[ \t]+([,.;:?!])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// ---------- Provider calls (straight from the browser, with the user's own keys) ----------

async function readError(res) {
  let detail = '';
  try {
    const j = await res.json();
    detail = j?.error?.message || j?.message || '';
  } catch { /* ignore */ }
  const map = { 401: 'The key was rejected', 403: 'The key is not allowed to do this', 404: 'Model not found',
    429: 'Rate limit or no credit on this key', 529: 'The provider is overloaded' };
  return new Error(`${map[res.status] || 'Request failed'} (${res.status})${detail ? ': ' + detail : ''}`);
}

const anthropicState = { fallbacks: true };

async function callAnthropic({ key, model, system, user, effort }, fetchFn) {
  const send = (withFallbacks) => {
    const headers = {
      'content-type': 'application/json',
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    };
    const body = {
      model,
      max_tokens: 16000,
      system,
      messages: [{ role: 'user', content: user }],
      output_config: { effort: effort || 'medium' },
    };
    if (withFallbacks) {
      // If a safety check declines the request, let the API route it to another Claude model.
      headers['anthropic-beta'] = 'server-side-fallback-2026-07-01';
      body.fallbacks = 'default';
    }
    return fetchFn('https://api.anthropic.com/v1/messages', { method: 'POST', headers, body: JSON.stringify(body) });
  };
  let res = await send(anthropicState.fallbacks);
  if (res.status === 400 && anthropicState.fallbacks) {
    anthropicState.fallbacks = false;
    res = await send(false);
  }
  if (!res.ok) throw await readError(res);
  const j = await res.json();
  if (j.stop_reason === 'refusal') throw new Error('Claude declined to review this text');
  const text = (j.content || []).filter((b) => b.type === 'text').map((b) => b.text).join('');
  if (j.stop_reason === 'max_tokens' && !text) throw new Error('The reply was cut off');
  return text;
}

async function callOpenAI({ key, model, system, user }, fetchFn) {
  const res = await fetchFn('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({ model, messages: [{ role: 'system', content: system }, { role: 'user', content: user }] }),
  });
  if (!res.ok) throw await readError(res);
  const j = await res.json();
  const msg = j.choices?.[0]?.message;
  if (msg?.refusal) throw new Error('ChatGPT declined to review this text');
  return msg?.content || '';
}

async function callGoogle({ key, model, system, user }, fetchFn) {
  const res = await fetchFn(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
      }),
    },
  );
  if (!res.ok) throw await readError(res);
  const j = await res.json();
  const cand = j.candidates?.[0];
  if (!cand) throw new Error(j.promptFeedback?.blockReason ? 'Gemini blocked this text' : 'Gemini returned nothing');
  return (cand.content?.parts || []).map((p) => p.text || '').join('');
}

const CALLERS = { anthropic: callAnthropic, openai: callOpenAI, google: callGoogle };

export async function callModel(providerId, opts, fetchFn = globalThis.fetch.bind(globalThis)) {
  const text = await CALLERS[providerId](opts, fetchFn);
  if (!text || !text.trim()) throw new Error('Empty reply');
  return text;
}

export async function listModels(providerId, key, fetchFn = globalThis.fetch.bind(globalThis)) {
  if (providerId === 'anthropic') {
    const res = await fetchFn('https://api.anthropic.com/v1/models?limit=100', {
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
    });
    if (!res.ok) throw await readError(res);
    return ((await res.json()).data || []).map((m) => m.id);
  }
  if (providerId === 'openai') {
    const res = await fetchFn('https://api.openai.com/v1/models', { headers: { authorization: `Bearer ${key}` } });
    if (!res.ok) throw await readError(res);
    return ((await res.json()).data || [])
      .map((m) => m.id)
      .filter((id) => /^(gpt|o\d|chatgpt)/.test(id) && !/(audio|realtime|image|tts|transcribe|embedding|moderation|search|instruct)/.test(id))
      .sort()
      .reverse();
  }
  const res = await fetchFn('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', {
    headers: { 'x-goog-api-key': key },
  });
  if (!res.ok) throw await readError(res);
  return ((await res.json()).models || [])
    .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
    .map((m) => m.name.replace(/^models\//, ''))
    .filter((id) => /^gemini/.test(id) && !/(image|tts|audio|embedding|live)/.test(id))
    .sort()
    .reverse();
}

// ---------- Prompts ----------

function context({ thread, goal, rules }) {
  return [
    '<thread>\n' + (thread.trim() || '(No earlier email was given. This is a first message.)') + '\n</thread>',
    '<sender_notes>\n' + (goal.trim() || '(None given.)') + '\n</sender_notes>',
    '<sender_rules>\n' + (rules.trim() || '(None given.)') + '\n</sender_rules>',
  ].join('\n\n');
}

const WRITE_SYSTEM = `You are writing an email reply on behalf of the sender, to be reviewed by them before it goes out.

You are given the email thread they received, their notes on what they want to say or achieve, and their own writing rules. Write the reply they would write on a good day: plain, direct, and specific to this thread. Say only what the notes support. Do not add promises, figures, dates or claims that are not in the notes or the thread. Follow their rules exactly, and match the register of the thread (if the other person is brief and informal, so is the reply).

A real person wrote the notes quickly. Treat them as what the sender means, not as wording to copy.

Return only the email body, starting with the greeting and ending with the sign-off the sender would use. No subject line, no commentary.`;

const REVIEW_SYSTEM = `You are one of several independent reviewers reading an email reply before a person sends it. You will not see the other reviews, so give your own honest read.

You are given the thread the sender received, the sender's notes on what they want, the sender's own writing rules, and the draft. The draft matters to the sender: it may be a negotiation, a proposal or a relationship they care about. They are worried about two things above all: that it reads as machine-written, and that it says something wrong.

Find the specific places where the draft would let the sender down. Look for:
- reads_like_ai: wording a busy reader would recognise as machine-written or as corporate filler. Stock openers and closers, inflated or eager phrasing, balanced "not just X, but Y" constructions, tidy lists of three, hedging, sentences that say nothing.
- fact: anything that contradicts the thread or the sender's notes, or that the draft asserts with no support in either. Names, spellings, figures, prices, dates, who said what, what was agreed.
- commitment: anything that promises, concedes or implies more than the sender's notes say. Also anything that weakens the sender's position.
- tone: places where the recipient is likely to take it differently from how the sender means it. Too eager, too cold, defensive, pushy, apologetic.
- missed: something the other person asked or raised that the draft does not answer.
- rule: a breach of one of the sender's own rules. Name the rule.

How to flag: quote the exact words from the draft, copied character for character, as short as will identify the problem (a phrase or one sentence, never a whole paragraph). Say in one plain sentence why it is a problem for this email. Suggest the smallest fix, which is often to cut the words.

Mark severity "must" when sending it as written would embarrass the sender, mislead the recipient, or give something away. Mark "should" when it is a real improvement the sender would thank you for. Do not flag matters of taste, and do not suggest additions that only make the email longer or more polished. A draft that already reads like a person wrote it and says the right thing should get no flags. Returning an empty list is a good answer when it is the true one.

Also write recipient_read: two or three sentences on how the recipient is likely to take this email and what they will probably do next, written about this recipient in this thread.

Reply with a single JSON object and nothing else:
{"flags":[{"quote":"exact words from the draft","category":"reads_like_ai|fact|commitment|tone|missed|rule","severity":"must|should","why":"one sentence","fix":"the smallest change that fixes it"}],"recipient_read":"two or three sentences","verdict":"send|revise"}

For a "missed" flag there may be nothing to quote: set quote to the sentence after which the answer belongs, or to an empty string.`;

const LATER_ROUND = `This draft has already been through a review and the flagged lines were changed. Flag only what still needs fixing before it is sent. Do not reopen matters of taste, and do not flag wording just because you would have chosen differently.`;

const EDIT_SYSTEM = `You are the editor making the final corrections to an email reply before the sender approves it.

You are given the thread, the sender's notes, the sender's rules, the draft, and a numbered list of problems that independent reviewers flagged. Fix the flagged problems and change nothing else. The sender's own words and rhythm are the point: every sentence you leave alone stays exactly as they had it.

For each problem, give a replacement for the smallest stretch of the draft that fixes it. Often the best fix is to cut the words or to say the plain thing. The replacement must sound like the rest of the draft, follow the sender's rules, and add no fact, figure, promise or claim that is not in the notes or the thread. If a fix needs information you do not have (for example a price the notes do not give), skip it and say what the sender needs to supply. If a flag is wrong or is only a matter of taste, skip it and say so.

If two flags touch the same words, cover them with one edit.

Reply with a single JSON object and nothing else:
{"edits":[{"flags":[1],"quote":"exact words from the draft to replace, copied character for character","replacement":"the new words, or an empty string to cut them"}],"skipped":[{"flag":2,"why":"one sentence"}]}`;

// ---------- The run ----------

export function activeProviders(settings) {
  return Object.keys(PROVIDERS)
    .filter((id) => settings.providers?.[id]?.key && settings.providers[id].enabled !== false)
    .map((id) => ({ id, ...PROVIDERS[id], key: settings.providers[id].key.trim(),
      model: modelFor(id, settings.providers[id].model) }));
}

function mergeFlags(draft, reviews, localTells) {
  const flags = [];
  const add = (f, by) => {
    const loc = f.quote ? locate(draft, f.quote) : null;
    if (f.quote && !loc && f.category !== 'missed') return; // quote not in the draft: ignore rather than guess
    const quote = loc ? loc.text : '';
    const hit = loc && flags.find((g) => g.loc && g.loc.start < loc.end && loc.start < g.loc.end);
    if (hit) {
      if (!hit.by.includes(by)) hit.by.push(by);
      if (f.severity === 'must') hit.severity = 'must';
      if (loc.end - loc.start > hit.loc.end - hit.loc.start) { hit.loc = loc; hit.quote = quote; }
      if (f.why && !hit.notes.some((n) => n.why === f.why)) hit.notes.push({ by, why: f.why, fix: f.fix || '' });
      return;
    }
    flags.push({
      quote, loc, category: f.category || 'reads_like_ai',
      severity: f.severity === 'must' ? 'must' : 'should',
      by: [by], notes: [{ by, why: f.why || '', fix: f.fix || '' }],
    });
  };
  for (const r of reviews) for (const f of r.flags) add(f, r.by);
  for (const t of localTells) add({ quote: t.quote, category: 'reads_like_ai', severity: 'should', why: t.why, fix: 'Cut it or say the plain thing.' }, 'Iterate');
  flags.sort((a, b) => (a.loc ? a.loc.start : 1e9) - (b.loc ? b.loc.start : 1e9));
  return flags.map(({ loc, ...rest }, i) => ({ n: i + 1, ...rest }));
}

async function review({ draft, input, rules, providers, effort, round, fetchFn, emit, banned }) {
  const user = [
    context({ ...input, rules }),
    '<draft>\n' + draft + '\n</draft>',
    round > 1 ? LATER_ROUND : '',
  ].filter(Boolean).join('\n\n');
  const results = await Promise.all(providers.map(async (p) => {
    emit({ type: 'step', id: `r${round}-${p.id}`, state: 'running', text: `${p.label} is reading the draft` });
    try {
      const raw = await callModel(p.id, { key: p.key, model: p.model, system: REVIEW_SYSTEM, user, effort }, fetchFn);
      const j = parseJson(raw);
      const flags = Array.isArray(j.flags) ? j.flags.filter((f) => f && typeof f === 'object') : [];
      emit({ type: 'step', id: `r${round}-${p.id}`, state: 'done',
        text: `${p.label}: ${flags.length ? flags.length + (flags.length === 1 ? ' line flagged' : ' lines flagged') : 'nothing to flag'}` });
      return { by: p.label, ok: true, flags, recipientRead: String(j.recipient_read || '').trim() };
    } catch (e) {
      emit({ type: 'step', id: `r${round}-${p.id}`, state: 'error', text: `${p.label} could not review: ${e.message}` });
      return { by: p.label, ok: false, flags: [], error: e.message };
    }
  }));
  const ok = results.filter((r) => r.ok);
  if (!ok.length) throw new Error('No reviewer could read the draft. ' + results.map((r) => `${r.by}: ${r.error}`).join(' '));
  const flags = mergeFlags(draft, ok, detectTells(draft, banned));
  return { flags, reads: ok.filter((r) => r.recipientRead).map((r) => ({ by: r.by, text: r.recipientRead })),
    failed: results.filter((r) => !r.ok).map((r) => ({ by: r.by, error: r.error })) };
}

function applyEdits(draft, edits, flags) {
  let text = draft;
  const applied = [];
  for (const e of edits) {
    if (!e || typeof e.quote !== 'string' || typeof e.replacement !== 'string') continue;
    const loc = locate(text, e.quote);
    if (!loc || e.replacement.trim() === loc.text.trim()) continue;
    const nums = (Array.isArray(e.flags) ? e.flags : [e.flag]).map(Number).filter(Boolean);
    const linked = flags.filter((f) => nums.includes(f.n));
    text = text.slice(0, loc.start) + e.replacement + text.slice(loc.end);
    applied.push({
      before: loc.text, after: e.replacement,
      why: linked.flatMap((f) => f.notes.map((n) => n.why)).filter(Boolean),
      by: [...new Set(linked.flatMap((f) => f.by))],
      category: linked[0]?.category || 'reads_like_ai',
    });
  }
  return { text: tidy(text), applied };
}

export async function run(input, settings, { onEvent, fetchFn } = {}) {
  const emit = onEvent || (() => {});
  const fetcher = fetchFn || globalThis.fetch.bind(globalThis);
  const mode = MODES[input.mode] || MODES.refined;
  const all = activeProviders(settings);
  if (!all.length) throw new Error('Add at least one key in Settings first.');
  const lead = all.find((p) => p.id === settings.lead) || all[0];
  const reviewers = mode.allReviewers ? all : [lead];
  const rules = settings.rules ?? DEFAULT_RULES;
  const banned = (settings.banned || '').split(/[\n,]/).map((s) => s.trim()).filter(Boolean);
  const base = { thread: input.thread || '', goal: input.goal || '' };

  let draft = (input.draft || '').trim();
  let wroteDraft = false;
  if (!draft) {
    if (!base.goal.trim()) throw new Error('Give either a draft or a few words on what you want to say.');
    emit({ type: 'step', id: 'write', state: 'running', text: `${lead.label} is writing a first draft from your notes` });
    draft = tidy(await callModel(lead.id, { key: lead.key, model: lead.model, system: WRITE_SYSTEM,
      user: context({ ...base, rules }), effort: mode.effort }, fetcher));
    wroteDraft = true;
    emit({ type: 'step', id: 'write', state: 'done', text: 'First draft written' });
  }

  const original = draft;
  const rounds = [];
  let reads = [];
  let remaining = [];
  let checked = false;
  let failed = [];

  for (let r = 1; r <= mode.rounds; r++) {
    const rv = await review({ draft, input: base, rules, providers: reviewers, effort: mode.effort, round: r, fetchFn: fetcher, emit, banned });
    reads = rv.reads.length ? rv.reads : reads;
    failed = rv.failed;
    const actionable = r === 1 ? rv.flags : rv.flags.filter((f) => f.severity === 'must' || f.by.includes('Iterate'));
    if (!actionable.length) { remaining = rv.flags; checked = true; rounds.push({ flags: rv.flags, edits: [], skipped: [] }); break; }

    emit({ type: 'step', id: `e${r}`, state: 'running', text: `${lead.label} is correcting the flagged lines only` });
    const list = actionable.map((f) => `${f.n}. [${f.category}, ${f.severity}] ${f.quote ? '"' + f.quote + '"' : '(nothing to quote)'}\n` +
      f.notes.map((n) => `   ${n.by}: ${n.why}${n.fix ? ' Suggested fix: ' + n.fix : ''}`).join('\n')).join('\n');
    let edits = [], skipped = [];
    try {
      const raw = await callModel(lead.id, { key: lead.key, model: lead.model, system: EDIT_SYSTEM,
        user: [context({ ...base, rules }), '<draft>\n' + draft + '\n</draft>', '<flagged>\n' + list + '\n</flagged>'].join('\n\n'),
        effort: mode.effort }, fetcher);
      const j = parseJson(raw);
      edits = Array.isArray(j.edits) ? j.edits : [];
      skipped = (Array.isArray(j.skipped) ? j.skipped : []).map((s) => ({ flag: actionable.find((f) => f.n === Number(s.flag)), why: String(s.why || '') })).filter((s) => s.flag);
    } catch (e) {
      emit({ type: 'step', id: `e${r}`, state: 'error', text: `The corrections failed: ${e.message}` });
      remaining = rv.flags; rounds.push({ flags: rv.flags, edits: [], skipped: [] }); break;
    }
    const out = applyEdits(draft, edits, actionable);
    emit({ type: 'step', id: `e${r}`, state: 'done', text: `${out.applied.length} ${out.applied.length === 1 ? 'line' : 'lines'} changed` });
    rounds.push({ flags: rv.flags, edits: out.applied, skipped });
    remaining = skipped.map((s) => ({ ...s.flag, skippedWhy: s.why }));
    if (!out.applied.length) break;
    draft = out.text;
  }

  if (!checked && mode.finalCheck && rounds.some((x) => x.edits.length)) {
    try {
      const rv = await review({ draft, input: base, rules, providers: reviewers, effort: mode.effort, round: rounds.length + 1, fetchFn: fetcher, emit, banned });
      reads = rv.reads.length ? rv.reads : reads;
      const keep = remaining.filter((f) => f.skippedWhy);
      remaining = [...keep, ...rv.flags.filter((f) => !keep.some((k) => k.quote && k.quote === f.quote))];
      checked = true;
    } catch { /* the earlier result stands; "checked" stays false */ }
  } else if (!checked) {
    const tells = detectTells(draft, banned);
    remaining = [...remaining, ...tells.filter((t) => !remaining.some((f) => f.quote === t.quote))
      .map((t) => ({ quote: t.quote, category: 'reads_like_ai', severity: 'should', by: ['Iterate'], notes: [{ by: 'Iterate', why: t.why, fix: '' }] }))];
  }

  return {
    final: draft, original, wroteDraft, mode: input.mode, rounds, reads, remaining, checked, failed,
    reviewers: reviewers.map((p) => p.label), lead: lead.label,
    edits: rounds.flatMap((x) => x.edits),
  };
}
