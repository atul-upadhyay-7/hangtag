const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const reduce = matchMedia('(prefers-reduced-motion:reduce)').matches;

const ICONS = {
  fridge_temp: '<path d="M10 4a2 2 0 0 1 4 0v9.5a4 4 0 1 1-4 0zM12 9v6"/>',
  cleaning: '<path d="M14 3l7 7M4 20l6-6M9 9l6 6-5 5-6-6zM17 7l3-3"/>',
  handwash: '<path d="M12 3s6 6 6 10a6 6 0 0 1-12 0c0-4 6-10 6-10zM9.5 14a2.5 2.5 0 0 0 2.5 2.5"/>',
  delivery: '<path d="M3 8l9-5 9 5v8l-9 5-9-5zM3 8l9 5 9-5M12 13v8"/>',
  cooking_temp: '<path d="M12 3c1 4 5 5 5 10a5 5 0 0 1-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 1-9z"/>',
  pest_check: '<path d="M12 8a4 4 0 0 1 4 4v3a4 4 0 0 1-8 0v-3a4 4 0 0 1 4-4zM9 6l2 2M15 6l-2 2M4 12h4M16 12h4M5 18l3-2M19 18l-3-2"/>',
};
const icon = (t) => `<svg viewBox="0 0 24 24">${ICONS[t] || ICONS.delivery}</svg>`;
const TITLE = { delivery: 'Delivery', fridge_temp: 'Temperature', cooking_temp: 'Cooked temp', cleaning: 'Cleaning', handwash: 'Hand wash', pest_check: 'Pest check' };

let pending = null;     // {entries, ask?, index?, confirm?}
let busy = false, listening = false, voiceMode = false, failStreak = 0;
let state = 'idle';

// ---------- navigation (phone: one pane at a time) ----------
function go(p) {
  document.body.dataset.pane = p;
  document.querySelectorAll('.rail button').forEach((b) => b.classList.toggle('on', b.dataset.go === p));
  if (p !== 'talk') refresh();
}
document.querySelectorAll('.rail button').forEach((b) => { b.onclick = () => go(b.dataset.go); });

// ---------- stage state ----------
function setState(s, text) {
  state = s;
  $('stage').dataset.s = s;
  $('statusText').textContent = text;
}
function heard(text, said) { const h = $('heard'); h.textContent = text; h.classList.toggle('said', !!said); }
function toast(t) { const d = document.createElement('div'); d.className = 'toast'; d.textContent = t; document.body.appendChild(d); setTimeout(() => d.remove(), 2200); }

// ---------- waveform ring ----------
const cv = $('wave'), cx = cv.getContext('2d');
let ph = 0;
function drawWave() {
  const W = cv.width, c = W / 2, N = 72;
  cx.clearRect(0, 0, W, W);
  ph += 0.03;
  const amp = state === 'listening' ? 1 : state === 'thinking' ? 0.55 : state === 'ask' ? 0.4 : 0.16;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const n = Math.sin(a * 3 + ph * (state === 'thinking' ? 4 : 2)) * 0.5 + Math.sin(a * 7 - ph * 3) * 0.5;
    const rand = state === 'listening' ? (Math.sin(ph * 9 + i * 1.7) + 1) / 2 : 0.5;
    const len = 8 + (Math.abs(n) * 0.6 + rand * 0.4) * 62 * amp;
    const r0 = W * 0.31;
    cx.strokeStyle = state === 'listening' ? `rgba(198,243,107,${0.35 + rand * 0.6})` : `rgba(47,208,140,${0.25 + Math.abs(n) * 0.5})`;
    cx.lineWidth = 5; cx.lineCap = 'round';
    cx.beginPath(); cx.moveTo(c + Math.cos(a) * r0, c + Math.sin(a) * r0); cx.lineTo(c + Math.cos(a) * (r0 + len), c + Math.sin(a) * (r0 + len)); cx.stroke();
  }
  if (!document.hidden) requestAnimationFrame(drawWave);
}
if (!reduce) { drawWave(); document.addEventListener('visibilitychange', () => { if (!document.hidden) drawWave(); }); }

// ---------- speech ----------
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const rec = SR ? new SR() : null;
$('support').textContent = !SR ? 'This browser has no speech recognition. Use Chrome or Edge for voice. Typing and the tiles work the same.'
  : (!window.isSecureContext ? 'Voice only works on https or localhost. Typing still works.' : 'Voice uses your browser speech recognition. It needs internet and microphone permission.');
