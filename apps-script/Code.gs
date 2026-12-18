/**
 * หลังบ้าน (API) ระบบรายงานภาพ งานศิลปหัตถกรรมนักเรียน ครั้งที่ 74 โรงเรียนกุดชุมวิทยาคม
 * -------------------------------------------------------------------------------
 * หน้าเว็บอยู่บน GitHub Pages แล้วเรียกไฟล์นี้ผ่าน fetch (ไม่ใช้ google.script.run)
 * ดังนั้นเปิดได้ทุกเครื่อง แม้ล็อกอิน Google หลายบัญชี
 *
 * ติดตั้ง: ดู apps-script/ติดตั้ง.md
 * รายการแข่งขันอ่านจากชีตรายการของโรงเรียน (ใส่ ID ที่ SOURCE_SHEET_ID) ไม่เก็บรายชื่อนักเรียนไว้ในโค้ด
 */

const CFG = {
  SCHOOL: 'โรงเรียนกุดชุมวิทยาคม',
  EVENT: 'งานศิลปหัตถกรรมนักเรียน ครั้งที่ 74 ปีการศึกษา 2569',
  LEVEL: 'ระดับเขตพื้นที่การศึกษา สพม.ศรีสะเกษ ยโสธร',
  SHEET_ITEMS: 'รายการแข่งขัน',
  SHEET_PHOTOS: 'รูปรายงาน',
  ROOT_FOLDER: 'KCsillapa74 รูปรายงาน',
  TZ: 'Asia/Bangkok',
  RESULTS: ['ทอง', 'เงิน', 'ทองแดง', 'เข้าร่วม', 'สละสิทธิ์'],
  WITHDRAWN: 'สละสิทธิ์',   // ใส่ในช่องผล = ไม่ได้ไปแข่ง ไม่นับในยอดส่งแข่งขัน
  AI_PER_RUN: 6,           // ตรวจรูปสูงสุดกี่รูปต่อรอบ (รอบละ 5 นาที)
  AI_MAX_TRIES: 5,         // ลองตรวจไม่สำเร็จเกินนี้ -> "ตรวจไม่ได้" ให้แอดมินดูเอง
  MAX_UPLOAD_B64: 30 * 1024 * 1024,
  // รูปผ่านเมื่อเห็นนักเรียน: ทีม 1-3 คน ต้องครบ / ทีม 4 คนขึ้นไป อย่างน้อย 70%
  SMALL_TEAM: 3, MIN_RATIO: 0.7,
  // หน้าประกาศผลของเขต (สรุปเหรียญรางวัลของโรงเรียน)
  RESULTS_URL: 'https://mskyt.ssk.in.th/sm74/yt/p_list.php?scid=153',
  // หน้ารายชื่อกิจกรรมแต่ละกลุ่มสาระ (grp=1,2,...) และหน้าผลรายกิจกรรม (act=รหัส)
  ACT_LIST_URL: 'https://mskyt.ssk.in.th/sm74/yt/p_act2.php?grp=',
  ACT_PAGE_URL: 'https://mskyt.ssk.in.th/sm74/yt/p_list2.php?act=',
  ACT_GROUPS: 20,          // ลองเปิดกลุ่มสาระ 1-20 (กลุ่มที่ไม่มีจะข้ามเอง)
  // กำหนดส่งรูปฝึกซ้อม (สิ้นวัน)
  TRAIN_DUE: '2026-12-08T23:59:59+07:00',
};

const ITEM_COLS = ['รหัส', 'ลำดับที่', 'รายการแข่งขัน', 'กลุ่มสาระ', 'วันแข่ง', 'สถานที่',
  'นักเรียน (บรรทัดละคน)', 'ครู (บรรทัดละคน)', 'ผล', 'อันดับ', 'คะแนน', 'ตัวแทน', 'หมายเหตุ'];
const PHOTO_COLS = ['เวลา', 'photoId', 'รหัสรายการ', 'fileId (ภาพเว็บ)', 'fileId (ต้นฉบับ)', 'ผู้ส่ง',
  'AI สถานะ', 'AI นับนักเรียน', 'AI หมายเหตุ', 'แอดมิน', 'AI ลองแล้ว', 'ประเภท', 'ช่อง', 'AI กรอบคน'];
const AI = { WAIT: 'รอตรวจ', PASS: 'ผ่าน', WARN: 'เตือน', FAIL: 'ตรวจไม่ได้', SKIP: 'ไม่ตรวจ' };
const KIND = { TRAIN: 'ฝึกซ้อม', OLD: 'ฝึกซ้อม (แทนแล้ว)' };

/* ============================ ติดตั้ง ============================ */

function onOpen() {
  SpreadsheetApp.getUi().createMenu('🏅 ศิลปหัตถกรรม 74')
    .addItem('1) ตั้งค่าครั้งแรก', 'setup')
    .addItem('2) ตั้งรหัสผ่านแอดมิน', 'setAdminPasswordPrompt')
    .addItem('3) ใส่ Gemini API key', 'setGeminiKeyPrompt')
    .addSeparator()
    .addItem('ให้ AI ตรวจรูปที่ค้างตอนนี้', 'processAiQueue')
    .addItem('ดูโมเดล AI ที่ใช้ได้', 'showModels')
    .addSeparator()
    .addItem('ดึงผลจากเว็บเขตตอนนี้', 'syncResultsNow')
    .addItem('เปิดดึงผลอัตโนมัติ (ทุก 30 นาที)', 'startAutoSync')
    .addItem('ปิดดึงผลอัตโนมัติ', 'stopAutoSync')
    .addToUi();
}

function setup() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(CFG.SHEET_ITEMS);
  if (!sh) {
    sh = ss.insertSheet(CFG.SHEET_ITEMS);
    sh.getRange(1, 1, 1, ITEM_COLS.length).setValues([ITEM_COLS]);
    sh.getRange('E:E').setNumberFormat('@');
    const rows = seedItems_().map(r => ['K' + String(r[0]).padStart(3, '0'), r[0], r[1], r[2], r[3], r[4], r[5], r[6], '', '', '', '', '']);
    sh.getRange(2, 1, rows.length, ITEM_COLS.length).setValues(rows);
    sh.getRange(2, 7, rows.length, 2).setWrap(true);
  }
  header_(sh, ITEM_COLS.length);
  const n = Math.max(sh.getMaxRows() - 1, 1);
  sh.getRange(2, 9, n, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(CFG.RESULTS, true).setAllowInvalid(false).build());
  sh.getRange(2, 10, n, 1).clearDataValidations();   // อันดับ: ใส่ตัวเลขได้ทุกค่า

  let ph = ss.getSheetByName(CFG.SHEET_PHOTOS);
  if (!ph) { ph = ss.insertSheet(CFG.SHEET_PHOTOS); ph.getRange(1, 1, 1, PHOTO_COLS.length).setValues([PHOTO_COLS]); }
  header_(ph, PHOTO_COLS.length);

  root_();
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'processAiQueue').forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('processAiQueue').timeBased().everyMinutes(5).create();
  ui_('ตั้งค่าเรียบร้อย\n\nขั้นต่อไป: เมนู 2) ตั้งรหัสผ่านแอดมิน และ 3) ใส่ Gemini API key\nแล้ว Deploy เป็น Web app (Execute as: Me, Who has access: Anyone)');
}

function setAdminPasswordPrompt() {
  const r = SpreadsheetApp.getUi().prompt('ตั้งรหัสผ่านแอดมิน (อย่างน้อย 6 ตัว)');
  const pw = r.getResponseText().trim();
  if (r.getSelectedButton() !== SpreadsheetApp.getUi().Button.OK || pw.length < 6) return ui_('ยกเลิก หรือรหัสสั้นเกินไป');
  PropertiesService.getScriptProperties().setProperty('ADMIN_HASH', hash_(pw));
  ui_('ตั้งรหัสผ่านแอดมินแล้ว');
}

function setGeminiKeyPrompt() {
  const r = SpreadsheetApp.getUi().prompt('วาง Gemini API key (จาก Google AI Studio)');
  const k = r.getResponseText().trim();
  if (r.getSelectedButton() !== SpreadsheetApp.getUi().Button.OK || !k) return ui_('ยกเลิก');
  const p = PropertiesService.getScriptProperties();
  p.setProperty('GEMINI_KEY', k); p.deleteProperty('GEMINI_MODELS_CACHE');
  ui_('บันทึก key แล้ว\nโมเดลที่จะใช้: ' + models_().join(', '));
}

