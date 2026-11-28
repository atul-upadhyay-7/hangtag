const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const reduce = matchMedia('(prefers-reduced-motion:reduce)').matches;
const fine = matchMedia('(pointer:fine)').matches;
let pending = null;      // { entry, ask } waiting for an answer, or { entry, confirm:true }
let listening = false;
const mouse = { x: -999, y: -999 };

// ---------- pages ----------
function route() {
  const p = location.hash.replace('#/', '') || 'log';
  const page = ['log', 'today', 'about'].includes(p) ? p : 'log';
  ['log', 'today', 'about'].forEach((n) => { $('p-' + n).hidden = n !== page; });
  document.querySelectorAll('[data-p]').forEach((a) => a.classList.toggle('on', a.dataset.p === page));
  if (page === 'today') refresh();
  revealWords();
}
window.addEventListener('hashchange', route);

// ---------- island ----------
let islandTimer;
function island(state, text, back) {
  const el = $('island');
  el.dataset.s = state;
  $('islandText').textContent = text;
  clearTimeout(islandTimer);
  if (back) islandTimer = setTimeout(() => island('idle', 'Ready'), back);
}

// ---------- trace ----------
const STEPS = ['heard', 'understood', 'complete', 'readback', 'saved'];
function trace(upTo, rows, warnAt) {
  document.querySelectorAll('#trSteps li').forEach((li) => {
    const i = STEPS.indexOf(li.dataset.k);
    li.className = i <= upTo ? (i === warnAt ? 'warn' : 'on') : '';
  });
  if (rows) {
    $('trRows').innerHTML = rows.map((r, i) => `<tr class="row" style="animation-delay:${i * 70}ms"><td>${esc(r[0])}</td><td>${esc(r[1])}</td></tr>`).join('');
  }
}
function entryRows(raw, d) {
  const rows = [['HEARD', '"' + raw + '"']];
  (d.entries || []).forEach((e, i) => {
    const tag = (d.entries.length > 1 ? `#${i + 1} ` : '');
    rows.push([tag + 'TYPE', e.type.replace('_', ' ')]);
    Object.entries(e.fields).forEach(([k, v]) => rows.push([tag + k.toUpperCase(), String(v)]));
  });
  (d.unrecognised || []).forEach((u) => rows.push(['NOT RECORDED', '"' + u + '"']));
  if (!(d.entries || []).length) rows.push(['TYPE', 'not recognised']);
  return rows;
}

// ---------- speech ----------
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const rec = SR ? new SR() : null;
let voiceMode = false;   // last input came from the mic, so keep the conversation hands-free
let busy = false;
let failStreak = 0;
$('support').textContent = SR
  ? 'Voice uses your browser speech recognition. Needs internet and microphone permission.'
  : 'This browser has no speech recognition. Use Chrome or Edge for voice. Typing works the same.';
if (SR && !window.isSecureContext) $('support').textContent = 'Voice only works on https or localhost. Typing still works.';

// Speak a line, then resolve when it ends (or after a timeout if the browser has no voice for it).
function say(text, lang) {
  return new Promise((resolve) => {
    if (!('speechSynthesis' in window)) return resolve();
    const u = new SpeechSynthesisUtterance(text); u.lang = lang;
    let done = false; const fin = () => { if (!done) { done = true; resolve(); } };
    u.onend = fin; u.onerror = fin; setTimeout(fin, Math.min(9000, 1500 + text.length * 70));
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  });
}
function bubble(text, who) {
  const d = document.createElement('div');
  d.className = 'msg ' + who; d.textContent = text;
  $('chat').appendChild(d); $('chat').scrollTop = $('chat').scrollHeight;
}
const langCode = () => $('lang').value;
const shortLang = () => (langCode().startsWith('hi') ? 'hi' : 'en');
const YES = /^\s*(yes|yeah|yep|haan|han|ha|ji|correct|sahi|theek|ok|okay|हां|हाँ|हा|जी|सही|ठीक)/i;
const NO = /^\s*(no|nope|nahi|nahin|nhi|cancel|galat|नहीं|नही|गलत)/i;

