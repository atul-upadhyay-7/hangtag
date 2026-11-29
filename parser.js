// Rule-based Hindi / Hinglish / English parser for kitchen voice updates.
// Runs locally. No network, no API key. Handles Roman and Devanagari text,
// several records in one sentence, Hindi number words and basic sanity checks.

// ---------- numbers ----------
const HI_ROMAN = ['shunya','ek','do','teen','char','paanch','chhe','saat','aath','nau','das','gyarah','barah','terah','chaudah','pandrah','solah','satrah','atharah','unnis','bees','ikkis','baais','teis','chaubis','pachchis','chhabbis','sattais','atthais','untis','tees'];
const HI_DEV = ['शून्य','एक','दो','तीन','चार','पांच','छह','सात','आठ','नौ','दस','ग्यारह','बारह','तेरह','चौदह','पंद्रह','सोलह','सत्रह','अठारह','उन्नीस','बीस','इक्कीस','बाईस','तेईस','चौबीस','पच्चीस','छब्बीस','सत्ताईस','अट्ठाईस','उनतीस','तीस'];
const NUM = {};
HI_ROMAN.forEach((w, i) => { NUM[w] = i; });
HI_DEV.forEach((w, i) => { NUM[w] = i; });
Object.assign(NUM, {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30,
  tin: 3, chaar: 4, panch: 5, che: 6, chheh: 6, chah: 6, nao: 9, dus: 10, 'पाँच': 5, 'छः': 6, 'छे': 6, 'दस': 10,
  'पन्द्रह': 15, 'आठ': 8,
  forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90, hundred: 100,
  chalis: 40, paintalis: 45, pachas: 50, pachpan: 55, saath: 60, painsath: 65, sattar: 70, pachahattar: 75, assi: 80, nabbe: 90, sau: 100,
  'चालीस': 40, 'पैंतालीस': 45, 'पचास': 50, 'पचपन': 55, 'साठ': 60, 'पैंसठ': 65, 'सत्तर': 70, 'पचहत्तर': 75, 'अस्सी': 80, 'नब्बे': 90, 'सौ': 100,
  'इकतीस': 31, 'बत्तीस': 32, 'तैंतीस': 33, 'चौंतीस': 34, 'पैंतीस': 35, 'छत्तीस': 36, 'सैंतीस': 37, 'अड़तीस': 38, 'उनतालीस': 39,
  ikattis: 31, battis: 32, taintis: 33, chauntis: 34, paintis: 35, chhattis: 36, saintis: 37, adtis: 38, untalis: 39,
  dhai: 2.5, 'ढाई': 2.5, derh: 1.5, dedh: 1.5, 'डेढ़': 1.5, 'डेढ': 1.5,
});
const DEV_DIGITS = { '०': '0', '१': '1', '२': '2', '३': '3', '४': '4', '५': '5', '६': '6', '७': '7', '८': '8', '९': '9' };
const MINUS = ['minus', 'negative', 'mainus', 'माइनस', 'ऋण'];