function showModels() { ui_('โมเดลที่ระบบจะลองตามลำดับ:\n' + models_().join('\n')); }

/* ============================ API ============================ */

function doGet(e) {
  const a = (e && e.parameter && e.parameter.a) || 'data';
  try {
    if (a === 'data') return json_(publicData_());
    if (a === 'photo') return json_(photoData_(e.parameter.id, e.parameter.size));
    if (a === 'asset') return json_(assetData_(e.parameter.name));
    return json_({ error: 'unknown action' });
  } catch (err) { return json_({ error: String(err.message || err) }); }
}

function doPost(e) {
  let b;
  try { b = JSON.parse(e.postData.contents); } catch (err) { return json_({ error: 'bad json' }); }
  try {
    switch (b.a) {
      case 'upload': return json_(upload_(b));
      case 'uploadOrig': return json_(uploadOrig_(b));
      case 'login': { const ok = isAdmin_(b.pw); if (!ok) Utilities.sleep(800); return json_({ ok: ok }); }
    }
    if (!isAdmin_(b.pw)) { Utilities.sleep(800); return json_({ error: 'รหัสผ่านแอดมินไม่ถูกต้อง' }); }
    switch (b.a) {
      case 'setResult': return json_(setResult_(b));
      case 'review': return json_(review_(b));
      case 'aiNow': processAiQueue(); return json_({ ok: true });
      case 'importPreview': return json_(importPreview_(b));
      case 'importApply': return json_(importApply_(b));
    }
    return json_({ error: 'unknown action' });
  } catch (err) { return json_({ error: String(err.message || err) }); }
}

/* ---------- อ่านข้อมูล ---------- */

function publicData_() {
  const allItems = readItems_();
  const out = new Set(allItems.filter(i => i.result === CFG.WITHDRAWN).map(i => i.id));   // สละสิทธิ์ ไม่ส่งไปหน้าเว็บ
  const withdrawn = allItems.filter(i => out.has(i.id)).map(i => ({ id: i.id, no: i.no, name: i.name, subject: i.subject }));
  const items = allItems.filter(i => !out.has(i.id)).map(i => ({
    id: i.id, no: i.no, name: i.name, subject: i.subject, date: i.date, venue: i.venue,
    students: i.students, teachers: i.teachers, result: i.result, rank: i.rank, score: i.score,
  }));
  const photos = {}, train = {};
  const all = readPhotos_().filter(p => !out.has(p.itemId));
  all.forEach(p => {
    if (p.kind === KIND.OLD) return;
    if (p.kind === KIND.TRAIN) {
      (train[p.itemId] = train[p.itemId] || []).push({ id: p.photoId, time: p.time, slot: p.slot, sender: p.sender, admin: p.admin });
      return;
    }
    (photos[p.itemId] = photos[p.itemId] || []).push({
      id: p.photoId, time: p.time, hasOrig: !!p.origId, sender: p.sender,
      ai: p.ai, aiCount: p.aiCount, aiNote: p.aiNote, admin: p.admin,
      box: /^\d/.test(p.box) ? p.box : '',
    });
  });
  const pending = all.filter(p => p.ai === AI.WAIT).length;
  return {
    config: { school: CFG.SCHOOL, event: CFG.EVENT, level: CFG.LEVEL, aiReady: !!key_(), aiLast: PropertiesService.getScriptProperties().getProperty('AI_LAST') || '',
      syncLast: PropertiesService.getScriptProperties().getProperty('SYNC_LAST') || '' },
    items, withdrawn, photos, train, trainDue: CFG.TRAIN_DUE, aiPending: pending, now: new Date().getTime(),
  };
}

function photoData_(photoId, size) {
  const p = readPhotos_().find(x => x.photoId === photoId);
  if (!p) throw new Error('ไม่พบรูป');
  if (size === 'thumb') {   // รูปย่อสำหรับแสดงในหน้าเว็บ (เก็บแคช 6 ชม.)
    const cache = CacheService.getScriptCache(), key = 'th_' + photoId;
    const hit = cache.get(key); if (hit) return JSON.parse(hit);
    let tb = null; try { tb = DriveApp.getFileById(p.fileId).getThumbnail(); } catch (e) { }
    if (tb && tb.getBytes().length > 500) {
      const out = { mime: tb.getContentType() || 'image/png', b64: Utilities.base64Encode(tb.getBytes()) };
      try { cache.put(key, JSON.stringify(out), 21600); } catch (e) { }
      return out;
    }
  }
  const id = (size === 'orig' && p.origId) ? p.origId : p.fileId;
  const blob = DriveApp.getFileById(id).getBlob();
  return { mime: blob.getContentType(), b64: Utilities.base64Encode(blob.getBytes()) };
}

/** ไฟล์ภาพประกอบที่ไม่ควรอยู่ใน GitHub สาธารณะ (เช่น ภาพคณะผู้บริหาร)
 *  วางไฟล์ไว้ในโฟลเดอร์ "KCsillapa74 รูปรายงาน" ชื่อ executives.png */
function assetData_(name) {
  const allowed = { executives: 'executives.png' };
  if (!allowed[name]) throw new Error('ไม่พบไฟล์');
  const it = root_().getFilesByName(allowed[name]);
  if (!it.hasNext()) throw new Error('ยังไม่ได้วางไฟล์ ' + allowed[name] + ' ในโฟลเดอร์รูป');
  const blob = it.next().getBlob();
  return { mime: blob.getContentType(), b64: Utilities.base64Encode(blob.getBytes()) };
}

/* ---------- รับรูป ---------- */

function upload_(b) {
  const item = readItems_().find(i => i.id === b.itemId);
  if (!item) throw new Error('ไม่พบรายการแข่งขัน');
  if (item.result === CFG.WITHDRAWN) throw new Error('รายการนี้สละสิทธิ์แล้ว ส่งรูปไม่ได้');
  if (!b.b64 || b.b64.length > CFG.MAX_UPLOAD_B64) throw new Error('ไฟล์รูปไม่ถูกต้องหรือใหญ่เกินไป');
  const photoId = b.clientId || Utilities.getUuid();
  // ส่งซ้ำ (เน็ตหลุดตอนรอคำตอบ) -> คืนค่าเดิม ไม่สร้างรูปซ้ำ
  const dup = readPhotos_().find(p => p.photoId === photoId);
  if (dup) return { photoId, dup: true };
  const folder = itemFolder_(item);
  const stamp = Utilities.formatDate(new Date(), CFG.TZ, 'yyyyMMdd-HHmmss');
  const train = b.kind === 'train';
  const slot = train ? (Number(b.slot) === 2 ? 2 : 1) : '';
  const name = train ? 'ซ้อม_' + item.id + '_รูป' + slot + '_' + stamp + '.jpg' : item.id + '_' + stamp + '_web.jpg';
  const file = folder.createFile(Utilities.newBlob(Utilities.base64Decode(b.b64), 'image/jpeg', name));
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const sh = photosSheet_();
    ensurePhotoHeader_(sh);
    if (train) {   // รูปใหม่แทนรูปเดิมในช่องเดียวกัน
      readPhotos_().forEach(p => {
        if (p.itemId === item.id && p.kind === KIND.TRAIN && p.slot === slot) {
          const r = findPhotoRow_(sh, p.photoId); if (r) sh.getRange(r, 12).setValue(KIND.OLD);
          try { DriveApp.getFileById(p.fileId).setTrashed(true); } catch (e) { }   // ย้ายรูปเก่าไปถังขยะ (กู้คืนได้ 30 วัน)
        }
      });
    }
    sh.appendRow([new Date(), photoId, item.id, file.getId(), '', String(b.sender || '').slice(0, 60),
      train ? AI.SKIP : AI.WAIT, '', '', '', 0, train ? KIND.TRAIN : '', slot]);
  } finally { lock.releaseLock(); }
  return { photoId };
}

function uploadOrig_(b) {
  const sh = photosSheet_();
  const row = findPhotoRow_(sh, b.photoId);
  if (!row) throw new Error('ไม่พบรูป');
  if (sh.getRange(row, 5).getValue()) return { ok: true, dup: true };
  if (!b.b64 || b.b64.length > CFG.MAX_UPLOAD_B64) throw new Error('ไฟล์ต้นฉบับใหญ่เกินไป');
  const itemId = sh.getRange(row, 3).getValue();
  const item = readItems_().find(i => i.id === itemId);
  const folder = itemFolder_(item);
  const stamp = Utilities.formatDate(new Date(), CFG.TZ, 'yyyyMMdd-HHmmss');
  const file = folder.createFile(Utilities.newBlob(Utilities.base64Decode(b.b64), 'image/jpeg', item.id + '_' + stamp + '_original.jpg'));
  sh.getRange(row, 5).setValue(file.getId());
  return { ok: true };
}