async function api(path, opts) {
  try {
    const r = await fetch(path, opts);
    if (!r.ok) throw new Error('http ' + r.status);
    return await r.json();
  } catch (e) {
    bubble('Cannot reach the server. Check that the app is still running, then try again.', 'bot');
    island('idle', 'Offline', 3000);
    return null;
  }
}

async function handleText(text, fromVoice) {
  text = (text || '').trim();
  if (!text || busy) return;
  busy = true; setBusy(true);
  voiceMode = !!fromVoice;
  bubble(text, 'me');
  try {
    if (pending && pending.confirm) {
      if (YES.test(text)) { busy = false; setBusy(false); return confirmSave(); }
      if (NO.test(text)) { busy = false; setBusy(false); return cancel(); }
    }
    island('thinking', 'Reading it...');
    trace(0, [['HEARD', '"' + text + '"']]);
    const body = { text, lang: shortLang(), pending: pending && pending.ask ? pending : null };
    const d = await api('/api/parse', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (d) await show(d, text);
  } finally { busy = false; setBusy(false); }
}
function setBusy(b) { $('send').disabled = b; $('yes').disabled = b; }

async function show(d, raw) {
  bubble(d.say, 'bot');
  const rows = entryRows(raw, d);
  if (d.status === 'missing') {
    pending = { entries: d.entries, unrecognised: d.unrecognised, index: d.index, ask: d.ask };
    $('confirmRow').hidden = true;
    trace(2, rows.concat([['MISSING', d.ask.toUpperCase()]]), 2);
    island('ask', 'Need the ' + d.ask);
    failStreak = 0;
    await say(d.say, langCode());
    if (voiceMode) listen();
  } else if (d.status === 'confirm') {
    pending = { entries: d.entries, confirm: true };
    $('confirmRow').hidden = false;
    trace(3, rows);
    island('ask', 'Confirm to print');
    failStreak = 0;
    await say(d.say, 'en-IN');
    if (voiceMode) listen();
  } else {
    pending = null;
    $('confirmRow').hidden = true;
    trace(1, rows, 1);
    failStreak++;
    island('idle', 'Say it again', 2500);
    if (failStreak >= 2) bubble('Still not clear. Try short phrases, or type it in the box.', 'bot');
    await say(d.say, langCode());
  }
}

// ---------- printer ----------
function slipHtml(r) {
  return `<div class="t"><span>${esc(r.time)}</span><span>${esc(r.type.replace('_', ' '))}</span></div><div class="b">${esc(r.summary)}</div><div class="by">by ${esc(r.by)}</div>${r.flag ? `<div class="fl">${esc(r.flag)}</div>` : ''}`;
}
function printSlip(r, delay) {
  $('paperEmpty').hidden = true;
  const prn = document.querySelector('.printer');
  prn.classList.add('busy'); setTimeout(() => prn.classList.remove('busy'), 1700 + delay);
  const s = document.createElement('div');
  s.className = 'slip print';
  s.style.animationDelay = delay + 'ms';
  s.innerHTML = slipHtml(r) + '<div class="code"></div><div class="tear">pull down to tear off</div>';
  $('paper').prepend(s);
  gather();
  let y0 = null, dy = 0;
  s.addEventListener('pointerdown', (e) => { y0 = e.clientY; s.setPointerCapture(e.pointerId); s.style.animation = 'none'; s.style.clipPath = ''; });
  s.addEventListener('pointermove', (e) => { if (y0 === null) return; dy = Math.max(0, e.clientY - y0); s.style.transform = `translateY(${dy}px) rotate(${dy / 40}deg)`; });
  const end = () => {
    if (y0 === null) return; y0 = null;
    if (dy > 70) { s.classList.add('gone'); setTimeout(() => { s.remove(); if (!$('paper').querySelector('.slip')) $('paperEmpty').hidden = false; }, 520); island('saved', 'Torn off', 1800); }
    else s.style.transform = '';
    dy = 0;
  };
  s.addEventListener('pointerup', end); s.addEventListener('pointercancel', end);
}

async function confirmSave() {
  if (!pending || !pending.entries || busy) return;
  busy = true; setBusy(true);
  const d = await api('/api/entries', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ entries: pending.entries, by: $('by').value }) });
  busy = false; setBusy(false);
  if (d && d.records) {
    d.records.forEach((r, i) => printSlip(r, i * 1200));
    trace(4, null);
    bubble(d.records.length > 1 ? `Printed ${d.records.length} slips. Tear them off when done.` : 'Printed. Tear it off when you are done.', 'bot');
    island('saved', 'Printed', 2500);
    say('Saved.', 'en-IN');
    pending = null; $('confirmRow').hidden = true;
  } else if (d !== null) {
    bubble('Could not save. Please try again.', 'bot');
    island('idle', 'Not saved', 2500);
  }
}
function cancel() {
  pending = null; $('confirmRow').hidden = true;
  bubble('Cancelled. Nothing was saved.', 'bot');
  trace(-1, null); island('idle', 'Cancelled', 1800);
}

