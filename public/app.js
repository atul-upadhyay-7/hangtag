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
    $('trRows').innerHTML = rows.map((r, i) => `<tr class="row" style="animation-delay:${i * 90}ms"><td>${esc(r[0])}</td><td>${esc(r[1])}</td></tr>`).join('');
  }
}
function entryRows(raw, entry) {
  const rows = [['HEARD', '"' + raw + '"']];
  if (entry && entry.type) {
    rows.push(['TYPE', entry.type.replace('_', ' ')]);
    Object.entries(entry.fields).forEach(([k, v]) => rows.push([k.toUpperCase(), String(v)]));
  } else rows.push(['TYPE', 'not recognised']);
  return rows;
}

// ---------- speech ----------
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const rec = SR ? new SR() : null;
$('support').textContent = SR
  ? 'Voice uses your browser speech recognition. Needs internet and microphone permission.'
  : 'No speech recognition in this browser. Use Chrome or Edge for voice. Typing works the same.';
function say(text, lang) {
  if (!('speechSynthesis' in window)) return;
  const u = new SpeechSynthesisUtterance(text); u.lang = lang;
  speechSynthesis.cancel(); speechSynthesis.speak(u);
}
function bubble(text, who) {
  const d = document.createElement('div');
  d.className = 'msg ' + who; d.textContent = text;
  $('chat').appendChild(d); $('chat').scrollTop = $('chat').scrollHeight;
}
const langCode = () => $('lang').value;
const shortLang = () => (langCode().startsWith('hi') ? 'hi' : 'en');

async function handleText(text) {
  text = (text || '').trim();
  if (!text) return;
  bubble(text, 'me');
  if (pending && pending.confirm) {
    const t = text.toLowerCase();
    if (/^(yes|yeah|haan|han|ha|correct|sahi|theek|हां|हाँ|सही|ठीक)/.test(t)) return confirmSave();
    if (/^(no|nahi|nahin|cancel|नहीं|नही)/.test(t)) return cancel();
  }
  island('thinking', 'Reading it...');
  trace(0, [['HEARD', '"' + text + '"']]);
  const body = { text, lang: shortLang(), pending: pending && pending.ask ? pending : null };
  const r = await fetch('/api/parse', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  show(await r.json(), text);
}

function show(d, raw) {
  bubble(d.say, 'bot');
  const rows = entryRows(raw, d.entry);
  if (d.status === 'missing') {
    pending = { entry: d.entry, ask: d.ask };
    $('confirmRow').hidden = true;
    trace(2, rows.concat([['MISSING', d.ask.toUpperCase()]]), 2);
    island('ask', 'Need the ' + d.ask);
    say(d.say, langCode());
  } else if (d.status === 'confirm') {
    pending = { entry: d.entry, confirm: true };
    $('confirmRow').hidden = false;
    trace(3, rows);
    island('ask', 'Confirm to print');
    say(d.say, 'en-IN');
  } else {
    pending = null;
    $('confirmRow').hidden = true;
    trace(1, rows, 1);
    island('idle', 'Say it again', 2500);
    say(d.say, langCode());
  }
}

// ---------- printer ----------
function slipHtml(r) {
  return `<div class="t"><span>${esc(r.time)}</span><span>${esc(r.type.replace('_', ' '))}</span></div><div class="b">${esc(r.summary)}</div><div class="by">by ${esc(r.by)}</div>${r.flag ? `<div class="fl">${esc(r.flag)}</div>` : ''}`;
}
function printSlip(r) {
  $('paperEmpty').hidden = true;
  const prn = document.querySelector('.printer');
  prn.classList.add('busy'); setTimeout(() => prn.classList.remove('busy'), 1700);
  const s = document.createElement('div');
  s.className = 'slip print';
  s.innerHTML = slipHtml(r) + '<div class="code"></div><div class="tear">pull down to tear off</div>';
  $('paper').prepend(s);
  gather(); // sand flies into the printer slot
  // drag down to tear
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
  if (!pending || !pending.entry) return;
  const r = await fetch('/api/entries', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ entry: pending.entry, by: $('by').value }) });
  if (r.ok) {
    const rec2 = await r.json();
    printSlip(rec2);
    trace(4, null);
    bubble('Printed. Tear it off when you are done.', 'bot');
    island('saved', 'Printed', 2500);
    say('Saved.', 'en-IN');
  } else {
    bubble('Could not save. Please try again.', 'bot');
    island('idle', 'Not saved', 2500);
  }
  pending = null; $('confirmRow').hidden = true;
}
function cancel() {
  pending = null; $('confirmRow').hidden = true;
  bubble('Cancelled. Nothing was saved.', 'bot');
  trace(-1, null); island('idle', 'Cancelled', 1800);
}