/* ---------- แอดมิน ---------- */

function setResult_(b) {
  const sh = sheet_(CFG.SHEET_ITEMS);
  const ids = sh.getRange(2, 1, sh.getLastRow() - 1, 1).getValues().map(r => String(r[0]));
  const i = ids.indexOf(b.itemId);
  if (i < 0) throw new Error('ไม่พบรายการ');
  if (b.result && CFG.RESULTS.indexOf(b.result) < 0) throw new Error('ผลไม่ถูกต้อง');
  const rank = String(b.rank || '').trim();
  if (rank && !/^\d{1,3}$/.test(rank)) throw new Error('อันดับต้องเป็นตัวเลข');
  sh.getRange(i + 2, 9, 1, 3).setValues([[b.result || '', rank, b.score || '']]);
  return { ok: true };
}

/* ============================ ดึงผลจากเว็บเขต ============================ */
/*  หน้าประกาศผล: ตาราง เหรียญ | กิจกรรม | กลุ่มสาระ | ชื่อผู้เข้าแข่งขัน | ผู้ฝึกสอน | คะแนน | หมายเหตุ
 *  รายการทีม = หลายแถว (แถวต่อมาช่องเหรียญ/กิจกรรมว่าง)  หมายเหตุ "ชนะเลิศ" = อันดับ 1
 *  จับคู่กับรายการของเราด้วยชื่อนักเรียนเป็นหลัก + ความคล้ายของชื่อรายการ             */

function fetchResultsHtml_() {
  const r = UrlFetchApp.fetch(CFG.RESULTS_URL, { muteHttpExceptions: true, followRedirects: true });
  if (r.getResponseCode() !== 200) throw new Error('เปิดเว็บเขตไม่ได้ (รหัส ' + r.getResponseCode() + ')');
  return r.getContentText('UTF-8');
}

/** แปลง HTML หรือข้อความที่คัดลอกจากตาราง เป็นรายการผล */
function parseResults_(src) {
  let rows = [];
  if (/<tr[\s>]/i.test(src)) {
    const strip = s => s.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
    const html = src.replace(/<!--[\s\S]*?-->/g, '');
    (html.match(/<tr[\s\S]*?<\/tr>/gi) || []).forEach(tr => {
      const cells = (tr.match(/<t[dh][\s\S]*?<\/t[dh]>/gi) || []).map(strip);
      if (cells.length >= 6) rows.push(cells);
    });
  } else {
    rows = String(src).split(/\r?\n/).map(l => l.split('\t').map(c => c.replace(/\s+/g, ' ').trim())).filter(c => c.length >= 6);
  }
  // หาตำแหน่งคอลัมน์จากหัวตาราง (เขตเคยเพิ่มคอลัมน์ "ที่" ด้านหน้า ทำให้คอลัมน์เลื่อน)
  let col = { medal: 0, name: 1, subject: 2, student: 3, score: 5, note: 6 };
  const head = rows.find(c => c.some(x => /^กิจกรรม/.test(x)) && c.some(x => /คะแนน/.test(x)));
  if (head) {
    const f = re => head.findIndex(x => re.test(x));
    col = { medal: f(/เหรียญ|รางวัล/), name: f(/^กิจกรรม/), subject: f(/กลุ่มสาระ/), student: f(/ชื่อผู้เข้าแข่งขัน|ผู้เข้าแข่งขัน/), score: f(/คะแนน/), note: f(/หมายเหตุ/) };
  } else if (rows.length && rows.filter(c => /^\d+$/.test(c[0])).length > rows.length / 2) {
    col = { medal: 1, name: 2, subject: 3, student: 4, score: 6, note: 7 };   // วางข้อความที่มีเลขลำดับนำหน้า
  }
  const g = (c, k) => col[k] >= 0 ? String(c[col[k]] || '').trim() : '';
  const out = [];
  rows.forEach(c => {
    if (c === head || /^กิจกรรม/.test(g(c, 'name')) || g(c, 'medal') === 'เหรียญ') return;
    const medal = g(c, 'medal'), name = g(c, 'name'), subject = g(c, 'subject'), student = g(c, 'student'), score = g(c, 'score'), note = g(c, 'note');
    if (name) out.push({ medal: medal, name: name, subject: subject, students: [], score: score || '', first: false });
    const cur = out[out.length - 1];
    if (!cur) return;
    if (student) cur.students.push(student);
    if (!cur.score && score) cur.score = score;
    if (/ชนะเลิศ/.test(note) && !/รอง/.test(note)) cur.first = true;
  });
  out.forEach(o => {
    o.medal = medalOf_(o.medal) || o.medal;   // "ทอง (1)" -> "ทอง"
    if (CFG.RESULTS.indexOf(o.medal) < 0) {
      const s = parseFloat(o.score);
      o.medal = isNaN(s) ? '' : s >= 80 ? 'ทอง' : s >= 70 ? 'เงิน' : s >= 60 ? 'ทองแดง' : 'เข้าร่วม';
    }
  });
  return out.filter(o => o.medal);
}

const normPerson_ = s => String(s).replace(/^(เด็กชาย|เด็กหญิง|ด\.ช\.|ด\.ญ\.|นางสาว|น\.ส\.|นาย|นาง)/, '').replace(/\s+/g, '');
const normItem_ = s => String(s).replace(/ชั้น|ระดับ/g, '').replace(/[\s().\-–_]/g, '').toLowerCase();
function dice_(a, b) {
  if (a === b) return 1;
  const bg = s => { const m = {}; for (let i = 0; i < s.length - 1; i++) { const k = s.substr(i, 2); m[k] = (m[k] || 0) + 1; } return m; };
  const A = bg(a), B = bg(b); let n = 0, t = 0;
  Object.keys(A).forEach(k => { t += A[k]; if (B[k]) n += Math.min(A[k], B[k]); });
  Object.keys(B).forEach(k => { t += B[k]; });
  return t ? 2 * n / t : 0;
}
const level_ = s => { const m = String(s).match(/ม\.\s*(\d)\s*-\s*(\d)/); return m ? m[1] + m[2] : ''; };

/** จับคู่ผลจากเว็บกับรายการของเรา */
function matchResults_(res, items) {
  const used = {}, matches = [], unmatched = [];
  res.forEach(r => {
    const rs = r.students.map(normPerson_), rn = normItem_(r.name), rl = level_(r.name);
    let best = null, bestScore = 0;
    items.forEach(it => {
      if (used[it.id] || it.result === CFG.WITHDRAWN) return;   // สละสิทธิ์: ไม่จับคู่กับผลบนเว็บ
      const ov = it.students.map(normPerson_).filter(x => rs.indexOf(x) >= 0).length;
      const d = dice_(rn, normItem_(it.name));
      const sameLv = !rl || !level_(it.name) || rl === level_(it.name);
      if (!sameLv) return;
      const ok = ov > 0 || d >= 0.85;
      const sc = ov * 2 + d;
      if (ok && sc > bestScore) { best = it; bestScore = sc; }
    });
    if (best) {
      used[best.id] = 1;
      matches.push({ itemId: best.id, no: best.no, name: best.name, webName: r.name, result: r.medal, rank: r.first ? '1' : '', first: r.first, score: r.score,
        cur: { result: best.result, rank: best.rank, score: best.score } });
    } else unmatched.push(r.name + ' (' + r.medal + (r.score ? ' ' + r.score : '') + ')');
  });
  return { matches: matches, unmatched: unmatched };
}

function importPreview_(b) {
  if (b.text && String(b.text).trim()) {   // วางตารางเอง: ใช้เฉพาะข้อมูลที่วาง
    const res = parseResults_(String(b.text));
    if (!res.length) throw new Error('อ่านตารางผลจากข้อความที่วางไม่ได้');
    const m = matchResults_(res, readItems_());
    return { matches: m.matches, conflicts: [], withdraws: [], unmatched: m.unmatched, pending: [], unreadable: [], total: res.length, need: res.length, done: true };
  }
  return collectResults_();
}