function normalise(text) {
  let t = String(text || '').toLowerCase();
  t = t.replace(/[०-९]/g, (d) => DEV_DIGITS[d]);
  t = t.replace(/°/g, ' degree ').replace(/º/g, ' degree ');
  t = t.replace(/(\d)\s*(c|celsius)\b/g, '$1 degree ');
  t = t.replace(/(\d)([a-z\u0900-\u097f])/g, '$1 $2').replace(/([a-z\u0900-\u097f])(\d)/g, '$1 $2');
  t = t.replace(/(\d)\s*(?:point|poin|दशमलव)\s*(\d)/g, '$1.$2');
  t = t.replace(/[!?;:"'()]/g, ' ');
  return t;
}
function tokenize(text) {
  return normalise(text).replace(/[,।]/g, ' , ').replace(/\.(?=\s|$)/g, ' , ').split(/\s+/).filter(Boolean);
}

// "saade teen" = 3.5, "twenty five" = 25, "3.5", "minus 18"
function numberAt(tokens, i) {
  let t = tokens[i];
  if (t === undefined) return null;
  if (['saade', 'sade', 'साढ़े', 'साढे', 'साड़े'].includes(t) && NUM[tokens[i + 1]] !== undefined) return { v: NUM[tokens[i + 1]] + 0.5, len: 2 };
  if (/^\d+(\.\d+)?$/.test(t)) return { v: parseFloat(t), len: 1 };
  if (NUM[t] === undefined) return null;
  let v = NUM[t];
  if (['point', 'poin', 'दशमलव'].includes(tokens[i + 1])) {
    const d = numberAt(tokens, i + 2);
    if (d && d.v >= 0 && d.v <= 9 && Number.isInteger(d.v)) return { v: v + d.v / 10, len: 2 + d.len };
  }
  // twenty five, thirty two
  if (v >= 20 && v % 10 === 0 && v < 100 && NUM[tokens[i + 1]] !== undefined && NUM[tokens[i + 1]] >= 1 && NUM[tokens[i + 1]] <= 9 && /[a-z]/.test(t) && /^(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)$/.test(t)) return { v: v + NUM[tokens[i + 1]], len: 2 };
  return { v, len: 1 };
}
function findNumbers(tokens) {
  const out = [];
  for (let i = 0; i < tokens.length; i++) {
    const n = numberAt(tokens, i);
    if (!n) continue;
    let v = n.v;
    if (i > 0 && MINUS.includes(tokens[i - 1])) v = -v;
    out.push({ v, idx: i, end: i + n.len - 1 });
    i += n.len - 1;
  }
  return out;
}
function nearestNumber(nums, idx) {
  // prefer the number just before the marker word, else just after
  const before = nums.filter((n) => n.end < idx).pop();
  if (before && idx - before.end <= 2) return before;
  const after = nums.find((n) => n.idx > idx);
  if (after && after.idx - idx <= 3) return after;
  return before || after || null;
}

// ---------- vocabulary ----------
const UNITS = [
  { key: 'packet', words: ['packet', 'packets', 'pkt', 'pkts', 'पैकेट', 'पैकेट्स', 'पैकट'] },
  { key: 'kg', words: ['kg', 'kgs', 'kilo', 'kilos', 'kilogram', 'किलो', 'केजी', 'किलोग्राम'] },
  { key: 'g', words: ['gram', 'grams', 'gm', 'ग्राम'] },
  { key: 'litre', words: ['litre', 'liter', 'litres', 'liters', 'ltr', 'lt', 'लीटर'] },
  { key: 'dozen', words: ['dozen', 'darjan', 'दर्जन'] },
  { key: 'crate', words: ['crate', 'crates', 'कैरेट', 'क्रेट'] },
  { key: 'piece', words: ['piece', 'pieces', 'pcs', 'pc', 'पीस', 'नग'] },
  { key: 'bag', words: ['bag', 'bags', 'bori', 'बोरी', 'बैग'] },
  { key: 'tray', words: ['tray', 'trays', 'ट्रे'] },
  { key: 'tin', words: ['tin', 'tins', 'dabba', 'dabbe', 'डब्बा', 'डिब्बा', 'डिब्बे'] },
];
const ITEMS = [
  ['Milk', ['milk', 'doodh', 'dudh', 'दूध']],
  ['Paneer', ['paneer', 'पनीर']],
  ['Eggs', ['egg', 'eggs', 'anda', 'ande', 'अंडा', 'अंडे']],
  ['Chicken', ['chicken', 'murgi', 'murga', 'मुर्गी', 'मुर्गा', 'चिकन']],
  ['Mutton', ['mutton', 'gosht', 'मटन', 'गोश्त']],
  ['Fish', ['fish', 'machhli', 'machli', 'मछली', 'फिश']],
  ['Rice', ['rice', 'chawal', 'चावल']],
  ['Atta', ['atta', 'aata', 'flour', 'आटा']],
  ['Maida', ['maida', 'मैदा']],
  ['Besan', ['besan', 'बेसन']],
  ['Oil', ['oil', 'tel', 'तेल']],
  ['Ghee', ['ghee', 'घी']],
  ['Butter', ['butter', 'makhan', 'मक्खन', 'बटर']],
  ['Cheese', ['cheese', 'चीज़', 'चीज']],
  ['Cream', ['cream', 'malai', 'क्रीम', 'मलाई']],
  ['Curd', ['curd', 'dahi', 'दही']],
  ['Vegetables', ['vegetables', 'vegetable', 'sabzi', 'sabji', 'sabzi', 'सब्जी', 'सब्ज़ी', 'सब्जियां']],
  ['Onion', ['onion', 'pyaaz', 'pyaz', 'pyaj', 'प्याज', 'प्याज़']],
  ['Potato', ['potato', 'aloo', 'alu', 'आलू']],
  ['Tomato', ['tomato', 'tamatar', 'टमाटर']],
  ['Dal', ['dal', 'daal', 'दाल']],
  ['Sugar', ['sugar', 'chini', 'cheeni', 'चीनी', 'शक्कर']],
  ['Salt', ['salt', 'namak', 'नमक']],
  ['Bread', ['bread', 'pav', 'ब्रेड', 'पाव']],
  ['Masala', ['masala', 'masale', 'मसाला', 'मसाले']],
  ['Water', ['water', 'paani', 'pani', 'पानी']],
];
const AREAS = [
  ['Floor', ['floor', 'farsh', 'pocha', 'फर्श', 'फ़र्श', 'पोछा', 'पोंछा']],
  ['Counter', ['counter', 'platform', 'काउंटर', 'प्लेटफार्म', 'प्लेटफॉर्म']],
  ['Kitchen', ['kitchen', 'rasoi', 'किचन', 'रसोई']],
  ['Fridge', ['fridge', 'freezer', 'फ्रिज', 'फ्रीज', 'फ्रीजर']],
  ['Utensils', ['utensils', 'utensil', 'bartan', 'बर्तन']],
  ['Washroom', ['washroom', 'toilet', 'bathroom', 'वॉशरूम', 'टॉयलेट', 'बाथरूम']],
  ['Chopping boards', ['chopping', 'cutting', 'board', 'boards', 'तख्ता', 'चॉपिंग', 'बोर्ड']],
  ['Dustbin', ['dustbin', 'bin', 'kachra', 'डस्टबिन', 'कचरा', 'कूड़ा', 'कूड़ेदान']],
  ['Stove', ['stove', 'gas', 'chulha', 'burner', 'चूल्हा', 'गैस', 'स्टोव']],
  ['Sink', ['sink', 'basin', 'सिंक']],
  ['Walls', ['wall', 'walls', 'deewar', 'दीवार']],
  ['Exhaust', ['exhaust', 'chimney', 'चिमनी', 'एक्जॉस्ट']],
  ['Storage', ['storage', 'store', 'godown', 'bhandar', 'स्टोर', 'गोदाम']],
  ['Dining area', ['dining', 'hall', 'डाइनिंग', 'हॉल']],
];
const W = {
  fridge: ['fridge', 'freezer', 'refrigerator', 'frij', 'फ्रिज', 'फ्रीज', 'फ्रीजर'],
  freezer: ['freezer', 'फ्रीजर'],
  temp: ['degree', 'degrees', 'celsius', 'temperature', 'temp', 'डिग्री', 'तापमान', 'सेल्सियस', 'tapman'],
  clean: ['clean', 'cleaned', 'cleaning', 'saaf', 'safai', 'sanitise', 'sanitize', 'sanitised', 'sanitized', 'mopped', 'mop', 'wiped', 'swept', 'jhaadu', 'सफाई', 'साफ', 'सैनिटाइज', 'पोछा', 'पोंछा', 'झाड़ू'],
  hands: ['handwash', 'handwashing', 'sanitiser', 'sanitizer', 'dhoye', 'dhoe', 'dhoya', 'धोए', 'धोये', 'धोया', 'हैंडवॉश'],
  hand: ['hand', 'hands', 'haath', 'hath', 'हाथ'],
  cooked: ['cooked', 'cook', 'cooking', 'core', 'internal', 'pakaya', 'pakka', 'pakke', 'pak', 'पका', 'पकाया', 'पक्का', 'कुकिंग', 'hot', 'garam', 'गरम'],
  pest: ['pest', 'pests', 'cockroach', 'cockroaches', 'rat', 'rats', 'mice', 'keede', 'keeda', 'chuha', 'chuhe', 'makkhi', 'कीड़े', 'कीड़ा', 'चूहा', 'चूहे', 'तिलचट्टा', 'मक्खी', 'कॉकरोच', 'पेस्ट'],
  discard: ['discard', 'discarded', 'throw', 'threw', 'thrown', 'dump', 'dumped', 'waste', 'wasted', 'fenka', 'fenke', 'phenka', 'phenke', 'phek', 'फेंका', 'फेंके', 'फेंक', 'kharab', 'खराब', 'expired', 'expire', 'expiry', 'spoil', 'spoiled', 'spoilt', 'sada', 'sade', 'सड़ा', 'सड़े', 'एक्सपायर', 'एक्सपायरी'],
  expired: ['expired', 'expire', 'expiry', 'एक्सपायर', 'एक्सपायरी'],
  spoiled: ['spoil', 'spoiled', 'spoilt', 'kharab', 'खराब', 'sada', 'sade', 'सड़ा', 'सड़े', 'smell', 'bad'],
  sick: ['sick', 'ill', 'unwell', 'fever', 'bukhar', 'bukhaar', 'बुखार', 'cough', 'khansi', 'खांसी', 'cold', 'sardi', 'सर्दी', 'bimar', 'bimaar', 'बीमार', 'infection', 'vomiting', 'loose'],
  staff: ['staff', 'worker', 'workers', 'cook', 'cooks', 'karmchari', 'कर्मचारी', 'स्टाफ', 'sab', 'सब', 'everyone', 'all'],
  fit: ['fit', 'healthy', 'fine', 'theek', 'thik', 'tandurust', 'ठीक', 'स्वस्थ', 'तंदुरुस्त'],
  oilw: ['oil', 'tel', 'तेल', 'fryer', 'frying'],
  change: ['change', 'changed', 'badla', 'badal', 'badli', 'बदला', 'बदल', 'बदली', 'replaced', 'replace', 'fresh'],
  negative: ['no', 'not', 'nahi', 'nahin', 'koi', 'none', 'nothing', 'nil', 'nhi', 'नहीं', 'नही', 'कोई', 'नो'],
  found: ['found', 'mila', 'mile', 'dikha', 'dikhe', 'seen', 'sighting', 'मिला', 'मिले', 'दिखा', 'दिखे', 'दिखाई'],
  yes: ['yes', 'yeah', 'yep', 'haan', 'han', 'ha', 'ji', 'correct', 'sahi', 'theek', 'ok', 'okay', 'हां', 'हाँ', 'हा', 'जी', 'सही', 'ठीक'],
  no: ['no', 'nope', 'nahi', 'nahin', 'nhi', 'cancel', 'galat', 'नहीं', 'नही', 'गलत'],
};
// Speech recognisers often drop or swap one letter. Snap near-misses of long keywords to the keyword.
const KEYS = new Set();
const addKeys = (arr) => arr.forEach((w) => { if (/^[a-z]{5,}$/.test(w)) KEYS.add(w); });
Object.values(W).forEach(addKeys); UNITS.forEach((u) => addKeys(u.words)); ITEMS.forEach((i) => addKeys(i[1])); AREAS.forEach((a) => addKeys(a[1]));
function editDist(a, b, max) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]; let low = i;
    for (let j = 1; j <= b.length; j++) { cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); low = Math.min(low, cur[j]); }
    if (low > max) return max + 1; prev = cur;
  }
  return prev[b.length];
}
const snapCache = new Map();
function snap(t) {
  if (!/^[a-z]{5,}$/.test(t) || KEYS.has(t) || NUM[t] !== undefined) return t;
  if (snapCache.has(t)) return snapCache.get(t);
  const max = t.length >= 9 ? 2 : 1; let best = t, bd = max + 1;
  for (const k of KEYS) { const d = editDist(t, k, max); if (d < bd || (d === bd && k.length === t.length)) { bd = d; best = k; } }
  snapCache.set(t, bd <= max ? best : t); return snapCache.get(t);
}
const any = (tokens, words) => tokens.some((t) => words.includes(t));
const unitOf = (t) => (UNITS.find((u) => u.words.includes(t)) || {}).key;
const itemOf = (tokens) => { const f = ITEMS.find((it) => any(tokens, it[1])); return f ? f[0] : null; };
const areaOf = (tokens) => { const f = AREAS.find((a) => any(tokens, a[1])); return f ? f[0] : null; };

