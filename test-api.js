// End-to-end API test: starts the server on a temp port and data file.
const assert = require('assert');
const http = require('http');
const fs = require('fs');
process.env.DATA_FILE = '/tmp/voicelog-test.json';
try { fs.unlinkSync(process.env.DATA_FILE); } catch (e) { /* none */ }
const server = require('./server');
const call = (method, path, body) => new Promise((resolve, reject) => {
  const data = body ? JSON.stringify(body) : null;
  const req = http.request({ port: server.address().port, path, method, headers: data ? { 'Content-Type': 'application/json' } : {} }, (res) => {
    const chunks = []; res.on('data', (c) => chunks.push(c));
    res.on('end', () => { const buf = Buffer.concat(chunks); resolve({ status: res.statusCode, type: res.headers['content-type'], buf, json: () => JSON.parse(buf.toString()) }); });
  });
  req.on('error', reject); if (data) req.write(data); req.end();
});
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
server.listen(0, async () => {
  try {
    ok((await call('GET', '/health')).json().ok, 'health');
    ok((await call('GET', '/')).status === 200, 'index');
    ok((await call('GET', '/../server.js')).status === 404, 'no path escape');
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
    ok(s.records[0].flag && /Above/.test(s.records[0].flag), 'freezer flag');
    // dashboard
    let d = (await call('GET', '/api/dashboard')).json();
    ok(d.entries.length === 4 && d.checklist.find((c) => c.type === 'fridge_temp').done && !d.checklist.find((c) => c.type === 'handwash').done, 'dashboard');
    ok((await call('GET', '/api/dashboard?date=2020-01-01')).json().entries.length === 0, 'other date empty');
    // settings
    ok((await call('POST', '/api/settings', { fridgeLimit: 99 })).status === 400, 'bad setting');
    ok((await call('POST', '/api/settings', { fridgeLimit: 4 })).json().fridgeLimit === 4, 'setting saved');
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