/** บันทึกผลที่แอดมินยืนยัน: [{itemId,result,rank,score}] */
function importApply_(b) {
  const sh = sheet_(CFG.SHEET_ITEMS);
  const last = sh.getLastRow();
  const vals = sh.getRange(2, 1, last - 1, 11).getValues();
  const idx = {}; vals.forEach((r, i) => idx[String(r[0])] = i);
  let n = 0;
  (b.list || []).forEach(x => {
    const i = idx[x.itemId];
    if (i === undefined || CFG.RESULTS.indexOf(x.result) < 0) return;
    vals[i][8] = x.result;
    if (x.result === CFG.WITHDRAWN) { vals[i][9] = ''; vals[i][10] = ''; n++; return; }
    if (x.rank) vals[i][9] = String(x.rank);
    else if (x.clearFirst && String(vals[i][9]) === '1') vals[i][9] = '';   // ทั้งหน้าสรุปและหน้ารายกิจกรรมไม่มีชนะเลิศ
    if (x.score) vals[i][10] = String(x.score);
    n++;
  });
  sh.getRange(2, 9, vals.length, 3).setValues(vals.map(r => [r[8], r[9], r[10]]));
  return { ok: true, saved: n };
}

/** ดึงอัตโนมัติ: บันทึกเฉพาะรายการที่ชัดเจน (เหรียญ คะแนน ชนะเลิศ เข้าร่วม)
 *  ไม่บันทึกเอง: รายการที่ควรเป็น "สละสิทธิ์" และรายการที่หน้าสรุปกับหน้ารายกิจกรรมไม่ตรงกัน (รอแอดมินตัดสินใจ)
 *  รายการที่แอดมินตั้ง "สละสิทธิ์" เอง ระบบไม่แตะ
 *  หน้าไหนเปิดไม่สำเร็จ ไม่เปลี่ยนผลรายการนั้น และตั้งรอบเสริมอีก 1 นาทีมาลองต่อจนครบ */
function syncResults() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return;
  let r;
  try {
    r = collectResults_();
    const diff = r.matches.filter(changed_);
    if (diff.length) importApply_({ list: diff });
    PropertiesService.getScriptProperties().setProperty('SYNC_LAST', JSON.stringify({ t: new Date().toISOString(), web: r.total, added: diff.length,
      unmatched: r.unmatched.length, conflicts: r.conflicts.length, withdraws: r.withdraws.length, pending: r.pending.length, unreadable: r.unreadable.length, acts: r.acts }));
    Logger.log('รายการ %s เพิ่ม/แก้ %s ไม่ตรงกัน %s เสนอสละสิทธิ์ %s รอเปิดหน้า %s เปิดไม่ได้ %s จับคู่ไม่ได้ %s',
      r.total, diff.length, r.conflicts.length, r.withdraws.length, r.pending.length, r.unreadable.length, r.unmatched.length);
  } finally { lock.releaseLock(); }
  clearFollow_();
  if (r && !r.done) ScriptApp.newTrigger('syncResultsFollow').timeBased().after(60 * 1000).create();   // ยังไม่ครบ: ลองต่ออีก 1 นาที
}
function syncResultsFollow() { syncResults(); }
function clearFollow_() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'syncResultsFollow').forEach(t => ScriptApp.deleteTrigger(t));
}
const sameScore_ = (a, b) => {
  a = String(a == null ? '' : a).trim(); b = String(b == null ? '' : b).trim();
  if (a === b) return true;
  const x = parseFloat(a), y = parseFloat(b);
  return !isNaN(x) && !isNaN(y) && Math.abs(x - y) < 0.001;   // 89.50 = 89.5
};
const changed_ = x => x.cur.result !== x.result || (x.score && !sameScore_(x.cur.score, x.score)) ||
  (x.first && String(x.cur.rank) !== '1') || (x.clearFirst && String(x.cur.rank) === '1');

/* ---------- หน้ารายกิจกรรมของเขต ---------- */

const SCHOOL_KEY_ = () => CFG.SCHOOL.replace(/^โรงเรียน/, '').replace(/\s+/g, '');
const stripHtml_ = s => String(s).replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const isPerson_ = s => /^(เด็กชาย|เด็กหญิง|ด\.ช\.|ด\.ญ\.|นางสาว|น\.ส\.|นาย|นาง)/.test(s);
const samePerson_ = (a, b) => { const x = normPerson_(a), y = normPerson_(b); return x === y || dice_(x, y) >= 0.8; };   // ทนสะกดต่างเล็กน้อย (สอนชี/สอนซี)
/** "ทอง (1)" "ทอง " -> "ทอง" (ตรวจ ทองแดง ก่อน ทอง) */
const medalOf_ = s => { const m = String(s || '').trim().match(/^(ทองแดง|ทอง|เงิน|เข้าร่วม)/); return m ? m[1] : ''; };
const RETRY_GIVEUP = 10;   // หน้าไหนเปิดไม่ได้ครบ 10 รอบ เลิกลอง แจ้งแอดมิน

/** เปิดหลายหน้าให้สำเร็จภายในเวลาที่เหลือ: ทีละ 5 หน้า ที่ไม่สำเร็จลองใหม่ทีละหน้า เว้นระยะ 2-4-8 วินาที
 *  ok(html) ตัดสินว่าได้หน้าที่ถูกต้อง  คืน { got: {url: html}, failed: [url] } */
function fetchUntil_(urls, deadline, ok) {
  const got = {}; let left = urls.slice();
  for (let i = 0; i < left.length && Date.now() < deadline; i += 5) {
    const part = left.slice(i, i + 5);
    let rs = [];
    try { rs = UrlFetchApp.fetchAll(part.map(u => ({ url: u, muteHttpExceptions: true, followRedirects: true }))); } catch (e) { rs = []; }
    part.forEach((u, k) => {
      const r = rs[k];
      const h = r && r.getResponseCode() === 200 ? r.getContentText('UTF-8') : null;
      if (h && ok(h, u)) got[u] = h;
    });
  }
  left = urls.filter(u => !(u in got));
  let wait = 2000;
  while (left.length && Date.now() + wait < deadline) {
    Utilities.sleep(wait); wait = Math.min(wait * 2, 16000);
    left.forEach(u => {
      if (Date.now() >= deadline) return;
      try {
        const r = UrlFetchApp.fetch(u, { muteHttpExceptions: true, followRedirects: true });
        const h = r.getResponseCode() === 200 ? r.getContentText('UTF-8') : null;
        if (h && ok(h, u)) got[u] = h;
      } catch (e) { }
    });
    left = left.filter(u => !(u in got));
  }
  return { got: got, failed: left };
}

/** รายชื่อกิจกรรมทั้งหมด [{code, name}] จากหน้ากลุ่มสาระ
 *  จำไว้ 6 ชม. เฉพาะเมื่ออ่านได้ครบทุกกลุ่ม (กลุ่มที่เคยมีกิจกรรม แต่รอบนี้อ่านได้ 0 = อ่านไม่สำเร็จ ลองใหม่) */
