const http = require('http');
const fs = require('fs');
const path = require('path');
const P = require('./parser');
const { dailyReport } = require('./pdf');
const config = require('./config');

const PORT = process.env.PORT || 3000;
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data', 'hangtag.json');
const kcache = new Map();
const detailOf = (e) => { const t = P.readBack(e).replace(/^[^:]*: ?/, '') || P.readBack(e); return e.type === 'fridge_temp' && e.fields && e.fields.appliance ? e.fields.appliance + ': ' + t.replace(/^[a-z]/, (c) => c.toLowerCase()) : t; };
let store = require('./store')({ file: DATA_FILE });
const A = require('./auth');
let SECRET = process.env.SESSION_SECRET || '';
const ready = store.init().catch((e) => {
  // never take the site down because the database is unreachable: fall back to the file store and say so
  console.error('Database unavailable, using the file store:', e.message);
  store = require('./store')({ file: DATA_FILE, databaseUrl: '' });
}).then(() => store.secret()).then((sec) => { SECRET = SECRET || sec; });
const PUBLIC = path.join(__dirname, 'public');
const TZ = process.env.TZ || 'Asia/Kolkata';

const dateFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ });
const timeFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false });
const today = () => dateFmt.format(new Date());
const nowTime = () => timeFmt.format(new Date());
const validDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '') && !Number.isNaN(Date.parse(d));