// ---------- one clause -> one entry ----------
function parseClause(clauseTokens, raw) {
  const tokens = clauseTokens;
  const nums = findNumbers(tokens);
  const out = { type: null, fields: {}, raw };
  const hasTemp = any(tokens, W.temp);
  const tempIdx = tokens.findIndex((t) => W.temp.includes(t));
  const unitIdx = tokens.findIndex((t) => unitOf(t));
  const item = itemOf(tokens);
  const isClean = any(tokens, W.clean);
  const isFridge = any(tokens, W.fridge);
  const isHands = any(tokens, W.hands) || (any(tokens, W.hand) && (isClean || any(tokens, ['wash', 'washed', 'धोए', 'धोये', 'धोया'])));
  const isPest = any(tokens, W.pest) || (tokens.includes('pest'));
  const isSick = any(tokens, W.sick) || (any(tokens, W.staff) && any(tokens, W.fit));
  const isDiscard = any(tokens, W.discard) && (item || unitIdx >= 0 || any(tokens, W.expired) || tokens.length > 1);
  const isOil = any(tokens, W.oilw) && any(tokens, W.change);

  if (isHands) {
    out.type = 'handwash';
  } else if (isOil) {
    out.type = 'oil_change';
    out.fields.item = any(tokens, ['fryer', 'frying']) ? 'Frying oil' : 'Oil';
  } else if (isDiscard) {
    out.type = 'discard';
    out.fields.item = item || areaOrWord(tokens);
    out.fields.reason = any(tokens, W.expired) ? 'Expired' : any(tokens, W.spoiled) ? 'Spoiled' : 'Other';
    if (unitIdx >= 0) { out.fields.unit = unitOf(tokens[unitIdx]); const n = nearestNumber(nums, unitIdx); if (n) out.fields.quantity = n.v; }
    if (!out.fields.item) delete out.fields.item;
  } else if (isSick) {
    out.type = 'staff_health';
    const fit = any(tokens, W.fit) || any(tokens, W.negative);
    if (any(tokens, W.sick) && !any(tokens, W.negative)) out.fields.result = 'Someone unwell';
    else if (fit) out.fields.result = 'All fit';
  } else if (isPest) {
    out.type = 'pest_check';
    const neg = any(tokens, W.negative), found = any(tokens, W.found);
    if (neg) out.fields.result = 'None found';
    else if (found) out.fields.result = 'Found';
  } else if (isFridge && !isClean && !item) {
    out.type = 'fridge_temp';
    out.fields.appliance = any(tokens, W.freezer) ? 'Freezer' : 'Fridge';
    const n = hasTemp ? nearestNumber(nums, tempIdx) : nums[0];
    if (n) out.fields.temperature = n.v;
  } else if (isClean) {
    out.type = 'cleaning';
    const a = areaOf(tokens);
    if (a) out.fields.area = a;
  } else if (item && hasTemp && (any(tokens, W.cooked) || true) && unitIdx < 0 && nums.length) {
    // "chicken 75 degree" = cooked / core temperature of a food item
    out.type = 'cooking_temp';
    out.fields.item = item;
    const n = nearestNumber(nums, tempIdx);
    if (n) out.fields.temperature = n.v;
  } else if (item || unitIdx >= 0) {
    out.type = 'delivery';
    if (item) out.fields.item = item;
    if (unitIdx >= 0) {
      out.fields.unit = unitOf(tokens[unitIdx]);
      const n = nearestNumber(nums, unitIdx);
      if (n) out.fields.quantity = n.v;
    } else if (nums.length) out.fields.quantity = nums[0].v;
  }
  return out;
}

