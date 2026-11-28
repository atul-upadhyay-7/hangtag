const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const reduce = matchMedia('(prefers-reduced-motion:reduce)').matches;
const gsap = window.gsap;
if (gsap) { gsap.registerPlugin(ScrollTrigger, SplitText, CustomEase); ScrollTrigger.config({ ignoreMobileResize: true }); gsap.ticker.lagSmoothing(0); }
const TITLE = { delivery: 'Delivery', fridge_temp: 'Temperature', cooking_temp: 'Cooked temp', cleaning: 'Cleaning', handwash: 'Hand wash', pest_check: 'Pest check', discard: 'Discarded', staff_health: 'Staff health', oil_change: 'Oil change' };
const QUICK = [['fridge_temp', 'Temperature'], ['cleaning', 'Cleaning'], ['handwash', 'Hand wash'], ['delivery', 'Delivery'], ['cooking_temp', 'Cooked temp'], ['pest_check', 'Pest check'], ['discard', 'Discarded'], ['staff_health', 'Staff health'], ['oil_change', 'Oil change']];

let pending = null, busy = false, listening = false, voiceMode = false, failStreak = 0, state = 'idle', entriesToday = [], isToday = true;

// ================= motion =================
if (gsap) { CustomEase.create('kitchen', 'M0,0 C0.7,0 0.2,1 1,1'); gsap.ticker.lagSmoothing(0); }
function toast(t) { const d = document.createElement('div'); d.className = 'toast'; d.textContent = t; document.body.appendChild(d); gsap ? gsap.fromTo(d, { y: 30, opacity: 0 }, { y: 0, opacity: 1, duration: .5, ease: 'kitchen' }) : 0; setTimeout(() => d.remove(), 2200); }

let storyTL = null;
let firstRefresh = Promise.resolve();
function initStory() {
  const seen = sessionStorage.getItem('vl-seen') === '1';
  if (reduce || !gsap || seen || location.hash === '#station' || location.hash === '#report') { document.body.classList.add('skip'); window.Rail && (Rail.pose.p = 1); return; }
  document.body.classList.remove('skip');
  window.scrollTo(0, 0);
  const beats = [...document.querySelectorAll('.beat')];
  beats.forEach((b) => { const h = b.querySelector('h1'); b._split = SplitText.create(h, { type: 'words,chars', wordsClass: 'wd', charsClass: 'ch' }); });
  Rail.pose.p = 0;
  storyTL = gsap.timeline({ defaults: { ease: 'kitchen' }, scrollTrigger: { trigger: '#story', start: 'top top', end: '+=230%', pin: '.pin', pinSpacing: true, anticipatePin: 1, scrub: 0.3, onUpdate: (st) => {
    const b = Math.min(3, Math.floor(st.progress * 4));
    if (b !== storyTL._n) { storyTL._n = b; $('idxNum').textContent = '0' + (b + 1); } $('idxBar').style.transform = 'scaleY(' + st.progress.toFixed(3) + ')';
    if (b !== storyTL._b) { storyTL._b = b; if (b === 3) Rail.impulse(1.1); if (b === 1) Rail.impulse(0.5); }
    const cu = st.progress > 0.04 ? 0 : 1; if (cu !== storyTL._c) { storyTL._c = cu; $('cue').style.opacity = cu; }
  }, onLeave: () => sessionStorage.setItem('vl-seen', '1') } });
  beats.forEach((b, i) => {
    const t = i; const ch = b._split.chars;
    storyTL.set(b, { opacity: 1 }, t);
    storyTL.from(ch, { yPercent: 115, rotate: 6, duration: .45, stagger: .02 }, t + .2);
    storyTL.from(b.querySelectorAll('p'), { y: 24, opacity: 0, duration: .45, stagger: .1 }, t + .2);
    if (i < 3) { storyTL.to(ch, { yPercent: -60, opacity: 0, rotate: -5, duration: .2, stagger: .006, ease: 'power3.in' }, t + .5); storyTL.to(b.querySelectorAll('p'), { opacity: 0, y: -16, duration: .2 }, t + .5); storyTL.set(b, { opacity: 0 }, t + .8); }
  });
  storyTL.to(Rail.pose, { p: 1, duration: 4, ease: 'none' }, 0);
}
window.addEventListener('rail-ready', async () => { await firstRefresh; Rail.setTickets(railList()); initStory(); }, { once: true });
$('replay').onclick = () => { sessionStorage.removeItem('vl-seen'); history.scrollRestoration = 'manual'; window.scrollTo(0, 0); history.replaceState(null, '', location.pathname); location.reload(); };