function actList_(deadline) {
  const cache = CacheService.getScriptCache(), props = PropertiesService.getScriptProperties();
  const hit = cache.get('ACT_LIST_V3'); if (hit) { const l = JSON.parse(hit); return { list: l, complete: true }; }
  let seenMax = Number(props.getProperty('ACT_GROUP_MAX')) || 14;   // กลุ่มสาระเลขสูงสุดที่มีกิจกรรม (เว็บเขตปี 2569 มี 14 กลุ่ม)
  const urls = []; for (let g = 1; g <= CFG.ACT_GROUPS; g++) urls.push(CFG.ACT_LIST_URL + g);
  const gOf = u => Number(u.split('grp=')[1]);
  const linksOf = h => { const out = [], re = /<a[^>]+href=["']?[^"'>]*p_list2\.php\?act=([\w-]+)[^>]*>([\s\S]*?)<\/a>/gi; let m;
    while ((m = re.exec(h))) { const name = stripHtml_(m[2]); if (name) out.push({ code: m[1], name: name }); } return out; };
  const pageOk = (h, u) => /<\/html>/i.test(h) && (gOf(u) > seenMax || linksOf(h).length > 0);
  let f = fetchUntil_(urls, deadline, pageOk);
  // กลุ่มที่อยู่ก่อนกลุ่มสุดท้ายที่มีกิจกรรม แต่อ่านได้ 0 = หน้าโหลดไม่ครบ ลองใหม่ (กลุ่มสาระเรียงต่อกัน 1, 2, 3, ...)
  const lastWith = () => urls.reduce((m, u) => f.got[u] && linksOf(f.got[u]).length ? Math.max(m, gOf(u)) : m, 0);
  seenMax = Math.max(seenMax, lastWith());
  const gaps = urls.filter(u => gOf(u) <= seenMax && !(f.got[u] && linksOf(f.got[u]).length));
  if (gaps.length) {
    const g2 = fetchUntil_(gaps, deadline, pageOk);
    Object.keys(g2.got).forEach(u => f.got[u] = g2.got[u]);
  }
  const seen = {}, list = [];
  urls.forEach(u => { if (f.got[u]) linksOf(f.got[u]).forEach(a => { if (!seen[a.code]) { seen[a.code] = 1; list.push(a); } }); });
  const missing = urls.filter(u => gOf(u) <= seenMax && !(f.got[u] && linksOf(f.got[u]).length));
  const complete = !missing.length && list.length > 0;
  if (complete) {
    try { cache.put('ACT_LIST_V3', JSON.stringify(list), 21600); } catch (e) { }
    props.setProperty('ACT_GROUP_MAX', String(seenMax));
    props.setProperty('ACT_COUNT', String(list.length));
  }
  return { list: list, complete: complete };
}

/** อ่านหน้าผลรายกิจกรรม -> { announced, entries:[{school, medal, score, first, students:[]}] } หรือ null ถ้าไม่ใช่หน้าผล */
function parseActPage_(html) {
  const rows = [];
  (String(html).replace(/<!--[\s\S]*?-->/g, '').match(/<tr[\s\S]*?<\/tr>/gi) || []).forEach(tr => {
    rows.push((tr.match(/<t[dh][\s\S]*?<\/t[dh]>/gi) || []).map(stripHtml_));
  });
  const hi = rows.findIndex(c => c.some(x => /^โรงเรียน/.test(x)) && c.some(x => /คะแนน/.test(x)));
  if (hi < 0) return null;
  const head = rows[hi], f = re => head.findIndex(x => re.test(x));
  const col = { medal: f(/รางวัล|เหรียญ/), school: f(/^โรงเรียน/), student: f(/ผู้เข้าแข่งขัน/), score: f(/คะแนน/), note: f(/หมายเหตุ/) };
  const g = (c, k) => col[k] >= 0 ? String(c[col[k]] || '').trim() : '';
  const entries = []; let announced = false;
  rows.slice(hi + 1).forEach(c => {
    if (c.length >= head.length && g(c, 'school')) {   // แถวใหม่ (ทีม/คนใหม่)
      const sc = parseFloat(g(c, 'score'));
      if (!isNaN(sc)) announced = true;
      entries.push({ school: g(c, 'school'), medal: medalOf_(g(c, 'medal')), score: isNaN(sc) ? '' : g(c, 'score'),
        first: /ชนะเลิศ/.test(g(c, 'note')) && !/รอง/.test(g(c, 'note')), students: g(c, 'student') ? [g(c, 'student')] : [] });
    } else if (entries.length) {   // แถวต่อของทีม (เซลล์รวมแถว): เก็บชื่อนักเรียนคนแรกในแถว
      const st = c.length >= head.length ? g(c, 'student') : (c.find(isPerson_) || '');
      if (st) entries[entries.length - 1].students.push(st);
    }
  });
  return { announced: announced, entries: entries };
}

/** เปิดหน้ารายกิจกรรมตามรหัส (จำหน้าที่อ่านสำเร็จไว้ 30 นาที) คืน { pages: {code: parsed}, failed: [code], gaveUp: [code] } */
function actPages_(codes, deadline) {
  const cache = CacheService.getScriptCache(), pages = {};
  let need = [];
  codes.forEach(c => { const h = cache.get('ACTP_' + c); if (h) pages[c] = JSON.parse(h); else need.push(c); });
  const f = fetchUntil_(need.map(c => CFG.ACT_PAGE_URL + c), deadline, h => !!parseActPage_(h));
  need.forEach(c => {
    const h = f.got[CFG.ACT_PAGE_URL + c]; if (!h) return;
    pages[c] = parseActPage_(h);
    try { cache.put('ACTP_' + c, JSON.stringify(pages[c]), 1800); cache.remove('ACTF_' + c); } catch (e) { }
  });
  const failed = [], gaveUp = [];
  need.filter(c => !pages[c]).forEach(c => {
    const n = (Number(cache.get('ACTF_' + c)) || 0) + 1;
    try { cache.put('ACTF_' + c, String(n), 21600); } catch (e) { }
    (n >= RETRY_GIVEUP ? gaveUp : failed).push(c);
  });
  return { pages: pages, failed: failed, gaveUp: gaveUp };
}

/** หาแถวของโรงเรียนเราในหน้ากิจกรรม: ถ้ามีหลายทีม เลือกทีมที่ชื่อนักเรียนตรงที่สุด */
function ourEntry_(page, item) {
  const key = SCHOOL_KEY_();
  const mine = page.entries.filter(e => e.school.replace(/\s+/g, '').indexOf(key) >= 0);
  if (!mine.length) return null;
  const ov = e => e.students.filter(s => item.students.some(t => samePerson_(s, t))).length;
  let best = mine[0], bo = ov(best);
  mine.forEach(e => { const o = ov(e); if (o > bo) { best = e; bo = o; } });
  // ทีม: เว็บเขตแยกสมาชิกเป็นแถวละคน (คะแนน/เหรียญเดียวกัน) รวมชนะเลิศจากทุกแถวของทีมเดียวกัน
  const team = mine.filter(e => e.medal === best.medal && e.score === best.score);
  const teamOv = team.reduce((n, e) => n + ov(e), 0);
  const e = Object.assign({}, best, { first: team.some(x => x.first), students: [].concat.apply([], team.map(x => x.students)) });
  if (teamOv === 0 && mine.length > team.length) return null;   // หลายทีม แต่ไม่มีชื่อตรงเลย ไม่เดา
  if (teamOv === 0 && item.students.length && e.students.length) return { weak: true, e: e };   // อาจเป็นกิจกรรมผิด (ชาย/หญิง) ลองคู่อื่นก่อน
  return { e: e };
}

/** รวมผลจากหน้าสรุป + หน้ารายกิจกรรม (ใช้เวลาไม่เกิน ~4 นาทีครึ่ง) */
function collectResults_() {
  const deadline = Date.now() + 270000;
  const items = readItems_().filter(i => i.result !== CFG.WITHDRAWN);   // สละสิทธิ์ที่แอดมินตั้งเอง: ไม่แตะ
  // 1) หน้าสรุปของโรงเรียน (ใช้ประกอบ)
  let sumRes = [];
  try { sumRes = parseResults_(fetchResultsHtml_()); } catch (e) { Logger.log('หน้าสรุป: ' + e.message); }
  const sm = matchResults_(sumRes, items), sumBy = {};
  sm.matches.forEach(x => sumBy[x.itemId] = x);
  // 2) จับคู่รายการของเรากับรหัสกิจกรรม
  const al = actList_(deadline), acts = al.list;
  const cands = {};
  items.forEach(it => {
    const lv = level_(it.name), names = [normItem_(it.name)];
    if (sumBy[it.id]) names.unshift(normItem_(sumBy[it.id].webName));
    cands[it.id] = acts.map(a => {
      const an = normItem_(a.name), alv = level_(a.name);
      if (lv && alv && lv !== alv) return null;
      const d = Math.max.apply(null, names.map(n => dice_(n, an)));
      return d >= 0.6 ? { code: a.code, name: a.name, d: d } : null;
    }).filter(Boolean).sort((x, y) => y.d - x.d).slice(0, 3);
  });
  // 3) เปิดหน้ารายกิจกรรม (คู่ที่คล้ายที่สุดก่อน ถ้าไม่เจอโรงเรียนเรา/ชื่อไม่ตรง ลองคู่ถัดไป)
  const pages = {}, det = {}, weak = {}, wait = {}, dead = {};
  for (let round = 0; round < 3; round++) {
    const need = items.filter(it => !det[it.id] && !wait[it.id] && !dead[it.id] && cands[it.id][round]);
    const codes = [...new Set(need.map(it => cands[it.id][round].code))].filter(c => !(c in pages));
    const ap = actPages_(codes, deadline);
    Object.keys(ap.pages).forEach(c => pages[c] = ap.pages[c]);
    need.forEach(it => {
      const cd = cands[it.id][round];
      if (ap.failed.indexOf(cd.code) >= 0) { wait[it.id] = cd.name; return; }   // ยังเปิดไม่ได้: ไม่เปลี่ยนผล รอรอบหน้า
      if (ap.gaveUp.indexOf(cd.code) >= 0) { dead[it.id] = cd.name; return; }
      const pg = pages[cd.code]; if (!pg) return;
      const o = ourEntry_(pg, it);
      if (!o) return;
      if (o.weak) { if (!weak[it.id]) weak[it.id] = { pg: pg, e: o.e, name: cd.name }; return; }
      det[it.id] = { pg: pg, e: o.e, name: cd.name };
    });
  }
  Object.keys(weak).forEach(id => { if (!det[id] && !wait[id]) det[id] = weak[id]; });   // ไม่มีคู่ที่ดีกว่า ใช้คู่ที่ชื่อโรงเรียนตรง
  // 4) รวมผล
  const matches = [], conflicts = [], withdraws = [], unmatched = [], pending = [], unreadable = [];
  items.forEach(it => {
    const s = sumBy[it.id], d = det[it.id];
    const base = { itemId: it.id, no: it.no, name: it.name, cur: { result: it.result, rank: it.rank, score: it.score } };
    if (d) {
      const e = d.e, medal = CFG.RESULTS.indexOf(e.medal) >= 0 ? e.medal : '';
      if (!e.score && !medal) {
        if (d.pg.announced) withdraws.push(Object.assign(base, { webName: d.name, result: CFG.WITHDRAWN, rank: '', first: false, score: '' }));
        return;   // ยังไม่ประกาศผลกิจกรรมนี้: ไม่ทำอะไร
      }
      const result = medal || 'เข้าร่วม', score = e.score;
      const first = e.first || !!(s && s.first);
      const x = Object.assign(base, { webName: d.name, result: result, score: score, first: first, rank: first ? '1' : '', clearFirst: !first });
      if (s && (s.result !== result || (s.score && score && !sameScore_(s.score, score)))) {
        x.alt = { result: s.result, score: s.score, first: first, rank: first ? '1' : '', clearFirst: !first };
        conflicts.push(x);
      } else matches.push(x);
    } else if (wait[it.id]) pending.push(it.no + ' ' + it.name);
    else if (dead[it.id]) unreadable.push(it.no + ' ' + it.name + ' (เปิดหน้า ' + dead[it.id] + ' ไม่ได้ ' + RETRY_GIVEUP + ' รอบ)');
    else if (!al.complete && !cands[it.id].length) pending.push(it.no + ' ' + it.name + ' (รอรายชื่อกิจกรรม)');
    else if (s && !cands[it.id].length) {
      // ชื่อกิจกรรมไม่อยู่ในรายชื่อของเขต: ใช้หน้าสรุปอย่างเดียว (ไม่ลบชนะเลิศ เพราะยืนยันไม่ได้)
      matches.push(Object.assign(base, { webName: s.webName, result: s.result, score: s.score, first: s.first, rank: s.first ? '1' : '', clearFirst: false, sumOnly: true }));
    } else {
      unmatched.push(it.no + ' ' + it.name + (cands[it.id].length ? ' (ไม่พบแถวของโรงเรียนในหน้ากิจกรรม)' : ' (ไม่พบชื่อกิจกรรมบนเว็บเขต)'));
    }
  });
  return { matches: matches, conflicts: conflicts, withdraws: withdraws, unmatched: unmatched, pending: pending, unreadable: unreadable,
    total: matches.length + conflicts.length + withdraws.length, need: items.length, done: !pending.length, acts: acts.length, actsComplete: al.complete };
}

function syncResultsNow() {
  try { syncResults(); } catch (e) { return ui_('ดึงผลไม่สำเร็จ: ' + e.message); }
  const s = JSON.parse(PropertiesService.getScriptProperties().getProperty('SYNC_LAST') || '{}');
  ui_('รายชื่อกิจกรรมบนเว็บเขต ' + (s.acts || 0) + ' กิจกรรม\nอ่านผลได้ ' + (s.web || 0) + ' รายการ\nเพิ่ม/แก้ผล ' + (s.added || 0) + ' รายการ\n2 หน้าไม่ตรงกัน ' + (s.conflicts || 0) + ' รายการ · เสนอสละสิทธิ์ ' + (s.withdraws || 0) + ' รายการ' +
    (s.pending ? '\nยังเปิดหน้าไม่ได้ ' + s.pending + ' รายการ (ระบบจะลองต่อเองทุก 1 นาทีจนครบ)' : '') +
    (s.unreadable ? '\nเปิดไม่ได้ ' + s.unreadable + ' รายการ (เลิกลองแล้ว ดูในหน้าเว็บ)' : '') +
    '\nจับคู่ไม่ได้ ' + (s.unmatched || 0) + ' รายการ\n(ตรวจและตัดสินใจได้ในหน้าเว็บ ปุ่มดึงผลจากเว็บเขต)');
}
function startAutoSync() {
  stopAutoSync(true);
  ScriptApp.newTrigger('syncResults').timeBased().everyMinutes(30).create();
  try { syncResults(); } catch (e) { return ui_('เปิดดึงอัตโนมัติแล้ว แต่ดึงครั้งแรกไม่สำเร็จ: ' + e.message); }
  ui_('เปิดดึงผลอัตโนมัติแล้ว (ทุก 30 นาที) ผลในระบบจะตรงกับเว็บเขตเสมอ');
}
function stopAutoSync(silent) {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'syncResults').forEach(t => ScriptApp.deleteTrigger(t));
  clearFollow_();
  if (silent !== true) ui_('ปิดดึงผลอัตโนมัติแล้ว');
}