function send(res, code, body, type) {
  res.writeHead(code, { 'Content-Type': type || 'application/json', 'Cache-Control': 'no-store' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
const zcache = new Map();
function sendStatic(req, res, file, type, vendor) {
  const h = { 'Content-Type': type, 'Cache-Control': vendor ? 'public, max-age=604800' : 'no-cache' };
  let body = fs.readFileSync(file);
  const zippable = /^(text|application\/json)|javascript/.test(type);
  if (zippable && /\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
    const key = file + fs.statSync(file).mtimeMs;
    if (!zcache.has(key)) zcache.set(key, require('zlib').gzipSync(body, { level: 9 }));
    body = zcache.get(key); h['Content-Encoding'] = 'gzip'; h['Vary'] = 'Accept-Encoding';
  }
  res.writeHead(200, h); res.end(body);
}
function readBody(req) {
  return new Promise((resolve) => {
    let b = '';
    req.on('data', (c) => { b += c; if (b.length > 2e5) req.destroy(); });
    req.on('end', () => { try { resolve(JSON.parse(b || '{}')); } catch (e) { resolve({}); } });
    req.on('error', () => resolve({}));
  });
}

// Describe a parse for the UI: what we understood, what is missing, what to read back.
function describe(state, lang) {
  const { entries, unrecognised } = state;
  const hi = lang === 'hi';
  if (!entries.length) {
    return { entries, status: 'unknown', say: hi ? 'समझ नहीं आया। फिर से बोलिए, जैसे: दूध दस पैकेट आया, फ्रिज तीन डिग्री।' : 'Sorry, I did not catch that. Try: "milk 10 packets came, fridge 3 degrees".' };
  }
  for (let i = 0; i < entries.length; i++) {
    const miss = P.missingFields(entries[i]);
    if (miss.length) return { entries, unrecognised, status: 'missing', index: i, ask: miss[0], say: P.questionFor(entries[i], miss[0], lang) };
  }
  const lines = entries.map((e, i) => (entries.length > 1 ? `${i + 1}. ` : '') + P.readBack(e));
  let say = (entries.length > 1 ? `I have ${entries.length} records. ` : '') + lines.join(' ') + ' Is this correct?';
  if (unrecognised && unrecognised.length) say += ` Not recorded, I did not understand: ${unrecognised.map((u) => `"${u}"`).join(', ')}.`;
  return { entries, unrecognised, status: 'confirm', say };
}

const DUE = { fridge_temp: 'dueFridge', handwash: 'dueHandwash', cleaning: 'dueCleaning' };
function checklist(entries, settings, date) {
  const isToday = date === today(), now = nowTime();
  return P.DAILY_CHECKS.map((c) => {
    const count = entries.filter((e) => e.type === c.type).length;
    const due = !c.optional && DUE[c.type] ? settings[DUE[c.type]] : null;
    return { type: c.type, label: c.label, optional: !!c.optional, done: count > 0, count, due, overdue: !!(isToday && due && count === 0 && now >= due) };
  });
}

const dayList = (n) => { const out = []; const base = new Date(today() + 'T12:00:00Z'); for (let i = 0; i < n; i++) out.push(new Date(base.getTime() - i * 864e5).toISOString().slice(0, 10)); return out; };
function dayStats(entries, settings, date) {
  const list = checklist(entries, settings, date), req = list.filter((c) => !c.optional);
  const late = req.filter((c) => {
    if (!c.due) return false;
    const first = entries.filter((e) => e.type === c.type).map((e) => e.time).sort()[0];
    if (first) return first > c.due;
    return date !== today() || nowTime() >= c.due;
  }).length;
  return { date, done: req.filter((c) => c.done).length, total: req.length, flagged: entries.filter((e) => e.flag).length, late, logged: entries.length };
}
const withSummary = (e) => ({ ...e, summary: P.readBack(e) });

const strip = (k) => ({ id: k.id, name: k.name, email: k.email || null, guest: !!k.guest });
const crypto = require('crypto');
const newId = () => crypto.randomBytes(9).toString('hex');
const GUEST_DAYS = 0.25; // demo kitchens sign out after 6 hours
function login(req, res, k) { const d = k.guest ? GUEST_DAYS : A.DAYS; A.setCookie(res, 'ht_s', A.makeToken(SECRET, k.id, d), req, Math.round(d * 86400)); }
const cleanName = (n) => String(n || '').replace(/[<>]/g, '').trim().slice(0, 60);
const ip = (req) => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    await ready;
    if (req.method === 'GET' && url.pathname === '/health') return send(res, 200, { ok: true, storage: store.kind });
    if (req.method === 'GET' && url.pathname === '/api/config') return send(res, 200, config);

    // ---- accounts ----
    if (req.method === 'POST' && url.pathname === '/api/signup') {
      const { name, email, password } = await readBody(req);
      const em = String(email || '').trim().toLowerCase();
      if (!cleanName(name)) return send(res, 400, { error: 'Enter your kitchen name' });
      if (!A.EMAIL.test(em)) return send(res, 400, { error: 'Enter a valid email' });
      if (String(password || '').length < 6 || String(password).length > 200) return send(res, 400, { error: 'Password needs at least 6 characters' });
      if (await store.kitchenByEmail(em)) return send(res, 409, { error: 'That email already has a kitchen. Sign in instead.' });
      const h = await A.hashPassword(String(password));
      const k = await store.createKitchen({ id: newId(), name: cleanName(name), email: em, pass: h.hash, salt: h.salt, guest: false, created: Date.now() });
      login(req, res, k); return send(res, 200, strip(k));
    }
    if (req.method === 'POST' && url.pathname === '/api/login') {
      const { email, password } = await readBody(req);
      const em = String(email || '').trim().toLowerCase(), key = ip(req) + '|' + em;
      if (A.limiter.blocked(key)) return send(res, 429, { error: 'Too many tries. Wait ten minutes.' });
      const k = await store.kitchenByEmail(em);
      if (!k || !(await A.checkPassword(String(password || ''), k.salt, k.pass))) { A.limiter.fail(key); return send(res, 401, { error: 'Email or password is wrong' }); }
      A.limiter.clear(key); login(req, res, k); return send(res, 200, strip(k));
    }
    if (req.method === 'POST' && url.pathname === '/api/guest') {
      if ((await store.countGuestsSince(Date.now() - 864e5)) >= 300) return send(res, 429, { error: 'Too many demo kitchens today. Sign up instead.' });
      const k = await store.createKitchen({ id: newId(), name: 'Demo kitchen', guest: true, created: Date.now() });
      login(req, res, k); return send(res, 200, strip(k));
    }
    if (req.method === 'POST' && url.pathname === '/api/logout') { A.setCookie(res, 'ht_s', '', req, 0); return send(res, 200, { ok: true }); }
    const kid = A.readToken(SECRET, A.cookieOf(req, 'ht_s'));
    let kitchen = null;
    if (kid) { const hit = kcache.get(kid); if (hit && Date.now() - hit.t < 20000) kitchen = hit.k; else { kitchen = await store.kitchen(kid); if (kitchen) kcache.set(kid, { k: kitchen, t: Date.now() }); } }
    if (req.method === 'GET' && url.pathname === '/api/me') return send(res, 200, kitchen ? { kitchen: strip(kitchen) } : { kitchen: null });

    // stateless: reading a sentence needs no account
    if (req.method === 'POST' && url.pathname === '/api/parse') {
      const { text, lang, pending, alts } = await readBody(req);
      const clean = String(text || '').slice(0, 500);
      if (pending && Array.isArray(pending.entries) && Number.isInteger(pending.index) && pending.entries[pending.index] && pending.ask) {
        const entries = pending.entries.slice(0, 10);
        P.fillMissing(entries[pending.index], pending.ask, clean);
        return send(res, 200, describe({ entries, unrecognised: pending.unrecognised || [] }, lang));
      }
      // the mic can return a few guesses; keep the one that makes the most sense
      let best = P.parseUtterance(clean);
      (Array.isArray(alts) ? alts.slice(0, 3) : []).forEach((a) => {
        const r = P.parseUtterance(String(a || '').slice(0, 500));
        if (r.entries.length > best.entries.length || (r.entries.length === best.entries.length && r.unrecognised.length < best.unrecognised.length)) best = r;
      });
      return send(res, 200, describe(best, lang));
    }

    if (url.pathname.startsWith('/api/') && !kitchen) return send(res, 401, { error: 'Sign in first' });

    if (req.method === 'POST' && url.pathname === '/api/entries') {
      const { entries, by } = await readBody(req);
      if (!Array.isArray(entries) || !entries.length || entries.length > 10) return send(res, 400, { error: 'No records' });
      const recs = [];
      for (const e of entries) {
        if (!e || !P.LABELS[e.type] || !e.fields || P.missingFields(e).length) return send(res, 400, { error: 'Record incomplete' });
        const fields = {};
        Object.entries(e.fields).slice(0, 8).forEach(([k, v]) => { fields[String(k).slice(0, 20)] = typeof v === 'number' ? v : String(v).slice(0, 60); });
        const rec = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), date: today(), time: nowTime(), type: e.type, fields, raw: String(e.raw || '').slice(0, 200), by: String(by || 'Cook').slice(0, 40), flag: null };
        rec.flag = P.flagFor(rec, kitchen.settings);
        recs.push(rec);
      }
      await store.addEntries(kitchen.id, recs);
      return send(res, 200, { records: recs.map(withSummary) });
    }

    if (req.method === 'GET' && url.pathname === '/api/dashboard') {
      const date = validDate(url.searchParams.get('date')) ? url.searchParams.get('date') : today();
      const entries = await store.entries(kitchen.id, date);
      const list = checklist(entries, kitchen.settings, date);
      return send(res, 200, { date, isToday: date === today(), kitchen: strip(kitchen), settings: kitchen.settings, checklist: list, reminders: list.filter((c) => c.overdue), entries: entries.map(withSummary) });
    }

    if (req.method === 'POST' && url.pathname === '/api/settings') {
      const body = await readBody(req);
      const s = { ...kitchen.settings };
      const rules = { fridgeLimit: [-30, 30], freezerLimit: [-40, 0], cookLimit: [30, 120] };
      for (const [k, [lo, hi]] of Object.entries(rules)) {
        if (body[k] === undefined) continue;
        const n = Number(body[k]);
        if (!Number.isFinite(n) || n < lo || n > hi) return send(res, 400, { error: `${k} must be between ${lo} and ${hi}` });
        s[k] = n;
      }
      for (const k of ['dueFridge', 'dueHandwash', 'dueCleaning']) {
        if (body[k] === undefined) continue;
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(body[k]))) return send(res, 400, { error: `${k} must be a time like 10:00` });
        s[k] = body[k];
      }
      await store.saveSettings(kitchen.id, s); kcache.delete(kitchen.id);
      return send(res, 200, s);
    }

    if (req.method === 'GET' && url.pathname === '/api/week') {
      const days = dayList(7), all = await Promise.all(days.map((d) => store.entries(kitchen.id, d)));
      return send(res, 200, { days: days.map((d, i) => dayStats(all[i], kitchen.settings, d)) });
    }

    if (req.method === 'GET' && url.pathname === '/api/report.csv') {
      const date = validDate(url.searchParams.get('date')) ? url.searchParams.get('date') : today();
      const span = url.searchParams.get('days') === '7' ? dayList(7).reverse() : [date];
      const entries = (await Promise.all(span.map((d) => store.entries(kitchen.id, d)))).flat();
      const cell = (v) => { let t = String(v == null ? '' : v); if (/^[=+\-@\t\r]/.test(t)) t = "'" + t; return '"' + t.replace(/"/g, '""') + '"'; };
      const rows = [['Date', 'Time', 'Check', 'Detail', 'Recorded by', 'Flag'].map(cell).join(',')];
      entries.forEach((e) => rows.push([e.date, e.time, P.LABELS[e.type], detailOf(e), e.by, e.flag || ''].map(cell).join(',')));
      res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${span.length > 1 ? 'week-record-' + span[0] + '-to-' + span[6] : 'daily-record-' + date}.csv"`, 'Cache-Control': 'no-store' });
      return res.end('\ufeff' + rows.join('\r\n') + '\r\n');
    }

    if (req.method === 'GET' && url.pathname === '/api/report.pdf') {
      const date = validDate(url.searchParams.get('date')) ? url.searchParams.get('date') : today();
      const s = kitchen.settings;
      const entries = await store.entries(kitchen.id, date);
      const pdf = dailyReport({
        title: config.NAME, date: `${date}  |  ${kitchen.name}`,
        limits: [`Fridge limit: ${s.fridgeLimit} C   Freezer limit: ${s.freezerLimit} C   Cooked food minimum: ${s.cookLimit} C`, 'Limits are set by the manager of this kitchen. They are not official limits.'],
        checks: checklist(entries, s, date),
        records: entries.map((e) => ({ time: e.time, check: P.LABELS[e.type], detail: detailOf(e), by: e.by, flag: e.flag })),
        disclaimer: 'This record is a record keeping aid made from what staff reported. It does not certify food safety and is not approved or endorsed by FSSAI.',
      });
      res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="daily-record-${date}.pdf"` });
      return res.end(pdf);
    }

    // static files
    const p = url.pathname === '/' ? '/index.html' : url.pathname;
    const file = path.join(PUBLIC, path.normalize(p).replace(/^(\.\.[/\\])+/, ''));
    if (!file.startsWith(PUBLIC) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return send(res, 404, 'Not found', 'text/plain');
    const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.json': 'application/json' };
    return sendStatic(req, res, file, types[path.extname(file)] || 'application/octet-stream', p.startsWith('/vendor/'));
  } catch (e) {
    console.error(e);
    return send(res, 500, { error: 'Server error' });
  }
});

if (require.main === module) server.listen(PORT, () => console.log(`${config.NAME} running on ${PORT}`));
module.exports = server;