function revealOnScroll() {
  if (reduce || !gsap) return;
  gsap.from('#report .big', { y: 80, opacity: 0, duration: 1, ease: 'kitchen', scrollTrigger: { trigger: '#report', start: 'top 70%' } });
  gsap.utils.toArray('#tiles li').forEach((li, i) => gsap.from(li, { y: 30, opacity: 0, duration: .7, delay: i * .06, ease: 'kitchen', scrollTrigger: { trigger: '#tiles', start: 'top 80%' } }));
}
// canvas only takes the pointer while it is on screen
function railPointer() {
  const r = $('report').getBoundingClientRect().top;
  $('gl').style.pointerEvents = r < innerHeight * 0.4 ? 'none' : 'auto';
}
addEventListener('scroll', railPointer, { passive: true }); railPointer();
document.querySelectorAll('[data-nav]').forEach((a) => a.addEventListener('click', (e) => {
  e.preventDefault(); sessionStorage.setItem('vl-seen', '1');
  const tg = document.getElementById(a.dataset.nav);
  if (storyTL) { storyTL.scrollTrigger.kill(); storyTL.kill(); storyTL = null; document.body.classList.add('skip'); window.Rail && (Rail.pose.p = 1); ScrollTrigger.refresh(); }
  window.scrollTo({ top: tg.getBoundingClientRect().top + scrollY - (a.dataset.nav === 'station' ? 0 : 0), behavior: reduce ? 'auto' : 'smooth' });
}));

// ================= voice ribbon =================
const cv = $('ribbon'), cx = cv.getContext('2d'); let ph = 0;
function fit() { const r = cv.getBoundingClientRect(), d = Math.min(devicePixelRatio, 2); cv.width = r.width * d; cv.height = r.height * d; cx.setTransform(d, 0, 0, d, 0, 0); }
addEventListener('resize', fit); fit();
function ribbon() {
  const w = cv.clientWidth, h = cv.clientHeight; cx.clearRect(0, 0, w, h); ph += 0.035;
  const amp = state === 'listening' ? 1 : state === 'thinking' ? 0.55 : state === 'ask' ? 0.3 : 0.09;
  const col = state === 'listening' ? '#121211' : '#ece6d8';
  for (let k = 0; k < 4; k++) {
    cx.beginPath(); cx.lineWidth = k === 0 ? 2 : 1; cx.strokeStyle = col; cx.globalAlpha = k === 0 ? 1 : 0.55 - k * 0.12;
    for (let x = 0; x <= w; x += 3) {
      const u = x / w, env = Math.sin(u * Math.PI);
      const mod = state === 'listening' ? (Math.sin(ph * 7 + k) * .5 + 1) : 1;
      const y = h / 2 + Math.sin(u * 9 + ph * (2 + k * .6) + k) * (h * .34) * amp * env * mod + Math.sin(u * 23 - ph * 3) * (h * .08) * amp * env;
      x ? cx.lineTo(x, y) : cx.moveTo(x, y);
    }
    cx.stroke();
  }
  cx.globalAlpha = 1;
  if (!document.hidden) requestAnimationFrame(ribbon);
}
if (!reduce) ribbon(); document.addEventListener('visibilitychange', () => { if (!document.hidden && !reduce) ribbon(); });
function setState(s, text) { state = s; $('mic').dataset.s = s; $('statusText').textContent = text; }
// magnetic bar
if (gsap && matchMedia('(pointer:fine)').matches) {
  const qx = gsap.quickTo('#mic', 'x', { duration: .5, ease: 'power3' }), qy = gsap.quickTo('#mic', 'y', { duration: .5, ease: 'power3' });
  $('mic').addEventListener('pointermove', (e) => { const r = $('mic').getBoundingClientRect(); qx((e.clientX - r.left - r.width / 2) * 0.03); qy((e.clientY - r.top - r.height / 2) * 0.12); });
  $('mic').addEventListener('pointerleave', () => { qx(0); qy(0); });
}

function heard(text, live, entries) {
  if (/^[\d.,\s-]+$/.test(String(text||"").trim())) return;
  const h = $('heard'); let html = esc(text);
  if (entries && entries.length) {
    const vals = new Set(); entries.forEach((e) => Object.values(e.fields).forEach((v) => { const s = String(v); if (s.length > 1 || /\d/.test(s)) vals.add(s.toLowerCase()); }));
    [...vals].sort((a, b) => b.length - a.length).forEach((v) => { html = html.replace(new RegExp('(^|[^\\w>])(' + v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')(?![\\w<])', 'i'), '$1<mark>$2</mark>'); });
  }
  h.innerHTML = html; h.classList.toggle('live', !!live);
  if (gsap && !reduce) gsap.fromTo(h, { y: 14, opacity: 0.2 }, { y: 0, opacity: 1, duration: .45, ease: 'kitchen' });
}

