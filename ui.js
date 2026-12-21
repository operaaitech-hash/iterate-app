import { PROVIDERS, MODES, DEFAULT_RULES, run, activeProviders, listModels, callModel, modelFor } from './engine.js';

const KEY = 'iterate.v1';
const view = document.getElementById('view');

// ---------- State (kept in this browser only) ----------

function load() {
  try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
}
let storageOk = true;
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); storageOk = true; } catch { storageOk = false; }
}
const state = Object.assign({ providers: {}, lead: '', rules: DEFAULT_RULES, banned: '', history: [] }, load());
const form = { thread: '', goal: '', draft: '', mode: 'refined' };
let current = null; // { result, example, showOriginal }
let running = false;
let steps = [];
let runError = '';

// ---------- Small helpers ----------

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (sel, root = view) => root.querySelector(sel);
const $$ = (sel, root = view) => [...root.querySelectorAll(sel)];
const names = (list) => list.length <= 1 ? list.join('') : list.slice(0, -1).join(', ') + ' and ' + list.at(-1);
const CATEGORY = { reads_like_ai: 'Reads machine-written', fact: 'Fact', commitment: 'Commitment', tone: 'Tone', missed: 'Not answered', rule: 'Your rule' };

function route() {
  const tab = (location.hash.replace(/^#\//, '') || 'review').split('?')[0];
  const known = ['review', 'history', 'rules', 'settings'];
  return known.includes(tab) ? tab : 'review';
}

function render() {
  const tab = route();
  for (const a of document.querySelectorAll('.tabs a')) {
    if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  ({ review: renderReview, history: renderHistory, rules: renderRules, settings: renderSettings })[tab]();
}

// ---------- Review ----------

const EXAMPLE = {
  input: {
    thread: 'From: David Mercer\nSubject: Re: Partnership\n\nHi Oliver,\n\nThanks for getting in touch. Before we set anything up, could you explain how the commercial side would work? I need to take it to Anna on Thursday.\n\nDavid',
    goal: '50/50 partnership, we fund the build and the running costs. Offer a call before his Thursday meeting. Do not sound keen.',
    draft: 'Hi David,\n\nI hope this email finds you well. Thank you so much for getting back to me, and of course.\n\nWe work with talent as partners, building something we both own. For this we would propose a 60/40 partnership, with us funding the build and the running costs. This is not just a licensing deal, but a genuine long-term collaboration.\n\nI would be more than happy to jump on a call to explore what that could look like in practice. Please don\'t hesitate to reach out if you have any questions.\n\nBest,\nOliver',
    mode: 'refined',
  },
  result: {
    original: 'Hi David,\n\nI hope this email finds you well. Thank you so much for getting back to me, and of course.\n\nWe work with talent as partners, building something we both own. For this we would propose a 60/40 partnership, with us funding the build and the running costs. This is not just a licensing deal, but a genuine long-term collaboration.\n\nI would be more than happy to jump on a call to explore what that could look like in practice. Please don\'t hesitate to reach out if you have any questions.\n\nBest,\nOliver',
    final: 'Hi David,\n\nThanks for coming back to me, and of course.\n\nWe work with talent as partners, building something we both own. For this we would propose a 50/50 partnership, with us funding the build and the running costs.\n\nI can talk it through on a call before you see Anna on Thursday. Wednesday afternoon works for me.\n\nBest,\nOliver',
    wroteDraft: false, mode: 'refined', checked: true, failed: [],
    reviewers: ['Claude', 'ChatGPT', 'Gemini'], lead: 'Claude',
    edits: [
      { before: 'I hope this email finds you well. Thank you so much for getting back to me', after: 'Thanks for coming back to me', by: ['Claude', 'Gemini', 'Iterate'], category: 'reads_like_ai', why: ['Stock opener, and "thank you so much" reads as keen, which your notes say to avoid.'] },
      { before: '60/40 partnership', after: '50/50 partnership', by: ['Claude', 'ChatGPT', 'Gemini'], category: 'fact', why: ['Your notes say 50/50. The draft says 60/40.'] },
      { before: ' This is not just a licensing deal, but a genuine long-term collaboration.', after: '', by: ['ChatGPT', 'Iterate'], category: 'reads_like_ai', why: ['A "not just X, but Y" line that adds nothing David asked for.'] },
      { before: 'I would be more than happy to jump on a call to explore what that could look like in practice. Please don\'t hesitate to reach out if you have any questions.', after: 'I can talk it through on a call before you see Anna on Thursday. Wednesday afternoon works for me.', by: ['Claude', 'ChatGPT'], category: 'missed', why: ['David has a meeting on Thursday and the draft ignores it.', 'Stock closer.'] },
    ],
    remaining: [
      { quote: 'Wednesday afternoon works for me.', category: 'fact', severity: 'should', by: ['Gemini'], notes: [{ by: 'Gemini', why: 'Your notes do not give a day. Check that Wednesday afternoon is free before sending.' }] },
    ],
    reads: [{ by: 'Claude', text: 'David asked a direct question and gets a direct answer he can repeat to Anna. He is likely to take the call, and to ask what happens to the 50/50 if the costs run over.' }],
    rounds: [],
  },
};

function renderReview() {
  const providers = activeProviders(state);
  const mode = MODES[form.mode];
  view.innerHTML = `
  <div class="review">
    <section aria-label="The email">
      <h1>Check it before you send it.</h1>
      <p class="lede">Paste the email you received and your reply. Each reviewer reads it on its own and flags the lines that let it down. Only those lines are changed.</p>
      ${providers.length ? '' : `<div class="notice"><strong>No reviewers set up yet.</strong> Add at least one key in <a href="#/settings">Settings</a> to run a review. Two or three give you independent opinions. <button class="link" data-act="example">See an example first</button></div>`}
      ${storageOk ? '' : `<div class="notice err">This browser is not saving data (private window or blocked storage). Keys and rules will be lost when you close the tab.</div>`}
      <div class="field">
        <label for="thread">The email you received</label>
        <span class="hint">Paste the whole thread if there is one. Names, prices and dates are checked against it.</span>
        <textarea id="thread" class="tall" placeholder="Paste the email here">${esc(form.thread)}</textarea>
      </div>
      <div class="field">
        <label for="goal">What you want to say</label>
        <span class="hint">A few rough lines. What you are offering, what you want back, how you want to come across.</span>
        <textarea id="goal" class="mid" placeholder="e.g. 50/50, we fund the build, get a call in before Thursday, do not sound keen">${esc(form.goal)}</textarea>
      </div>
      <div class="field">
        <label for="draft">Your draft</label>
        <span class="hint">Optional. Leave it empty and a first draft is written from your notes, then reviewed the same way.</span>
        <textarea id="draft" class="tall" placeholder="Paste your reply here">${esc(form.draft)}</textarea>
      </div>
      <div class="field">
        <label id="mode-label">How carefully</label>
        <div class="modes" role="group" aria-labelledby="mode-label">
          ${Object.entries(MODES).map(([id, m]) => `<button type="button" data-mode="${id}" aria-pressed="${form.mode === id}">${m.label}</button>`).join('')}
        </div>
        <p class="mode-blurb">${esc(mode.blurb)}${providers.length ? ` ${esc(mode.allReviewers ? 'Reviewers: ' + names(providers.map((p) => p.label)) + '.' : 'Reviewer: ' + (providers.find((p) => p.id === state.lead) || providers[0]).label + '.')}` : ''}</p>
      </div>
      <div class="actions">
        <button class="btn primary" data-act="run" ${running || !providers.length ? 'disabled' : ''}>${running ? 'Reviewing' : 'Iterate'}</button>
        ${form.thread || form.goal || form.draft ? '<button class="link" data-act="clear">Clear</button>' : ''}
      </div>
    </section>
    <section class="result" aria-label="Result" aria-live="polite">${resultHtml()}</section>
  </div>`;

  for (const id of ['thread', 'goal', 'draft']) $('#' + id).addEventListener('input', (e) => { form[id] = e.target.value; });
  for (const b of $$('[data-mode]')) b.addEventListener('click', () => { form.mode = b.dataset.mode; renderReview(); });
  bindActions();
}

function resultHtml() {
  if (running) {
    return `<h2>Reviewing</h2><ul class="steps">${steps.map((s) => `<li class="${s.state}"><span class="dot"></span><span>${esc(s.text)}</span></li>`).join('')}</ul>`;
  }
  if (runError) return `<div class="notice err">${esc(runError)}</div>${current ? sheetHtml() : emptyHtml()}`;
  return current ? sheetHtml() : emptyHtml();
}

function emptyHtml() {
  return `<div class="empty">
    <h2>What happens when you press Iterate</h2>
    <ol>
      <li>Each reviewer reads the thread and your draft separately, without seeing the others.</li>
      <li>They quote the exact lines that read machine-written, get a fact wrong, promise too much or miss what was asked.</li>
      <li>Only the quoted lines are changed. Everything else stays as you wrote it.</li>
      <li>You see each change with the reason, and anything left for you to decide. Nothing is sent for you.</li>
    </ol>
    <p class="actions"><button class="btn ghost small-btn" data-act="example">Show an example</button></p>
  </div>`;
}

function markUp(text, items, cls) {
  const ranges = [];
  for (const it of items) {
    if (!it.text) continue;
    const i = text.indexOf(it.text);
    if (i < 0 || ranges.some((r) => r.start < i + it.text.length && i < r.end)) continue;
    ranges.push({ start: i, end: i + it.text.length, title: it.title });
  }
  ranges.sort((a, b) => a.start - b.start);
  let out = '', pos = 0;
  for (const r of ranges) {
    out += esc(text.slice(pos, r.start)) + `<mark class="${cls}" title="${esc(r.title)}">${esc(text.slice(r.start, r.end))}</mark>`;
    pos = r.end;
  }
  return out + esc(text.slice(pos));
}

function sheetHtml() {
  const { result: r, example, showOriginal } = current;
  const changed = r.edits.length;
  const status = r.wroteDraft && !changed ? 'Written from your notes'
    : changed ? `<b>${changed} ${changed === 1 ? 'line' : 'lines'} changed</b>` : '<b>No changes needed</b>';
  const who = `${r.mode === 'quick' ? 'Reviewed' : 'Reviewed separately'} by ${esc(names(r.reviewers))}`;
  const letter = showOriginal
    ? markUp(r.original, r.edits.map((e) => ({ text: e.before.trim(), title: 'Changed' })), 'left')
    : markUp(r.final, [
        ...r.edits.filter((e) => e.after.trim()).map((e) => ({ text: e.after.trim(), title: e.why[0] || 'Changed' })),
      ], '');
  return `
  <div class="sheet">
    ${example ? '<div class="example-tag">Example, not a live review</div>' : ''}
    <div class="sheet-head">
      <span class="status">${status}. ${who}${r.checked && changed ? ', then checked again' : ''}.</span>
      ${changed ? `<button class="btn line small-btn" data-act="toggle">${showOriginal ? 'Show final' : 'Show your draft'}</button>` : ''}
    </div>
    <div class="letter">${letter}</div>
    <div class="actions">
      <button class="btn dark" data-act="copy">Copy reply</button>
      ${example ? '' : '<button class="btn line" data-act="again">Review this version again</button>'}
    </div>
  </div>
  ${r.failed?.length ? `<div class="notice err section">${r.failed.map((f) => `${esc(f.by)} could not review: ${esc(f.error)}`).join('<br>')}</div>` : ''}
  ${r.remaining.length ? `<div class="section"><h2>Left for you to decide</h2>${r.remaining.map((f) => `
    <div class="change">
      ${f.quote ? `<div class="now">“${esc(f.quote)}”</div>` : ''}
      <div class="why"><b>${esc(CATEGORY[f.category] || 'Note')}</b> · ${esc(names(f.by || []))}<br>${esc(f.skippedWhy || (f.notes || []).map((n) => n.why).filter(Boolean).join(' '))}</div>
    </div>`).join('')}</div>` : ''}
  ${changed ? `<div class="section"><h2>What changed and why</h2>${r.edits.map((e) => `
    <div class="change">
      <div class="was">${esc(e.before.trim())}</div>
      <div class="now ${e.after.trim() ? '' : 'cut'}">${e.after.trim() ? esc(e.after.trim()) : 'Cut'}</div>
      <div class="why"><b>${esc(CATEGORY[e.category] || 'Note')}</b>${e.by.length ? ' · flagged by ' + esc(names(e.by)) : ''}${e.why.length ? '<br>' + esc(e.why.join(' ')) : ''}</div>
    </div>`).join('')}</div>` : ''}
  ${r.reads.length ? `<div class="section"><h2>How it is likely to land</h2>${r.reads.map((x) => `<div class="read"><b>${esc(x.by)}</b>${esc(x.text)}</div>`).join('')}</div>` : ''}
  <p class="small section">Reviewers can be wrong, and they can agree on the same wrong thing. Read it once yourself before it goes.</p>`;
}

function bindActions() {
  for (const el of $$('[data-act]')) el.addEventListener('click', () => act(el.dataset.act, el));
}

async function act(name, el) {
  if (name === 'example') {
    Object.assign(form, EXAMPLE.input);
    current = { result: EXAMPLE.result, example: true, showOriginal: false };
    runError = '';
    renderReview();
    if (window.innerWidth < 900) $('.result').scrollIntoView({ behavior: 'smooth' });
  } else if (name === 'clear') {
    Object.assign(form, { thread: '', goal: '', draft: '' });
    current = null; runError = '';
    renderReview();
  } else if (name === 'toggle') {
    current.showOriginal = !current.showOriginal;
    renderReview();
  } else if (name === 'copy') {
    try {
      await navigator.clipboard.writeText(current.result.final);
      el.textContent = 'Copied';
    } catch {
      const range = document.createRange();
      range.selectNodeContents($('.letter'));
      const sel = getSelection(); sel.removeAllRanges(); sel.addRange(range);
      el.textContent = 'Selected, press copy';
    }
    setTimeout(() => { if (el.isConnected) el.textContent = 'Copy reply'; }, 1800);
  } else if (name === 'again') {
    form.draft = current.result.final;
    await start();
  } else if (name === 'run') {
    await start();
  }
}

async function start() {
  if (running) return;
  if (!form.draft.trim() && !form.goal.trim()) {
    runError = 'Paste your draft, or write a few words on what you want to say.';
    renderReview();
    return;
  }
  running = true; steps = []; runError = '';
  const input = { ...form };
  renderReview();
  if (window.innerWidth < 900) $('.result').scrollIntoView({ behavior: 'smooth' });
  try {
    const result = await run(input, state, {
      onEvent: (e) => {
        if (e.type !== 'step') return;
        const s = steps.find((x) => x.id === e.id);
        if (s) Object.assign(s, e); else steps.push({ ...e });
        if (route() === 'review') $('.result').innerHTML = resultHtml();
      },
    });
    current = { result, example: false, showOriginal: false };
    state.history.unshift({ at: Date.now(), input, result });
    state.history = state.history.slice(0, 40);
    save();
  } catch (e) {
    runError = e.message || 'Something went wrong.';
  }
  running = false;
  if (route() === 'review') renderReview();
}

// ---------- History ----------

function renderHistory() {
  const items = state.history;
  view.innerHTML = `<div class="narrow">
    <h1>History</h1>
    <p class="lede">The last ${items.length ? Math.min(items.length, 40) : 40} reviews, kept in this browser only.</p>
    ${items.length ? items.map((h, i) => {
      const first = (h.result.final.split('\n').find((l) => l.trim() && !/^(hi|hello|dear|hey)\b/i.test(l.trim())) || h.result.final).trim();
      const n = h.result.edits.length;
      return `<button class="hist" data-i="${i}"><span class="hist-title">${esc(first.slice(0, 110))}</span><span class="hist-meta">${new Date(h.at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · ${esc(MODES[h.result.mode]?.label || '')} · ${n} ${n === 1 ? 'line' : 'lines'} changed</span></button>`;
    }).join('') + '<p class="actions section"><button class="link" data-clear>Delete all history</button></p>'
    : '<p class="small">Nothing yet.</p>'}
  </div>`;
  for (const b of $$('.hist')) b.addEventListener('click', () => {
    const h = state.history[+b.dataset.i];
    Object.assign(form, h.input);
    current = { result: h.result, example: false, showOriginal: false };
    runError = '';
    location.hash = '#/review';
  });
  const clr = $('[data-clear]');
  if (clr) clr.addEventListener('click', () => {
    if (clr.dataset.sure) { state.history = []; save(); renderHistory(); }
    else { clr.dataset.sure = '1'; clr.textContent = 'Press again to delete everything'; }
  });
}

// ---------- Rules ----------

function renderRules() {
  view.innerHTML = `<div class="narrow">
    <h1>Your rules</h1>
    <p class="lede">How you write. Every reviewer is given these and holds the reply to them. Add to them whenever you catch yourself correcting the same thing twice.</p>
    <div class="field">
      <label for="rules">Rules</label>
      <span class="hint">One per line, in your own words.</span>
      <textarea id="rules" class="tall">${esc(state.rules)}</textarea>
    </div>
    <div class="field">
      <label for="banned">Words and phrases you never use</label>
      <span class="hint">One per line. These are caught every time, whatever the reviewers say.</span>
      <textarea id="banned" class="mid" placeholder="e.g. circle back">${esc(state.banned)}</textarea>
    </div>
    <div class="actions">
      <button class="btn primary" data-save>Save</button>
      <button class="btn ghost" data-export>Export</button>
      <label class="btn ghost" for="import">Import</label>
      <input id="import" type="file" accept="application/json,.json" hidden>
      <button class="link" data-reset>Back to the starting rules</button>
    </div>
    <p class="msg" id="rules-msg"></p>
  </div>`;
  const msg = (t, cls = 'ok') => { const m = $('#rules-msg'); m.textContent = t; m.className = 'msg ' + cls; };
  $('[data-save]').addEventListener('click', () => {
    state.rules = $('#rules').value; state.banned = $('#banned').value; save();
    msg(storageOk ? 'Saved.' : 'Could not save in this browser.', storageOk ? 'ok' : 'err');
  });
  $('[data-reset]').addEventListener('click', () => { $('#rules').value = DEFAULT_RULES; msg('Starting rules restored. Press Save to keep them.'); });
  $('[data-export]').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify({ iterate: 1, rules: $('#rules').value, banned: $('#banned').value }, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'iterate-rules.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
  $('#import').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const j = JSON.parse(await file.text());
      if (typeof j.rules !== 'string') throw new Error();
      $('#rules').value = j.rules; $('#banned').value = typeof j.banned === 'string' ? j.banned : '';
      msg('Imported. Press Save to keep them.');
    } catch { msg('That file is not an Iterate rules file.', 'err'); }
    e.target.value = '';
  });
}

// ---------- Settings ----------

function renderSettings() {
  const active = activeProviders(state);
  view.innerHTML = `<div class="narrow">
    <h1>Settings</h1>
    <p class="lede">Iterate uses your own keys for each model. They are kept in this browser and sent only to the company that issued them. Nothing passes through an Iterate server.</p>
    ${Object.entries(PROVIDERS).map(([id, p]) => {
      const s = state.providers[id] || {};
      return `<div class="provider" data-p="${id}">
        <div class="provider-head"><h2>${p.label}</h2><span class="state ${s.key ? 'on' : ''}">${s.key ? 'Key saved' : 'Not set up'}</span></div>
        <div class="row">
          <div class="field"><label for="key-${id}">${p.company} API key</label>
            <input id="key-${id}" type="password" autocomplete="off" spellcheck="false" placeholder="${p.keyHint}" value="${esc(s.key || '')}"></div>
          <div class="field"><label for="model-${id}">Model</label>
            <div class="with-btn">
              <input id="model-${id}" type="text" list="models-${id}" spellcheck="false" value="${esc(modelFor(id, s.model))}">
              <datalist id="models-${id}"></datalist>
              <button class="btn ghost small-btn" data-list>List</button>
            </div></div>
        </div>
        <div class="actions">
          <button class="btn ghost small-btn" data-test>Save and test</button>
          ${s.key ? '<button class="link" data-remove>Remove key</button>' : ''}
        </div>
        <p class="msg"></p>
      </div>`;
    }).join('')}
    <div class="field section">
      <label for="lead">Which model writes the corrections</label>
      <span class="hint">It also writes the first draft when you give only notes, and is the single reviewer in Quick.</span>
      <select id="lead">${active.length ? active.map((p) => `<option value="${p.id}" ${state.lead === p.id ? 'selected' : ''}>${p.label}</option>`).join('') : '<option>Add a key first</option>'}</select>
    </div>
    <p class="actions"><button class="link" data-wipe>Delete everything saved in this browser</button></p>
    <p class="small">Each review makes several calls to each provider, billed to your keys. With three reviewers, Refined is usually seven calls and High stakes is up to fifteen.</p>
  </div>`;

  $('#lead').addEventListener('change', (e) => { state.lead = e.target.value; save(); });
  const wipe = $('[data-wipe]');
  wipe.addEventListener('click', () => {
    if (!wipe.dataset.sure) { wipe.dataset.sure = '1'; wipe.textContent = 'Press again to delete keys, rules and history'; return; }
    try { localStorage.removeItem(KEY); } catch { /* nothing to remove */ }
    Object.assign(state, { providers: {}, lead: '', rules: DEFAULT_RULES, banned: '', history: [] });
    current = null;
    renderSettings();
  });
  for (const box of $$('.provider')) {
    const id = box.dataset.p;
    const keyEl = $(`#key-${id}`, box), modelEl = $(`#model-${id}`, box), m = $('.msg', box);
    const say = (t, cls = '') => { m.textContent = t; m.className = 'msg ' + cls; };
    const store = () => {
      const key = keyEl.value.trim();
      if (!key) { delete state.providers[id]; } else state.providers[id] = { key, model: modelEl.value.trim() || PROVIDERS[id].defaultModel };
      if (!activeProviders(state).some((p) => p.id === state.lead)) state.lead = activeProviders(state)[0]?.id || '';
      save();
    };
    keyEl.addEventListener('change', store);
    modelEl.addEventListener('change', store);
    $('[data-list]', box).addEventListener('click', async () => {
      if (!keyEl.value.trim()) return say('Paste the key first.', 'err');
      say('Fetching the models this key can use');
      try {
        const list = await listModels(id, keyEl.value.trim());
        $(`#models-${id}`, box).innerHTML = list.map((x) => `<option value="${esc(x)}">`).join('');
        say(list.length ? `${list.length} models found. Click the model box to choose one.` : 'No models found for this key.', list.length ? 'ok' : 'err');
        modelEl.focus();
      } catch (e) { say(e.message, 'err'); }
    });
    $('[data-test]', box).addEventListener('click', async () => {
      if (!keyEl.value.trim()) return say('Paste the key first.', 'err');
      store();
      say('Testing');
      try {
        await callModel(id, { key: state.providers[id].key, model: modelFor(id, state.providers[id].model), system: 'Reply with the single word: ready', user: 'Are you there?', effort: 'low' });
        say(storageOk ? 'Working. Saved in this browser.' : 'Working, but this browser will not keep the key after you close the tab.', 'ok');
        $('.state', box).textContent = 'Key saved'; $('.state', box).classList.add('on');
      } catch (e) { say(e.message, 'err'); }
    });
    const rm = $('[data-remove]', box);
    if (rm) rm.addEventListener('click', () => { keyEl.value = ''; store(); renderSettings(); });
  }
}

addEventListener('hashchange', render);
render();