const STOP = new Set(['the', 'a', 'an', 'of', 'is', 'was', 'were', 'ka', 'ki', 'ke', 'ko', 'ne', 'hai', 'tha', 'kiya', 'kar', 'diya', 'did', 'done', 'today', 'aaj', 'discard', 'discarded', 'throw', 'threw', 'thrown', 'waste', 'wasted', 'expired', 'spoiled', 'spoilt', 'kharab', 'fenka', 'phenka', 'sada', 'dump', 'dumped']);
function areaOrWord(tokens) {
  const w = tokens.filter((t) => /^[a-z\u0900-\u097f]{3,}$/.test(t) && !STOP.has(t) && !W.discard.includes(t) && unitOf(t) === undefined);
  return w.length ? w[w.length - 1].replace(/^./, (c) => c.toUpperCase()) : null;
}
const SPLIT_WORDS = new Set(['and', 'aur', 'phir', 'fir', 'then', 'also', 'plus', 'और', 'फिर', 'तथा', 'bhi', 'भी']);
function parseUtterance(text) {
  const tokens = tokenize(text).map(snap);
  const clauses = [[]];
  tokens.forEach((t) => {
    if (t === ',' || SPLIT_WORDS.has(t)) { if (clauses[clauses.length - 1].length) clauses.push([]); } else clauses[clauses.length - 1].push(t);
  });
  const entries = [], unrecognised = [];
  // speech often has no commas: "fridge 3 degree hath dhoye" is two records. Split a clause where a finished
  // record (it has a number) is followed by words that make a different record.
  const pieces = [];
  clauses.filter((c) => c.length).forEach((c) => {
    let rest = c, guard = 0;
    while (rest.length > 2 && guard++ < 6) {
      let cut = -1;
      for (let i = 1; i < rest.length; i++) {
        const a = rest.slice(0, i), b = rest.slice(i);
        const ea = parseClause(a, a.join(' ')), eb = parseClause(b, b.join(' '));
        if (ea.type && eb.type && ea.type !== eb.type && !(ea.type === 'delivery' && eb.type === 'discard') && !missingFields(ea).length && (findNumbers(a).length || !(REQUIRED[ea.type] || []).length)) { cut = i; break; }
      }
      if (cut < 0) break;
      pieces.push(rest.slice(0, cut)); rest = rest.slice(cut);
    }
    pieces.push(rest);
  });
  pieces.forEach((c) => {
    const e = parseClause(c, c.join(' '));
    if (e.type) entries.push(e); else unrecognised.push(c.join(' '));
  });
  // "milk 10 packets aur paneer 2 kg" is two clauses; but "fridge 3 degree aur freezer minus 18" also fine.
  return { raw: text, entries, unrecognised };
}

