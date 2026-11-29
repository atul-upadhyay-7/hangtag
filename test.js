const assert = require('assert');
const { parseUtterance: P, fillMissing, missingFields, flagFor, readBack } = require('./parser');
const one = (t) => { const r = P(t); assert.strictEqual(r.entries.length, 1, t + ' -> ' + JSON.stringify(r)); return r.entries[0]; };
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

let e = one('milk 10 packets came'); ok(e.type === 'delivery' && e.fields.item === 'Milk' && e.fields.quantity === 10 && e.fields.unit === 'packet', 'milk');
e = one('doodh das packet aaya'); ok(e.fields.quantity === 10, 'doodh das');
e = one('दूध दस पैकेट आया'); ok(e.type === 'delivery' && e.fields.quantity === 10 && e.fields.item === 'Milk', 'dev milk');
e = one('paneer saade teen kilo'); ok(e.fields.quantity === 3.5 && e.fields.unit === 'kg', 'saade teen');
e = one('chawal pachchis kg aaya'); ok(e.fields.quantity === 25 && e.fields.item === 'Rice', 'pachchis');
e = one('10packets milk'); ok(e.fields.quantity === 10, 'glued digits');
e = one('फ्रिज तीन डिग्री है'); ok(e.type === 'fridge_temp' && e.fields.temperature === 3, 'dev fridge');
e = one('fridge at 3 degrees'); ok(e.fields.temperature === 3, 'en fridge');
e = one('fridge 4°C'); ok(e.fields.temperature === 4, 'degree sign');
e = one('fridge 3.5 degree'); ok(e.fields.temperature === 3.5, 'decimal');
e = one('fridge three point five degree'); ok(e.fields.temperature === 3.5, 'point five');
e = one('freezer minus 18 degree'); ok(e.fields.temperature === -18 && e.fields.appliance === 'Freezer', 'freezer');
e = one('floor saaf kiya'); ok(e.type === 'cleaning' && e.fields.area === 'Floor', 'floor');
e = one('fridge saaf kiya'); ok(e.type === 'cleaning' && e.fields.area === 'Fridge', 'fridge clean not temp');
e = one('chopping board sanitise kiya'); ok(e.fields.area === 'Chopping boards', 'boards');
e = one('staff ne haath dhoye'); ok(e.type === 'handwash', 'handwash');
e = one('hand wash done'); ok(e.type === 'handwash', 'hand wash en');
e = one('pest check done koi keede nahi mile'); ok(e.type === 'pest_check' && e.fields.result === 'None found', 'pest none');
e = one('cockroach found near sink'); ok(e.fields.result === 'Found', 'pest found');
e = one('chicken 78 degree'); ok(e.type === 'cooking_temp' && e.fields.temperature === 78, 'cooked');
e = one('fridge check kiya'); ok(missingFields(e)[0] === 'temperature', 'missing temp');
fillMissing(e, 'temperature', 'chaar'); ok(e.fields.temperature === 4 && !missingFields(e).length, 'fill chaar');
// several records in one sentence
let r = P('milk 10 packets aaya, fridge 3 degree and floor saaf kiya');
ok(r.entries.length === 3 && r.entries.map((x) => x.type).join() === 'delivery,fridge_temp,cleaning', 'multi: ' + JSON.stringify(r.entries.map((x) => x.type)));
r = P('doodh 5 litre aur paneer 2 kg aaya'); ok(r.entries.length === 2 && r.entries[1].fields.item === 'Paneer', 'two deliveries');
r = P('hello bhai kaise ho'); ok(r.entries.length === 0 && r.unrecognised.length >= 1, 'noise');
r = P('milk 10 packets, blah blah'); ok(r.entries.length === 1 && r.unrecognised.length === 1, 'partial');
// sanity ranges
e = one('fridge 300 degree'); ok(missingFields(e).includes('temperature'), 'absurd temp asks again');
e = one('milk 0 packet'); ok(missingFields(e).includes('quantity'), 'zero qty');
// flags
ok(flagFor({ type: 'fridge_temp', fields: { temperature: 9, appliance: 'Fridge' } }, { fridgeLimit: 5 }), 'flag high');
ok(!flagFor({ type: 'fridge_temp', fields: { temperature: -19, appliance: 'Freezer' } }, {}), 'freezer ok');
ok(flagFor({ type: 'cooking_temp', fields: { temperature: 60, item: 'Chicken' } }, {}), 'cook low');
ok(readBack(e).includes('Milk'), 'readback');
console.log('parser tests ok:', n);
{ const r = P('fridge 3 degree hath dhoye milk 10 packets aaya'); const t = r.entries.map((e) => e.type).join(','); if (t !== 'fridge_temp,handwash,delivery') { console.log('FAIL no-comma split', t); process.exit(1); } console.log('no-comma split ok'); }