function review_(b) {
  const sh = photosSheet_();
  const row = findPhotoRow_(sh, b.photoId);
  if (!row) throw new Error('ไม่พบรูป');
  if (['ผ่าน', 'ให้ส่งใหม่', ''].indexOf(b.admin) < 0) throw new Error('สถานะไม่ถูกต้อง');
  sh.getRange(row, 10).setValue(b.admin);
  return { ok: true };
}

/* ============================ AI ตรวจรูป (คิว) ============================ */
/*  หลัก: รูปถูกบันทึกก่อนเสมอ AI เป็นแค่ตัวเสริม
 *  - ทำงานจาก trigger ทุก 5 นาที ทีละไม่กี่รูป
 *  - โควตาหมด (429) -> หยุดรอบนี้ รูปยังรออยู่ในคิว รอบหน้าลองใหม่เอง
 *  - ลองเกิน AI_MAX_TRIES -> "ตรวจไม่ได้" แอดมินกดผ่านเองได้                    */

function processAiQueue() {
  if (!key_()) return;
  if (!PropertiesService.getScriptProperties().getProperty('MODELS_V2')) { PropertiesService.getScriptProperties().deleteProperty('GEMINI_MODELS_CACHE'); PropertiesService.getScriptProperties().setProperty('MODELS_V2', '1'); }
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) return;
  try {
    const sh = photosSheet_();
    const items = readItems_();
    const outIds = items.filter(i => i.result === CFG.WITHDRAWN).map(i => i.id);   // สละสิทธิ์: ไม่ตรวจ
    const queue = readPhotos_().filter(p => p.ai === AI.WAIT && outIds.indexOf(p.itemId) < 0).slice(0, CFG.AI_PER_RUN);
    const started = Date.now();
    for (const p of queue) {
      if (Date.now() - started > 240000) break;
      const item = items.find(i => i.id === p.itemId);
      const row = findPhotoRow_(sh, p.photoId);
      if (!item || !row) continue;
      const res = checkPhoto_(p, item);
      if (res.quota) break;                       // โควตาหมดทุกโมเดล -> รอรอบหน้า
      if (res.error) {
        const tries = (Number(sh.getRange(row, 11).getValue()) || 0) + 1;
        sh.getRange(row, 11).setValue(tries);
        if (tries >= CFG.AI_MAX_TRIES) sh.getRange(row, 7, 1, 3).setValues([[AI.FAIL, '', res.error.slice(0, 200)]]);
        continue;
      }
      sh.getRange(row, 7, 1, 3).setValues([[res.status, res.count, res.note]]);
      if (res.box) { ensurePhotoHeader_(sh); sh.getRange(row, 14).setValue(res.box); }
    }
    // ย้อนหลัง: รูปหมู่ที่ตรวจแล้วแต่ยังไม่มีกรอบคน (ตรวจก่อนอัปเดต) หาเฉพาะกรอบ รอบละไม่เกิน 4 รูป
    const quota = false;
    const old = readPhotos_().filter(p => !p.kind && (p.ai === AI.PASS || p.ai === AI.WARN) && !p.box && p.admin !== 'ให้ส่งใหม่').slice(0, 4);
    for (const p of old) {
      if (quota || Date.now() - started > 240000) break;
      const row = findPhotoRow_(sh, p.photoId); if (!row) continue;
      const r = findBox_(p);
      if (r.quota) break;
      ensurePhotoHeader_(sh);
      sh.getRange(row, 14).setValue(r.box || '-');   // '-' = หาไม่ได้ ไม่ลองซ้ำ (ใช้การตัดอัตโนมัติแทน)
    }
  } finally { lock.releaseLock(); }
}