const langCode = () => $('lang').value;
const shortLang = () => (langCode().startsWith('hi') ? 'hi' : 'en');
const YES = /^\s*(yes|yeah|yep|haan|han|ha|ji|correct|sahi|theek|ok|okay|save|हां|हाँ|हा|जी|सही|ठीक)/i;
const NO = /^\s*(no|nope|nahi|nahin|nhi|cancel|galat|नहीं|नही|गलत)/i;
function say(text, lang) {
  return new Promise((resolve) => {
    if (!('speechSynthesis' in window)) return resolve();
    const u = new SpeechSynthesisUtterance(text); u.lang = lang;
    let done = false; const fin = () => { if (!done) { done = true; resolve(); } };
    u.onend = fin; u.onerror = fin; setTimeout(fin, Math.min(9000, 1500 + text.length * 70));
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  });
}
const MIC_ERRORS = {
  'not-allowed': 'The microphone is blocked. Allow it in the address bar, or use the tiles and the typing box.',
  'service-not-allowed': 'Speech recognition is not allowed here. Type or use the tiles.',
  'audio-capture': 'No microphone found. Type or use the tiles.',
  'network': 'Speech recognition needs internet. Typing and tiles work offline.',
  'no-speech': 'I heard nothing. Tap the mic and try again.',
  'language-not-supported': 'This language is not supported by your browser. Switch to English or type.',
};
function listen() {
  if (!rec) { $('typed').focus(); return; }
  if (listening) return;
  window.speechSynthesis && speechSynthesis.cancel();
  rec.lang = langCode(); rec.interimResults = true; rec.maxAlternatives = 1;
  let finalText = '';
  rec.onresult = (e) => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      if (e.results[i].isFinal) finalText += e.results[i][0].transcript; else interim += e.results[i][0].transcript;
    }
    if (interim) heard(interim, true);
    if (finalText) { const t = finalText; finalText = ''; handleText(t, true); }
  };
  rec.onerror = (e) => {
    if (e.error === 'aborted') return;
    voiceMode = false;
    heard(MIC_ERRORS[e.error] || ('Mic problem (' + e.error + '). Type or use the tiles.'), false);
    setState('idle', e.error === 'no-speech' ? 'Heard nothing' : 'Mic problem');
  };
  rec.onend = () => { listening = false; if (state === 'listening') setState('idle', 'Tap and speak'); };
  try { listening = true; setState('listening', 'Listening'); rec.start(); } catch (e) { listening = false; setState('idle', 'Tap and speak'); }
}
$('mic').onclick = () => {
  if (!rec) { heard('No speech recognition in this browser. Use Chrome or Edge, or type below, or tap a tile on the Report tab.', false); $('typed').focus(); return; }
  if (listening) { rec.stop(); return; }
  listen();
};

// ---------- api ----------
async function api(path, opts) {
  try {
    const r = await fetch(path, opts);
    if (!r.ok) { const e = await r.json().catch(() => ({})); throw new Error(e.error || ('http ' + r.status)); }
    return await r.json();
  } catch (e) {
    heard('Cannot reach the server. Check that the app is still running, then try again.', false);
    setState('idle', 'Offline');
    return null;
  }
}
const post = (body) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
function lock(b) { busy = b; $('send').disabled = b; $('yes').disabled = b; }

// ---------- the flow ----------
async function handleText(text, fromVoice) {
  text = (text || '').trim();
  if (!text || busy) return;
  voiceMode = !!fromVoice;
  heard(text, true);
  if (pending && pending.confirm) {
    if (YES.test(text)) return confirmSave();
    if (NO.test(text)) return discard();
  }
  lock(true); setState('thinking', 'Reading');
  const d = await api('/api/parse', post({ text, lang: shortLang(), pending: pending && pending.ask ? pending : null }));
  lock(false);
  if (d) await show(d);
}

async function show(d) {
  $('reply').textContent = d.say;
  if (d.status === 'missing') {
    pending = { entries: d.entries, unrecognised: d.unrecognised, index: d.index, ask: d.ask };
    renderDeck(true);
    setState('ask', 'Need the ' + d.ask);
    failStreak = 0;
    if (d.ask === 'temperature' || d.ask === 'quantity') openStepper(d);
    await say(d.say, langCode());
    if (voiceMode) listen();
  } else if (d.status === 'confirm') {
    pending = { entries: d.entries, confirm: true };
    closeSheet();
    renderDeck(false);
    setState('ask', 'Confirm');
    failStreak = 0;
    await say(d.say, 'en-IN');
    if (voiceMode) listen();
  } else {
    pending = null; renderDeck(false, true);
    failStreak++;
    setState('idle', 'Say it again');
    if (failStreak >= 2) $('reply').textContent = 'Still not clear. Try short phrases like "fridge 4 degree", or tap a tile.';
    await say(d.say, langCode());
  }
}

