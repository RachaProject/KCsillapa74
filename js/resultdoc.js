/* รายงานสรุปผลการแข่งขัน เรียงตามรางวัล (ไฟล์ Word .docx)
 * ทอง → เงิน → ทองแดง → เข้าร่วม → ยังไม่กรอกผล → สละสิทธิ์
 * ในแต่ละรางวัล: กลุ่มสาระ → อันดับ (ชนะเลิศก่อน) → คะแนนมากไปน้อย → ลำดับที่
 * ตามแบบเอกสารราชการ: TH SarabunPSK 16 pt ภาษาไทย (ไม่ขึ้นเส้นแดง) A4 แนวตั้ง ขอบ บน 2.5 ซ้าย 3 ขวา 2 ล่าง 2 ซม. สร้างในเบราว์เซอร์ด้วย docx-js */
window.ResultDoc = (() => {
  const LIB = 'https://cdn.jsdelivr.net/npm/docx@9.16.2/dist/index.iife.js';
  let libP = null;
  function loadLib() {
    if (window.docx) return Promise.resolve();
    if (!libP) libP = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = LIB; s.onload = res;
      s.onerror = () => { libP = null; rej(new Error('โหลดตัวสร้างไฟล์ Word ไม่ได้ ตรวจอินเทอร์เน็ต')); };
      document.head.appendChild(s);
    });
    return libP;
  }

  const ORDER = ['ทอง', 'เงิน', 'ทองแดง', 'เข้าร่วม', ''];
  const TITLE = { 'ทอง': 'เหรียญทอง', 'เงิน': 'เหรียญเงิน', 'ทองแดง': 'เหรียญทองแดง', 'เข้าร่วม': 'เข้าร่วม', '': 'ยังไม่กรอกผล' };
  const FILL = { 'ทอง': 'FFF2CC', 'เงิน': 'E7E9EB', 'ทองแดง': 'F4DCCB', 'เข้าร่วม': 'E2EFDA', '': 'F2F2F2', 'สละสิทธิ์': 'F2F2F2' };

  // ลำดับกลุ่มสาระตามหลักสูตรแกนกลาง (จับด้วยคำขึ้นต้น) กลุ่มอื่นเรียงตามตัวอักษรต่อท้าย
  const SUBJ = ['ภาษาไทย', 'คณิต', 'วิทย', 'สังคม', 'สุขศึกษา', 'ศิลปะ', 'การงาน', 'ภาษาต่างประเทศ'];
  const subjRank = s => { const k = SUBJ.findIndex(x => String(s || '').replace(/^กลุ่มสาระ(การเรียนรู้)?/, '').trim().startsWith(x)); return k < 0 ? 99 : k; };
  function sortItems(items) {
    const rk = i => { const r = Number(i.rank); return r > 0 ? r : 999; };
    const sc = i => { const s = parseFloat(i.score); return isNaN(s) ? -1 : s; };
    // ในแต่ละรางวัล: กลุ่มสาระ → อันดับ (ชนะเลิศก่อน) → คะแนนมากไปน้อย → ลำดับที่
    return items.slice().sort((a, b) => subjRank(a.subject) - subjRank(b.subject) || String(a.subject).localeCompare(String(b.subject), 'th') ||
      rk(a) - rk(b) || sc(b) - sc(a) || Number(a.no) - Number(b.no));
  }
  const rankText = i => { const r = Number(i.rank); return r === 1 ? 'ชนะเลิศ' : r === 2 ? 'รองชนะเลิศอันดับ 1' : r === 3 ? 'รองชนะเลิศอันดับ 2' : r > 3 ? 'อันดับ ' + r : ''; };

  async function build(items, withdrawn, cfg) {
    await loadLib();
    const { Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, AlignmentType, BorderStyle,
      ShadingType, Footer, PageNumber, VerticalAlign, NumberFormat } = window.docx;
    const F = 'TH SarabunPSK';
    const FONT = { ascii: F, hAnsi: F, cs: F, eastAsia: F };
    const LANG = { value: 'th-TH', eastAsia: 'th-TH', bidirectional: 'th-TH' };
    const run = (text, o = {}) => new TextRun(Object.assign({ text: String(text == null ? '' : text), font: FONT, language: LANG }, o,
      o.bold ? { boldComplexScript: true } : {}, o.size ? { sizeComplexScript: o.size } : {}));
    const para = (text, o = {}) => new Paragraph({ alignment: o.align || AlignmentType.LEFT, spacing: { before: o.before || 0, after: o.after || 0 },
      keepNext: !!o.keepNext, children: (Array.isArray(text) ? text : [text]).map(t => run(t, o.run || {})) });
    const lines = (arr, o) => (arr && arr.length ? arr : ['']).map(t => para(t, o));

    // ---------- สรุปจำนวน ----------
    const cnt = r => items.filter(i => (i.result || '') === r).length;
    const first = items.filter(i => i.result && Number(i.rank) === 1).length;
    const border = { style: BorderStyle.SINGLE, size: 4, color: '808080' };
    const borders = { top: border, bottom: border, left: border, right: border };
    const cell = (children, w, o = {}) => new TableCell({ width: { size: w, type: WidthType.DXA }, borders, verticalAlign: o.vAlign || VerticalAlign.TOP,
      margins: { top: 40, bottom: 40, left: 100, right: 100 }, columnSpan: o.span,
      shading: o.fill ? { fill: o.fill, type: ShadingType.CLEAR, color: 'auto' } : undefined, children });
    const C = AlignmentType.CENTER;

    const CW = 9071;   // ความกว้างพิมพ์ A4 แนวตั้ง: 11906 - ซ้าย 1701 - ขวา 1134
    const sum = [['ส่งแข่งขัน', items.length], ['เหรียญทอง', cnt('ทอง')], ['เหรียญเงิน', cnt('เงิน')], ['เหรียญทองแดง', cnt('ทองแดง')],
      ['เข้าร่วม', cnt('เข้าร่วม')], ['ชนะเลิศ', first], ['ยังไม่กรอกผล', cnt('')], ['สละสิทธิ์', (withdrawn || []).length]];
    const SW = [2268, 2268, 2268, 2267];
    const sumRows = [];
    [sum.slice(0, 4), sum.slice(4)].forEach(g => {
      sumRows.push(new TableRow({ cantSplit: true, children: g.map((x, k) => cell([para(x[0], { align: C, run: { bold: true } })], SW[k], { fill: 'D9EAD3' })) }));
      sumRows.push(new TableRow({ cantSplit: true, children: g.map((x, k) => cell([para(x[1] + ' รายการ', { align: C })], SW[k])) }));
    });
    const sumTable = new Table({ width: { size: CW, type: WidthType.DXA }, columnWidths: SW, rows: sumRows });

    // ---------- ตารางรายการ: ที่ | รายการแข่งขัน (+ นักเรียน ครู) | กลุ่มสาระ | ผล | คะแนน ----------
    const W = [700, 4271, 1500, 1600, 1000];
    const head = ['ที่', 'รายการแข่งขัน', 'กลุ่มสาระ', 'ผลการแข่งขัน', 'คะแนน'];
    const rows = [new TableRow({ tableHeader: true, cantSplit: true, children: head.map((h, k) => cell([para(h, { align: C, run: { bold: true } })], W[k], { fill: 'D9EAD3', vAlign: VerticalAlign.CENTER })) })];
    let n = 0;
    ORDER.forEach(r => {
      const g = sortItems(items.filter(i => (i.result || '') === r));
      if (!g.length) return;
      rows.push(new TableRow({ cantSplit: true, children: [cell([para(TITLE[r] + ' ' + g.length + ' รายการ', { run: { bold: true }, keepNext: true })], CW, { span: 5, fill: FILL[r] })] }));
      g.forEach(i => {
        n++;
        const res = r ? (r === 'เข้าร่วม' ? 'เข้าร่วม' : 'เหรียญ' + r) : '-';
        const rt = rankText(i);
        const name = [para(i.name, { run: { bold: true } })];
        if (i.students && i.students.length) name.push(para('นักเรียน: ' + i.students.join(', ')));
        if (i.teachers && i.teachers.length) name.push(para('ครูผู้ฝึกซ้อม: ' + i.teachers.join(', ')));
        rows.push(new TableRow({ cantSplit: true, children: [
          cell([para(n, { align: C })], W[0]),
          cell(name, W[1]),
          cell([para(i.subject)], W[2]),
          cell([para(res, { align: C, run: { bold: !!rt } })].concat(rt ? [para(rt, { align: C, run: { bold: true } })] : []), W[3]),
          cell([para(i.score || '-', { align: C })], W[4]),
        ] }));
      });
    });
    const mainTable = new Table({ width: { size: CW, type: WidthType.DXA }, columnWidths: W, rows });

    // ---------- สละสิทธิ์ ----------
    const wd = (withdrawn || []).slice().sort((a, b) => Number(a.no) - Number(b.no));
    const WW = [700, 6371, 2000];
    const wdBlock = wd.length ? [
      para('รายการที่สละสิทธิ์ ' + wd.length + ' รายการ (ไม่นับในยอดส่งแข่งขัน)', { before: 240, after: 120, run: { bold: true }, keepNext: true }),
      new Table({ width: { size: CW, type: WidthType.DXA }, columnWidths: WW, rows: [
        new TableRow({ tableHeader: true, cantSplit: true, children: ['ที่', 'รายการแข่งขัน', 'กลุ่มสาระ'].map((h, k) => cell([para(h, { align: C, run: { bold: true } })], WW[k], { fill: 'D9EAD3' })) }),
        ...wd.map((i, k) => new TableRow({ cantSplit: true, children: [
          cell([para(k + 1, { align: C })], WW[0]), cell([para(i.name)], WW[1]), cell([para(i.subject || '')], WW[2])] })),
      ] }),
    ] : [];

    const now = new Date();
    const dateTh = now.getDate() + ' ' + ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'][now.getMonth()] + ' ' + (now.getFullYear() + 543);

    const doc = new Document({
      styles: { default: { document: { run: { font: FONT, size: 32, sizeComplexScript: 32, language: LANG }, paragraph: { spacing: { line: 240 } } } } },
      sections: [{
        properties: { page: {
          size: { width: 11906, height: 16838 },
          margin: { top: 1418, left: 1701, right: 1134, bottom: 1134 },
          pageNumbers: { start: 1, formatType: NumberFormat.DECIMAL } } },
        footers: { default: new Footer({ children: [new Paragraph({ alignment: C, children: [
          new TextRun({ children: [PageNumber.CURRENT], font: FONT, language: LANG, size: 32, sizeComplexScript: 32 })] })] }) },
        children: [
          para('รายงานสรุปผลการแข่งขัน' + String(cfg.event || '').replace(/^งาน/, ''), { align: C, run: { bold: true, size: 40 } }),
          para(cfg.level || '', { align: C, run: { bold: true } }),
          para(cfg.school || '', { align: C, after: 120, run: { bold: true } }),
          para('ข้อมูล ณ วันที่ ' + dateTh, { align: C, after: 160 }),
          para('สรุปจำนวนรายการ', { after: 80, run: { bold: true }, keepNext: true }),
          sumTable,
          para('ผลการแข่งขันเรียงตามรางวัล (ในแต่ละรางวัลเรียงตามกลุ่มสาระ อันดับ และคะแนน)', { before: 240, after: 80, run: { bold: true }, keepNext: true }),
          mainTable,
          ...wdBlock,
        ],
      }],
    });
    return Packer.toBlob(doc);
  }

  return { build };
})();
