/* PDF รายงานการฝึกซ้อม (แยกไฟล์ตามกลุ่มสาระ)
 * หน้าแรก = หน้าสรุปของกลุ่มสาระ, ต่อด้วยรายการละ 1 หน้า (รูปฝึกซ้อม 2 รูป)
 * วาดแต่ละหน้าบน canvas (A4 150dpi) แล้วรวมเป็น PDF ด้วย jsPDF */
window.Report = (() => {
  const W = 1240, H = 1754, M = 90, CW = W - 2 * M;
  const GREEN = '#0b5a2b', INK = '#1d2621', MUTED = '#5b6a62', LINE = '#cfd9d3';
  const F = (w, s) => `${w} ${s}px Sarabun`;

  let jsPdfP = null;
  function loadJsPdf() {
    if (window.jspdf) return Promise.resolve();
    if (!jsPdfP) jsPdfP = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
      s.onload = res; s.onerror = () => rej(new Error('โหลดตัวสร้าง PDF ไม่ได้ ตรวจอินเทอร์เน็ต'));
      document.head.appendChild(s);
    });
    return jsPdfP;
  }

  // ตัดคำภาษาไทยด้วย Intl.Segmenter แล้วห่อบรรทัดตามความกว้าง
  const seg = (typeof Intl !== 'undefined' && Intl.Segmenter) ? new Intl.Segmenter('th', { granularity: 'word' }) : null;
  // แบ่งตามช่องว่างก่อน ก้อนสั้น (เช่น "ม.1-3", "(6", "บท)") ไม่ตัดกลาง ก้อนยาวค่อยตัดเป็นคำไทย
  function words(t) {
    const out = [];
    String(t).split(/(\s+)/).forEach(ch => {
      if (!ch) return;
      if (/^\s+$/.test(ch) || ch.length <= 12 || !seg) out.push(ch);
      else out.push(...[...seg.segment(ch)].map(x => x.segment));
    });
    return out;
  }
  function wrap(ctx, text, maxW) {
    const out = []; let line = '';
    for (const w of words(String(text || ''))) {
      const tryL = line + w;
      if (ctx.measureText(tryL).width > maxW && line.trim()) { out.push(line.trim()); line = w.trimStart(); }
      else line = tryL;
    }
    if (line.trim()) out.push(line.trim());
    return out.length ? out : [''];
  }
  // เขียนข้อความหลายบรรทัด คืนค่า y ถัดไป (ระยะบรรทัด 1.5 เท่า)
  function para(ctx, text, x, y, maxW, font, color, opt) {
    ctx.font = font; ctx.fillStyle = color; ctx.textBaseline = 'top';
    const size = parseFloat(font.split(' ')[1]); const lh = size * 1.5;
    let lines = wrap(ctx, text, maxW);
    if (opt && opt.max && lines.length > opt.max) { lines = lines.slice(0, opt.max); lines[lines.length - 1] += ' …'; }
    lines.forEach((l, i) => {
      const lx = opt && opt.center ? x + (maxW - ctx.measureText(l).width) / 2 : x;
      ctx.fillText(l, lx, y + i * lh + (lh - size) / 2);
    });
    return y + lines.length * lh;
  }
  function newPage() {
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
    return { c, ctx };
  }
  function header(ctx, sub, cfg) {
    ctx.font = F(400, 22); ctx.fillStyle = MUTED; ctx.textBaseline = 'top';
    ctx.fillText('รายงานการฝึกซ้อม · ' + sub, M, 52);
    const t = cfg.school; ctx.fillText(t, W - M - ctx.measureText(t).width, 52);
    ctx.fillStyle = LINE; ctx.fillRect(M, 92, CW, 2);
  }
  function footer(ctx, n, total) {
    ctx.font = F(400, 20); ctx.fillStyle = MUTED; ctx.textBaseline = 'top';
    const t = `หน้า ${n} / ${total}`; ctx.fillText(t, W - M - ctx.measureText(t).width, H - 60);
    ctx.fillText('งานศิลปหัตถกรรมนักเรียน ครั้งที่ 74', M, H - 60);
  }
  const thDate = t => t ? new Date(t).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' }) : '';

  /* ---------- หน้าสรุป (อาจยาวหลายหน้า) ---------- */
  function coverPages(sub, items, trainOf, cfg, logo) {
    const pages = [];
    let { c, ctx } = newPage(); pages.push(c);
    let y = 70;
    if (logo) { const h = 150, w = h * logo.width / logo.height; ctx.drawImage(logo, (W - w) / 2, y, w, h); y += h + 18; }
    y = para(ctx, 'รายงานการฝึกซ้อม', M, y, CW, F(700, 46), GREEN, { center: true });
    y = para(ctx, sub, M, y, CW, F(700, 38), INK, { center: true });
    y = para(ctx, cfg.event, M, y + 4, CW, F(400, 26), INK, { center: true });
    y = para(ctx, cfg.school + ' · ' + cfg.level, M, y, CW, F(400, 24), MUTED, { center: true });
    const done = items.filter(i => trainOf(i)[1] && trainOf(i)[2]).length;
    y = para(ctx, `จำนวน ${items.length} รายการ · ส่งรูปฝึกซ้อมครบ ${done} รายการ`, M, y + 14, CW, F(700, 26), GREEN, { center: true });
    y += 24;
    // ตาราง
    const cols = [{ t: 'ที่', w: 64 }, { t: 'รายการแข่งขัน', w: 440 }, { t: 'วันแข่ง', w: 120 }, { t: 'ครูผู้ฝึกซ้อม', w: 296 }, { t: 'รูปซ้อม', w: CW - 920 }];
    const drawHead = () => {
      ctx.fillStyle = GREEN; ctx.fillRect(M, y, CW, 52);
      let x = M; ctx.font = F(700, 22); ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle';
      cols.forEach(col => { ctx.fillText(col.t, x + 10, y + 27); x += col.w; });
      y += 52;
    };
    drawHead();
    items.forEach((it, k) => {
      ctx.font = F(400, 22);
      const nameL = wrap(ctx, it.name, cols[1].w - 20), teachL = wrap(ctx, it.teachers.join(', '), cols[3].w - 20);
      const rh = Math.max(nameL.length, teachL.length, 1) * 33 + 18;
      if (y + rh > H - 100) { ({ c, ctx } = newPage()); pages.push(c); header(ctx, sub, cfg); y = 120; drawHead(); ctx.font = F(400, 22); }
      if (k % 2) { ctx.fillStyle = '#f3f7f4'; ctx.fillRect(M, y, CW, rh); }
      const t = trainOf(it), n = (t[1] ? 1 : 0) + (t[2] ? 1 : 0);
      const cells = [[String(it.no)], nameL, [it.date], teachL, [n === 2 ? '✓ ครบ' : n === 1 ? '1 / 2' : '–']];
      let x = M; ctx.textBaseline = 'top';
      cells.forEach((lines, ci) => {
        ctx.fillStyle = ci === 4 ? (n === 2 ? GREEN : '#a3271d') : INK;
        ctx.font = ci === 4 ? F(700, 22) : F(400, 22);
        lines.forEach((l, li) => ctx.fillText(l, x + 10, y + 10 + li * 33));
        x += cols[ci].w;
      });
      y += rh; ctx.fillStyle = LINE; ctx.fillRect(M, y - 1, CW, 1);
    });
    return pages;
  }

  /* ---------- หน้ารายการ ---------- */
  function itemPage(sub, it, t, imgs, cfg) {
    const { c, ctx } = newPage();
    header(ctx, sub, cfg);
    let y = 118;
    y = para(ctx, `${it.no}. ${it.name}`, M, y, CW, F(700, 36), GREEN, { max: 2 });
    y = para(ctx, `วันแข่ง ${it.date} · ${it.venue}`, M, y, CW, F(400, 24), MUTED, { max: 2 });
    const stTxt = `นักเรียน ${it.students.length} คน: ${it.students.join(', ')}`;
    ctx.font = F(400, 24); const stBig = wrap(ctx, stTxt, CW).length <= 3;
    y = para(ctx, stTxt, M, y + 4, CW, F(400, stBig ? 24 : 21), INK, { max: 7 });
    y += 14;
    // ส่วนท้าย (ชื่อครู) จองที่ก่อน ไม่ให้ทับเลขหน้า
    const teachTxt = 'ครูผู้ฝึกซ้อม: ' + it.teachers.join(', ');
    ctx.font = F(700, 24); const tLines = Math.min(3, wrap(ctx, teachTxt, CW).length);
    const footH = 80 + tLines * 36, gap = 22, capH = 40;
    const boxH = Math.floor((H - footH - y - gap - 2 * capH) / 2);
    [1, 2].forEach(slot => {
      ctx.fillStyle = '#f1f4f2'; ctx.fillRect(M, y, CW, boxH);
      const img = imgs[slot];
      if (img) {
        const s = Math.min(CW / img.width, boxH / img.height), w = img.width * s, h = img.height * s;
        ctx.drawImage(img, M + (CW - w) / 2, y + (boxH - h) / 2, w, h);
      } else {
        ctx.font = F(700, 30); ctx.fillStyle = '#9aa6a0'; ctx.textBaseline = 'middle';
        const m = 'ยังไม่ได้ส่งรูป'; ctx.fillText(m, M + (CW - ctx.measureText(m).width) / 2, y + boxH / 2);
      }
      ctx.strokeStyle = LINE; ctx.lineWidth = 2; ctx.strokeRect(M, y, CW, boxH);
      y += boxH;
      const p = t[slot];
      para(ctx, `รูปที่ ${slot}${p ? ' · ส่งเมื่อ ' + thDate(p.time) : ''}`, M, y + 4, CW, F(400, 21), MUTED);
      y += capH + (slot === 1 ? gap : 0);
    });
    para(ctx, teachTxt, M, H - footH + 6, CW, F(700, 24), INK, { max: 3 });
    return c;
  }

  /** สร้าง PDF ของกลุ่มสาระเดียว คืน Blob */
  async function buildPdf(sub, items, opt) {
    const { trainOf, photoImage, cfg, logo, onStep } = opt;
    await loadJsPdf();
    await Promise.all([document.fonts.load(F(400, 24), 'ทดสอบ 0123'), document.fonts.load(F(700, 24), 'ทดสอบ 0123')]);
    const pages = coverPages(sub, items, trainOf, cfg, logo);
    // โหลดรูปพร้อมกันทีละ 4
    const jobs = [];
    items.forEach(it => { const t = trainOf(it); [1, 2].forEach(s => { if (t[s]) jobs.push({ it, s, p: t[s] }); }); });
    const imgs = {}; let done = 0;
    const worker = async () => {
      while (jobs.length) {
        const j = jobs.shift();
        try { (imgs[j.it.id] = imgs[j.it.id] || {})[j.s] = await photoImage(j.p); } catch (e) { /* เว้นช่องว่าง */ }
        onStep && onStep(++done);
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    items.forEach(it => pages.push(itemPage(sub, it, trainOf(it), imgs[it.id] || {}, cfg)));
    // เลขหน้า
    pages.forEach((c, i) => footer(c.getContext('2d'), i + 1, pages.length));
    const pdf = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4', compress: true });
    pages.forEach((c, i) => { if (i) pdf.addPage(); pdf.addImage(c.toDataURL('image/jpeg', 0.82), 'JPEG', 0, 0, 210, 297); });
    return pdf.output('blob');
  }
  const photoCount = (items, trainOf) => items.reduce((n, it) => { const t = trainOf(it); return n + (t[1] ? 1 : 0) + (t[2] ? 1 : 0); }, 0);

  return { buildPdf, photoCount };
})();