function cardHtml(e, i, removable) {
  const fl = e.flag ? `<div class="fl">${esc(e.flag)}</div>` : '';
  const sub = Object.entries(e.fields).map(([k, v]) => `${k}: ${v}`).join('  ·  ');
  return `<div class="card ${e.flag ? 'flag' : ''}" style="animation-delay:${i * 90}ms"><div class="ic">${icon(e.type)}</div><div><b>${esc(TITLE[e.type] || e.type)}</b><small>${esc(sub)}</small>${fl}</div>${removable ? `<button class="rm" data-i="${i}" aria-label="Remove">&times;</button>` : '<span></span>'}</div>`;
}
function renderDeck(asking, hide) {
  const deck = $('deck');
  if (hide || !pending || !(pending.entries || []).length) { deck.hidden = true; return; }
  deck.hidden = false;
  const es = pending.entries;
  $('deckTitle').textContent = asking ? 'Almost there' : (es.length > 1 ? es.length + ' records heard' : 'Check this');
  $('cards').innerHTML = es.map((e, i) => cardHtml(e, i, !asking)).join('') + ((pending.unrecognised || []).length ? `<small style="color:var(--mute)">Not recorded: ${esc(pending.unrecognised.join(', '))}</small>` : '');
  $('yesN').textContent = es.length;
  $('yes').hidden = !!asking;
  document.querySelectorAll('.rm').forEach((b) => { b.onclick = () => { pending.entries.splice(+b.dataset.i, 1); if (!pending.entries.length) discard(); else renderDeck(false); }; });
}
function discard() {
  pending = null; $('deck').hidden = true; closeSheet();
  setState('idle', 'Cancelled'); heard('Cancelled. Nothing was saved.', false); $('reply').textContent = '';
  setTimeout(() => { if (state === 'idle') setState('idle', 'Tap and speak'); }, 1800);
}
async function confirmSave() {
  if (!pending || !pending.entries || busy) return;
  lock(true);
  const d = await api('/api/entries', post({ entries: pending.entries, by: $('by').value }));
  lock(false);
  if (d && d.records) {
    pending = null; $('deck').hidden = true;
    setState('idle', 'Saved');
    heard(d.records.length > 1 ? `${d.records.length} records saved.` : 'Saved.', false);
    $('reply').textContent = d.records.map((r) => r.summary).join('  ');
    say('Saved.', 'en-IN');
    const c = $('ledgerCnt'); c.hidden = false; c.textContent = (+c.textContent || 0) + d.records.length;
    await refresh(d.records.length);
    toast('Saved to the ledger');
    setTimeout(() => { if (state === 'idle') setState('idle', 'Tap and speak'); }, 2500);
  }
}
$('yes').onclick = confirmSave;
$('no').onclick = discard;
$('send').onclick = () => { const v = $('typed').value; $('typed').value = ''; handleText(v, false); };
$('typed').onkeydown = (e) => { if (e.key === 'Enter') $('send').click(); };

// ---------- quick-log sheet (tap path for a loud kitchen) ----------
function openSheet(html) { $('sheetBody').innerHTML = html; $('sheet').hidden = false; }
function closeSheet() { $('sheet').hidden = true; }
$('sheetBg').onclick = closeSheet;
function stepperHtml(title, val, extra, btn) {
  return `<h3>${esc(title)}</h3>${extra || ''}<div class="step"><button data-d="-1" aria-label="less">&minus;</button><output id="sv">${val}</output><button data-d="1" aria-label="more">+</button></div><button class="confirm" id="sgo">${esc(btn)}</button>`;
}
function wireStep(start, onGo, step) {
  let v = start;
  const out = $('sv');
  document.querySelectorAll('.step button').forEach((b) => { b.onclick = () => { v = Math.round((v + (+b.dataset.d) * (step || 1)) * 10) / 10; out.textContent = v; }; });
  $('sgo').onclick = () => onGo(v);
}
function chipsWire(id) { const w = $(id); let val = w.querySelector('.on').dataset.v; w.querySelectorAll('.chip').forEach((c) => { c.onclick = () => { w.querySelectorAll('.chip').forEach((x) => x.classList.remove('on')); c.classList.add('on'); val = c.dataset.v; }; }); return () => val; }
const chips = (id, opts) => `<div class="chips" id="${id}">${opts.map(([v, l], i) => `<button class="chip ${i === 0 ? 'on' : ''}" data-v="${esc(v)}">${esc(l)}</button>`).join('')}</div>`;
const num = (n) => (n < 0 ? 'minus ' + Math.abs(n) : String(n));