function need_(n) { return n <= CFG.SMALL_TEAM ? n : Math.ceil(n * CFG.MIN_RATIO); }

function checkPhoto_(p, item) {
  const expected = item.students.length, need = need_(expected);
  const prompt =
    'นี่คือรูปหมู่หลังการแข่งขันงานศิลปหัตถกรรมนักเรียนของโรงเรียนในประเทศไทย\n' +
    'รายการ: ' + item.name + '\n' +
    'นักเรียนในทีมทั้งหมด: ' + expected + ' คน (อาจไม่ได้อยู่ในรูปครบทุกคน ให้นับตามที่เห็นจริง)\n' +
    'งานของคุณ: นับจำนวน "นักเรียน" ในรูป (เด็กหรือวัยรุ่น ส่วนใหญ่ใส่ชุดนักเรียน ชุดพละ หรือชุดการแสดง) แยกจาก "ผู้ใหญ่" (ครู ผู้ปกครอง กรรมการ มักใส่ชุดข้าราชการหรือชุดสุภาพ)\n' +
    'นับเฉพาะคนที่เห็นหน้าชัดพอจะนับได้ ไม่นับคนที่อยู่ไกลเป็นฉากหลัง\n' +
    'ตอบเป็น JSON เท่านั้น: {"students": จำนวนนักเรียน, "adults": จำนวนผู้ใหญ่, "clear": รูปชัดไม่เบลอไม่มืดเกินไป true/false, ' +
    '"group_photo": เป็นรูปหมู่ของคนจริง (ไม่ใช่ภาพหน้าจอ เอกสาร หรือรูปที่ไม่มีคน) true/false, ' +
    '"box": [ymin, xmin, ymax, xmax] กรอบที่ครอบคนทุกคนที่ถ่ายรูปหมู่ด้วยกัน (นักเรียนและครู) ตั้งแต่บนศีรษะถึงปลายเท้าหรือขอบล่างของตัวที่เห็น ค่าพิกัด 0-1000 ของความสูงและความกว้างรูป, ' +
    '"note": คำอธิบายสั้นภาษาไทยไม่เกิน 1 ประโยค}';
  const img = DriveApp.getFileById(p.fileId).getBlob();
  const body = {
    contents: [{ parts: [{ text: prompt }, { inline_data: { mime_type: 'image/jpeg', data: Utilities.base64Encode(img.getBytes()) } }] }],
    generationConfig: { responseMimeType: 'application/json', temperature: 0, maxOutputTokens: 400 },
  };
  let lastErr = '';
  for (const model of models_()) {
    const r = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent', {
      method: 'post', contentType: 'application/json', payload: JSON.stringify(body),
      headers: { 'x-goog-api-key': key_() }, muteHttpExceptions: true,
    });
    const code = r.getResponseCode();
    Logger.log(model + ' -> HTTP ' + code + ' ' + (code === 200 ? '' : r.getContentText().slice(0, 300)));
    aiStatus_(model + ' HTTP ' + code + (code === 200 ? '' : ' ' + r.getContentText().slice(0, 160)));
    if (code === 429 || code === 503) { lastErr = 'quota'; continue; }     // ลองโมเดลถัดไป
    if (code === 404) { PropertiesService.getScriptProperties().deleteProperty('GEMINI_MODELS_CACHE'); lastErr = 'model'; continue; }
    if (code !== 200) { lastErr = 'HTTP ' + code + ' ' + r.getContentText().slice(0, 120); continue; }
    try {
      const txt = JSON.parse(r.getContentText()).candidates[0].content.parts.map(x => x.text || '').join('');
      const j = JSON.parse(txt.replace(/^```json|```$/g, '').trim());
      const n = Number(j.students) || 0;
      const problems = [];
      if (!j.group_photo) problems.push('ไม่ใช่รูปหมู่');
      if (!j.clear) problems.push('รูปไม่ชัด');
      if (n < need) problems.push('พบนักเรียน ' + n + ' คน ต้องมีอย่างน้อย ' + need + ' จาก ' + expected + ' คน');
      return {
        box: boxStr_(j.box),
        status: problems.length ? AI.WARN : AI.PASS, count: n,
        note: problems.length ? problems.join(' / ') + (j.note ? ' — ' + j.note : '') : ((n >= expected ? 'นักเรียนครบ ' + n + ' คน' : 'พบนักเรียน ' + n + ' จาก ' + expected + ' คน (ผ่านเกณฑ์ ' + need + ' คน)') + (j.note ? ' — ' + j.note : '')),
      };
    } catch (err) { lastErr = 'อ่านผล AI ไม่ได้'; }
  }
  if (lastErr === 'quota') return { quota: true };
  return { error: lastErr || 'ไม่ทราบสาเหตุ' };
}

/** หาโมเดลที่ใช้ได้จริงจาก API (ชื่อโมเดลเปลี่ยนบ่อย) เก็บไว้ 1 วัน
 *  ตั้งเองได้ที่ Script property GEMINI_MODELS เช่น "gemini-3-flash,gemini-3.1-flash-lite" */
function models_() {
  const p = PropertiesService.getScriptProperties();
  const manual = p.getProperty('GEMINI_MODELS');
  if (manual) return manual.split(',').map(s => s.trim()).filter(Boolean);
  const c = p.getProperty('GEMINI_MODELS_CACHE');
  if (c) { const o = JSON.parse(c); if (Date.now() - o.t < 86400000) return o.m; }
  let list = [];
  try {
    const r = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': key_() }, muteHttpExceptions: true });
    list = (JSON.parse(r.getContentText()).models || [])
      .filter(m => (m.supportedGenerationMethods || []).indexOf('generateContent') >= 0)
      .map(m => m.name.replace('models/', ''))
      .filter(n => /flash/.test(n) && !/(image|tts|audio|live|embed|native|thinking|exp|preview-tts)/.test(n));
  } catch (e) { /* ใช้ค่าสำรอง */ }
  // รุ่นเล็ก/เร็ว โควตาฟรีเยอะ เรียงก่อน (รุ่นใหม่ล่าสุดบางรุ่นตอบช้ามากจนค้าง)
  const PREF = ['gemini-flash-lite-latest', 'gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-flash-latest'];
  const m = PREF.filter(n => !list.length || list.indexOf(n) >= 0);
  if (!m.length) m.push('gemini-flash-lite-latest');
  p.setProperty('GEMINI_MODELS_CACHE', JSON.stringify({ t: Date.now(), m }));
  return m;
}

/* ============================ ตัวช่วย ============================ */

function readItems_() {
  const sh = sheet_(CFG.SHEET_ITEMS);
  if (sh.getLastRow() < 2) return [];
  const v = sh.getRange(2, 1, sh.getLastRow() - 1, ITEM_COLS.length).getValues();
  const split = s => String(s || '').split(/\n|,/).map(x => x.trim()).filter(Boolean);
  return v.filter(r => r[0] && r[2]).map(r => ({
    id: String(r[0]), no: r[1], name: String(r[2]).trim(), subject: String(r[3] || 'อื่น ๆ'),
    date: String(r[4] || ''), venue: String(r[5] || ''), students: split(r[6]), teachers: split(r[7]),
    result: String(r[8] || ''), rank: String(r[9] || ''), score: String(r[10] || ''), rep: r[11] === true,
  }));
}

function ensurePhotoHeader_(sh) {
  if (sh.getRange(1, PHOTO_COLS.length).getValue() !== PHOTO_COLS[PHOTO_COLS.length - 1]) sh.getRange(1, 1, 1, PHOTO_COLS.length).setValues([PHOTO_COLS]);
}
const boxStr_ = b => (Array.isArray(b) && b.length === 4 && b.every(v => isFinite(v))) ? b.map(v => Math.max(0, Math.min(1000, Math.round(Number(v))))).join(',') : '';

