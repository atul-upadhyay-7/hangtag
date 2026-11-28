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
  newPage() { this.ops = []; this.pages.push(this.ops); this.y = H - 50; if (this.onPage) this.onPage(this, this.pages.length); }
  text(x, y, size, font, str, color) {
    this.ops.push(`BT ${rgb(color || [0, 0, 0])} rg /${font} ${size} Tf ${x.toFixed(1)} ${y.toFixed(1)} Td (${enc(str)}) Tj ET`);
  }
  rect(x, y, w, h, color) { this.ops.push(`${rgb(color)} rg ${x} ${y} ${w} ${h} re f`); }
  line(x1, y1, x2, y2, lw, color, dash) { this.ops.push(`${rgb(color || [0, 0, 0])} RG ${lw || 0.5} w ${dash ? '[' + dash + '] 0 d' : '[] 0 d'} ${x1} ${y1} m ${x2} ${y2} l S`); }
  box(x, y, w, h, lw, color) { this.ops.push(`${rgb(color)} RG ${lw} w [] 0 d ${x} ${y} ${w} ${h} re S`); }
  need(h) { if (this.y - h < 96) this.newPage(); }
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
      const footer = this.footer ? this.footer(i + 1, total) : [];
      const content = ops.concat(footer).join('\n');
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
  const INK = [14, 14, 13], BONE = [238, 232, 217], CARD = [246, 242, 232], LIME = [210, 255, 58], MUTE = [112, 108, 96], RULE = [186, 178, 158];
  const M = 44, R = W - 44;
  const parts = String(data.date).split('  |  ');
  const dayLine = parts[0], kitchen = parts.slice(1).join(' | ');
  const d = new Doc();
  const mark = (x, y) => { // the tag: ink block, cut corner look, lime eyelet
    d.rect(x, y - 16, 26, 22, INK); d.rect(x + 17, y - 5, 5, 5, LIME);
  };
  d.onPage = (doc, n) => {
    doc.ops.push(`${rgb(BONE)} rg 0 0 ${W} ${H} re f`);
    if (n === 1) return;
    mark(M, H - 42);
    doc.text(M + 36, H - 41, 11, 'F2', data.title.toUpperCase(), INK);
    doc.text(R - width(dayLine + '  ' + kitchen, 8.5, 'F3'), H - 41, 8.5, 'F3', dayLine + '  ' + kitchen, MUTE);
    doc.line(M, H - 54, R, H - 54, 0.8, INK);
    doc.y = H - 78;
  };
  d.footer = (n, total) => {
    const o = [];
    o.push(`${rgb(INK)} RG 0.8 w [] 0 d ${M} 78 m ${R} 78 l S`);
    const lines = wrap(data.disclaimer, 7.5, 'F1', W - 2 * M - 70);
    lines.forEach((l, i) => o.push(`BT ${rgb(MUTE)} rg /F1 7.5 Tf ${M} ${64 - i * 10} Td (${enc(l)}) Tj ET`));
    o.push(`BT ${rgb(INK)} rg /F3 8 Tf ${R - 52} 64 Td (${enc(`${n} / ${total}`)}) Tj ET`);
    return o;
  };
  d.pages.length = 0; d.newPage();

  // masthead
  mark(M, H - 42);
  d.text(M + 38, H - 49, 20, 'F2', data.title.toUpperCase(), INK);
  d.text(M, H - 92, 11, 'F1', 'Daily kitchen record', MUTE);
  d.text(R - width(dayLine, 10, 'F3'), H - 49, 10, 'F3', dayLine, INK);
  d.text(R - width(kitchen, 10, 'F2'), H - 66, 10, 'F2', kitchen, INK);
  d.line(M, H - 102, R, H - 102, 1.6, INK);
  d.y = H - 126;

  // limits line
  d.text(M, d.y, 7.5, 'F2', 'LIMITS SET BY THIS KITCHEN', MUTE); d.y -= 13;
  const lim = String(data.limits[0] || '').split(/\s{2,}/).filter(Boolean);
  let lx = M; lim.forEach((l) => { d.text(lx, d.y, 9.5, 'F3', l, INK); lx += width(l, 9.5, 'F3') + 22; });
  d.y -= 12; d.text(M, d.y, 8, 'F1', 'Not official FSSAI figures.', MUTE); d.y -= 26;

  // checks: count and grid
  const req = data.checks.filter((c) => !c.optional), done = req.filter((c) => c.done).length;
  d.text(M, d.y, 8, 'F2', 'DAILY CHECKS', MUTE);
  d.text(M, d.y - 40, 40, 'F2', `${done}/${req.length}`, INK);
  d.text(M + 78 + String(done).length * 4, d.y - 38, 9, 'F1', 'required checks done', MUTE);
  const gx = 250, colW = (R - gx) / 2, rowH = 17;
  const half = Math.ceil(data.checks.length / 2);
  data.checks.forEach((c, i) => {
    const cx = gx + Math.floor(i / half) * colW, cy = d.y - 6 - (i % half) * rowH;
    if (c.done) { d.rect(cx, cy - 2, 9, 9, INK); d.rect(cx + 3, cy + 1, 3, 3, LIME); }
    else if (c.optional) d.box(cx + 0.5, cy - 1.5, 8, 8, 0.7, MUTE);
    else { d.box(cx + 0.5, cy - 1.5, 8, 8, 1.4, INK); d.line(cx + 2, cy, cx + 7, cy + 5, 1.2, INK); }
    d.text(cx + 15, cy, 9.5, c.done || !c.optional ? 'F2' : 'F1', c.label, c.optional && !c.done ? MUTE : INK);
    if (!c.done && !c.optional) d.text(cx + 15 + width(c.label, 9.5, 'F2') + 6, cy, 7, 'F2', 'MISSED', INK);
  });
  d.y -= 6 + half * rowH + 22;

  // records
  const flagged = data.records.filter((r) => r.flag).length;
  d.need(60);
  d.text(M, d.y, 8, 'F2', 'RECORDS', MUTE);
  d.text(M + 56, d.y, 8, 'F3', `${data.records.length} logged${flagged ? ', ' + flagged + ' flagged' : ''}`, INK);
  d.y -= 10; d.line(M, d.y, R, d.y, 1.6, INK); d.y -= 6;
  if (!data.records.length) { d.text(M, d.y - 14, 10, 'F1', 'No records on this date.', MUTE); d.y -= 30; }
  const tx = M + 54, bx = R - 78;
  data.records.forEach((r) => {
    const det = wrap(r.detail, 9.5, 'F1', bx - tx - 10);
    const fl = r.flag ? wrap(r.flag, 8.5, 'F2', R - tx - 60) : [];
    const h = 14 + det.length * 12 + (fl.length ? fl.length * 11 + 8 : 0) + 8;
    d.need(h + 4);
    const top = d.y;
    if (r.flag) { d.rect(M, top - h, R - M, h, CARD); d.rect(M, top - h, 4, h, INK); }
    d.text(M + 10, top - 13, 9, 'F3', r.time, INK);
    d.text(tx, top - 13, 10.5, 'F2', r.check, INK);
    det.forEach((l, i) => d.text(tx, top - 26 - i * 12, 9.5, 'F1', l, INK));
    d.text(R - 6 - width(String(r.by).slice(0, 16), 9, 'F1'), top - 13, 9, 'F1', String(r.by).slice(0, 16), MUTE);
    if (fl.length) {
      const fy = top - 26 - det.length * 12 - 4;
      d.rect(tx, fy - 9, 34, 12, INK); d.text(tx + 5, fy - 6, 7, 'F2', 'FLAG', LIME);
      fl.forEach((l, i) => d.text(tx + 42, fy - 6 - i * 11, 8.5, 'F2', l, INK));
    }
    d.y = top - h;
    d.line(M, d.y, R, d.y, 0.6, RULE, '2 2');
  });

  // sign-off
  d.need(90); d.y -= 30;
  d.text(M, d.y, 8, 'F2', 'MANAGER REVIEW', MUTE); d.y -= 34;
  d.line(M, d.y, 290, d.y, 0.8, INK); d.line(330, d.y, R, d.y, 0.8, INK);
  d.text(M, d.y - 11, 7.5, 'F1', 'Name and signature', MUTE); d.text(330, d.y - 11, 7.5, 'F1', 'Date', MUTE);
  return d.build();
}

module.exports = { dailyReport };
