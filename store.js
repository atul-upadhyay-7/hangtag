// Storage for kitchens, settings and records.
// Default: one JSON file (no setup, no keys). If DATABASE_URL is set, Postgres is used instead.
// Both backends expose the same async methods, so the server does not care which one runs.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DEFAULTS = {
  fridgeLimit: 5, freezerLimit: -18, cookLimit: 75,
  dueFridge: '10:00', dueHandwash: '12:00', dueCleaning: '20:00',
};

function fileStore(file) {
  let db = { meta: {}, kitchens: {}, entries: [] };
  try { db = { ...db, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch (e) { /* first run */ }
  if (!db.kitchens || Array.isArray(db.kitchens)) db.kitchens = {};
  if (!Array.isArray(db.entries)) db.entries = [];
  if (!db.meta) db.meta = {};
  let timer = null;
  const flush = () => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db));
    fs.renameSync(tmp, file); // atomic, so a crash never leaves a half-written file
  };
  const save = () => { if (!timer) timer = setTimeout(() => { timer = null; try { flush(); } catch (e) { console.error(e); } }, 50); };
  return {
    kind: 'file',
    async init() {},
    async secret() { if (!db.meta.secret) { db.meta.secret = crypto.randomBytes(32).toString('hex'); flush(); } return db.meta.secret; },
    async createKitchen(k) { db.kitchens[k.id] = { ...k, settings: { ...DEFAULTS } }; flush(); return db.kitchens[k.id]; },
    async kitchenByEmail(email) { return Object.values(db.kitchens).find((k) => k.email && k.email === email) || null; },
    async kitchen(id) { return db.kitchens[id] || null; },
    async countGuestsSince(ms) { return Object.values(db.kitchens).filter((k) => k.guest && k.created > ms).length; },
    async saveSettings(id, s) { if (db.kitchens[id]) { db.kitchens[id].settings = s; save(); } },
    async addEntries(id, recs) { recs.forEach((r) => db.entries.push({ ...r, kitchenId: id })); save(); },
    async entries(id, date) { return db.entries.filter((e) => e.kitchenId === id && e.date === date).map(({ kitchenId, ...e }) => e); },
  };
}

function pgStore(url) {
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString: url, max: 4, ssl: /sslmode=disable|localhost|127\.0\.0\.1/.test(url) || !/render\.com|neon\.tech|supabase/.test(url) ? false : { rejectUnauthorized: false } });
  const q = (sql, p) => pool.query(sql, p);
  const rowK = (r) => r && ({ id: r.id, name: r.name, email: r.email, pass: r.pass, salt: r.salt, guest: r.guest, created: Number(r.created), settings: r.settings });
  return {
    kind: 'postgres',
    async init() {
      await q(`CREATE TABLE IF NOT EXISTS meta (key text PRIMARY KEY, value text NOT NULL)`);
      await q(`CREATE TABLE IF NOT EXISTS kitchens (id text PRIMARY KEY, name text NOT NULL, email text UNIQUE, pass text, salt text, guest boolean NOT NULL DEFAULT false, created bigint NOT NULL, settings jsonb NOT NULL)`);
      await q(`CREATE TABLE IF NOT EXISTS entries (id text PRIMARY KEY, kitchen_id text NOT NULL REFERENCES kitchens(id), date text NOT NULL, time text NOT NULL, type text NOT NULL, fields jsonb NOT NULL, raw text, by text, flag text, seq bigserial)`);
      await q(`CREATE INDEX IF NOT EXISTS entries_k_d ON entries (kitchen_id, date)`);
    },
    async secret() {
      const r = await q(`SELECT value FROM meta WHERE key='secret'`);
      if (r.rows[0]) return r.rows[0].value;
      const s = crypto.randomBytes(32).toString('hex');
      await q(`INSERT INTO meta (key, value) VALUES ('secret', $1) ON CONFLICT (key) DO NOTHING`, [s]);
      return (await q(`SELECT value FROM meta WHERE key='secret'`)).rows[0].value;
    },
    async createKitchen(k) {
      const settings = { ...DEFAULTS };
      await q(`INSERT INTO kitchens (id, name, email, pass, salt, guest, created, settings) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [k.id, k.name, k.email || null, k.pass || null, k.salt || null, !!k.guest, k.created, settings]);
      return { ...k, settings };
    },
    async kitchenByEmail(email) { return rowK((await q(`SELECT * FROM kitchens WHERE email=$1`, [email])).rows[0]); },
    async kitchen(id) { return rowK((await q(`SELECT * FROM kitchens WHERE id=$1`, [id])).rows[0]); },
    async countGuestsSince(ms) { return Number((await q(`SELECT count(*) c FROM kitchens WHERE guest AND created > $1`, [ms])).rows[0].c); },
    async saveSettings(id, s) { await q(`UPDATE kitchens SET settings=$2 WHERE id=$1`, [id, s]); },
    async addEntries(id, recs) {
      if (!recs.length) return;
      const vals = [], args = [];
      recs.forEach((r, i) => { const o = i * 9; vals.push(`($${o + 1},$${o + 2},$${o + 3},$${o + 4},$${o + 5},$${o + 6},$${o + 7},$${o + 8},$${o + 9})`); args.push(r.id, id, r.date, r.time, r.type, r.fields, r.raw, r.by, r.flag); });
      await q(`INSERT INTO entries (id, kitchen_id, date, time, type, fields, raw, by, flag) VALUES ${vals.join(',')}`, args);
    },
    async entries(id, date) {
      const r = await q(`SELECT id, date, time, type, fields, raw, by, flag FROM entries WHERE kitchen_id=$1 AND date=$2 ORDER BY seq`, [id, date]);
      return r.rows;
    },
  };
}

module.exports = function openStore(opts = {}) {
  const url = opts.databaseUrl !== undefined ? opts.databaseUrl : process.env.DATABASE_URL;
  return url ? pgStore(url) : fileStore(opts.file);
};
module.exports.DEFAULTS = DEFAULTS;