// ---------- follow-up answers ----------
function fillMissing(entry, field, text) {
  const tokens = tokenize(text);
  if (field === 'temperature' || field === 'quantity') {
    const nums = findNumbers(tokens);
    if (nums.length) {
      entry.fields[field] = nums[0].v;
      if (field === 'quantity' && !entry.fields.unit) { const u = tokens.map(unitOf).find(Boolean); if (u) entry.fields.unit = u; }
    }
  } else if (field === 'item') {
    entry.fields.item = itemOf(tokens) || (tokens.length ? tokens.join(' ') : undefined);
  } else if (field === 'area') {
    entry.fields.area = areaOf(tokens) || (tokens.length ? tokens.join(' ') : undefined);
  } else if (field === 'result' && entry.type === 'staff_health') {
    if (any(tokens, W.negative) || any(tokens, W.no) || any(tokens, W.fit)) entry.fields.result = 'All fit';
    else if (any(tokens, W.yes) || any(tokens, W.sick)) entry.fields.result = 'Someone unwell';
  } else if (field === 'result') {
    if (any(tokens, W.negative) || any(tokens, W.no)) entry.fields.result = 'None found';
    else if (any(tokens, W.found) || any(tokens, W.yes)) entry.fields.result = 'Found';
  }
  return entry;
}