// ================= speech =================
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const rec = SR ? new SR() : null;
$('support').textContent = !SR ? 'This browser has no speech recognition. Use Chrome or Edge for voice. Typing and the quick buttons work the same.'
  : (!window.isSecureContext ? 'Voice only works on https or localhost. Typing still works.' : '');
const langCode = () => $('lang').value, shortLang = () => (langCode().startsWith('hi') ? 'hi' : 'en');
const YES = /^\s*(yes|yeah|yep|haan|han|ha|ji|correct|sahi|theek|ok|okay|save|हां|हाँ|हा|जी|सही|ठीक)/i;
const NO = /^\s*(no|nope|nahi|nahin|nhi|cancel|galat|नहीं|नही|गलत)/i;
function say(text, lang) {
  return new Promise((resolve) => {
    if (!('speechSynthesis' in window)) return resolve();
    const u = new SpeechSynthesisUtterance(text); u.lang = lang; let done = false; const fin = () => { if (!done) { done = true; resolve(); } };
    u.onend = fin; u.onerror = fin; setTimeout(fin, Math.min(9000, 1500 + text.length * 70)); speechSynthesis.cancel(); speechSynthesis.speak(u);
  });
}
const MIC_ERRORS = {
  'not-allowed': 'The microphone is blocked. Allow it in the address bar, or use the quick buttons and the typing box.',
  'service-not-allowed': 'Speech recognition is not allowed here. Type or use the quick buttons.',
  'audio-capture': 'No microphone found. Type or use the quick buttons.',
  'network': 'Speech recognition needs internet. Typing and quick buttons work offline.',
  'no-speech': 'I heard nothing. Tap the bar and try again.',
  'language-not-supported': 'This language is not supported by your browser. Switch to English or type.',
};
function listen() {
  if (!rec || listening) { if (!rec) $('typed').focus(); return; }
  window.speechSynthesis && speechSynthesis.cancel();
  rec.lang = langCode(); rec.interimResults = true; rec.maxAlternatives = 3; let fin = '', alts = [];
  listen.retried = listen.retried && false;
  rec.onresult = (e) => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) { if (e.results[i].isFinal) { fin += e.results[i][0].transcript; for (let a = 1; a < e.results[i].length; a++) alts.push(e.results[i][a].transcript); } else interim += e.results[i][0].transcript; }
    if (interim) heard(interim, true);
    if (fin) { const t = fin, al = alts; fin = ''; alts = []; handleText(t, true, al); }
  };
  rec.onerror = (e) => {
    if (e.error === 'aborted') return;
    if (e.error === 'language-not-supported' && $('lang').value !== 'en-IN') { $('lang').value = 'en-IN'; $('reply').textContent = 'Hindi is not available here, switched to English.'; listening = false; return setTimeout(listen, 300); }
    if (e.error === 'no-speech' && voiceMode && !listen.retried) { listen.retried = true; listening = false; return setTimeout(listen, 200); }
    listen.retried = false; voiceMode = false; $('reply').textContent = MIC_ERRORS[e.error] || ('Mic problem (' + e.error + '). Type or use the quick buttons.'); setState('idle', e.error === 'no-speech' ? 'Heard nothing' : 'Mic problem'); };
  rec.onend = () => { listening = false; if (state === 'listening') setState('idle', 'Tap to speak'); };
  clearTimeout(listen.t); listen.t = setTimeout(() => { if (listening) rec.stop(); }, 25000);
  try { listening = true; setState('listening', 'Listening'); rec.start(); } catch (e) { listening = false; setState('idle', 'Tap to speak'); }
}
$('mic').onclick = () => {
  if (!rec) { $('reply').textContent = 'No speech recognition in this browser. Use Chrome or Edge, or type below, or use the quick buttons.'; $('typed').focus(); return; }
  if (listening) { rec.stop(); return; } listen();
};

// ================= api + flow =================
async function api(path, opts) {
  try { const r = await fetch(path, opts); if (r.status === 401) { showAuth('Your session ended. Sign in again.'); return null; } if (!r.ok) { const e = await r.json().catch(() => ({})); throw new Error(e.error || ('http ' + r.status)); } return await r.json(); }
  catch (e) { $('reply').textContent = 'Cannot reach the server. Check that the app is still running, then try again.'; setState('idle', 'Offline'); return null; }
}
const post = (b) => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) });
const lock = (b) => { busy = b; $('send').disabled = b; $('yes').disabled = b; };

