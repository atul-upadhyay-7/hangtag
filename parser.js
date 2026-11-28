// Rule-based Hindi / Hinglish / English parser for kitchen voice updates.
// No network, no API key. Works on Devanagari and Roman text.

const NUM_WORDS = {
  zero: 0, shunya: 0, 'शून्य': 0,
  one: 1, ek: 1, 'एक': 1,
  two: 2, do: 2, 'दो': 2,
  three: 3, teen: 3, tin: 3, 'तीन': 3,
  four: 4, char: 4, chaar: 4, 'चार': 4,
  five: 5, paanch: 5, panch: 5, 'पांच': 5, 'पाँच': 5,
  six: 6, chhe: 6, che: 6, 'छह': 6, 'छः': 6,
  seven: 7, saat: 7, 'सात': 7,
  eight: 8, aath: 8, 'आठ': 8,
  nine: 9, nau: 9, 'नौ': 9,
  ten: 10, das: 10, 'दस': 10,
  twelve: 12, barah: 12, 'बारह': 12,
  fifteen: 15, pandrah: 15, 'पंद्रह': 15,
  twenty: 20, bees: 20, 'बीस': 20,
  'पच्चीस': 25, pachchis: 25,
  fifty: 50, pachas: 50, 'पचास': 50,
  hundred: 100, sau: 100, 'सौ': 100,
};

const UNITS = [
  { key: 'packet', words: ['packet', 'packets', 'pkt', 'पैकेट', 'पैकेट्स'] },
  { key: 'kg', words: ['kg', 'kilo', 'kilos', 'किलो', 'केजी'] },
  { key: 'litre', words: ['litre', 'liter', 'litres', 'liters', 'lt', 'लीटर'] },
  { key: 'dozen', words: ['dozen', 'darjan', 'दर्जन'] },
  { key: 'crate', words: ['crate', 'crates', 'कैरेट'] },
  { key: 'piece', words: ['piece', 'pieces', 'pcs', 'पीस', 'नग'] },
];

const ITEMS = [
  { name: 'Milk', words: ['milk', 'doodh', 'dudh', 'दूध'] },
  { name: 'Paneer', words: ['paneer', 'पनीर'] },
  { name: 'Eggs', words: ['egg', 'eggs', 'anda', 'ande', 'अंडा', 'अंडे'] },
  { name: 'Chicken', words: ['chicken', 'murgi', 'मुर्गी', 'चिकन'] },
  { name: 'Rice', words: ['rice', 'chawal', 'चावल'] },
  { name: 'Atta', words: ['atta', 'aata', 'flour', 'आटा'] },
  { name: 'Oil', words: ['oil', 'tel', 'तेल'] },
  { name: 'Vegetables', words: ['vegetables', 'sabzi', 'sabji', 'सब्जी', 'सब्ज़ी'] },
  { name: 'Curd', words: ['curd', 'dahi', 'दही'] },
  { name: 'Dal', words: ['dal', 'daal', 'दाल'] },
];

const FRIDGE_WORDS = ['fridge', 'freezer', 'refrigerator', 'frij', 'फ्रिज', 'फ्रीज', 'फ्रीजर'];
const TEMP_WORDS = ['degree', 'degrees', 'celsius', 'temperature', 'temp', 'डिग्री', 'तापमान'];
const CLEAN_WORDS = ['clean', 'cleaned', 'cleaning', 'saaf', 'safai', 'sanitise', 'sanitize', 'mopped', 'पोछा', 'सफाई', 'साफ', 'सैनिटाइज'];
const AREAS = [
  { name: 'Floor', words: ['floor', 'farsh', 'फर्श', 'फ़र्श', 'pocha', 'पोछा'] },
  { name: 'Counter', words: ['counter', 'platform', 'काउंटर', 'प्लेटफार्म'] },
  { name: 'Kitchen', words: ['kitchen', 'rasoi', 'किचन', 'रसोई'] },
  { name: 'Fridge', words: ['fridge', 'फ्रिज'] },
  { name: 'Utensils', words: ['utensils', 'bartan', 'बर्तन'] },
  { name: 'Washroom', words: ['washroom', 'toilet', 'वॉशरूम', 'टॉयलेट'] },
];
const MINUS_WORDS = ['minus', 'negative', 'mainus', 'माइनस'];

function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[.,!?;:।]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
}

function hasAny(tokens, words) {
  return tokens.some((t) => words.includes(t));
}

// Returns a number for a token ("3", "3.5", "teen") or null.
function toNumber(tok) {
  if (/^-?\d+(\.\d+)?$/.test(tok)) return parseFloat(tok);
  if (Object.prototype.hasOwnProperty.call(NUM_WORDS, tok)) return NUM_WORDS[tok];
  return null;
}

function findNumberNear(tokens, markerIdx) {
  // prefer the number just before the marker word ("3 degree"), else just after
  for (let d = 1; d <= 2; d++) {
    const b = markerIdx - d;
    if (b >= 0 && toNumber(tokens[b]) !== null) return { value: toNumber(tokens[b]), idx: b };
  }
  for (let d = 1; d <= 2; d++) {
    const a = markerIdx + d;
    if (a < tokens.length && toNumber(tokens[a]) !== null) return { value: toNumber(tokens[a]), idx: a };
  }
  return null;
}