// ---------- rules ----------
const REQUIRED = {
  delivery: ['item', 'quantity'],
  fridge_temp: ['temperature'],
  cooking_temp: ['item', 'temperature'],
  cleaning: ['area'],
  handwash: [],
  pest_check: ['result'],
  discard: ['item'],
  staff_health: ['result'],
  oil_change: [],
};
const RANGES = { temperature: { fridge_temp: [-40, 30], cooking_temp: [0, 300] }, quantity: { any: [0.001, 10000] } };
function inRange(entry, field) {
  const v = entry.fields[field];
  if (typeof v !== 'number' || !Number.isFinite(v)) return false;
  const r = field === 'temperature' ? RANGES.temperature[entry.type] : RANGES.quantity.any;
  return !r || (v >= r[0] && v <= r[1]);
}
// fields that are absent or out of range; the app asks again for the first one
function missingFields(entry) {
  return (REQUIRED[entry.type] || []).filter((f) => {
    const v = entry.fields[f];
    if (v === undefined || v === null || v === '') return true;
    if (f === 'temperature' || f === 'quantity') return !inRange(entry, f);
    return false;
  });
}
const QUESTIONS = {
  item: { en: 'Which item was it?', hi: 'कौन सा सामान था?' },
  quantity: { en: 'How much quantity?', hi: 'कितनी मात्रा थी?' },
  temperature: { en: 'What was the temperature in degrees?', hi: 'तापमान कितने डिग्री था?' },
  area: { en: 'Which area did you clean?', hi: 'कौन सी जगह साफ की?' },
  result: { en: 'Was anything found? Say yes or no.', hi: 'क्या कुछ मिला? हाँ या नहीं बोलिए।' },
  resultHealth: { en: 'Is any staff member unwell? Say yes or no.', hi: 'क्या कोई स्टाफ बीमार है? हाँ या नहीं बोलिए।' },
};
const BAD_VALUE = { en: 'That number does not look right.', hi: 'यह संख्या सही नहीं लग रही।' };
function questionFor(entry, field, lang) {
  const q = QUESTIONS[field === 'result' && entry.type === 'staff_health' ? 'resultHealth' : field][lang === 'hi' ? 'hi' : 'en'];
  const v = entry.fields[field];
  const bad = v !== undefined && (field === 'temperature' || field === 'quantity');
  return bad ? `${BAD_VALUE[lang === 'hi' ? 'hi' : 'en']} ${q}` : q;
}