async function handleText(text, fromVoice, alts) {
  text = (text || '').trim(); if (!text || busy) return;
  voiceMode = !!fromVoice; heard(text, true);
  if (pending && pending.confirm) { if (YES.test(text)) return confirmSave(); if (NO.test(text)) return discard(); }
  lock(true); setState('thinking', 'Reading');
  const d = await api('/api/parse', post({ text, lang: shortLang(), alts: alts || [], pending: pending && pending.ask ? pending : null }));
  lock(false);
  if (d) await show(d, text);
}
async function show(d, raw) {
  $('reply').textContent = d.say;
  if (d.status === 'missing') {
    pending = { entries: d.entries, unrecognised: d.unrecognised, index: d.index, ask: d.ask };
    heard(raw, false, d.entries); renderDeck(true); setState('ask', 'Need the ' + d.ask); failStreak = 0;
    if (d.ask === 'temperature' || d.ask === 'quantity') openStepper(d);
    await say(d.say, langCode()); if (voiceMode) listen();
  } else if (d.status === 'confirm') {
    pending = { entries: d.entries, confirm: true }; closeSheet(); heard(raw, false, d.entries); renderDeck(false); setState('ask', 'Say yes to save'); failStreak = 0;
    await say(d.say, 'en-IN'); if (voiceMode) listen();
  } else {
    pending = null; renderDeck(false, true); failStreak++; setState('idle', 'Say it again');
    if (failStreak >= 2) $('reply').textContent = 'Still not clear. Try short phrases like "fridge 4 degree", or use a quick button.';
    await say(d.say, langCode());
  }
}
function renderDeck(asking, hide) {
  const deck = $('deck'), was = deck.hidden;
  if (hide || !pending || !(pending.entries || []).length) { deck.hidden = true; return; }
  deck.hidden = false;
  const es = pending.entries;
  $('deckTitle').textContent = asking ? 'Missing' : (es.length > 1 ? es.length + ' heard' : 'Check');
  $('cards').innerHTML = es.map((e, i) => `<li><span class="n">${String(i + 1).padStart(2, '0')}</span><div><span class="t">${esc(TITLE[e.type] || e.type)}</span><span class="d">${esc(Object.values(e.fields).join(' · '))}</span>${e.flag ? `<span class="fl">${esc(e.flag)}</span>` : ''}</div>${asking ? '<span></span>' : `<button class="rm" data-i="${i}" aria-label="Remove">&times;</button>`}</li>`).join('')
    + ((pending.unrecognised || []).length ? `<li><span></span><div class="miss">Not recorded: ${esc(pending.unrecognised.join(', '))}</div><span></span></li>` : '');
  $('yesN').textContent = es.length; $('yesW').textContent = es.length === 1 ? 'record' : 'records'; $('yes').hidden = !!asking;
  document.querySelectorAll('.rm').forEach((b) => { b.onclick = () => { pending.entries.splice(+b.dataset.i, 1); if (!pending.entries.length) discard(); else renderDeck(false); }; });
  if (gsap && !reduce) { if (was) gsap.from(deck, { y: 70, rotate: -1.2, opacity: 0, duration: .7, ease: 'kitchen' }); gsap.from('#cards li', { x: -26, opacity: 0, duration: .5, stagger: .08, ease: 'kitchen' }); }
}
function discard() { pending = null; $('deck').hidden = true; closeSheet(); setState('idle', 'Cancelled'); $('heard').textContent = 'Cancelled.'; $('reply').textContent = ''; setTimeout(() => { if (state === 'idle') setState('idle', 'Tap to speak'); }, 1800); }
async function confirmSave() {
  if (!pending || !pending.entries || busy) return;
  lock(true);
  const deck = $('deck');
  const out = gsap && !reduce ? gsap.to(deck, { y: -200, opacity: 0, rotate: 2, duration: .4, ease: 'power3.in' }) : null;
  const d = await api('/api/entries', post({ entries: pending.entries, by: $('by').value }));
  lock(false);
  if (out) await out;
  if (!(d && d.records) && out) { gsap.set(deck, { clearProps: 'all' }); }
  if (d && d.records) {
    pending = null;
    deck.hidden = true; gsap && gsap.set(deck, { clearProps: 'all' });
    setState('idle', 'Saved'); $('heard').textContent = d.records.length > 1 ? `${d.records.length} tickets on the rail.` : 'On the rail.'; $('reply').textContent = d.records.map((r) => r.summary).join('  ');
    say('Saved.', 'en-IN');
    await refresh(d.records.map((r) => r.id));
    setTimeout(() => { if (state === 'idle') setState('idle', 'Tap to speak'); }, 2500);
  }
}
$('yes').onclick = confirmSave; $('no').onclick = discard;
$('send').onclick = () => { const v = $('typed').value; $('typed').value = ''; handleText(v, false); };
$('typed').onkeydown = (e) => { if (e.key === 'Enter') $('send').click(); };