function findItem(tokens) {
  for (const it of ITEMS) if (hasAny(tokens, it.words)) return it.name;
  return null;
}

function parseUtterance(text) {
  const tokens = tokenize(text);
  const out = { type: null, fields: {}, raw: text };
  if (!tokens.length) return out;

  const isFridge = hasAny(tokens, FRIDGE_WORDS);
  const tempIdx = tokens.findIndex((t) => TEMP_WORDS.includes(t));
  const unitIdx = tokens.findIndex((t) => UNITS.some((u) => u.words.includes(t)));
  const isClean = hasAny(tokens, CLEAN_WORDS);
  const item = findItem(tokens);

  if (isFridge && !isClean && !item) {
    out.type = 'fridge_temp';
    let temp = null;
    if (tempIdx >= 0) temp = findNumberNear(tokens, tempIdx);
    if (!temp) {
      const i = tokens.findIndex((t) => toNumber(t) !== null);
      if (i >= 0) temp = { value: toNumber(tokens[i]), idx: i };
    }
    if (temp) {
      let v = temp.value;
      if (temp.idx > 0 && MINUS_WORDS.includes(tokens[temp.idx - 1])) v = -v;
      out.fields.temperature = v;
    }
    out.fields.unit = 'C';
  } else if (isClean) {
    out.type = 'cleaning';
    const area = AREAS.find((a) => hasAny(tokens, a.words));
    if (area) out.fields.area = area.name;
  } else if (item || unitIdx >= 0) {
    out.type = 'delivery';
    if (item) out.fields.item = item;
    if (unitIdx >= 0) {
      const unit = UNITS.find((u) => u.words.includes(tokens[unitIdx]));
      out.fields.unit = unit.key;
      const n = findNumberNear(tokens, unitIdx);
      if (n) out.fields.quantity = n.value;
    } else {
      const i = tokens.findIndex((t) => toNumber(t) !== null);
      if (i >= 0) out.fields.quantity = toNumber(tokens[i]);
    }
  }
  return out;
}

// Answer to a follow-up question: fill the one missing field.
function fillMissing(entry, field, text) {
  const tokens = tokenize(text);
  if (field === 'temperature' || field === 'quantity') {
    const i = tokens.findIndex((t) => toNumber(t) !== null);
    if (i >= 0) {
      let v = toNumber(tokens[i]);
      if (i > 0 && MINUS_WORDS.includes(tokens[i - 1])) v = -v;
      entry.fields[field] = v;
      if (field === 'quantity' && !entry.fields.unit) {
        const u = UNITS.find((x) => hasAny(tokens, x.words));
        if (u) entry.fields.unit = u.key;
      }
    }
  } else if (field === 'item') {
    const it = findItem(tokens);
    if (it) entry.fields.item = it;
    else if (tokens.length) entry.fields.item = tokens.join(' ');
  } else if (field === 'area') {
    const a = AREAS.find((x) => hasAny(tokens, x.words));
    if (a) entry.fields.area = a.name;
    else if (tokens.length) entry.fields.area = tokens.join(' ');
  }
  return entry;
}

const REQUIRED = {
  delivery: ['item', 'quantity'],
  fridge_temp: ['temperature'],
  cleaning: ['area'],
};

const QUESTIONS = {
  item: { en: 'Which item was it?', hi: 'कौन सा सामान था?' },
  quantity: { en: 'How much quantity?', hi: 'कितनी मात्रा थी?' },
  temperature: { en: 'What was the fridge temperature in degrees?', hi: 'फ्रिज का तापमान कितने डिग्री था?' },
  area: { en: 'Which area did you clean?', hi: 'कौन सी जगह साफ की?' },
};

function missingFields(entry) {
  const req = REQUIRED[entry.type] || [];
  return req.filter((f) => entry.fields[f] === undefined || entry.fields[f] === null || entry.fields[f] === '');
}

function readBack(entry) {
  const f = entry.fields;
  switch (entry.type) {
    case 'delivery': return `Delivery: ${f.item}, ${f.quantity}${f.unit ? ' ' + f.unit : ''}.`;
    case 'fridge_temp': return `Fridge temperature: ${f.temperature} degrees Celsius.`;
    case 'cleaning': return `Cleaning done: ${f.area}.`;
    default: return '';
  }
}

// Fridge limit is set by the manager (default 5 C). Not a food-safety claim.
function flagFor(entry, settings) {
  if (entry.type === 'fridge_temp' && typeof entry.fields.temperature === 'number') {
    const limit = settings && typeof settings.fridgeLimit === 'number' ? settings.fridgeLimit : 5;
    if (entry.fields.temperature > limit) return `Above your set limit of ${limit} C`;
  }
  return null;
}

const DAILY_CHECKS = [
  { type: 'fridge_temp', label: 'Fridge temperature' },
  { type: 'cleaning', label: 'Kitchen cleaning' },
  { type: 'delivery', label: 'Delivery received', optional: true },
];

module.exports = { parseUtterance, fillMissing, missingFields, readBack, flagFor, QUESTIONS, DAILY_CHECKS };