const LABELS = { delivery: 'Delivery', fridge_temp: 'Temperature', cooking_temp: 'Cooked temperature', cleaning: 'Cleaning', handwash: 'Hand wash', pest_check: 'Pest check', discard: 'Discarded food', staff_health: 'Staff health', oil_change: 'Oil change' };
function readBack(entry) {
  const f = entry.fields;
  switch (entry.type) {
    case 'delivery': return `Delivery: ${f.item}, ${f.quantity}${f.unit ? ' ' + f.unit : ''}.`;
    case 'fridge_temp': return `${f.appliance || 'Fridge'} temperature: ${f.temperature} degrees Celsius.`;
    case 'cooking_temp': return `Cooked temperature: ${f.item}, ${f.temperature} degrees Celsius.`;
    case 'cleaning': return `Cleaning done: ${f.area}.`;
    case 'handwash': return 'Hand washing done.';
    case 'pest_check': return `Pest check: ${f.result}.`;
    case 'discard': return `Discarded: ${f.item}${f.quantity ? ', ' + f.quantity + (f.unit ? ' ' + f.unit : '') : ''}${f.reason && f.reason !== 'Other' ? ', ' + f.reason.toLowerCase() : ''}.`;
    case 'staff_health': return f.result === 'All fit' ? 'Staff health: all fit.' : 'Staff health: someone unwell.';
    case 'oil_change': return `${f.item || 'Oil'} changed.`;
    default: return '';
  }
}

// Limits are set by the manager (defaults are placeholders, not official limits).
function flagFor(entry, settings) {
  const f = entry.fields, s = settings || {};
  if (entry.type === 'fridge_temp' && typeof f.temperature === 'number') {
    const freezer = f.appliance === 'Freezer';
    const limit = freezer ? (typeof s.freezerLimit === 'number' ? s.freezerLimit : -18) : (typeof s.fridgeLimit === 'number' ? s.fridgeLimit : 5);
    if (f.temperature > limit) return `Above your set limit of ${limit} C. Out of limit. Check the door, then record again.`;
  }
  if (entry.type === 'cooking_temp' && typeof f.temperature === 'number') {
    const limit = typeof s.cookLimit === 'number' ? s.cookLimit : 75;
    if (f.temperature < limit) return `Below your set cooked limit of ${limit} C`;
  }
  if (entry.type === 'pest_check' && f.result === 'Found') return 'Pest sighting. Tell the manager.';
  if (entry.type === 'staff_health' && f.result === 'Someone unwell') return 'Staff unwell. Tell the manager.';
  return null;
}

const DAILY_CHECKS = [
  { type: 'fridge_temp', label: 'Fridge temperature' },
  { type: 'cleaning', label: 'Kitchen cleaning' },
  { type: 'handwash', label: 'Hand washing' },
  { type: 'delivery', label: 'Delivery received', optional: true },
  { type: 'cooking_temp', label: 'Cooked temperature', optional: true },
  { type: 'pest_check', label: 'Pest check', optional: true },
  { type: 'staff_health', label: 'Staff health', optional: true },
  { type: 'discard', label: 'Food discarded', optional: true },
  { type: 'oil_change', label: 'Oil change', optional: true },
];

module.exports = { parseUtterance, fillMissing, missingFields, questionFor, readBack, flagFor, DAILY_CHECKS, LABELS, tokenize, W };