// ================= quick log sheet =================
function openSheet(html) { $('sheetBody').innerHTML = html; $('sheet').hidden = false; if (gsap && !reduce) { gsap.from('#sheetBody', { y: 80, duration: .5, ease: 'kitchen' }); gsap.from('#sheetBg', { opacity: 0, duration: .3 }); } }
function closeSheet() { $('sheet').hidden = true; }
$('sheetBg').onclick = closeSheet;
const stepperHtml = (title, val, extra, btn) => `<h3>${esc(title)}</h3>${extra || ''}<div class="step"><button data-d="-1" aria-label="less">&minus;</button><output id="sv">${val}</output><button data-d="1" aria-label="more">+</button></div><button class="save" id="sgo"><span>${esc(btn)}</span><i>&rarr;</i></button>`;
function wireStep(start, onGo) { let v = start; const out = $('sv'); document.querySelectorAll('.step button').forEach((b) => { b.onclick = () => { v = Math.round((v + (+b.dataset.d)) * 10) / 10; out.textContent = v; }; }); $('sgo').onclick = () => onGo(v); return (n) => { v = n; out.textContent = n; }; }
function chipsWire(id) { const w = $(id); let val = w.querySelector('.on').dataset.v; w.querySelectorAll('.chip').forEach((c) => { c.onclick = () => { w.querySelectorAll('.chip').forEach((x) => x.classList.remove('on')); c.classList.add('on'); val = c.dataset.v; }; }); return () => val; }
const chips = (id, opts) => `<div class="chips" id="${id}">${opts.map(([v, l], i) => `<button class="chip ${i === 0 ? 'on' : ''}" data-v="${esc(v)}">${esc(l)}</button>`).join('')}</div>`;
const num = (n) => (n < 0 ? 'minus ' + Math.abs(n) : String(n));
function quickLog(type) {
  closeSheet();
  if (type === 'handwash') return handleText('hand wash done', false);
  if (type === 'fridge_temp') {
    openSheet(stepperHtml('Temperature', 4, chips('ap', [['fridge', 'Fridge'], ['freezer', 'Freezer']]), 'Add reading'));
    const get = chipsWire('ap'); const set = wireStep(4, (v) => { closeSheet(); handleText(`${get()} ${num(v)} degree`, false); });
    document.querySelectorAll('#ap .chip').forEach((c) => c.addEventListener('click', () => set(c.dataset.v === 'freezer' ? -18 : 4)));
  } else if (type === 'cooking_temp') {
    openSheet(stepperHtml('Cooked temperature', 78, chips('it', [['chicken', 'Chicken'], ['rice', 'Rice'], ['dal', 'Dal'], ['paneer', 'Paneer']]), 'Add reading'));
    const get = chipsWire('it'); wireStep(78, (v) => { closeSheet(); handleText(`${get()} ${num(v)} degree`, false); });
  } else if (type === 'cleaning') {
    openSheet(`<h3>What did you clean?</h3>${chips('ar', [['kitchen', 'Kitchen'], ['floor', 'Floor'], ['counter', 'Counter'], ['utensils', 'Utensils'], ['fridge', 'Fridge'], ['sink', 'Sink']])}<button class="save" id="sgo"><span>Add cleaning</span><i>&rarr;</i></button>`);
    const get = chipsWire('ar'); $('sgo').onclick = () => { closeSheet(); handleText(`${get()} saaf kiya`, false); };
  } else if (type === 'pest_check') {
    openSheet(`<h3>Pest check</h3>${chips('pc', [['pest check done koi nahi mila', 'None found'], ['pest mila', 'Found something']])}<button class="save" id="sgo"><span>Add check</span><i>&rarr;</i></button>`);
    const get = chipsWire('pc'); $('sgo').onclick = () => { closeSheet(); handleText(get(), false); };
  } else if (type === 'discard') {
    openSheet(`<h3>What was thrown away?</h3>${chips('di', [['milk', 'Milk'], ['paneer', 'Paneer'], ['chicken', 'Chicken'], ['vegetables', 'Vegetables'], ['rice', 'Rice'], ['dal', 'Dal'], ['curd', 'Curd']])}${chips('dr', [['expired', 'Expired'], ['spoiled', 'Spoiled']])}<button class="save" id="sgo"><span>Add</span><i>&rarr;</i></button>`);
    const gi = chipsWire('di'), gr = chipsWire('dr'); $('sgo').onclick = () => { closeSheet(); handleText(`${gi()} ${gr()} discard`, false); };
  } else if (type === 'staff_health') {
    openSheet(`<h3>Staff health today</h3>${chips('sh', [['sab staff theek hai', 'Everyone fit'], ['staff ko bukhar hai', 'Someone unwell']])}<button class="save" id="sgo"><span>Add</span><i>&rarr;</i></button>`);
    const get = chipsWire('sh'); $('sgo').onclick = () => { closeSheet(); handleText(get(), false); };
  } else if (type === 'oil_change') {
    return handleText('fryer oil badla', false);
  } else if (type === 'delivery') {
    openSheet(stepperHtml('Delivery', 5, chips('dl', [['milk packet', 'Milk (packet)'], ['paneer kg', 'Paneer (kg)'], ['chicken kg', 'Chicken (kg)'], ['rice kg', 'Rice (kg)'], ['vegetables kg', 'Veg (kg)']]), 'Add delivery'));
    const get = chipsWire('dl'); wireStep(5, (v) => { closeSheet(); const [item, unit] = get().split(' '); handleText(`delivery ${item} ${v} ${unit} aaya`, false); });
  }
}
function openStepper(d) {
  const t = d.ask === 'temperature', f = (d.entries[d.index] || {}).fields || {};
  const start = t ? (f.appliance === 'Freezer' ? -18 : 4) : 1;
  openSheet(stepperHtml(t ? 'What was the temperature?' : 'How much?', start, '', 'Use this')); wireStep(start, (v) => { closeSheet(); handleText(num(v), false); });
}
$('quick').innerHTML = QUICK.map(([t, l]) => `<button data-t="${t}" type="button">${l}</button>`).join('');
document.querySelectorAll('#quick button').forEach((b) => { b.onclick = () => { if (!isToday) return toast('Switch the date to today to log'); quickLog(b.dataset.t); }; });