function quickLog(type) {
  closeSheet();
  if (type === 'handwash') return handleText('hand wash done', false);
  if (type === 'fridge_temp') {
    openSheet(stepperHtml('Temperature', 4, chips('ap', [['fridge', 'Fridge'], ['freezer', 'Freezer']]), 'Add reading'));
    const get = chipsWire('ap');
    wireStep(4, (v) => { closeSheet(); handleText(`${get()} ${num(v)} degree`, false); }, 1);
    document.querySelectorAll('#ap .chip').forEach((c) => c.addEventListener('click', () => { $('sv').textContent = c.dataset.v === 'freezer' ? -18 : 4; wireStep(c.dataset.v === 'freezer' ? -18 : 4, (v) => { closeSheet(); handleText(`${get()} ${num(v)} degree`, false); }, 1); }));
  } else if (type === 'cooking_temp') {
    openSheet(stepperHtml('Cooked temperature', 78, chips('it', [['chicken', 'Chicken'], ['rice', 'Rice'], ['dal', 'Dal'], ['paneer', 'Paneer']]), 'Add reading'));
    const get = chipsWire('it');
    wireStep(78, (v) => { closeSheet(); handleText(`${get()} ${num(v)} degree`, false); }, 1);
  } else if (type === 'cleaning') {
    openSheet(`<h3>What did you clean?</h3>${chips('ar', [['kitchen', 'Kitchen'], ['floor', 'Floor'], ['counter', 'Counter'], ['utensils', 'Utensils'], ['fridge', 'Fridge'], ['sink', 'Sink']])}<button class="confirm" id="sgo">Add cleaning</button>`);
    const get = chipsWire('ar'); $('sgo').onclick = () => { closeSheet(); handleText(`${get()} saaf kiya`, false); };
  } else if (type === 'pest_check') {
    openSheet(`<h3>Pest check</h3>${chips('pc', [['pest check done koi nahi mila', 'None found'], ['pest mila', 'Found something']])}<button class="confirm" id="sgo">Add check</button>`);
    const get = chipsWire('pc'); $('sgo').onclick = () => { closeSheet(); handleText(get(), false); };
  } else if (type === 'delivery') {
    openSheet(stepperHtml('Delivery', 5, chips('dl', [['milk packet', 'Milk (packet)'], ['paneer kg', 'Paneer (kg)'], ['chicken kg', 'Chicken (kg)'], ['rice kg', 'Rice (kg)'], ['vegetables kg', 'Veg (kg)']]), 'Add delivery'));
    const get = chipsWire('dl');
    wireStep(5, (v) => { closeSheet(); const [item, unit] = get().split(' '); handleText(`delivery ${item} ${v} ${unit} aaya`, false); }, 1);
  }
}
// when the app asks for a missing number, offer the big stepper
function openSheetNumber(label, start, onGo) {
  openSheet(stepperHtml(label, start, '', 'Use this'));
  wireStep(start, onGo, 1);
}
function openStepper(d) {
  const t = d.ask === 'temperature';
  const f = (d.entries[d.index] || {}).fields || {};
  const start = t ? (f.appliance === 'Freezer' ? -18 : 4) : 1;
  openSheetNumber(t ? 'What was the temperature?' : 'How much?', start, (v) => { closeSheet(); handleText(num(v), false); });
}

