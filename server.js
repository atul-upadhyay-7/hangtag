const http = require('http');
const fs = require('fs');
const path = require('path');
const { parseUtterance, fillMissing, missingFields, readBack, flagFor, QUESTIONS, DAILY_CHECKS } = require('./parser');
const { buildPdf } = require('./pdf');
const config = require('./config');

const PORT = process.env.PORT || 3000;
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data', 'logs.json');
const PUBLIC = path.join(__dirname, 'public');

function load() {
  try { return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); } catch (e) { return { settings: { fridgeLimit: 5 }, entries: [] }; }
}
function save(db) {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  fs.writeFileSync(DATA_FILE, JSON.stringify(db, null, 2));
}
function today() { return new Date().toISOString().slice(0, 10); }
function send(res, code, body, type) {
  res.writeHead(code, { 'Content-Type': type || 'application/json' });
  res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
}
function readBody(req) {
  return new Promise((resolve) => {
    let b = '';
    req.on('data', (c) => { b += c; if (b.length > 1e5) req.destroy(); });
    req.on('end', () => { try { resolve(JSON.parse(b || '{}')); } catch (e) { resolve({}); } });
  });
}

// Build a response for the UI: what we understood, what is missing, what to read back.
function describe(entry, lang) {
  const missing = missingFields(entry);
  if (!entry.type) {
    return { entry, status: 'unknown', say: lang === 'hi' ? 'समझ नहीं आया, फिर से बोलिए।' : 'Sorry, I did not catch that. Please say it again.' };
  }
  if (missing.length) {
    const q = QUESTIONS[missing[0]];
    return { entry, status: 'missing', ask: missing[0], say: lang === 'hi' ? q.hi : q.en };
  }
  return { entry, status: 'confirm', say: readBack(entry) + ' Is this correct?' };
}

function checklist(db, date) {
  const todays = db.entries.filter((e) => e.date === date);
  return DAILY_CHECKS.map((c) => {
    const done = todays.filter((e) => e.type === c.type);
    return { label: c.label, optional: !!c.optional, done: done.length > 0, count: done.length };
  });
}

function reportLines(db, date) {
  const lines = [];
  lines.push(`Date: ${date}`);
  lines.push(`Fridge limit set by manager: ${db.settings.fridgeLimit} C`);
  lines.push('Note: this is a record keeping aid. It does not certify food safety.');
  lines.push('');
  lines.push('Daily checks');
  checklist(db, date).forEach((c) => lines.push(`  [${c.done ? 'DONE  ' : 'MISSED'}] ${c.label}${c.optional && !c.done ? ' (optional)' : ''}`));
  lines.push('');
  lines.push('Records');
  const es = db.entries.filter((e) => e.date === date);
  if (!es.length) lines.push('  No records today.');
  es.forEach((e) => lines.push(`  ${e.time}  ${readBack(e)}  by ${e.by}${e.flag ? '  FLAG: ' + e.flag : ''}`));
  return lines;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (req.method === 'GET' && url.pathname === '/api/config') return send(res, 200, config);
    if (req.method === 'POST' && url.pathname === '/api/parse') {
      const { text, lang, pending } = await readBody(req);
      if (pending && pending.entry && pending.ask) {
        const entry = fillMissing(pending.entry, pending.ask, text);
        return send(res, 200, describe(entry, lang));
      }
      return send(res, 200, describe(parseUtterance(text), lang));
    }
    if (req.method === 'POST' && url.pathname === '/api/entries') {
      const { entry, by } = await readBody(req);
      if (!entry || !entry.type || missingFields(entry).length) return send(res, 400, { error: 'Entry incomplete' });
      const db = load();
      const now = new Date();
      const rec = {
        id: Date.now().toString(36), date: today(), time: now.toTimeString().slice(0, 5),
        type: entry.type, fields: entry.fields, raw: entry.raw || '', by: String(by || 'Cook').slice(0, 40),
        flag: flagFor(entry, db.settings),
      };
      db.entries.push(rec);
      save(db);
      return send(res, 200, { ...rec, summary: readBack(rec) });
    }
    if (req.method === 'GET' && url.pathname === '/api/dashboard') {
      const db = load();
      const date = url.searchParams.get('date') || today();
      return send(res, 200, {
        date, settings: db.settings, checklist: checklist(db, date),
        entries: db.entries.filter((e) => e.date === date).map((e) => ({ ...e, summary: readBack(e) })),
      });
    }
    if (req.method === 'POST' && url.pathname === '/api/settings') {
      const { fridgeLimit } = await readBody(req);
      const n = Number(fridgeLimit);
      if (!Number.isFinite(n) || n < -30 || n > 30) return send(res, 400, { error: 'Invalid limit' });
      const db = load();
      db.settings.fridgeLimit = n;
      save(db);
      return send(res, 200, db.settings);
    }
    if (req.method === 'GET' && url.pathname === '/api/report.pdf') {
      const db = load();
      const date = url.searchParams.get('date') || today();
      const pdf = buildPdf(`${config.NAME} - Daily Record`, reportLines(db, date));
      res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="daily-record-${date}.pdf"` });
      return res.end(pdf);
    }
    // static files
    let p = url.pathname === '/' ? '/index.html' : url.pathname;
    const file = path.join(PUBLIC, path.normalize(p).replace(/^(\.\.[/\\])+/, ''));
    if (!file.startsWith(PUBLIC) || !fs.existsSync(file)) return send(res, 404, 'Not found', 'text/plain');
    const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css' };
    return send(res, 200, fs.readFileSync(file), types[path.extname(file)] || 'application/octet-stream');
  } catch (e) {
    return send(res, 500, { error: 'Server error' });
  }
});

if (require.main === module) server.listen(PORT, () => console.log(`${config.NAME} running on ${PORT}`));
module.exports = server;
