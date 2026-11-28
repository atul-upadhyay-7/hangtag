// Small dependency-free PDF writer: A4, Helvetica / Courier, rules, filled boxes, page numbers.
const W = 595, H = 842;
const FONTS = { F1: 'Helvetica', F2: 'Helvetica-Bold', F3: 'Courier' };

function enc(s) {
  // WinAnsi only. Anything else (for example Devanagari) becomes '?'.
  return String(s).replace(/[^\x20-\x7e]/g, '?').replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}
const rgb = (c) => c.map((v) => (v / 255).toFixed(3)).join(' ');
const width = (s, size, font) => String(s).length * size * (font === 'F3' ? 0.6 : font === 'F2' ? 0.56 : 0.5);

function wrap(s, size, font, maxW) {
  const words = String(s).split(/\s+/); const lines = []; let cur = '';
  words.forEach((w) => {
    const t = cur ? cur + ' ' + w : w;
    if (width(t, size, font) > maxW && cur) { lines.push(cur); cur = w; } else cur = t;
  });
  if (cur) lines.push(cur);
  return lines.length ? lines : [''];
}

class Doc {
  constructor() { this.pages = []; this.newPage(); }
  newPage() { this.ops = []; this.pages.push(this.ops); this.y = H - 50; }
  text(x, y, size, font, str, color) {
    this.ops.push(`BT ${rgb(color || [0, 0, 0])} rg /${font} ${size} Tf ${x.toFixed(1)} ${y.toFixed(1)} Td (${enc(str)}) Tj ET`);
  }
  rect(x, y, w, h, color) { this.ops.push(`${rgb(color)} rg ${x} ${y} ${w} ${h} re f`); }
  line(x1, y1, x2, y2, lw, color) { this.ops.push(`${rgb(color || [0, 0, 0])} RG ${lw || 0.5} w ${x1} ${y1} m ${x2} ${y2} l S`); }
  need(h) { if (this.y - h < 60) this.newPage(); }
  build() {
    const total = this.pages.length;
    const objs = [];
    const add = (s) => { objs.push(s); return objs.length; };
    add('<< /Type /Catalog /Pages 2 0 R >>');
    add(`<< /Type /Pages /Kids [${this.pages.map((_, i) => `${6 + i * 2} 0 R`).join(' ')}] /Count ${total} >>`);
    add(`<< /Type /Font /Subtype /Type1 /BaseFont /${FONTS.F1} /Encoding /WinAnsiEncoding >>`);
    add(`<< /Type /Font /Subtype /Type1 /BaseFont /${FONTS.F2} /Encoding /WinAnsiEncoding >>`);
    add(`<< /Type /Font /Subtype /Type1 /BaseFont /${FONTS.F3} /Encoding /WinAnsiEncoding >>`);
    this.pages.forEach((ops, i) => {
      const footer = `BT 0.4 0.4 0.4 rg /F1 8 Tf ${W - 110} 28 Td (${enc(`Page ${i + 1} of ${total}`)}) Tj ET`;
      const content = ops.concat([footer]).join('\n');
      add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents ${7 + i * 2} 0 R >>`);
      add(`<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`);
    });
    let out = '%PDF-1.4\n'; const offs = [];
    objs.forEach((o, i) => { offs.push(Buffer.byteLength(out, 'latin1')); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
    const x = Buffer.byteLength(out, 'latin1');
    out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('');
    out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
    return Buffer.from(out, 'latin1');
  }
}

// data: { title, date, limits:[str], checks:[{label,done,optional}], records:[{time,check,detail,by,flag}], disclaimer }
function dailyReport(data) {
  const INK = [18, 18, 17], PINK = [214, 205, 185], MINT = [109, 242, 194], RED = [215, 38, 61], GREY = [110, 100, 120];
  const d = new Doc();
  d.rect(0, H - 90, W, 90, INK);
  d.text(40, H - 45, 22, 'F2', data.title, [255, 243, 220]);
  d.text(40, H - 68, 11, 'F1', 'Daily kitchen record  |  ' + data.date, [255, 243, 220]);
  d.rect(0, H - 94, W, 4, PINK);
  d.y = H - 125;

  d.text(40, d.y, 12, 'F2', 'Settings used today', INK); d.y -= 16;
  data.limits.forEach((l) => { d.text(40, d.y, 10, 'F1', l, GREY); d.y -= 14; });
  d.y -= 10;

  d.text(40, d.y, 12, 'F2', 'Daily checks', INK); d.y -= 8;
  d.line(40, d.y, W - 40, d.y, 1, INK); d.y -= 16;
  data.checks.forEach((c) => {
    d.need(20);
    const st = c.done ? 'DONE' : c.optional ? 'not done (optional)' : 'MISSED';
    const col = c.done ? [12, 122, 90] : c.optional ? GREY : RED;
    if (c.done) d.rect(40, d.y - 3, 46, 14, MINT);
    d.text(c.done ? 46 : 40, d.y, 10, 'F2', st.slice(0, 22), col);
    d.text(150, d.y, 11, 'F1', c.label, INK);
    d.y -= 18;
  });
  d.y -= 10;

  d.need(60);
  d.text(40, d.y, 12, 'F2', 'Records', INK); d.y -= 8;
  const cols = [40, 90, 190, 420, 500];
  const head = () => {
    d.rect(40, d.y - 4, W - 80, 16, INK);
    ['Time', 'Check', 'Details', 'By', 'Flag'].forEach((h, i) => d.text(cols[i] + 4, d.y, 9, 'F2', h, [255, 243, 220]));
    d.y -= 20;
  };
  head();
  if (!data.records.length) { d.text(44, d.y, 10, 'F1', 'No records on this date.', GREY); d.y -= 18; }
  data.records.forEach((r, idx) => {
    const det = wrap(r.detail, 9.5, 'F1', cols[3] - cols[2] - 8);
    const flag = r.flag ? wrap(r.flag, 8, 'F2', W - 40 - cols[4] - 6) : [];
    const h = Math.max(det.length, flag.length, 1) * 12 + 8;
    d.need(h + 10);
    if (d.y > H - 150 === false && d.y < 80) { /* page break handled by need() */ }
    if (idx % 2 === 0) d.rect(40, d.y - h + 12, W - 80, h, [250, 244, 236]);
    d.text(cols[0] + 4, d.y, 9.5, 'F3', r.time, INK);
    d.text(cols[1] + 4, d.y, 9.5, 'F2', r.check.slice(0, 18), INK);
    det.forEach((l, i) => d.text(cols[2] + 4, d.y - i * 12, 9.5, 'F1', l, INK));
    d.text(cols[3] + 4, d.y, 9.5, 'F1', String(r.by).slice(0, 14), INK);
    flag.forEach((l, i) => d.text(cols[4] + 4, d.y - i * 12, 8, 'F2', l, RED));
    d.y -= h;
  });

  d.need(110); d.y -= 24;
  d.text(40, d.y, 11, 'F2', 'Manager review', INK); d.y -= 30;
  d.line(40, d.y, 280, d.y, 0.8, INK); d.line(320, d.y, 555, d.y, 0.8, INK);
  d.text(40, d.y - 12, 8, 'F1', 'Name and signature', GREY); d.text(320, d.y - 12, 8, 'F1', 'Date', GREY);
  d.y -= 40;
  wrap(data.disclaimer, 8.5, 'F1', W - 80).forEach((l) => { d.need(14); d.text(40, d.y, 8.5, 'F1', l, GREY); d.y -= 11; });
  return d.build();
}

module.exports = { dailyReport };