// ---------- dashboard: shift tiles, gauges, ledger ----------
let viewDate = '';
function tween(el, to, ms) {
  if (reduce || to === 0) { el.textContent = to; return; }
  const t0 = performance.now();
  (function f(t) { const k = Math.min(1, (t - t0) / ms); el.textContent = Math.round(to * k); if (k < 1) requestAnimationFrame(f); })(t0);
}
let lastDone = {};
async function refresh(newCount) {
  const d = await api('/api/dashboard' + (viewDate ? '?date=' + viewDate : ''));
  if (!d) return;
  viewDate = d.isToday ? '' : d.date;
  $('dateLine').textContent = new Date(d.date + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
  $('datePick').value = d.date;
  $('pdf').href = '/api/report.pdf?date=' + d.date;
  $('limit').value = d.settings.fridgeLimit; $('limitFz').value = d.settings.freezerLimit; $('limitCk').value = d.settings.cookLimit;

  const req = d.checklist.filter((c) => !c.optional);
  const doneReq = req.filter((c) => c.done).length;
  const pct = req.length ? Math.round((doneReq / req.length) * 100) : 0;
  $('ring').style.setProperty('--p', pct); $('miniRing').style.setProperty('--p', pct);
  $('miniNum').textContent = doneReq + '/' + req.length; $('gTot').textContent = req.length;
  tween($('gNum'), doneReq, 700);

  $('tiles').innerHTML = d.checklist.map((c, i) => {
    const flipped = c.done && lastDone[c.type] === false;
    return `<button class="tile ${c.done ? 'done' : (c.optional ? '' : 'miss')} ${flipped ? 'flip' : ''}" data-t="${c.type}" style="animation-delay:${i * 70}ms">${icon(c.type)}<span class="l">${esc(c.label)}</span><small>${c.done ? 'done · ' + c.count : (c.optional ? 'optional' : 'tap to log')}</small></button>`;
  }).join('');
  d.checklist.forEach((c) => { lastDone[c.type] = c.done; });
  document.querySelectorAll('.tile').forEach((t) => { t.onclick = () => { if (!d.isToday) return toast('Switch to today to log'); go('talk'); quickLog(t.dataset.t); }; });

  const fr = d.entries.filter((e) => e.type === 'fridge_temp' && e.fields.appliance !== 'Freezer').pop();
  const lim = d.settings.fridgeLimit, lo = -20, hi = 20, pos = (v) => Math.max(0, Math.min(100, ((v - lo) / (hi - lo)) * 100));
  $('tubeLimit').style.bottom = pos(lim) + '%';
  $('tubeFill').classList.toggle('hot', !!fr && fr.fields.temperature > lim);
  setTimeout(() => { $('tubeFill').style.height = (fr ? pos(fr.fields.temperature) : 0) + '%'; }, 60);
  $('tubeVal').textContent = fr ? fr.fields.temperature + '\u00b0C' : '\u2014';

  const total = Math.max(1, d.entries.length);
  $('shares').innerHTML = d.checklist.map((c) => `<div class="share"><span>${esc(c.label.split(' ')[0])}</span><div class="t"><i data-w="${Math.round((c.count / total) * 100)}"></i></div><span>${c.count}</span></div>`).join('');
  setTimeout(() => document.querySelectorAll('.share i').forEach((i) => { i.style.width = i.dataset.w + '%'; }), 80);

  $('ledgerSub').textContent = d.entries.length ? d.entries.length + ' today' : '';
  const list = d.entries.slice().reverse();
  $('timeline').innerHTML = list.length ? list.map((e, i) => `<li class="${e.flag ? 'flag' : ''} ${newCount && i < newCount ? 'new' : ''}" style="animation-delay:${i * 60}ms"><div class="tl-top"><span>${esc(e.time)}</span><b>${esc(TITLE[e.type] || e.type)}</b></div><div class="tl-body">${esc(e.summary)}</div><div class="tl-by">by ${esc(e.by)}</div>${e.flag ? `<span class="tl-fl">${esc(e.flag)}</span>` : ''}</li>`).join('') : '<div class="empty">Nothing logged yet.<br>Tap the mic and say what you just did.</div>';
}
$('datePick').onchange = () => { viewDate = $('datePick').value; refresh(); };
$('saveLimit').onclick = async () => {
  const r = await fetch('/api/settings', post({ fridgeLimit: $('limit').value, freezerLimit: $('limitFz').value, cookLimit: $('limitCk').value }));
  if (!r.ok) { const e = await r.json().catch(() => ({})); toast(e.error || 'Not saved'); } else toast('Limits saved');
  refresh();
};

fetch('/api/config').then((r) => r.json()).then((c) => { $('brandName').textContent = c.NAME; document.title = c.NAME + ' | ' + c.TAGLINE.toLowerCase(); }).catch(() => {});
setState('idle', 'Tap and speak');
refresh();