// ---------- listening ----------
const MIC_ERRORS = {
  'not-allowed': 'The microphone is blocked. Allow it in the address bar, or type instead.',
  'service-not-allowed': 'Speech recognition is not allowed here. Type instead.',
  'audio-capture': 'No microphone found. Plug one in, or type instead.',
  'network': 'Speech recognition needs internet. Type instead, it works offline.',
  'no-speech': 'I heard nothing. Press the mic and try again.',
  'language-not-supported': 'This language is not supported by your browser. Switch to English or type.',
};
function listen() {
  if (!rec) { $('typed').focus(); return; }
  if (listening) return;
  speechSynthesis && speechSynthesis.cancel();
  rec.lang = langCode(); rec.interimResults = false; rec.maxAlternatives = 3;
  rec.onresult = (e) => {
    // pick the alternative that parses best: the first one is usually right, so keep it simple
    handleText(e.results[0][0].transcript, true);
  };
  rec.onerror = (e) => {
    if (e.error === 'aborted') return;
    voiceMode = false;
    bubble(MIC_ERRORS[e.error] || ('Mic problem (' + e.error + '). You can type instead.'), 'bot');
    island('idle', e.error === 'no-speech' ? 'Heard nothing' : 'Mic problem', 3000);
  };
  rec.onend = () => { listening = false; $('mic').classList.remove('rec'); $('led').classList.remove('on'); if ($('island').dataset.s === 'listening') island('idle', 'Ready'); };
  try {
    listening = true; $('mic').classList.add('rec'); $('led').classList.add('on');
    island('listening', 'Listening...');
    rec.start();
  } catch (e) { listening = false; $('mic').classList.remove('rec'); $('led').classList.remove('on'); }
}
$('send').onclick = () => { handleText($('typed').value, false); $('typed').value = ''; };
$('typed').onkeydown = (e) => { if (e.key === 'Enter') $('send').click(); };
$('yes').onclick = confirmSave;
$('no').onclick = cancel;
$('mic').onclick = () => {
  if (!rec) { bubble('This browser has no speech recognition. Use Chrome or Edge, or type below.', 'bot'); $('typed').focus(); return; }
  if (listening) { rec.stop(); return; }
  listen();
};

