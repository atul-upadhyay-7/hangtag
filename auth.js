// Passwords (scrypt), signed session cookies, and a small login rate limit. No dependencies.
const crypto = require('crypto');

const hashPassword = (password, salt = crypto.randomBytes(16).toString('hex')) =>
  new Promise((resolve, reject) => crypto.scrypt(password, salt, 32, (err, key) => (err ? reject(err) : resolve({ salt, hash: key.toString('hex') }))));
async function checkPassword(password, salt, hash) {
  if (!salt || !hash) return false;
  const r = await hashPassword(password, salt);
  const a = Buffer.from(r.hash, 'hex'), b = Buffer.from(hash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const DAYS = 30;
const sign = (secret, body) => crypto.createHmac('sha256', secret).update(body).digest('hex').slice(0, 40);
function makeToken(secret, kitchenId, days) {
  const body = kitchenId + '.' + (Date.now() + (days || DAYS) * 864e5).toString(36);
  return body + '.' + sign(secret, body);
}
function readToken(secret, token) {
  const p = String(token || '').split('.');
  if (p.length !== 3) return null;
  const body = p[0] + '.' + p[1], good = sign(secret, body);
  if (p[2].length !== good.length || !crypto.timingSafeEqual(Buffer.from(p[2]), Buffer.from(good))) return null;
  if (parseInt(p[1], 36) < Date.now()) return null;
  return p[0];
}
function cookieOf(req, name) {
  const m = String(req.headers.cookie || '').split(/;\s*/).find((c) => c.startsWith(name + '='));
  return m ? decodeURIComponent(m.slice(name.length + 1)) : '';
}
function setCookie(res, name, value, req, maxAgeSec) {
  const secure = (req.headers['x-forwarded-proto'] || '').includes('https') ? '; Secure' : '';
  const v = `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSec}${secure}`;
  const prev = res.getHeader('Set-Cookie');
  res.setHeader('Set-Cookie', prev ? [].concat(prev, v) : v);
}

// 8 failed attempts per 10 minutes for the same address + email
const fails = new Map();
const limiter = {
  blocked(key) { const f = fails.get(key); return !!f && f.n >= 8 && Date.now() - f.t < 600000; },
  fail(key) { const f = fails.get(key); if (!f || Date.now() - f.t >= 600000) fails.set(key, { n: 1, t: Date.now() }); else f.n++; },
  clear(key) { fails.delete(key); },
};
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;

module.exports = { hashPassword, checkPassword, makeToken, readToken, cookieOf, setCookie, limiter, EMAIL, DAYS };
