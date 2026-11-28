const http = require('http');
const fs = require('fs');
const path = require('path');
const P = require('./parser');
const { dailyReport } = require('./pdf');
const config = require('./config');

const PORT = process.env.PORT || 3000;
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data', 'logs.json');
const PUBLIC = path.join(__dirname, 'public');
const TZ = process.env.TZ || 'Asia/Kolkata';
const DEFAULTS = { fridgeLimit: 5, freezerLimit: -18, cookLimit: 75 };

const dateFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ });
const timeFmt = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false });
const today = () => dateFmt.format(new Date());
const nowTime = () => timeFmt.format(new Date());
const validDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '') && !Number.isNaN(Date.parse(d));

function load() {
  try {
    const db = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    db.settings = { ...DEFAULTS, ...(db.settings || {}) };
    db.entries = Array.isArray(db.entries) ? db.entries : [];
    return db;
  } catch (e) { return { settings: { ...DEFAULTS }, entries: [] }; }
}
function save(db) {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
  fs.renameSync(tmp, DATA_FILE); // atomic, so a crash never leaves a half-written file
}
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

function checklist(db, date) {
  const todays = db.entries.filter((e) => e.date === date);
  return P.DAILY_CHECKS.map((c) => {
    const done = todays.filter((e) => e.type === c.type);
    return { type: c.type, label: c.label, optional: !!c.optional, done: done.length > 0, count: done.length };
  });
}
const withSummary = (e) => ({ ...e, summary: P.readBack(e) });

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (req.method === 'GET' && url.pathname === '/health') return send(res, 200, { ok: true });
    if (req.method === 'GET' && url.pathname === '/api/config') return send(res, 200, config);

    if (req.method === 'POST' && url.pathname === '/api/parse') {
      const { text, lang, pending } = await readBody(req);
      const clean = String(text || '').slice(0, 500);
      if (pending && Array.isArray(pending.entries) && Number.isInteger(pending.index) && pending.entries[pending.index] && pending.ask) {
        const entries = pending.entries.slice(0, 10);
        P.fillMissing(entries[pending.index], pending.ask, clean);
        return send(res, 200, describe({ entries, unrecognised: pending.unrecognised || [] }, lang));
      }
      return send(res, 200, describe(P.parseUtterance(clean), lang));
    }

    if (req.method === 'POST' && url.pathname === '/api/entries') {
      const { entries, by } = await readBody(req);
      if (!Array.isArray(entries) || !entries.length || entries.length > 10) return send(res, 400, { error: 'No records' });
      const db = load();
      const recs = [];
      for (const e of entries) {
        if (!e || !P.LABELS[e.type] || !e.fields || P.missingFields(e).length) return send(res, 400, { error: 'Record incomplete' });
        const fields = {};
        Object.entries(e.fields).slice(0, 8).forEach(([k, v]) => { fields[String(k).slice(0, 20)] = typeof v === 'number' ? v : String(v).slice(0, 60); });
        const rec = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), date: today(), time: nowTime(), type: e.type, fields, raw: String(e.raw || '').slice(0, 200), by: String(by || 'Cook').slice(0, 40) };
        rec.flag = P.flagFor(rec, db.settings);
        recs.push(rec);
      }
      db.entries.push(...recs);
      save(db);
      return send(res, 200, { records: recs.map(withSummary) });
    }

    if (req.method === 'GET' && url.pathname === '/api/dashboard') {
      const db = load();
      const date = validDate(url.searchParams.get('date')) ? url.searchParams.get('date') : today();
      return send(res, 200, { date, isToday: date === today(), settings: db.settings, checklist: checklist(db, date), entries: db.entries.filter((e) => e.date === date).map(withSummary) });
    }

    if (req.method === 'POST' && url.pathname === '/api/settings') {
      const body = await readBody(req);
      const db = load();
      const rules = { fridgeLimit: [-30, 30], freezerLimit: [-40, 0], cookLimit: [30, 120] };
      for (const [k, [lo, hi]] of Object.entries(rules)) {
        if (body[k] === undefined) continue;
        const n = Number(body[k]);
        if (!Number.isFinite(n) || n < lo || n > hi) return send(res, 400, { error: `${k} must be between ${lo} and ${hi}` });
        db.settings[k] = n;
      }
      save(db);
      return send(res, 200, db.settings);
    }

    if (req.method === 'GET' && url.pathname === '/api/report.pdf') {
      const db = load();
      const date = validDate(url.searchParams.get('date')) ? url.searchParams.get('date') : today();
      const s = db.settings;
      const pdf = dailyReport({
        title: config.NAME, date,
        limits: [`Fridge limit: ${s.fridgeLimit} C   Freezer limit: ${s.freezerLimit} C   Cooked food minimum: ${s.cookLimit} C`, 'Limits are set by the manager of this kitchen. They are not official limits.'],
        checks: checklist(db, date),
        records: db.entries.filter((e) => e.date === date).map((e) => ({ time: e.time, check: P.LABELS[e.type], detail: P.readBack(e).replace(/^[^:]*: ?/, '') || P.readBack(e), by: e.by, flag: e.flag })),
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