$('send').onclick = () => { handleText($('typed').value); $('typed').value = ''; };
$('typed').onkeydown = (e) => { if (e.key === 'Enter') $('send').click(); };
$('yes').onclick = confirmSave;
$('no').onclick = cancel;
$('mic').onclick = () => {
  if (!rec) { $('typed').focus(); return; }
  if (listening) { rec.stop(); return; }
  rec.lang = langCode(); rec.interimResults = false;
  rec.onresult = (e) => handleText(e.results[0][0].transcript);
  rec.onerror = (e) => { bubble('Mic problem (' + e.error + '). You can type instead.', 'bot'); island('idle', 'Mic problem', 2500); };
  rec.onend = () => { listening = false; $('mic').classList.remove('rec'); $('led').classList.remove('on'); if ($('island').dataset.s === 'listening') island('idle', 'Ready'); };
  listening = true; $('mic').classList.add('rec'); $('led').classList.add('on');
  island('listening', 'Listening...');
  rec.start();
};

// ---------- manager page ----------
function tween(el, to, ms, fmt) {
  if (reduce || to === 0) { el.textContent = fmt ? fmt(to) : to; return; }
  const t0 = performance.now();
  (function f(t) { const k = Math.min(1, (t - t0) / ms); el.textContent = fmt ? fmt(to * k) : Math.round(to * k); if (k < 1) requestAnimationFrame(f); })(t0);
}

async function refresh() {
  const d = await (await fetch('/api/dashboard')).json();
  $('dateLine').textContent = new Date(d.date + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
  $('limit').value = d.settings.fridgeLimit;

  const req = d.checklist.filter((c) => !c.optional);
  const doneReq = req.filter((c) => c.done).length;
  const pct = req.length ? Math.round((doneReq / req.length) * 100) : 0;
  $('gRing').style.setProperty('--p', pct);
  $('gTot').textContent = req.length;
  tween($('gNum'), doneReq, 700);

  const fr = d.entries.filter((e) => e.type === 'fridge_temp').pop();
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
    return `<li class="${cls}"><span>${esc(c.label)}</span><span class="st" style="animation-delay:${i * 150}ms">${tag}</span></li>`;
  }).join('');

  const types = [['delivery', 'Deliveries'], ['fridge_temp', 'Fridge'], ['cleaning', 'Cleaning']];
  const total = Math.max(1, d.entries.length);
  $('shares').innerHTML = types.map(([k, l]) => {
    const n = d.entries.filter((e) => e.type === k).length;
    return `<div class="share"><span>${l}</span><div class="trk"><i data-w="${Math.round((n / total) * 100)}"></i></div><span>${n}</span></div>`;
  }).join('');
  setTimeout(() => document.querySelectorAll('.share i').forEach((i) => { i.style.width = i.dataset.w + '%'; }), 80);

  $('tickets').innerHTML = d.entries.length
    ? d.entries.slice().reverse().map((e, i) => `<div class="tk" style="animation-delay:${i * 110}ms"><div class="slip">${slipHtml(e)}<div class="code"></div></div></div>`).join('')
    : '<p class="empty">Nothing on the rail yet. Confirmed slips hang here.</p>';
}
$('saveLimit').onclick = async () => {
  await fetch('/api/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fridgeLimit: $('limit').value }) });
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
      ctx.fillStyle = p.c ? 'rgba(255,243,220,.85)' : 'rgba(27,15,43,.55)';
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
