// End-to-end API test: starts the server on a temp port and data file.
const assert = require('assert');
const http = require('http');
const fs = require('fs');
process.env.DATA_FILE = '/tmp/voicelog-test.json';
try { fs.unlinkSync(process.env.DATA_FILE); } catch (e) { /* none */ }
const server = require('./server');
let cookie = '';
const call = (method, path, body, ck) => new Promise((resolve, reject) => {
  const data = body ? JSON.stringify(body) : null;
  const req = http.request({ port: server.address().port, path, method, headers: { ...(data ? { 'Content-Type': 'application/json' } : {}), ...((ck === undefined ? cookie : ck) ? { Cookie: ck === undefined ? cookie : ck } : {}) } }, (res) => {
    const chunks = []; res.on('data', (c) => chunks.push(c));
    res.on('end', () => { const sc = res.headers['set-cookie']; if (sc && ck === undefined) cookie = sc[0].split(';')[0]; const buf = Buffer.concat(chunks); resolve({ status: res.statusCode, type: res.headers['content-type'], buf, json: () => JSON.parse(buf.toString()) }); });
  });
  req.on('error', reject); if (data) req.write(data); req.end();
});
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
server.listen(0, async () => {
  try {
    ok((await call('GET', '/health')).json().ok, 'health');
    ok((await call('GET', '/')).status === 200, 'index');
    ok((await call('GET', '/../server.js')).status === 404, 'no path escape');
    // accounts
    ok((await call('GET', '/api/dashboard')).status === 401, 'dashboard needs sign in');
    ok((await call('POST', '/api/entries', { entries: [] })).status === 401, 'entries need sign in');
    ok((await call('POST', '/api/signup', { name: 'A', email: 'bad', password: 'secret1' })).status === 400, 'bad email');
    ok((await call('POST', '/api/signup', { name: 'A', email: 'a@x.in', password: '123' })).status === 400, 'short password');
    let su = await call('POST', '/api/signup', { name: 'Sharma Dhaba', email: 'Sharma@x.in', password: 'secret1' });
    ok(su.status === 200 && su.json().name === 'Sharma Dhaba' && cookie.startsWith('ht_s='), 'signup sets cookie');
    ok((await call('POST', '/api/signup', { name: 'Again', email: 'sharma@x.in', password: 'secret1' }, '')).status === 409, 'duplicate email');
    ok((await call('GET', '/api/me')).json().kitchen.name === 'Sharma Dhaba', 'me');
    ok((await call('GET', '/api/me', null, 'ht_s=garbage.x.y')).json().kitchen === null, 'forged cookie rejected');
    const sharma = cookie;
    ok((await call('POST', '/api/login', { email: 'sharma@x.in', password: 'wrong' }, '')).status === 401, 'wrong password');
    ok((await call('POST', '/api/login', { email: 'SHARMA@x.in', password: 'secret1' }, '')).status === 200, 'login ok');
    // new record types and near-miss speech
    let nt = (await call('POST', '/api/parse', { text: 'milk expired 2 packets fenka, sab staff theek hai, fryer oil badla', lang: 'en' })).json();
    ok(nt.status === 'confirm' && nt.entries.map((e) => e.type).join() === 'discard,staff_health,oil_change', 'new types: ' + JSON.stringify(nt.entries.map((e) => e.type)));
    let alt = (await call('POST', '/api/parse', { text: 'blah blah', alts: ['frige 4 degre'], lang: 'en' })).json();
    ok(alt.status === 'confirm' && alt.entries[0].type === 'fridge_temp', 'uses a better alternative transcript');
    // multi record parse with a missing field
    let r = (await call('POST', '/api/parse', { text: 'milk 10 packets aaya, fridge check kiya, floor saaf kiya', lang: 'en' })).json();
    ok(r.status === 'missing' && r.ask === 'temperature' && r.index === 1 && r.entries.length === 3, 'asks for fridge temp');
    r = (await call('POST', '/api/parse', { text: 'teen', lang: 'en', pending: { entries: r.entries, unrecognised: r.unrecognised, index: r.index, ask: r.ask } })).json();
    ok(r.status === 'confirm' && /I have 3 records/.test(r.say), 'confirm 3: ' + r.say);
    // absurd value asks again
    let bad = (await call('POST', '/api/parse', { text: 'fridge 500 degree', lang: 'en' })).json();
    ok(bad.status === 'missing' && /does not look right/.test(bad.say), 'range check');
    // refuse to save an incomplete record
    ok((await call('POST', '/api/entries', { entries: bad.entries })).status === 400, 'reject incomplete');
    ok((await call('POST', '/api/entries', { entries: [{ type: 'nonsense', fields: {} }] })).status === 400, 'reject unknown type');
    // save
    let s = (await call('POST', '/api/entries', { entries: r.entries, by: 'Ravi' })).json();
    ok(s.records.length === 3 && s.records[0].summary.includes('Milk'), 'saved');
    // freezer + flag
    let fz = (await call('POST', '/api/parse', { text: 'freezer minus 10 degree', lang: 'en' })).json();
    s = (await call('POST', '/api/entries', { entries: fz.entries, by: 'Ravi' })).json();
    ok(s.records[0].flag && /Above/.test(s.records[0].flag) && /Check the door, then record again/.test(s.records[0].flag), 'freezer flag with action line');
    const cv = await call('GET', '/api/report.csv'); ok(cv.status === 200 && /text\/csv/.test(cv.type) && /Flag/.test(cv.buf.toString()), 'csv export: ' + cv.status);
    // dashboard
    let d = (await call('GET', '/api/dashboard')).json();
    ok(d.entries.length === 4 && d.checklist.find((c) => c.type === 'fridge_temp').done && !d.checklist.find((c) => c.type === 'handwash').done, 'dashboard');
    ok((await call('GET', '/api/dashboard?date=2020-01-01')).json().entries.length === 0, 'other date empty');
    // settings
    ok((await call('POST', '/api/settings', { fridgeLimit: 99 })).status === 400, 'bad setting');
    ok((await call('POST', '/api/settings', { fridgeLimit: 4 })).json().fridgeLimit === 4, 'setting saved');
    // reminders: a required check past its due time shows up
    ok((await call('POST', '/api/settings', { dueHandwash: '25:00' })).status === 400, 'bad time');
    ok((await call('POST', '/api/settings', { dueHandwash: '00:00' })).json().dueHandwash === '00:00', 'due time saved');
    d = (await call('GET', '/api/dashboard')).json();
    ok(d.reminders.length === 1 && d.reminders[0].type === 'handwash', 'handwash overdue: ' + JSON.stringify(d.reminders));
    ok((await call('GET', '/api/dashboard?date=2020-01-01')).json().reminders.length === 0, 'no reminders for past days');
    // a second kitchen sees none of it
    let g = await call('POST', '/api/guest', {}, '');
    ok(g.status === 200 && g.json().guest === true, 'guest kitchen');
    const login2 = await call('POST', '/api/signup', { name: 'Other Cafe', email: 'o@x.in', password: 'secret2' });
    ok((await call('GET', '/api/dashboard')).json().entries.length === 0, 'second kitchen is empty');
    ok((await call('GET', '/api/dashboard', null, sharma)).json().entries.length === 4, 'first kitchen keeps its data');
    cookie = sharma;
    // pdf
    const pdf = await call('GET', '/api/report.pdf');
    const txt = pdf.buf.toString('latin1');
    ok(pdf.type === 'application/pdf' && txt.startsWith('%PDF-1.4') && txt.trim().endsWith('%%EOF') && txt.includes('Page 1 of 1') && txt.includes('MISSED') && txt.includes('Milk'), 'pdf');
    // survives garbage
    ok((await call('POST', '/api/parse', { text: 12345 })).status === 200, 'garbage body');
    console.log('api tests ok:', n);
    server.close(); process.exit(0);
  } catch (e) { console.error(e); process.exit(1); }
});