function readPhotos_() {
  const sh = photosSheet_();
  if (sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, PHOTO_COLS.length).getValues().filter(r => r[1]).map(r => ({
    time: r[0] instanceof Date ? r[0].getTime() : 0, photoId: String(r[1]), itemId: String(r[2]),
    fileId: String(r[3]), origId: String(r[4] || ''), sender: String(r[5] || ''),
    ai: String(r[6] || AI.WAIT), aiCount: r[7] === '' ? null : Number(r[7]), aiNote: String(r[8] || ''), admin: String(r[9] || ''),
    kind: String(r[11] || ''), slot: r[12] === '' ? '' : Number(r[12]), box: String(r[13] || ''),
  }));
}

function findPhotoRow_(sh, photoId) {
  if (sh.getLastRow() < 2) return 0;
  const ids = sh.getRange(2, 2, sh.getLastRow() - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) if (String(ids[i][0]) === String(photoId)) return i + 2;
  return 0;
}

function photosSheet_() { return sheet_(CFG.SHEET_PHOTOS); }
function sheet_(n) {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(n);
  if (!sh) throw new Error('ไม่พบชีต ' + n + ' (รันเมนู ตั้งค่าครั้งแรก)');
  return sh;
}

function root_() {
  const p = PropertiesService.getScriptProperties();
  const id = p.getProperty('ROOT_ID');
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { } }
  const f = DriveApp.createFolder(CFG.ROOT_FOLDER);
  p.setProperty('ROOT_ID', f.getId());
  return f;
}

function itemFolder_(item) {
  const p = PropertiesService.getScriptProperties();
  const key = 'F_' + item.id;
  const id = p.getProperty(key);
  if (id) { try { return DriveApp.getFolderById(id); } catch (e) { } }
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const again = p.getProperty(key);
    if (again) { try { return DriveApp.getFolderById(again); } catch (e) { } }
    const name = String(item.no).padStart(3, '0') + ' ' + item.name;
    const it = root_().getFoldersByName(name);
    const f = it.hasNext() ? it.next() : root_().createFolder(name);
    p.setProperty(key, f.getId());
    return f;
  } finally { lock.releaseLock(); }
}

function key_() { return PropertiesService.getScriptProperties().getProperty('GEMINI_KEY') || ''; }
function isAdmin_(pw) {
  const h = PropertiesService.getScriptProperties().getProperty('ADMIN_HASH');
  return !!(h && pw && hash_(String(pw)) === h);
}
function hash_(s) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, 'kc74:' + s, Utilities.Charset.UTF_8)
    .map(b => ('0' + (b & 255).toString(16)).slice(-2)).join('');
}
function header_(sh, n) {
  sh.getRange(1, 1, 1, n).setFontWeight('bold').setBackground('#0b6b2e').setFontColor('#ffffff');
  sh.setFrozenRows(1);
}
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function ui_(m) { try { SpreadsheetApp.getUi().alert(m); } catch (e) { Logger.log(m); } }


/* ============================ นำเข้ารายการแข่งขัน ============================ */
/** ใส่ ID ของชีตรายการแข่งขันเดิมของโรงเรียน (ส่วนกลางของลิงก์ docs.google.com/spreadsheets/d/<ID>/edit) */
const SOURCE_SHEET_ID = '';
function seedItems_() {
  if (!SOURCE_SHEET_ID) throw new Error('ใส่ SOURCE_SHEET_ID ก่อนรัน setup');
  const v = SpreadsheetApp.openById(SOURCE_SHEET_ID).getSheets()[0].getDataRange().getDisplayValues();
  const out = []; let cur = null;
  v.forEach(r => {
    const no = String(r[0]).trim();
    if (/^\d+$/.test(no)) { cur = [Number(no), String(r[1]).trim(), String(r[2]).trim() || 'อื่น ๆ', String(r[7]).trim(), String(r[8]).trim(), [], []]; out.push(cur); }
    else if (!cur) return;
    else if (String(r[1]).trim()) cur[1] += ' ' + String(r[1]).trim();
    if (String(r[5]).trim()) cur[5].push(String(r[5]).trim());
    if (String(r[6]).trim()) cur[6].push(String(r[6]).trim());
  });
  return out.filter(x => !/^กรรมการ/.test(x[1]))
    .map(x => [x[0], x[1].replace(/\s+/g, ' ').trim(), x[2], x[3], x[4], x[5].join('\n'), x[6].join('\n')]);
}

/** แก้วันแข่งที่ชีตแปลงเป็นวันที่ (ปี 1969) ให้กลับเป็นข้อความ เช่น "9 ธ.ค.69" */
function fixDates() {
  const sh = sheet_(CFG.SHEET_ITEMS);
  const r = sh.getRange(2, 5, sh.getLastRow() - 1, 1);
  const TH = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const v = r.getValues().map(x => [x[0] instanceof Date ? x[0].getDate() + ' ' + TH[x[0].getMonth()] + String(x[0].getFullYear() % 100).padStart(2, '0') : x[0]]);
  r.setNumberFormat('@'); r.setValues(v);
}

/** หาเฉพาะกรอบคนในรูป (สำหรับรูปที่ตรวจไปก่อนมีฟีเจอร์นี้) */
function findBox_(p) {
  const prompt = 'นี่คือรูปหมู่หลังการแข่งขันของนักเรียนไทย ตอบเป็น JSON เท่านั้น: {"box": [ymin, xmin, ymax, xmax]} ' +
    'กรอบที่ครอบคนทุกคนที่ถ่ายรูปหมู่ด้วยกัน (นักเรียนและครู) ตั้งแต่บนศีรษะถึงปลายเท้าหรือขอบล่างของตัวที่เห็น ค่าพิกัด 0-1000 ของความสูงและความกว้างรูป ถ้าไม่มีคนให้ตอบ {"box": null}';
  const img = DriveApp.getFileById(p.fileId).getBlob();
  const body = {
    contents: [{ parts: [{ text: prompt }, { inline_data: { mime_type: 'image/jpeg', data: Utilities.base64Encode(img.getBytes()) } }] }],
    generationConfig: { responseMimeType: 'application/json', temperature: 0, maxOutputTokens: 100 },
  };
  let quota = false;
  for (const model of models_()) {
    const r = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent', {
      method: 'post', contentType: 'application/json', payload: JSON.stringify(body),
      headers: { 'x-goog-api-key': key_() }, muteHttpExceptions: true,
    });
    const code = r.getResponseCode();
    if (code === 429 || code === 503) { quota = true; continue; }
    if (code !== 200) continue;
    try {
      const txt = JSON.parse(r.getContentText()).candidates[0].content.parts.map(x => x.text || '').join('');
      return { box: boxStr_(JSON.parse(txt.replace(/^```json|```$/g, '').trim()).box) };
    } catch (e) { return { box: '' }; }
  }
  return quota ? { quota: true } : { box: '' };
}
function aiStatus_(s) {
  PropertiesService.getScriptProperties().setProperty('AI_LAST', Utilities.formatDate(new Date(), CFG.TZ, 'HH:mm') + ' ' + String(s).slice(0, 220));
}

/** ทดสอบ AI 1 ครั้ง ดูผลใน "บันทึกการดำเนินการ" */
function testAi() {
  PropertiesService.getScriptProperties().deleteProperty('GEMINI_MODELS_CACHE');
  Logger.log('models: ' + models_().join(', '));
  const p = readPhotos_().filter(x => x.ai === AI.WAIT)[0];
  if (!p) { Logger.log('ไม่มีรูปรอตรวจ'); return; }
  const item = readItems_().find(i => i.id === p.itemId);
  Logger.log(JSON.stringify(checkPhoto_(p, item)));
}

/** แสดงรายชื่อโมเดล Gemini ทั้งหมดที่ key นี้ใช้ได้ */
function listModels() {
  const r = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=300', { headers: { 'x-goog-api-key': key_() }, muteHttpExceptions: true });
  const ms = (JSON.parse(r.getContentText()).models || []).filter(m => (m.supportedGenerationMethods || []).indexOf('generateContent') >= 0);
  Logger.log(ms.map(m => m.name.replace('models/', '') + (m.thinking ? ' [think]' : '')).join('\n'));
}