// ================= dashboard, report, rail =================
let viewDate = '', lastDone = {};
const SAMPLE = [
  { id: 's1', type: 'fridge_temp', time: '08:10', summary: 'Fridge temperature: 3 degrees Celsius.', by: 'Cook', sample: true, n: 1 },
  { id: 's2', type: 'delivery', time: '08:42', summary: 'Delivery: Milk, 10 packet.', by: 'Cook', sample: true, n: 2 },
  { id: 's3', type: 'handwash', time: '09:05', summary: 'Hand washing done.', by: 'Cook', sample: true, n: 3 },
];
function railList() {
  if (!entriesToday.length) return SAMPLE;
  return entriesToday.slice().reverse().map((e, i) => ({ ...e, n: entriesToday.length - i }));
}
function tween(el, to, ms) { if (reduce || !gsap) { el.textContent = to; return; } const o = { v: +el.textContent || 0 }; gsap.to(o, { v: to, duration: ms / 1000, ease: 'kitchen', onUpdate: () => { el.textContent = Math.round(o.v); } }); }
async function ensureFonts() { try { await Promise.all(['800 40px "Bricolage Grotesque"', '500 20px "JetBrains Mono"', '400 30px "Instrument Serif"'].map((f) => document.fonts.load(f))); } catch (e) { /* use fallbacks */ } }

