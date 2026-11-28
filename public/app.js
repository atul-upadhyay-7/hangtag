const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let pending = null; // { entry, ask } waiting for an answer, or { entry, confirm:true }
let listening = false;

// ---- pages ----
function route() {
  const p = (location.hash.replace('#/', '') || 'log');
  const page = ['log', 'today', 'about'].includes(p) ? p : 'log';
  ['log', 'today', 'about'].forEach((n) => { $('p-' + n).hidden = n !== page; });
  document.querySelectorAll('[data-p]').forEach((a) => a.classList.toggle('on', a.dataset.p === page));
  if (page === 'today') refresh();
}
window.addEventListener('hashchange', route);

// ---- speech ----
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const rec = SR ? new SR() : null;
$('support').textContent = SR
  ? 'Voice uses your browser speech recognition. It needs internet and microphone permission.'
  : 'This browser has no speech recognition. Use Chrome or Edge for voice. Typing works the same.';

function say(text, lang) {
  if (!('speechSynthesis' in window)) return;
  const u = new SpeechSynthesisUtterance(text);
  u.lang = lang;
  speechSynthesis.cancel();
  speechSynthesis.speak(u);
}
function bubble(text, who) {
  const d = document.createElement('div');
  d.className = 'msg ' + who;
  d.textContent = text;
  $('chat').appendChild(d);
  $('chat').scrollTop = $('chat').scrollHeight;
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
  const body = { text, lang: shortLang(), pending: pending && pending.ask ? pending : null };
  const r = await fetch('/api/parse', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  show(await r.json());
}

function show(d) {
  bubble(d.say, 'bot');
  if (d.status === 'missing') {
    pending = { entry: d.entry, ask: d.ask };
    $('confirmRow').hidden = true;
    say(d.say, langCode());
  } else if (d.status === 'confirm') {
    pending = { entry: d.entry, confirm: true };
    $('confirmRow').hidden = false;
    say(d.say, 'en-IN');
  } else {
    pending = null;
    $('confirmRow').hidden = true;
    say(d.say, langCode());
  }
}

async function confirmSave() {
  if (!pending || !pending.entry) return;
  const r = await fetch('/api/entries', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ entry: pending.entry, by: $('by').value }) });
  const msg = r.ok ? 'Saved. It is on today\'s record.' : 'Could not save. Please try again.';
  bubble(msg, 'bot');
  say(msg, 'en-IN');
  pending = null;
  $('confirmRow').hidden = true;
}
function cancel() {
  pending = null;
  $('confirmRow').hidden = true;
  bubble('Cancelled. Nothing was saved.', 'bot');
}

$('send').onclick = () => { handleText($('typed').value); $('typed').value = ''; };
$('typed').onkeydown = (e) => { if (e.key === 'Enter') $('send').click(); };
$('yes').onclick = confirmSave;
$('no').onclick = cancel;

$('mic').onclick = () => {
  if (!rec) { $('typed').focus(); return; }
  if (listening) { rec.stop(); return; }
  rec.lang = langCode();
  rec.interimResults = false;
  rec.onresult = (e) => handleText(e.results[0][0].transcript);
  rec.onerror = (e) => bubble('Mic problem (' + e.error + '). You can type instead.', 'bot');
  rec.onend = () => { listening = false; $('mic').classList.remove('rec'); };
  listening = true;
  $('mic').classList.add('rec');
  rec.start();
};

// ---- manager page ----
function countUp(el, to) {
  if (matchMedia('(prefers-reduced-motion:reduce)').matches || to === 0) { el.textContent = to; return; }
  let i = 0;
  const t = setInterval(() => { i++; el.textContent = i; if (i >= to) clearInterval(t); }, 60);
}

async function refresh() {
  const d = await (await fetch('/api/dashboard')).json();
  $('dateLine').textContent = new Date(d.date + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' });
  $('limit').value = d.settings.fridgeLimit;
  $('checks').innerHTML = d.checklist.map((c) => {
    const cls = c.done ? 'done' : c.optional ? 'opt' : 'miss';
    const tag = c.done ? 'Done' : c.optional ? 'Optional' : 'Missed so far';
    return `<div class="check ${cls}"><span class="s">${tag}</span><div class="n" data-n="${c.count}">0</div><div class="l">${esc(c.label)}</div></div>`;
  }).join('');
  document.querySelectorAll('.check .n').forEach((el) => countUp(el, Number(el.dataset.n)));
  $('slips').innerHTML = d.entries.length
    ? d.entries.slice().reverse().map((e, i) => `<div class="slip" style="animation-delay:${i * 60}ms"><div class="t"><span>${esc(e.time)}</span><span>${esc(e.type.replace('_', ' '))}</span></div><div class="b">${esc(e.summary)}</div><div class="by">by ${esc(e.by)}</div>${e.flag ? `<div class="fl">${esc(e.flag)}</div>` : ''}</div>`).join('')
    : '<p class="empty">Nothing recorded yet today. Records appear here as the cook confirms them.</p>';
}

$('saveLimit').onclick = async () => {
  await fetch('/api/settings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ fridgeLimit: $('limit').value }) });
  refresh();
};

fetch('/api/config').then((r) => r.json()).then((c) => { $('brandName').textContent = c.NAME; document.title = c.NAME + ' · ' + c.TAGLINE.toLowerCase(); });
route();