// ---------- manager page ----------
function tween(el, to, ms) {
  if (reduce || to === 0) { el.textContent = to; return; }
  const t0 = performance.now();
  (function f(t) { const k = Math.min(1, (t - t0) / ms); el.textContent = Math.round(to * k); if (k < 1) requestAnimationFrame(f); })(t0);
}
let viewDate = '';
async function refresh() {
  const d = await api('/api/dashboard' + (viewDate ? '?date=' + viewDate : ''));
  if (!d) return;
  viewDate = d.isToday ? '' : d.date;
  $('dateLine').textContent = new Date(d.date + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
  $('datePick').value = d.date;
  $('pdf').href = '/api/report.pdf?date=' + d.date;
  $('limit').value = d.settings.fridgeLimit; $('limitFz').value = d.settings.freezerLimit; $('limitCk').value = d.settings.cookLimit;

  const req = d.checklist.filter((c) => !c.optional);
  const doneReq = req.filter((c) => c.done).length;
  $('gRing').style.setProperty('--p', req.length ? Math.round((doneReq / req.length) * 100) : 0);
  $('gTot').textContent = req.length;
  tween($('gNum'), doneReq, 700);

  const fr = d.entries.filter((e) => e.type === 'fridge_temp' && e.fields.appliance !== 'Freezer').pop();
  const lim = d.settings.fridgeLimit, lo = -20, hi = 20;
  const pos = (v) => Math.max(0, Math.min(100, ((v - lo) / (hi - lo)) * 100));
  $('tubeLimit').style.bottom = pos(lim) + '%';
  const fill = $('tubeFill');
  fill.classList.toggle('hot', !!fr && fr.fields.temperature > lim);
  setTimeout(() => { fill.style.height = (fr ? pos(fr.fields.temperature) : 0) + '%'; }, 60);
  $('tubeVal').textContent = fr ? fr.fields.temperature + '\u00b0C' : '\u2014';

  $('stamps').innerHTML = d.checklist.map((c, i) => {
    const cls = c.done ? 'done' : c.optional ? 'opt' : 'miss';
    const tag = c.done ? 'DONE' : c.optional ? 'OPTIONAL' : 'MISSED';
    return `<li class="${cls}"><span>${esc(c.label)}</span><span class="st" style="animation-delay:${i * 120}ms">${tag}</span></li>`;
  }).join('');

  const total = Math.max(1, d.entries.length);
  $('shares').innerHTML = d.checklist.map((c) => {
    return `<div class="share"><span>${esc(c.label.split(' ')[0])}</span><div class="trk"><i data-w="${Math.round((c.count / total) * 100)}"></i></div><span>${c.count}</span></div>`;
  }).join('');
  setTimeout(() => document.querySelectorAll('.share i').forEach((i) => { i.style.width = i.dataset.w + '%'; }), 80);

  $('tickets').innerHTML = d.entries.length
    ? d.entries.slice().reverse().map((e, i) => `<div class="tk" style="animation-delay:${i * 110}ms"><div class="slip">${slipHtml(e)}<div class="code"></div></div></div>`).join('')
    : '<p class="empty">Nothing on the rail for this day.</p>';
}
$('datePick').onchange = () => { viewDate = $('datePick').value; refresh(); };
$('saveLimit').onclick = async () => {
  const r = await fetch('/api/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fridgeLimit: $('limit').value, freezerLimit: $('limitFz').value, cookLimit: $('limitCk').value }) });
  if (!r.ok) { const e = await r.json().catch(() => ({})); island('idle', e.error || 'Not saved', 3000); }
  refresh();
};

// ---------- marquee ----------
const WORDS = ['doodh', '\u0926\u0942\u0927', 'fridge', '\u092b\u094d\u0930\u093f\u091c', 'saaf', '\u0938\u093e\u092b', 'paneer', '\u092a\u0928\u0940\u0930', 'temperature', '\u0924\u093e\u092a\u092e\u093e\u0928', 'delivery', 'floor', '\u092b\u0930\u094d\u0936', 'chawal', '\u091a\u093e\u0935\u0932'];
$('marq').innerHTML = WORDS.concat(WORDS).map((w) => `<span>${w} \u2022</span>`).join('');

// ---------- headline word reveal ----------
function revealWords() {
  if (reduce) return;
  document.querySelectorAll('.page:not([hidden]) .mega').forEach((h) => {
    if (h.dataset.done) return; h.dataset.done = 1;
    let i = 0;
    h.querySelectorAll('.ln').forEach((ln) => {
      const words = ln.textContent.split(/\s+/).filter(Boolean);
      ln.innerHTML = words.map((w) => `<span class="word" style="animation-delay:${100 + (i++) * 90}ms">${esc(w)}</span>`).join(' ');
    });
  });
}

// ---------- sand (particles that drift, flee the pointer, and gather into the printer) ----------
let gatherUntil = 0;
function gather() { gatherUntil = performance.now() + 1700; }
(function sand() {
  const cv = $('sand');
  if (!cv || reduce) return;
  const ctx = cv.getContext('2d');
  let W, H, parts = [];
  const mk = () => ({ x: Math.random() * W, y: Math.random() * H, r: Math.random() * 2 + .8, a: Math.random() * 6.28, s: Math.random() * .5 + .15, c: Math.random() < .25 });
  function size() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    W = innerWidth; H = innerHeight; cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    parts = Array.from({ length: W < 700 ? 70 : 160 }, mk);
  }
  size(); addEventListener('resize', size);
  let running = true;
  document.addEventListener('visibilitychange', () => { running = !document.hidden; if (running) loop(); });
  function loop() {
    if (!running) return;
    ctx.clearRect(0, 0, W, H);
    const now = performance.now(), gathering = now < gatherUntil;
    const slot = document.querySelector('.pr-slot');
    const sr = slot && !slot.closest('[hidden]') ? slot.getBoundingClientRect() : null;
    for (const p of parts) {
      if (gathering && sr) {
        p.x += (sr.left + sr.width / 2 - p.x) * .06; p.y += (sr.top - p.y) * .06;
      } else {
        p.a += (Math.random() - .5) * .08;
        p.x += Math.cos(p.a) * p.s; p.y += Math.sin(p.a) * p.s - .1;
        const dx = p.x - mouse.x, dy = p.y - mouse.y, d2 = dx * dx + dy * dy;
        if (d2 < 16000) { const d = Math.sqrt(d2) || 1, f = (1 - d2 / 16000) * 3; p.x += dx / d * f; p.y += dy / d * f; }
        if (p.x < -5) p.x = W + 5; if (p.x > W + 5) p.x = -5; if (p.y < -5) p.y = H + 5; if (p.y > H + 5) p.y = -5;
      }
      ctx.fillStyle = p.c ? 'rgba(255,122,70,.75)' : 'rgba(242,237,228,.35)';
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.28); ctx.fill();
    }
    requestAnimationFrame(loop);
  }
  loop();
})();

// ---------- cursor ----------
if (fine && !reduce) {
  document.body.classList.add('cur');
  const dot = $('curDot'), ring = $('curRing');
  let rx = 0, ry = 0;
  addEventListener('mousemove', (e) => {
    mouse.x = e.clientX; mouse.y = e.clientY;
    dot.style.transform = `translate(${e.clientX}px,${e.clientY}px)`;
    ring.classList.toggle('big', !!e.target.closest('button,a,input,select,.slip'));
  });
  (function follow() { rx += (mouse.x - rx) * .2; ry += (mouse.y - ry) * .2; ring.style.transform = `translate(${rx}px,${ry}px)`; requestAnimationFrame(follow); })();
}

fetch('/api/config').then((r) => r.json()).then((c) => { $('brandName').textContent = c.NAME; document.title = c.NAME + ' | ' + c.TAGLINE.toLowerCase(); });
route();

addEventListener('pointermove',(e)=>{document.body.style.setProperty('--mx',e.clientX+'px');document.body.style.setProperty('--my',e.clientY+'px');});