async function loadWeek() {
  const w = await api('/api/week'); if (!w) return;
  $('week').innerHTML = w.days.map((x) => `<li class="${x.flagged ? 'wf' : ''}"><span class="wd">${new Date(x.date + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric' })}</span><span class="wn">${x.done}/${x.total}</span><span class="wt">${x.logged ? (x.flagged ? x.flagged + ' flagged' : 'no flags') : 'nothing logged'}${x.logged && x.late ? ' · ' + x.late + ' late' : ''}</span></li>`).join('');
}
async function refresh(newIds) {
  const d = await api('/api/dashboard' + (viewDate ? '?date=' + viewDate : ''));
  if (!d) return;
  viewDate = d.isToday ? '' : d.date; isToday = d.isToday; entriesToday = d.entries;
  $('dateLine').textContent = new Date(d.date + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });
  $('datePick').value = d.date; $('pdf').href = '/api/report.pdf?date=' + d.date; $('csv').href = '/api/report.csv?date=' + d.date;
  $('dueFr').value = d.settings.dueFridge; $('dueHw').value = d.settings.dueHandwash; $('dueCl').value = d.settings.dueCleaning;
  $('limit').value = d.settings.fridgeLimit; $('limitFz').value = d.settings.freezerLimit; $('limitCk').value = d.settings.cookLimit;
  const req = d.checklist.filter((c) => !c.optional), done = req.filter((c) => c.done).length;
  $('gTot').textContent = req.length; tween($('gNum'), done, 900);
  const flagN = (t) => d.entries.filter((e) => e.type === t && e.flag).length;
  $('tiles').innerHTML = d.checklist.map((c) => `<li class="${c.done ? (flagN(c.type) ? 'done flagged' : 'done') : c.optional ? 'opt' : c.overdue ? 'todo late' : 'todo'}" data-t="${c.type}"><span class="nm">${esc(c.label)}</span><span class="st">${c.done ? 'Done · ' + c.count + (flagN(c.type) ? ' · ' + flagN(c.type) + ' flagged' : '') : c.optional ? 'Optional' : c.overdue ? 'Late · was ' + c.due : 'To do · by ' + (c.due || '') }</span></li>`).join('');
  document.querySelectorAll('#tiles li').forEach((li) => { li.onclick = () => { if (!d.isToday) return toast('Switch the date to today to log'); document.getElementById('station').scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' }); setTimeout(() => quickLog(li.dataset.t), reduce ? 0 : 650); }; });
  document.querySelectorAll('#quick button').forEach((b) => b.classList.toggle('done', !!(d.checklist.find((c) => c.type === b.dataset.t) || {}).done));
  d.checklist.forEach((c) => { lastDone[c.type] = c.done; });
  showReminders(d.isToday ? d.reminders : []); lastList = d.checklist;

  const fr = d.entries.filter((e) => e.type === 'fridge_temp' && e.fields.appliance !== 'Freezer').pop();
  const lo = -20, hi = 20, pos = (v) => Math.max(0, Math.min(100, ((v - lo) / (hi - lo)) * 100));
  $('rLimit').style.left = pos(d.settings.fridgeLimit) + '%';
  $('tubeVal').textContent = fr ? fr.fields.temperature + '\u00b0C' : '\u2014';
  $('tubeNote').textContent = fr && fr.fields.temperature > d.settings.fridgeLimit ? 'fridge, over the ' + d.settings.fridgeLimit + ' limit' : 'fridge';
  const target = fr ? pos(fr.fields.temperature) : 50;
  $('rMark').style.opacity = fr ? 1 : 0.25;
  gsap && !reduce ? gsap.to('#rMark', { left: target + '%', duration: 1.2, ease: 'elastic.out(1,.55)' }) : ($('rMark').style.left = target + '%');

  $('ledgerSub').textContent = d.entries.length ? '· ' + d.entries.length : '';
  $('timeline').innerHTML = d.entries.length ? d.entries.slice().reverse().map((e) => `<li><span class="tm">${esc(e.time)}</span><div><span class="ty">${esc(TITLE[e.type] || e.type)} · ${esc(e.by)}</span><div class="sm">${esc(e.summary)}</div>${e.flag ? `<span class="fl">${esc(e.flag)}</span>` : ''}</div></li>`).join('') : '<li class="empty">Nothing logged for this day.</li>';
  $('railTag').textContent = d.entries.length ? `${d.entries.length}` : 'sample';
  loadWeek();
  if (window.Rail) { await ensureFonts(); Rail.setTickets(railList()); }
}
$('datePick').onchange = () => { viewDate = $('datePick').value; refresh(); };
$('saveLimit').onclick = async () => {
  const r = await fetch('/api/settings', post({ fridgeLimit: $('limit').value, freezerLimit: $('limitFz').value, cookLimit: $('limitCk').value, dueFridge: $('dueFr').value, dueHandwash: $('dueHw').value, dueCleaning: $('dueCl').value }));
  if (!r.ok) { const e = await r.json().catch(() => ({})); toast(e.error || 'Not saved'); } else toast('Limits saved'); refresh();
};
// ================= reminders (only while this page is open) =================
let notified = new Set(), kitchen = null, lastList = [];
function showReminders(list) {
  const box = $('remind');
  box.hidden = !list.length;
  box.innerHTML = list.map((c) => `<button data-t="${c.type}" type="button">${esc(c.label)} is late<b>was ${esc(c.due)}</b></button>`).join('');
  box.querySelectorAll('button').forEach((b) => { b.onclick = () => quickLog(b.dataset.t); });
  document.title = $('brandName').textContent || document.title;
  if (window.Notification && Notification.permission === 'granted') list.forEach((c) => { if (!notified.has(c.type)) { notified.add(c.type); try { new Notification(c.label + ' is late', { body: 'It was due at ' + c.due + '.' }); } catch (e) { /* some browsers need a service worker */ } } });
}
function alertState() {
  const n = $('alertNote'), b = $('alerts');
  if (!window.Notification) { b.hidden = true; n.textContent = ''; return; }
  b.textContent = Notification.permission === 'granted' ? 'Alerts on' : 'Alerts';
  n.textContent = Notification.permission === 'granted' ? 'Late checks show a browser notice while this page is open.' : Notification.permission === 'denied' ? 'Notifications are blocked in this browser. Late checks still show at the top of the station.' : '';
}
$('alerts').onclick = async () => { if (window.Notification && Notification.permission === 'default') await Notification.requestPermission(); alertState(); refresh(); };
alertState();
setInterval(async () => { if (document.hidden || !kitchen || !isToday) return; try { const r = await fetch('/api/dashboard'); if (r.ok) { const d = await r.json(); showReminders(d.reminders); } } catch (e) { /* offline */ } }, 60000);

// ================= WhatsApp share (opens WhatsApp with the text; the person taps send) =================
$('wa').onclick = () => {
  const day = $('dateLine').textContent, req = lastList.filter((c) => !c.optional);
  const lines = [`${$('brandName').textContent} daily record, ${kitchen ? kitchen.name : ''}`, day, `Checks done: ${$('gNum').textContent} of ${$('gTot').textContent}`];
  req.forEach((c) => lines.push((c.done ? '[done] ' : '[missing] ') + c.label));
  const flags = [...document.querySelectorAll('#timeline .fl')].map((f) => f.textContent);
  if (flags.length) lines.push('Flags: ' + flags.join('; '));
  lines.push('Record aid only. Not an FSSAI document.');
  window.open('https://wa.me/?text=' + encodeURIComponent(lines.join('\n')), '_blank', 'noopener');
};

// ================= accounts =================
let signup = false;
function showAuth(msg) { kitchen = null; $('whoChip').hidden = true; document.body.classList.add('anon'); $('auth').hidden = false; $('anonNote').hidden = false; $('authMsg').textContent = msg || ''; $('repBox').hidden = true; showReminders([]); entriesToday = []; window.Rail && Rail.setTickets(SAMPLE); }
function authMode(su) { signup = su; $('aName').hidden = !su; $('aName').required = su; $('aGo').textContent = su ? 'Create kitchen' : 'Sign in'; $('aSwap').textContent = su ? 'Have a kitchen? Sign in' : 'New here? Create a kitchen'; $('aPass').autocomplete = su ? 'new-password' : 'current-password'; $('authMsg').textContent = ''; }
$('aSwap').onclick = () => authMode(!signup);
async function authCall(path, body) {
  $('authMsg').textContent = '';
  try { const r = await fetch(path, post(body)); const d = await r.json().catch(() => ({})); if (!r.ok) { $('authMsg').textContent = d.error || 'Something went wrong'; return; } await enter(d); }
  catch (e) { $('authMsg').textContent = 'Cannot reach the server. Try again.'; }
}
$('authForm').onsubmit = (e) => { e.preventDefault(); authCall(signup ? '/api/signup' : '/api/login', { name: $('aName').value, email: $('aEmail').value, password: $('aPass').value }); };
$('aGuest').onclick = () => authCall('/api/guest', {});
$('logout').onclick = $('logout2').onclick = async () => { await fetch('/api/logout', post({})); showAuth(''); authMode(false); };
async function enter(k) {
  kitchen = k; document.body.classList.remove('anon'); $('auth').hidden = true; $('anonNote').hidden = true; $('repBox').hidden = false;
  $('kName').textContent = k.name + (k.guest ? ' (demo, clears in 6 hours)' : ''); $('whoName').textContent = k.guest ? 'Demo kitchen' : k.name; $('whoTag').hidden = !k.guest; $('whoChip').hidden = false; $('aPass').value = ''; viewDate = ''; notified = new Set();
  await refresh();
}
async function boot() {
  let me = null;
  try { me = (await (await fetch('/api/me')).json()).kitchen; } catch (e) { /* offline */ }
  if (me) await enter(me); else { showAuth(''); authMode(false); }
}
fetch('/api/config').then((r) => r.json()).then((c) => { $('brandName').textContent = c.NAME; document.title = c.NAME; }).catch(() => {});
setState('idle', 'Tap to speak');
firstRefresh = ensureFonts().then(boot);
firstRefresh.then(revealOnScroll);
