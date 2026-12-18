/* หน้าเว็บหลัก: ส่งรูป / สรุปผล / การส่งรูป */
(() => {
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const ss = { get: k => { try { return sessionStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { sessionStorage.setItem(k, v); } catch (e) { } }, del: k => { try { sessionStorage.removeItem(k); } catch (e) { } } };
  const ls = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { } } };

  let D = null;              // ข้อมูลจากหลังบ้าน
  let localQ = [];           // คิวรูปที่ยังส่งไม่เสร็จในเครื่องนี้
  let admin = ss.get('kc74pw') || '';
  let busy = false;          // กำลังส่งรูปจากหน้ารายการ
  let reviewing = false;     // เปิดหน้าตรวจครอปรูปอยู่
  let exporting = false;     // กำลังสร้างไฟล์ ZIP (ห้ามรีเฟรชหน้า ไม่งั้นข้อความความคืบหน้าหาย)
  const state = { page: 'results', day: 'all', q: '', item: null, rDay: 'all', rSub: 'all', rMed: 'all', pDay: 'all', pMode: '' };

  /* ================= โหลดข้อมูล ================= */
  async function load(silent) {
    try {
      if (!silent) setStatus('กำลังโหลดข้อมูล…');
      D = await API.get({ a: 'data' });
      setStatus('');
      render();
    } catch (e) { setStatus('โหลดข้อมูลไม่สำเร็จ: ' + e.message + ' — แตะเพื่อลองใหม่', true); }
  }
  async function refreshQueue() {
    localQ = await API.queue();
    const n = localQ.length, b = $('#qbar');
    if (!n) { b.hidden = true; return; }
    const err = localQ.find(x => x.error);
    b.hidden = false;
    b.innerHTML = `⏳ มีรูปรอส่งในเครื่องนี้ ${n} รูป ${err ? '— ' + esc(err.error) + ' (ระบบจะลองส่งใหม่เอง)' : '— กำลังส่ง…'} <button id="qretry">ส่งตอนนี้</button>`;
    $('#qretry').onclick = flush;
  }
  async function flush() { await API.flush(refreshQueue); await refreshQueue(); if (!busy && !exporting && !reviewing) load(true); }

  function setStatus(t, err) { const s = $('#status'); s.textContent = t; s.hidden = !t; s.className = err ? 'status err' : 'status'; s.onclick = err ? () => load() : null; }

  /* ================= ตัวช่วยข้อมูล ================= */
  const days = () => [...new Set(D.items.map(i => i.date))];
  const needOf = n => n <= 3 ? n : Math.ceil(n * 0.7);   // ตรงกับ CFG.SMALL_TEAM / MIN_RATIO ในหลังบ้าน
  const photosOf = id => (D.photos[id] || []);
  /* ----- รูปฝึกซ้อม: ช่อง 1 และ 2 (รูปล่าสุดของแต่ละช่อง) ----- */
  const trainDue = () => Date.parse(D.trainDue || '2026-12-08T23:59:59+07:00');
  const afterDue = () => Date.now() > trainDue();
  const daysLeft = () => Math.max(0, Math.floor((trainDue() - Date.now()) / 86400000));
  const leftTxt = () => daysLeft() ? `เหลือ ${daysLeft()} วัน` : 'วันนี้วันสุดท้าย';
  function trainOf(it) {
    const r = { 1: null, 2: null, redo: { 1: false, 2: false }, pend: { 1: false, 2: false } };
    (D.train && D.train[it.id] || []).slice().sort((a, b) => a.time - b.time).forEach(p => { if (p.slot === 1 || p.slot === 2) r[p.slot] = p; });
    [1, 2].forEach(s => { if (r[s] && r[s].admin === 'ให้ส่งใหม่') { r[s] = null; r.redo[s] = true; } });
    localQ.forEach(q => { if (q.itemId === it.id && q.kind === 'train') r.pend[q.slot] = true; });
    return r;
  }
  const trainN = it => { const t = trainOf(it); return (t[1] ? 1 : 0) + (t[2] ? 1 : 0); };
  const trainChip = it => { const n = trainN(it); return `<span class="chip ${n === 2 ? 'green' : n ? 'amber' : 'gray'}">ซ้อม ${n === 2 ? '✓' : n + '/2'}</span>`; };
  function photoState(it) {
    const ps = photosOf(it.id).filter(p => p.admin !== 'ให้ส่งใหม่');
    const pend = localQ.some(q => q.itemId === it.id && q.stage === 'web' && q.kind !== 'train');
    if (!ps.length) return pend ? 'queue' : (photosOf(it.id).length ? 'redo' : 'none');
    if (ps.some(p => p.admin === 'ผ่าน' || p.ai === 'ผ่าน')) return 'pass';
    if (ps.some(p => p.ai === 'เตือน' || p.ai === 'ตรวจไม่ได้')) return 'warn';
    return 'wait';
  }
  const STATE = {
    none: ['ยังไม่ส่ง', 'gray'], queue: ['รอส่งจากเครื่องนี้', 'blue'], redo: ['ให้ส่งใหม่', 'red'],
    wait: ['ส่งแล้ว · รอ AI ตรวจ', 'blue'], warn: ['ส่งแล้ว · AI เตือน', 'amber'], pass: ['ส่งแล้ว ✓', 'green'],
  };
  const chip = st => `<span class="chip ${STATE[st][1]}">${STATE[st][0]}</span>`;
  const medalChip = it => it.result ? `<span class="chip m-${esc(it.result)}">${esc(R.resultLabel(it))}</span>` : '<span class="chip gray">ยังไม่กรอกผล</span>';
  function bestPhoto(it) {
    // ใช้รูปล่าสุดที่ผ่าน (แอดมินกดผ่าน หรือ AI ผ่าน) ครูส่งรูปใหม่มาแทน ระบบจะใช้รูปใหม่ ถ้าไม่มีรูปผ่านเลยใช้รูปล่าสุด
    const ps = photosOf(it.id).filter(p => p.admin !== 'ให้ส่งใหม่').slice().sort((a, b) => a.time - b.time);
    const good = ps.filter(p => p.admin === 'ผ่าน' || p.ai === 'ผ่าน');
    return good[good.length - 1] || ps[ps.length - 1] || null;
  }
  let execsP = null;
  function execsImage() {
    if (!execsP) execsP = API.get({ a: 'asset', name: 'executives' })
      .then(d => R.loadImg('data:' + d.mime + ';base64,' + d.b64)).catch(() => null);
    return execsP;
  }
  async function photoImage(p, size) {
    const d = await API.get({ a: 'photo', id: p.id, size: size || 'web' });
    return await R.loadImg('data:' + d.mime + ';base64,' + d.b64);
  }

  /* ================= หน้า ================= */
  function render() {
    if (!D) return;
    document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.p === state.page));
    $('#adminBtn').textContent = admin ? 'ออกจากแอดมิน' : 'แอดมิน';
    document.body.classList.toggle('is-admin', !!admin);
    ({ send: state.item ? pageItem : pageSend, results: pageResults, progress: pageProgress })[state.page]();
  }
  // ใช้ data-chip / data-val (ตัวพิมพ์เล็ก) เพราะ data-pDay ถูกแปลงเป็น data-pday ทำให้อ่านค่าไม่ได้
  const dayChips = (key) => `<div class="chips">${['all', ...days()].map(d => `<button class="${state[key] === d ? 'on' : ''}" data-chip="${key}" data-val="${esc(d)}">${d === 'all' ? 'ทุกวัน' : esc(d)}</button>`).join('')}</div>`;
  function bindChips(key) { document.querySelectorAll(`[data-chip="${key}"]`).forEach(b => b.onclick = () => { state[key] = b.dataset.val; render(); }); }

  /* ---------- ส่งรูป: เลือกรายการ ---------- */
  function pageSend() {
    $('#main').innerHTML = `
      <h2>ส่งรูปรายงาน</h2>
      <p class="muted">เลือกรายการแข่งขัน แล้วส่ง <b>รูปฝึกซ้อม 2 รูป</b> (ภายใน 8 ธ.ค.) และ <b>รูปหมู่วันแข่ง 1 รูป</b></p>
      ${dayChips('day')}
      <input id="q" class="search" type="search" placeholder="ค้นหา: ชื่อรายการ เลขที่ ชื่อนักเรียน หรือครู" value="${esc(state.q)}">
      <div class="list" id="itemList"></div>`;
    bindChips('day');
    const qi = $('#q'); qi.oninput = () => { state.q = qi.value; drawList(); };
    drawList();
  }
  function drawList() {
    const q = state.q.trim();
    const list = D.items.filter(i => (state.day === 'all' || i.date === state.day) &&
      (!q || (i.name + ' ' + i.no + ' ' + i.students.join(' ') + ' ' + i.teachers.join(' ')).includes(q)));
    $('#itemList').innerHTML = list.map(i => `
        <button class="row" data-id="${esc(i.id)}">
          <span class="no">${esc(i.no)}</span>
          <span class="grow"><b>${esc(i.name)}</b><small>${esc(i.subject)} · ${esc(i.date)} · นักเรียน ${i.students.length} คน</small></span>
          <span class="chips2">${trainChip(i)}${photoState(i) === 'none' ? '<span class="chip gray">แข่ง –</span>' : chip(photoState(i))}</span>
        </button>`).join('') || '<p class="muted">ไม่พบรายการ</p>';
    document.querySelectorAll('.row[data-id]').forEach(b => b.onclick = () => { state.item = b.dataset.id; render(); window.scrollTo(0, 0); });
  }

  /* ---------- ส่งรูป: รายการเดียว ---------- */
  function pageItem() {
    const it = D.items.find(i => i.id === state.item);
    if (!it) { state.item = null; return render(); }
    const ps = photosOf(it.id), mine = localQ.filter(x => x.itemId === it.id && x.kind !== 'train');
    $('#main').innerHTML = `
      <button class="back" id="back">← กลับไปเลือกรายการ</button>
      <div class="card">
        <div class="no big">${esc(it.no)}</div>
        <h2>${esc(it.name)}</h2>
        <p class="muted">${esc(it.subject)} · ${esc(it.date)} · ${esc(it.venue)}</p>
        <h3>นักเรียน ${it.students.length} คน</h3><ol>${it.students.map(s => `<li>${esc(s)}</li>`).join('')}</ol>
        <h3>ครูผู้ฝึกซ้อม</h3><ul>${it.teachers.map(s => `<li>${esc(s)}</li>`).join('')}</ul>
      </div>
      ${afterDue() ? '' : trainBox(it)}
      <div class="card box-group">
        <div class="boxhead"><h3>🏅 รูปหมู่วันแข่ง</h3>${photoState(it) === 'none' ? '<span class="chip gray">ยังไม่ส่ง</span>' : chip(photoState(it))}</div>
        <p class="muted">ถ่ายวันแข่ง หรือถ่ายภายหลังที่โรงเรียนก็ได้ · 1 รูป · AI ตรวจจำนวนนักเรียน · ใช้ทำภาพแสดงความยินดี</p>
        <p class="muted">ถ่ายให้เห็น${needOf(it.students.length) === it.students.length ? `<b>นักเรียนครบ ${it.students.length} คน</b>` : `<b>นักเรียนอย่างน้อย ${needOf(it.students.length)} จาก ${it.students.length} คน</b>`} หน้าชัด ไม่ย้อนแสง (มีครูอยู่ในรูปได้)</p>
        <label class="pick">📷 ถ่ายรูป / เลือกรูป<input type="file" id="file" accept="image/*"></label>
        <div id="prev"></div>
        <input id="sender" class="search" placeholder="ชื่อผู้ส่ง (ไม่บังคับ)" value="${esc(ls.get('kc74sender') || '')}">
        <button class="primary" id="send" disabled>ส่งรูป</button>
      </div>
      <div class="card">
        <h3>รูปหมู่ที่ส่งแล้ว</h3>
        ${mine.map(m => `<div class="ph"><span>⏳ รอส่งจากเครื่องนี้</span><small>${esc(m.error || 'กำลังส่ง…')}</small></div>`).join('')}
        ${ps.map(p => `<div class="ph"><img class="thumb" data-thumb="${esc(p.id)}" alt="">
            <span>${new Date(p.time).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' })}${p.sender ? ' · ' + esc(p.sender) : ''}</span>
            ${aiLine(p)}
            <span class="adminonly"><button class="sm" data-view="${esc(p.id)}">ดูรูป</button>
              <button class="sm" data-rev="${esc(p.id)}" data-v="ผ่าน">ผ่าน</button>
              <button class="sm" data-rev="${esc(p.id)}" data-v="ให้ส่งใหม่">ให้ส่งใหม่</button></span>
          </div>`).join('') || (mine.length ? '' : '<p class="muted">ยังไม่มีรูป</p>')}
      </div>
      ${afterDue() ? trainBox(it) : ''}`;
    $('#back').onclick = () => { if (busy) return; state.item = null; render(); };
    let file = null;
    $('#file').onchange = e => {
      file = e.target.files[0] || null; $('#send').disabled = !file;
      $('#prev').innerHTML = file ? `<img src="${URL.createObjectURL(file)}" alt="">` : '';
    };
    $('#send').onclick = async () => {
      $('#send').disabled = true;
      ls.set('kc74sender', $('#sender').value.trim());
      startSend(() => API.enqueue(file, it.id, $('#sender').value.trim()), { label: 'รูปหมู่วันแข่ง' });
    };
    document.querySelectorAll('[data-slot]').forEach(inp => inp.onchange = e => {
      const f = e.target.files[0]; if (!f) return;
      const slot = Number(inp.dataset.slot);
      const sender = ($('#sender') && $('#sender').value.trim()) || ls.get('kc74sender') || '';
      startSend(() => API.enqueue(f, it.id, sender, { kind: 'train', slot }), { train: true, label: 'รูปฝึกซ้อม รูปที่ ' + slot });
    });
    bindAdminPhotoButtons();
    loadThumbs();
  }
  /* รูปย่อของรูปที่ส่งแล้ว (โหลดทีหลัง เก็บไว้ในหน่วยความจำ) */
  const thumbCache = {};
  function loadThumbs() {
    document.querySelectorAll('[data-thumb]').forEach(async img => {
      const id = img.dataset.thumb;
      try {
        thumbCache[id] = thumbCache[id] || API.get({ a: 'photo', id, size: 'thumb' }).then(d => 'data:' + d.mime + ';base64,' + d.b64);
        img.src = await thumbCache[id]; img.classList.add('on');
        if (img.classList.contains('thumb')) img.onclick = e => { e.preventDefault(); e.stopPropagation(); openModal(`<img src="${img.src}" style="width:100%;border-radius:12px">`); };
      } catch (e) { delete thumbCache[id]; }
    });
  }
  function trainBox(it) {
    const t = trainOf(it), n = trainN(it), late = afterDue();
    const slot = s => {
      const p = t[s];
      const inner = t.pend[s] ? `<b>⏳</b><span>รูปที่ ${s}</span><small>รอส่งจากเครื่องนี้</small>`
        : p ? `<img class="slotimg" data-thumb="${esc(p.id)}" alt=""><b>✓</b><span>รูปที่ ${s}</span><small>ส่งแล้ว ${new Date(p.time).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' })} · กดเพื่อเปลี่ยน</small>`
        : t.redo[s] ? `<b>📷</b><span>รูปที่ ${s}</span><small class="warnt">แอดมินขอให้ส่งใหม่</small>`
        : `<b>📷</b><span>รูปที่ ${s}</span><small>กดเพื่อถ่าย / เลือกรูป</small>`;
      return `<div><label class="slot ${p ? 'done' : ''}">${inner}<input type="file" accept="image/*" data-slot="${s}"></label>
        ${p ? `<span class="adminonly slotadm"><button class="sm" data-view="${esc(p.id)}">ดูรูป</button><button class="sm" data-rev="${esc(p.id)}" data-v="ให้ส่งใหม่">ให้ส่งใหม่</button></span>` : ''}</div>`;
    };
    return `<div class="card box-train ${late ? 'small' : ''}">
        <div class="boxhead"><h3>🏃 รูปฝึกซ้อม</h3><span class="chip ${n === 2 ? 'green' : n ? 'amber' : 'gray'}">${n}/2</span></div>
        <p class="muted">${late ? 'เลยกำหนดส่ง (8 ธ.ค.69) แล้ว ยังส่งเพิ่มได้' : `ส่งภายใน <b>8 ธ.ค.69</b> (${leftTxt()})`} · ถ่ายตอนซ้อม 2 รูป ไม่ต้องเห็นนักเรียนครบ</p>
        <div class="slots">${slot(1)}${slot(2)}</div>
      </div>`;
  }
  /* ---------- ป็อปอัพการส่งรูป (เต็มจอ) ---------- */
  function pop(kind, html, buttons) {
    let el = $('#sendPop');
    if (!el) { el = document.createElement('div'); el.id = 'sendPop'; document.body.appendChild(el); }
    el.className = 'pop ' + kind; el.hidden = false;
    el.innerHTML = `<div class="popbox">${html}<div class="popbtns">${(buttons || []).map((b, k) => `<button class="${k ? '' : 'primary'}" data-pb="${k}">${b[0]}</button>`).join('')}</div></div>`;
    (buttons || []).forEach((b, k) => el.querySelector(`[data-pb="${k}"]`).onclick = b[1]);
  }
  function closePop() { const el = $('#sendPop'); if (el) el.hidden = true; }
  const steps = (n, note, o) => `<div class="spin big"></div>
    <h2>กำลังบันทึก${esc(o.label || 'รูป')}</h2>
    ${o.train ? '<ol class="steps"><li class="now">ส่งรูป</li></ol>' : `<ol class="steps"><li class="${n > 1 ? 'done' : 'now'}">ส่งรูป</li><li class="${n === 2 ? 'now' : ''}">บันทึกไฟล์ต้นฉบับ (ความละเอียดเต็ม)</li></ol>`}
    ${note ? `<p class="popnote">${note}</p>` : ''}
    <p class="dont">อย่าเพิ่งปิดหน้านี้</p>`;
  async function startSend(makeQ, o) {
    o = o || {};
    const guard = e => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', guard);
    busy = true;
    let qid = null, tick = null;
    try {
      pop('busy', `<div class="spin big"></div><h2>กำลังเตรียมรูป…</h2><p class="dont">อย่าเพิ่งปิดหน้านี้</p>`);
      qid = await makeQ();
      await refreshQueue();
      tick = setInterval(async () => {
        const e = (await API.queue()).find(x => x.id === qid);
        if (!e) return;
        pop('busy', steps(e.stage === 'web' ? 1 : 2, e.error ? 'ส่งไม่ผ่าน (' + esc(e.error) + ') กำลังลองใหม่…' : '', o));
      }, 700);
      let left = true;
      for (let k = 0; k < 3 && left; k++) {
        await API.flush(refreshQueue);
        left = (await API.queue()).some(x => x.id === qid);
        if (left && k < 2) await new Promise(r => setTimeout(r, 3000));
      }
      clearInterval(tick); tick = null; await refreshQueue();
      if (left) {
        pop('warn', `<div class="popicon">!</div><h2>ยังบันทึกไม่ครบ</h2>
          <p>รูปเก็บไว้ในเครื่องนี้แล้ว <b>ไม่ต้องถ่ายใหม่</b><br>ระบบจะส่งต่อเองเมื่อเน็ตดีขึ้น กรุณาเปิดหน้านี้ค้างไว้ หรือกลับมาเปิดใหม่ด้วยเบราว์เซอร์เดิม</p>`,
          [['ลองส่งอีกครั้ง', () => startSend(async () => qid, o)], ['ปิด', () => { closePop(); load(true); }]]);
      } else {
        try { navigator.vibrate && navigator.vibrate([80, 60, 80]); } catch (e) { }
        pop('ok', `<div class="popicon">✓</div><h2>บันทึก${esc(o.label || 'รูป')}แล้ว</h2><p class="big">ปิดหน้านี้ได้เลย</p><p class="muted">${o.train ? 'ส่งรูปฝึกซ้อมให้ครบ 2 รูปนะครับ' : 'AI จะตรวจรูปภายในไม่กี่นาที'}</p>`,
          [['ตกลง', () => { closePop(); load(true); }]]);
      }
    } catch (e) {
      if (tick) clearInterval(tick);
      pop('err', `<div class="popicon">✕</div><h2>ส่งรูปไม่สำเร็จ</h2><p>${esc(e.message)}</p>`, [['ตกลง', () => { closePop(); load(true); }]]);
    } finally { window.removeEventListener('beforeunload', guard); busy = false; }
  }

  function aiLine(p) {
    const c = { 'รอตรวจ': 'blue', 'ผ่าน': 'green', 'เตือน': 'amber', 'ตรวจไม่ได้': 'gray' }[p.ai] || 'gray';
    const ad = p.admin ? ` <span class="chip ${p.admin === 'ผ่าน' ? 'green' : 'red'}">แอดมิน: ${esc(p.admin)}</span>` : '';
    return `<span><span class="chip ${c}">AI: ${esc(p.ai)}</span>${ad}</span>${p.aiNote ? `<small>${esc(p.aiNote)}</small>` : ''}`;
  }
  function bindAdminPhotoButtons() {
    document.querySelectorAll('[data-view]').forEach(b => b.onclick = async () => {
      b.disabled = true; b.textContent = 'กำลังโหลด…';
      try { const img = await photoImage({ id: b.dataset.view }); openModal(`<img src="${img.src}" style="max-width:100%">`); }
      catch (e) { alertMsg(e.message); }
      b.disabled = false; b.textContent = 'ดูรูป';
    });
    document.querySelectorAll('[data-rev]').forEach(b => b.onclick = async () => {
      b.disabled = true;
      try { await API.post({ a: 'review', pw: admin, photoId: b.dataset.rev, admin: b.dataset.v }); await load(true); }
      catch (e) { alertMsg(e.message); b.disabled = false; }
    });
  }

  /* ---------- สรุปผล ---------- */
  function pageResults() {
    const s = R.stats(D.items);
    const subs = [...new Set(D.items.map(i => i.subject))];
    const bySub = subs.map(sub => { const its = D.items.filter(i => i.subject === sub); return Object.assign({ sub, n: its.length }, R.stats(its)); })
      .sort((a, b) => b.gold - a.gold || b.n - a.n);
    const maxN = Math.max(...bySub.map(x => x.n));
    const list = D.items.filter(i => (state.rDay === 'all' || i.date === state.rDay) && (state.rSub === 'all' || i.subject === state.rSub) &&
      (state.rMed === 'all' || (state.rMed === 'none' ? !i.result : i.result === state.rMed)));
    $('#main').innerHTML = `
      <h2>สรุปผลการแข่งขัน</h2>
      <div class="poster169"><canvas id="sumCanvas" width="1280" height="720"></canvas></div>
      <div class="adminonly btnrow">
        <button class="sm" id="dlSum">ดาวน์โหลดภาพสรุป (1920×1080)</button>
        <button class="sm" id="dlSumV">ไฟล์ไวนิลภาพสรุป (4000×2250)</button>
        <button class="sm" id="dlDoc">รายงานสรุปผลเรียงตามรางวัล (Word)</button>
      </div>
      <div class="stats">
        ${stat('ส่งแข่งขัน', s.total, 'รายการ')}${stat('🥇 ทอง', s.gold)}${stat('🥈 เงิน', s.silver)}${stat('🥉 ทองแดง', s.bronze)}
        ${stat('🎗️ เข้าร่วม', s.joined)}${stat('🏆 ชนะเลิศ', s.first)}
      </div>
      <p class="muted">กรอกผลแล้ว ${s.done} จาก ${s.total} รายการ</p>
      ${withdrawnCard()}
      ${compareCard(s)}
      <div class="card adminonly"><h3>ดึงผลจากเว็บเขต</h3>
        <p class="muted">อ่านผลจากหน้าประกาศผลของเขต แล้วให้ตรวจก่อนบันทึก${syncInfo()}</p>
        <button class="primary" id="impWeb">ดึงผลจากเว็บเขต</button>
        <details><summary>ดึงไม่ได้? คัดลอกตารางจากหน้าเว็บมาวางเอง</summary>
          <p class="muted">เปิดหน้าประกาศผลบนคอม ลากคลุมทั้งตาราง กด Ctrl+C แล้ววางในช่องนี้</p>
          <textarea id="impText" rows="5" placeholder="วางตารางผลที่นี่"></textarea>
          <button class="sm" id="impPaste">อ่านจากข้อความที่วาง</button>
        </details>
        <div id="impMsg" class="muted"></div>
      </div>
      <div class="card"><h3>แยกตามกลุ่มสาระ</h3>
        <table class="t"><thead><tr><th>กลุ่มสาระ</th><th>รายการ</th><th>ทอง</th><th>เงิน</th><th>ทองแดง</th><th>เข้าร่วม</th><th>ชนะเลิศ</th></tr></thead><tbody>
        ${bySub.map(x => `<tr><td>${esc(x.sub)}<div class="bar">${seg(x.gold, maxN, 'g')}${seg(x.silver, maxN, 's')}${seg(x.bronze, maxN, 'b')}${seg(x.n - x.gold - x.silver - x.bronze, maxN, 'n')}</div></td>
          <td>${x.n}</td><td>${x.gold}</td><td>${x.silver}</td><td>${x.bronze}</td><td>${x.joined}</td><td>${x.first}</td></tr>`).join('')}
        </tbody></table></div>
      <div class="card"><h3>ผลรายการ</h3>
        ${dayChips('rDay')}
        <div class="filters">
          <select id="rSub"><option value="all">ทุกกลุ่มสาระ</option>${subs.map(x => `<option ${state.rSub === x ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select>
          <select id="rMed"><option value="all">ทุกผล</option>${['ทอง', 'เงิน', 'ทองแดง', 'เข้าร่วม'].map(x => `<option ${state.rMed === x ? 'selected' : ''}>${x}</option>`).join('')}<option value="none" ${state.rMed === 'none' ? 'selected' : ''}>ยังไม่กรอกผล</option></select>
        </div>
        <div class="adminonly btnrow">
          <button class="sm" id="zipPost">ภาพโพสต์ทั้งหมด (ZIP)</button>
          <button class="sm" id="zipVinyl">ไฟล์ไวนิลทั้งหมด (ZIP, 2400 px)</button>
          <span id="zipMsg" class="muted"></span>
        </div>
        <div class="list">${list.map(i => resultRow(i)).join('') || '<p class="muted">ไม่มีรายการ</p>'}</div>
      </div>`;
    execsImage().then(ex => R.summary($('#sumCanvas'), s, D.config, ex)).catch(e => console.error(e));
    bindChips('rDay');
    $('#rSub').onchange = e => { state.rSub = e.target.value; render(); };
    $('#rMed').onchange = e => { state.rMed = e.target.value; render(); };
    if (admin) bindResultAdmin(s);
  }
  /** รายการที่สละสิทธิ์ (ไม่ได้ไปแข่ง) — ไม่นับในยอดส่งแข่งขัน */
  function withdrawnCard() {
    const w = D.withdrawn || [];
    if (!w.length) return '';
    return `<details class="card"><summary>สละสิทธิ์ ${w.length} รายการ <small class="muted">(ไม่นับในยอดส่งแข่งขัน)</small></summary>
      <div class="list">${w.map(i => `<div class="rrow"><div class="grow"><span class="no">${esc(i.no)}</span> <b>${esc(i.name)}</b> <small>${esc(i.subject)}</small></div>
        <div class="adminonly"><button class="sm" data-unw="${esc(i.id)}">ยกเลิกสละสิทธิ์</button></div></div>`).join('')}</div></details>`;
  }
  const stat = (l, n, u) => `<div class="stat"><small>${l}</small><b>${n}</b>${u ? `<small>${u}</small>` : ''}</div>`;
  const seg = (n, max, c) => n ? `<i class="${c}" style="width:${(n / max * 100).toFixed(1)}%"></i>` : '';
  function resultRow(i) {
    const canPoster = ['ทอง', 'เงิน', 'ทองแดง'].includes(i.result);
    return `<div class="rrow">
      <div class="grow"><span class="no">${esc(i.no)}</span> <b>${esc(i.name)}</b>
        <small>${esc(i.students.join(', '))}</small></div>
      <div>${medalChip(i)}${i.score ? ` <small class="muted">${esc(i.score)} คะแนน</small>` : ''}</div>
      <div class="adminonly edit" data-id="${esc(i.id)}">
        <select class="e-res"><option value="">— ผล —</option>${['ทอง', 'เงิน', 'ทองแดง', 'เข้าร่วม', 'สละสิทธิ์'].map(x => `<option ${i.result === x ? 'selected' : ''}>${x}</option>`).join('')}</select>
        <input class="e-rank" placeholder="อันดับ" value="${esc(i.rank)}" inputmode="numeric" title="1 = ชนะเลิศ">
        <input class="e-score" placeholder="คะแนน" value="${esc(i.score)}" inputmode="decimal">
        <button class="sm e-save">บันทึก</button>
        ${canPoster ? `<button class="sm e-post">ภาพโพสต์</button><button class="sm e-vinyl">ไวนิล</button>` : ''}
      </div></div>`;
  }
  function bindResultAdmin(s) {
    $('#dlSum').onclick = () => dlSummary(1920, 'สรุปผล_1920.png');
    $('#dlSumV').onclick = () => dlSummary(4000, 'สรุปผล_ไวนิล_4000.png');
    $('#dlDoc').onclick = async e => {
      const b = e.target, t = b.textContent; b.disabled = true; b.textContent = 'กำลังสร้างไฟล์…';
      try { saveBlob(await ResultDoc.build(D.items, D.withdrawn, D.config), `รายงานสรุปผล_ศิลปหัตถกรรม74_${new Date().toISOString().slice(0, 10)}.docx`); }
      catch (err) { alertMsg(err.message); }
      b.disabled = false; b.textContent = t;
    };
    document.querySelectorAll('.edit').forEach(box => {
      const id = box.dataset.id, it = D.items.find(x => x.id === id);
      box.querySelector('.e-save').onclick = async e => {
        const b = e.target; b.disabled = true; b.textContent = 'กำลังบันทึก…';
        try {
          const rank = box.querySelector('.e-rank').value.replace(/\D/g, '');
          const body = { a: 'setResult', pw: admin, itemId: id, result: box.querySelector('.e-res').value, rank, score: box.querySelector('.e-score').value.trim() };
          if (body.result === 'สละสิทธิ์') {
            if (!confirm('ตั้ง "' + it.name + '" เป็นสละสิทธิ์?\nรายการนี้จะไม่นับในยอดส่งแข่งขัน และหายจากหน้าส่งรูป/การส่งรูป (ยกเลิกได้ที่การ์ด "สละสิทธิ์")')) { b.disabled = false; b.textContent = 'บันทึก'; return; }
            Object.assign(body, { rank: '', score: '' });
            await API.post(body); b.textContent = '✓ บันทึกแล้ว'; return load(true);
          }
          await API.post(body); Object.assign(it, { result: body.result, rank: body.rank, score: body.score });
          b.textContent = '✓ บันทึกแล้ว'; setTimeout(render, 600);
        } catch (err) { alertMsg(err.message); b.disabled = false; b.textContent = 'บันทึก'; }
      };
      const p = box.querySelector('.e-post'), v = box.querySelector('.e-vinyl');
      if (p) p.onclick = () => dlPoster(it, 1080, p);
      if (v) v.onclick = () => dlPoster(it, 2400, v);
    });
    document.querySelectorAll('[data-unw]').forEach(b => b.onclick = async () => {
      b.disabled = true; b.textContent = 'กำลังยกเลิก…';
      try { await API.post({ a: 'setResult', pw: admin, itemId: b.dataset.unw, result: '', rank: '', score: '' }); await load(true); }
      catch (e) { alertMsg(e.message); b.disabled = false; b.textContent = 'ยกเลิกสละสิทธิ์'; }
    });
    $('#impWeb').onclick = () => importPreview('');
    $('#impPaste').onclick = () => { const t = $('#impText').value.trim(); if (!t) return alertMsg('ยังไม่ได้วางตาราง'); importPreview(t); };
    $('#zipPost').onclick = () => zipAll(1080, 'ภาพโพสต์');
    $('#zipVinyl').onclick = () => zipAll(2400, 'ไวนิล');
  }

  function compareCard(s) {
    const P = (window.KC_CONFIG || {}).PREV;
    if (!P) return '';
    const d = (now, prev) => { const x = now - prev; return `<small class="${x >= 0 ? 'up' : 'down'}">${x > 0 ? '▲ ' + x : x < 0 ? '▼ ' + (-x) : 'เท่าเดิม'}</small>`; };
    return `<div class="card"><h3>เทียบกับปีที่แล้ว (${esc(P.label)})</h3>
      <table class="t"><thead><tr><th></th><th>ปีที่แล้ว</th><th>ปีนี้</th><th>ต่าง</th></tr></thead><tbody>
      <tr><td>🥇 เหรียญทอง</td><td>${P.gold}</td><td><b>${s.gold}</b></td><td>${d(s.gold, P.gold)}</td></tr>
      <tr><td>🏆 ชนะเลิศ</td><td>${P.first}</td><td><b>${s.first}</b></td><td>${d(s.first, P.first)}</td></tr>
      </tbody></table>${s.done < s.total ? `<p class="muted">ปีนี้กรอกผลแล้ว ${s.done} จาก ${s.total} รายการ</p>` : ''}</div>`;
  }
  function syncInfo() {
    try { const x = JSON.parse(D.config.syncLast || '{}'); if (!x.t) return '';
      return `<br>ดึงอัตโนมัติล่าสุด ${new Date(x.t).toLocaleString('th-TH', { dateStyle: 'short', timeStyle: 'short' })} ${x.acts ? ' · รายชื่อกิจกรรม ' + x.acts : ''} · อ่านผลได้ ${x.web} รายการ · เพิ่ม/แก้ ${x.added}${x.conflicts ? ' · <b>รอตัดสินใจ: ไม่ตรงกัน ' + x.conflicts + '</b>' : ''}${x.withdraws ? ' · <b>เสนอสละสิทธิ์ ' + x.withdraws + '</b>' : ''}${x.pending ? ' · ยังเปิดหน้าไม่ได้ ' + x.pending + ' (กำลังลองต่อ)' : ''}${x.unreadable ? ' · <b>เปิดไม่ได้ ' + x.unreadable + '</b>' : ''}${x.unmatched ? ' · จับคู่ไม่ได้ ' + x.unmatched : ''}`;
    } catch (e) { return ''; }
  }
  async function importPreview(text) {
    const m = $('#impMsg'); m.className = 'muted';
    // อ่านจนกว่าจะครบ: หน้าที่อ่านได้แล้วหลังบ้านจำไว้ รอบถัดไปลองเฉพาะหน้าที่ยังขาด
    let r, round = 1, stop = false;
    const show = t => { m.innerHTML = '<span class="spin"></span> ' + t + ' <button class="sm" id="impStop">หยุด</button>'; $('#impStop').onclick = () => { stop = true; $('#impStop').disabled = true; $('#impStop').textContent = 'กำลังหยุดหลังรอบนี้…'; }; };
    show('กำลังอ่านผลจากเว็บเขต (เปิดหน้ารายกิจกรรมทีละรายการ อาจใช้เวลา 1–4 นาที)…');
    for (;;) {
      try { r = await API.post({ a: 'importPreview', pw: admin, text }, 330000); }
      catch (e) {
        if (stop) break;
        if (round++ < 10) { show(`เชื่อมต่อหลังบ้านไม่สำเร็จ (${esc(e.message)}) กำลังลองใหม่ รอบที่ ${round}…`); continue; }
        m.className = 'msg err'; m.textContent = e.message + (text ? '' : ' — ลองคัดลอกตารางมาวางเองด้านล่าง'); return;
      }
      if (r.done || stop || !(r.pending || []).length) break;
      round++;
      show(`อ่านได้แล้ว ${r.need - r.pending.length}/${r.need} รายการ · เว็บเขตตอบช้า กำลังลองหน้าที่เหลือ รอบที่ ${round}…`);
    }
    if (!r) { m.className = 'msg err'; m.textContent = 'หยุดแล้ว'; return; }
    m.textContent = '';
    const conflicts = r.conflicts || [], withdraws = r.withdraws || [];
    const num = (a, b) => { a = String(a || ''); b = String(b || ''); return a === b || (!isNaN(parseFloat(a)) && Math.abs(parseFloat(a) - parseFloat(b)) < 0.001); };
    const same = x => x.cur.result === x.result && num(x.cur.score, x.score) &&
      (x.first ? String(x.cur.rank) === '1' : !(x.clearFirst && String(x.cur.rank) === '1'));
    const lab = x => esc(R.resultLabel(x)) + (x.score ? ' <small>' + esc(x.score) + '</small>' : '');
    const curLab = x => x.cur.result ? esc(R.resultLabel(x.cur)) + (x.cur.score ? ' ' + esc(x.cur.score) : '') : '—';
    const nm = x => `<b>${esc(x.no)}</b> ${esc(x.name)}${x.webName && x.webName !== x.name ? `<br><small class="muted">เว็บ: ${esc(x.webName)}</small>` : ''}`;
    const rows = r.matches.map((x, k) => `<tr class="${same(x) ? 'same' : x.cur.result ? 'chg' : ''}">
        <td><input type="checkbox" data-m="${k}" ${same(x) ? '' : 'checked'}></td>
        <td>${nm(x)}${x.sumOnly ? '<br><small class="muted">ใช้หน้าสรุปอย่างเดียว (หาหน้ารายกิจกรรมไม่เจอ)</small>' : ''}</td>
        <td>${lab(x)}</td><td><small>${curLab(x)}</small></td></tr>`).join('');
    const crow = conflicts.map((x, k) => `<tr class="chg"><td>${nm(x)}<br><small>ผลเดิม: ${curLab(x)}</small></td>
        <td><label><input type="radio" name="cf${k}" value="d"> ${lab(x)}</label></td>
        <td><label><input type="radio" name="cf${k}" value="s"> ${lab(Object.assign({}, x.alt))}</label></td>
        <td><label><input type="radio" name="cf${k}" value="" checked> ไม่บันทึก</label></td></tr>`).join('');
    const wrow = withdraws.map((x, k) => `<tr><td><input type="checkbox" data-w="${k}"></td><td>${nm(x)}</td><td><small>${curLab(x)}</small></td></tr>`).join('');
    const found = new Set(r.matches.concat(conflicts, withdraws).map(x => x.itemId));
    const notOnWeb = D.items.filter(i => !found.has(i.id));
    openModal(`<h3>ผลจากเว็บเขต ${r.total} รายการ</h3>${r.acts != null ? `<p class="muted">อ่านรายชื่อกิจกรรมบนเว็บเขตได้ ${r.acts} กิจกรรม${r.actsComplete === false ? ' <b class="warn">(ยังไม่ครบ กดดึงผลอีกครั้ง)</b>' : ''}</p>` : ''}
      <p class="muted">ใช้หน้ารายกิจกรรมของเขตเป็นหลัก และหน้าสรุปประกอบ · สีเหลือง = ทับผลเดิม · สีเทา = ตรงกับที่มีแล้ว</p>
      <div class="tscroll"><table class="t imp"><thead><tr><th></th><th>รายการของเรา</th><th>ผลจากเว็บ</th><th>ผลเดิม</th></tr></thead><tbody>${rows || '<tr><td colspan="4">ไม่มี</td></tr>'}</tbody></table></div>
      ${conflicts.length ? `<h4>⚠️ หน้าสรุปกับหน้ารายกิจกรรมไม่ตรงกัน ${conflicts.length} รายการ — เลือกว่าจะใช้ค่าไหน</h4>
        <div class="tscroll"><table class="t imp"><thead><tr><th>รายการ</th><th>หน้ารายกิจกรรม</th><th>หน้าสรุป</th><th></th></tr></thead><tbody>${crow}</tbody></table></div>` : ''}
      ${withdraws.length ? `<h4>🚫 เสนอเป็นสละสิทธิ์ ${withdraws.length} รายการ (หน้ารายกิจกรรมไม่มีคะแนน) — ติ๊กรายการที่ยืนยัน</h4>
        <div class="tscroll"><table class="t imp"><thead><tr><th></th><th>รายการ</th><th>ผลเดิม</th></tr></thead><tbody>${wrow}</tbody></table></div>` : ''}
      ${(r.pending || []).length ? `<h4>⏳ ยังเปิดหน้ารายกิจกรรมไม่ได้ ${r.pending.length} รายการ (ไม่เปลี่ยนผล · กดดึงผลอีกครั้งเพื่อลองต่อ)</h4><ul>${r.pending.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      ${(r.unreadable || []).length ? `<h4>❌ เปิดไม่ได้ ${r.unreadable.length} รายการ (ลองครบ 10 รอบแล้ว ตรวจและกรอกเอง)</h4><ul>${r.unreadable.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      ${r.unmatched.length ? `<h4>จับคู่ไม่ได้ ${r.unmatched.length} รายการ (กรอกเอง)</h4><ul>${r.unmatched.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}
      ${notOnWeb.length ? `<details><summary>ยังไม่พบในประกาศ ${notOnWeb.length} รายการ</summary><ul>${notOnWeb.map(i => `<li>${esc(i.no)} ${esc(i.name)}${i.result ? ' (' + esc(R.resultLabel(i)) + ')' : ''}</li>`).join('')}</ul></details>` : ''}
      <button class="primary" id="impGo">บันทึกรายการที่เลือก</button><div id="impGoMsg" class="msg"></div>`);
    const pick = x => ({ itemId: x.itemId, result: x.result, rank: x.rank, first: x.first, score: x.score, clearFirst: x.clearFirst });
    $('#impGo').onclick = async () => {
      const list = [...document.querySelectorAll('.imp [data-m]:checked')].map(c => pick(r.matches[+c.dataset.m]));
      conflicts.forEach((x, k) => {
        const v = (document.querySelector(`input[name="cf${k}"]:checked`) || {}).value;
        if (v === 'd') list.push(pick(x));
        if (v === 's') list.push(pick(Object.assign({}, x, x.alt)));
      });
      document.querySelectorAll('.imp [data-w]:checked').forEach(c => list.push(pick(withdraws[+c.dataset.w])));
      if (!list.length) return ($('#impGoMsg').textContent = 'ยังไม่ได้เลือกรายการ');
      $('#impGo').disabled = true; $('#impGoMsg').innerHTML = '<span class="spin"></span> กำลังบันทึก…';
      try {
        const res = await API.post({ a: 'importApply', pw: admin, list }, 120000);
        $('#modal').hidden = true; await load(true);
        $('#impMsg').className = 'msg ok'; $('#impMsg').textContent = '✓ บันทึกผลแล้ว ' + res.saved + ' รายการ';
      } catch (e) { $('#impGo').disabled = false; $('#impGoMsg').className = 'msg err'; $('#impGoMsg').textContent = e.message; }
    };
  }

  /* ---------- สร้างไฟล์ภาพ ---------- */
  const fname = (it, tag) => `${String(it.no).padStart(3, '0')}_${it.name.replace(/[\\/:*?"<>|]+/g, '').slice(0, 60)}_${tag}.png`;
  async function posterBlob(it, size) {
    const p = bestPhoto(it);
    // รูปถ่ายไกล (กลุ่มคนกว้างไม่ถึงครึ่งรูป) ใช้ไฟล์ต้นฉบับ ซูมแล้วยังคม
    const bx = p && p.box ? p.box.split(',').map(Number) : null;
    const far = bx && bx.length === 4 && (bx[3] - bx[1]) < 500 && p.hasOrig;
    const src = size > 1200 || far ? 'orig' : 'web';
    const img = p ? (src === 'web' ? await photoCached(p) : await photoImage(p, 'orig')) : null;
    const c = document.createElement('canvas'); c.width = c.height = size;
    await R.congrats(c, Object.assign({}, it, { photoBox: p && p.box, crop: p && crops[p.id] }), img, D.config);
    const blob = await R.canvasBlob(c);
    c.width = c.height = 0;   // คืนหน่วยความจำทันที (สร้างหลายสิบภาพติดกัน)
    return { blob, noPhoto: !p };
  }
  function dlPoster(it, size, btn) {
    if (!bestPhoto(it)) return dlPosterNow(it, size, btn);
    openCropper(it, { okText: 'ดาวน์โหลด', onSave: () => dlPosterNow(it, size, btn) });
  }
  async function dlPosterNow(it, size, btn) {
    const t = btn.textContent; btn.disabled = true; btn.textContent = 'กำลังสร้าง…';
    try {
      const r = await posterBlob(it, size);
      saveBlob(r.blob, fname(it, size > 1200 ? 'ไวนิล' : 'โพสต์'));
      if (r.noPhoto) alertMsg('รายการนี้ยังไม่มีรูป ภาพจึงเว้นกรอบรูปว่างไว้');
    } catch (e) { alertMsg(e.message); }
    btn.disabled = false; btn.textContent = t;
  }
  /* ================= ครอปรูปเอง (จำตำแหน่งไว้ในเบราว์เซอร์เครื่องนี้) ================= */
  const CROP_KEY = 'kc74crop';
  let crops = {};
  try { crops = JSON.parse(localStorage.getItem(CROP_KEY) || '{}') || {}; } catch (e) { crops = {}; }
  function saveCrops() { try { localStorage.setItem(CROP_KEY, JSON.stringify(crops)); } catch (e) { } }
  const webImg = {};   // เก็บรูปขนาดเว็บไว้ใช้ซ้ำ (ไม่ต้องโหลดใหม่ตอนสร้าง ZIP)
  function photoCached(p) {
    if (!webImg[p.id]) webImg[p.id] = photoImage(p, 'web').catch(e => { delete webImg[p.id]; throw e; });
    return webImg[p.id];
  }
  let cssDone = false;
  function cropCss() {
    if (cssDone) return; cssDone = true;
    const st = document.createElement('style');
    st.textContent = `
.kcrev{position:fixed;inset:0;z-index:16;background:#f3f6f2;overflow:auto;-webkit-overflow-scrolling:touch}
.kcrev-top{position:sticky;top:0;z-index:1;background:#0b6b2e;color:#fff;padding:10px 14px;display:flex;gap:10px;align-items:center;flex-wrap:wrap;box-shadow:0 2px 8px rgba(0,0,0,.2)}
.kcrev-top>div:first-child{flex:1;min-width:220px}.kcrev-top b{display:block;font-size:17px}.kcrev-top small{opacity:.9}
.kcrev-btns{display:flex;gap:8px}.kcrev-btns button{border:0;border-radius:10px;padding:9px 14px;font-weight:700;background:#fff;color:#0b6b2e}
.kcrev-btns .go{background:#ffd54f;color:#3a2a00}
.kcrev-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:12px;padding:14px;max-width:1400px;margin:0 auto}
.kcrev figure{margin:0;background:#fff;border-radius:12px;padding:8px;box-shadow:0 1px 4px rgba(0,0,0,.12);cursor:pointer;border:3px solid transparent}
.kcrev figure:hover{border-color:#8fc79f}.kcrev figure.done{border-color:#1e8e4a}
.kcrev canvas{width:100%;height:auto;display:block;border-radius:8px;background:#e7efe3}
.kcrev figcaption{font-size:13.5px;line-height:1.35;margin-top:6px}.kcrev figcaption em{font-style:normal;color:#1e8e4a;font-weight:700}
.kcrev figcaption em.bad{color:#c62828}
.kccrop{position:fixed;inset:0;z-index:18;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;padding:10px}
.kccrop-box{background:#fff;border-radius:16px;padding:14px;width:100%;max-width:560px;max-height:100%;overflow:auto}
.kccrop-box h3{margin:0 0 8px;font-size:16px}
.kccrop-stage{position:relative}.kccrop-stage canvas{width:100%;height:auto;display:block;border-radius:10px;touch-action:none;cursor:grab}
.kccrop-stage canvas:active{cursor:grabbing}
.kccrop-load{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(255,255,255,.8);font-weight:700}
.kccrop-zoom{display:flex;gap:10px;align-items:center;margin:10px 0 2px;font-size:14px}.kccrop-zoom input{flex:1}
.kccrop-hint{font-size:13px;color:#666;margin:4px 0 8px}
.kccrop-btns{display:flex;gap:8px;flex-wrap:wrap}.kccrop-btns button{flex:1;min-width:110px;border:1px solid #cdd8cf;background:#fff;border-radius:10px;padding:10px;font-weight:700}
.kccrop-btns .ok{background:#0b6b2e;color:#fff;border-color:#0b6b2e}`;
    document.head.appendChild(st);
  }

  /** หน้าตรวจก่อนดาวน์โหลดทั้งหมด: ภาพตัวอย่างทุกรายการ กดภาพเพื่อครอปเอง แล้วค่อยกดดาวน์โหลด */
  function openReview(its, size, tag) {
    cropCss(); reviewing = true;
    const ov = document.createElement('div'); ov.className = 'kcrev';
    ov.innerHTML = `<div class="kcrev-top"><div><b>ตรวจรูปก่อนดาวน์โหลด${tag === 'ไวนิล' ? 'ไฟล์ไวนิล' : 'ภาพโพสต์'} (${its.length} รายการ)</b>
        <small>กดที่ภาพเพื่อครอปเอง · ภาพที่ครอปแล้วมีกรอบสีเขียว · ระบบจำตำแหน่งไว้ในเครื่องนี้ ใช้ได้ทั้งภาพโพสต์และไวนิล</small></div>
      <div class="kcrev-btns"><button class="go" id="revGo">ดาวน์โหลดทั้งหมด (ZIP)</button><button id="revClose">ปิด</button></div></div>
      <div class="kcrev-grid">${its.map((it, k) => `<figure data-k="${k}"><canvas width="360" height="360"></canvas>
        <figcaption><b>${esc(it.no)}</b> ${esc(it.name)} <em></em></figcaption></figure>`).join('')}</div>`;
    document.body.appendChild(ov); document.body.style.overflow = 'hidden';
    let closed = false;
    const close = () => { closed = true; reviewing = false; ov.remove(); document.body.style.overflow = ''; };
    ov.querySelector('#revClose').onclick = close;
    ov.querySelector('#revGo').onclick = () => zipBuild(its, size, tag);
    const figs = [...ov.querySelectorAll('figure')];
    async function draw(k) {
      const it = its[k], f = figs[k], c = f.querySelector('canvas'), em = f.querySelector('em'), p = bestPhoto(it);
      let img = null;
      if (p) { try { img = await photoCached(p); } catch (e) { em.textContent = '· โหลดรูปไม่ได้'; em.className = 'bad'; } }
      else { em.textContent = '· ยังไม่มีรูป'; em.className = 'bad'; }
      await R.congrats(c, Object.assign({}, it, { photoBox: p && p.box, crop: p && crops[p.id] }), img, D.config);
      const mine = !!(p && crops[p.id]);
      f.classList.toggle('done', mine);
      if (img) { em.textContent = mine ? '· ✓ ครอปเองแล้ว' : ''; em.className = ''; }
    }
    figs.forEach((f, k) => f.onclick = () => {
      if (!bestPhoto(its[k])) return alertMsg('รายการนี้ยังไม่มีรูป');
      openCropper(its[k], { onSave: () => draw(k) });
    });
    // วาดภาพตัวอย่างทีละ 3 รายการพร้อมกัน
    let next = 0;
    const worker = async () => { while (!closed && next < its.length) { const k = next++; try { await draw(k); } catch (e) { } } };
    worker(); worker(); worker();
  }

  /** หน้าต่างครอปรูปเอง: ลากรูปเพื่อเลื่อน แถบเลื่อนเพื่อซูม เห็นผลบนภาพจริงทันที */
  async function openCropper(it, opt) {
    cropCss();
    const p = bestPhoto(it);
    const ov = document.createElement('div'); ov.className = 'kccrop';
    ov.innerHTML = `<div class="kccrop-box"><h3>ครอปรูป · ${esc(it.no)} ${esc(it.name)}</h3>
      <div class="kccrop-stage"><canvas width="720" height="720"></canvas><div class="kccrop-load">กำลังโหลดรูป…</div></div>
      <label class="kccrop-zoom">ย่อ <input type="range" min="1" max="3" step="0.01" value="1"> ขยาย</label>
      <p class="kccrop-hint">ลากรูปในกรอบเพื่อเลื่อนตำแหน่ง ให้เห็นหน้าทุกคน</p>
      <div class="kccrop-btns"><button id="cpAuto">กลับเป็นอัตโนมัติ</button><button id="cpCancel">ยกเลิก</button><button class="ok" id="cpOk">${esc(opt.okText || 'ตกลง')}</button></div></div>`;
    document.body.appendChild(ov);
    const close = () => ov.remove();
    ov.querySelector('#cpCancel').onclick = close;
    const c = ov.querySelector('canvas'), zr = ov.querySelector('input'), ld = ov.querySelector('.kccrop-load');
    let img;
    try { img = await photoCached(p); } catch (e) { close(); return alertMsg(e.message); }
    const IW = img.width, IH = img.height;
    const base = Object.assign({}, it, { photoBox: p.box });
    let cur = crops[p.id] ? crops[p.id].slice() : null, auto = !cur;
    let drawing = null, again = false;
    const draw = async () => {
      if (drawing) { again = true; return drawing; }
      drawing = R.congrats(c, Object.assign({}, base, { crop: cur }), img, D.config);
      await drawing; drawing = null;
      if (again) { again = false; return draw(); }
    };
    const A = () => c._frame.w / c._frame.h;
    const maxW = () => Math.min(IW, IH * A());
    const fromRect = r => [(r.sx + r.sw / 2) / IW, (r.sy + r.sh / 2) / IH, r.sw / IW];
    const normalize = () => { cur = fromRect(R.cropRect(IW, IH, A(), '', cur)); };
    const syncZoom = () => { zr.value = String(Math.min(3, Math.max(1, maxW() / (cur[2] * IW)))); };
    await draw(); ld.remove();
    if (!cur) cur = fromRect(c._crop);
    syncZoom();
    zr.oninput = () => { cur[2] = maxW() / Number(zr.value) / IW; normalize(); auto = false; draw(); };
    let drag = null;
    c.onpointerdown = e => {
      const f = c._frame, rc = c.getBoundingClientRect(), sc = c.width / rc.width;
      const x = (e.clientX - rc.left) * sc, y = (e.clientY - rc.top) * sc;
      if (x < f.x || x > f.x + f.w || y < f.y || y > f.y + f.h) return;
      drag = { x: e.clientX, y: e.clientY, cur: cur.slice(), sc };
      c.setPointerCapture(e.pointerId); e.preventDefault();
    };
    c.onpointermove = e => {
      if (!drag) return;
      const k = drag.cur[2] * IW / c._frame.w * drag.sc;   // พิกเซลรูป ต่อ 1 พิกเซลบนจอ
      cur = [drag.cur[0] - (e.clientX - drag.x) * k / IW, drag.cur[1] - (e.clientY - drag.y) * k / IH, drag.cur[2]];
      normalize(); auto = false; draw();
    };
    c.onpointerup = c.onpointercancel = () => { drag = null; };
    ov.querySelector('#cpAuto').onclick = async () => {
      cur = null; await draw(); cur = fromRect(c._crop); syncZoom(); auto = true;
    };
    ov.querySelector('#cpOk').onclick = async () => {
      if (auto) delete crops[p.id]; else crops[p.id] = cur.map(v => +v.toFixed(4));
      saveCrops(); close();
      if (opt.onSave) await opt.onSave();
    };
  }
  /** งานสร้างไฟล์นาน ๆ: แสดงหน้าต่างความคืบหน้าที่ไม่หายตอนหน้าเว็บรีเฟรชข้อมูล และกันปิดหน้าโดยไม่ตั้งใจ */
  async function runJob(title, fn) {
    if (exporting) return alertMsg('กำลังสร้างไฟล์อื่นอยู่ รอให้เสร็จก่อน');
    exporting = true;
    const guard = e => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', guard);
    const prog = t => pop('busy', `<div class="spin big"></div><h2>${esc(title)}</h2><p>${esc(t || '')}</p><p class="dont">อย่าเพิ่งปิดหรือสลับหน้านี้</p>`);
    let msg = '';
    try { prog('เริ่ม…'); msg = await fn(prog); }
    catch (e) { msg = 'สร้างไฟล์ไม่สำเร็จ: ' + (e.message || e); }
    finally {
      window.removeEventListener('beforeunload', guard);
      exporting = false;
      const el = $('#sendPop'); if (el) el.hidden = true;
    }
    if (msg) openModal(`<p style="white-space:pre-line">${esc(msg)}</p>`);
  }
  function zipAll(size, tag) {
    const its = D.items.filter(i => ['ทอง', 'เงิน', 'ทองแดง'].includes(i.result));
    if (!its.length) return alertMsg('ยังไม่มีรายการที่ได้เหรียญ');
    openReview(its, size, tag);
  }
  function zipBuild(its, size, tag) {
    return runJob(tag === 'ไวนิล' ? 'กำลังสร้างไฟล์ไวนิลทั้งหมด' : 'กำลังสร้างภาพโพสต์ทั้งหมด', async prog => {
      const zip = new JSZip(); const miss = [], bad = [];
      for (let k = 0; k < its.length; k++) {
        prog(`ภาพที่ ${k + 1} จาก ${its.length} · ${its[k].name}`);
        let r = null;
        for (let t = 0; t < 2 && !r; t++) {   // โหลดรูปไม่ผ่าน ลองใหม่อีก 1 ครั้ง
          try { r = await posterBlob(its[k], size); } catch (e) { if (t) bad.push(its[k].no); }
        }
        if (!r) continue;
        zip.file(fname(its[k], tag), r.blob);
        if (r.noPhoto) miss.push(its[k].no);
      }
      prog('กำลังรวมไฟล์ ZIP…');
      // PNG บีบอัดอยู่แล้ว เก็บแบบไม่บีบซ้ำ เร็วกว่าและใช้หน่วยความจำน้อยกว่า
      const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' }, mt => prog(`กำลังรวมไฟล์ ZIP… ${Math.round(mt.percent)}%`));
      saveBlob(blob, `${tag}_ศิลปหัตถกรรม74_${new Date().toISOString().slice(0, 10)}.zip`);
      return `เสร็จแล้ว ${its.length - bad.length} ภาพ` +
        (miss.length ? `\nยังไม่มีรูป (เว้นกรอบว่าง): รายการที่ ${miss.join(', ')}` : '') +
        (bad.length ? `\nสร้างไม่สำเร็จ: รายการที่ ${bad.join(', ')} (กดสร้างทีละรายการได้)` : '');
    });
  }
  async function dlSummary(w, name) {
    const c = document.createElement('canvas'); c.width = w; c.height = Math.round(w * 9 / 16);
    await R.summary(c, R.stats(D.items), D.config, await execsImage());
    saveBlob(await R.canvasBlob(c), name);
  }
  function saveBlob(blob, name) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  }

  /* ---------- การส่งรูป ---------- */
  const modeTabs = () => {
    const m = state.pMode || (afterDue() ? 'group' : 'train');
    return `<div class="seg"><button data-pmode="train" class="${m === 'train' ? 'on' : ''}">🏃 รูปฝึกซ้อม</button><button data-pmode="group" class="${m === 'group' ? 'on' : ''}">🏅 รูปหมู่วันแข่ง</button></div>`;
  };
  const bindMode = () => document.querySelectorAll('[data-pmode]').forEach(b => b.onclick = () => { state.pMode = b.dataset.pmode; render(); });
  // ได้เหรียญ (ทอง/เงิน/ทองแดง) แต่ยังไม่มีรูปหมู่ที่ใช้ได้
  const awardMissing = its => its.filter(i => ['ทอง', 'เงิน', 'ทองแดง'].includes(i.result) && ['none', 'redo'].includes(photoState(i)))
    .sort((a, b) => ['ทอง', 'เงิน', 'ทองแดง'].indexOf(a.result) - ['ทอง', 'เงิน', 'ทองแดง'].indexOf(b.result) || a.no - b.no);
  /* ---------- รูปหมู่ที่ส่งเข้ามาล่าสุด (เช่น ครูส่งรูปใหม่มาแทน) ---------- */
  const SEEN_KEY = 'kc74seenPhotos';
  const seenAt = () => Number(ls.get(SEEN_KEY) || 0) || Date.now() - 86400000;   // ยังไม่เคยกด: นับรูปใน 24 ชม.ล่าสุดเป็นรูปใหม่
  function recentPhotos(its) {
    const out = [];
    its.forEach(it => {
      const ps = photosOf(it.id).slice().sort((a, b) => a.time - b.time);
      ps.forEach((p, k) => out.push({ it, p, k, n: ps.length }));
    });
    return out.sort((a, b) => b.p.time - a.p.time);
  }
  function recentCard(its) {
    const all = recentPhotos(its), seen = seenAt();
    const fresh = all.filter(x => x.p.time > seen), reps = all.filter(x => x.k > 0);
    const show = state.recentAll ? all.slice(0, 80) : (fresh.length ? fresh : all).slice(0, fresh.length ? 15 : 5);
    const t = ms => new Date(ms).toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    return `<div class="card adminonly"><div class="boxhead"><h3>🆕 รูปหมู่ที่ส่งเข้ามาล่าสุด</h3>${fresh.length ? `<span class="chip amber">ใหม่ ${fresh.length}</span>` : ''}</div>
      <p class="muted">${ls.get(SEEN_KEY) ? 'นับรูปใหม่ตั้งแต่กดดูแล้วครั้งล่าสุด ' + t(seen) : 'นับรูปใน 24 ชม.ล่าสุดเป็นรูปใหม่'} · ส่งรูปแทนรูปเดิม (รายการเดียวมีหลายรูป) ${reps.length} รูป${fresh.length > 15 && !state.recentAll ? ' · แสดง 15 รูปแรก' : ''}${fresh.length ? '' : ' · ไม่มีรูปใหม่ แสดง 5 รูปล่าสุด'}</p>
      ${show.map(({ it, p, k, n }) => `<div class="prow">
        <img class="thumb" data-thumb="${esc(p.id)}" alt="">
        <span class="grow"><b>${esc(it.no)} ${esc(it.name)}</b>
          <small>${t(p.time)}${p.sender ? ' · ' + esc(p.sender) : ''} · AI: ${esc(p.ai || '-')}${p.admin ? ' · แอดมิน: ' + esc(p.admin) : ''}</small>
          <small>${p.time > seen ? '<b class="warnt">ใหม่</b> · ' : ''}${n > 1 ? `รูปที่ ${k + 1} จาก ${n}${k > 0 ? ' (ส่งแทนรูปเดิม)' : ''}` : 'รูปแรก'}${bestPhoto(it) && bestPhoto(it).id === p.id ? ' · <b class="ok">✓ ใช้ทำภาพแสดงความยินดี</b>' : ''}</small></span>
        <span class="rbtns"><button class="sm" data-open="${esc(it.id)}">เปิด</button>${it.result && it.result !== 'เข้าร่วม' ? `<button class="sm" data-rpost="${esc(it.id)}">ภาพโพสต์</button>` : ''}</span>
      </div>`).join('') || '<p class="muted">ยังไม่มีรูปหมู่</p>'}
      <div class="btnrow"><button class="sm" id="seenAll">ทำเครื่องหมายว่าดูแล้วทั้งหมด</button>
        <button class="sm" id="recentAll">${state.recentAll ? 'ย่อ' : 'แสดงทั้งหมด (80 รูปล่าสุด)'}</button></div></div>`;
  }
  function bindRecent() {
    if ($('#seenAll')) $('#seenAll').onclick = () => { ls.set(SEEN_KEY, String(Date.now())); render(); };
    if ($('#recentAll')) $('#recentAll').onclick = () => { state.recentAll = !state.recentAll; render(); };
    document.querySelectorAll('[data-rpost]').forEach(b => b.onclick = e => {
      e.stopPropagation(); const it = D.items.find(i => i.id === b.dataset.rpost); if (it) dlPoster(it, 1080, b);
    });
    loadThumbs();
  }
  function pageProgress() {
    if ((state.pMode || (afterDue() ? 'group' : 'train')) === 'train') return pageTrain();
    const its = D.items.filter(i => state.pDay === 'all' || i.date === state.pDay);
    const g = { none: [], redo: [], queue: [], wait: [], warn: [], pass: [] };
    its.forEach(i => g[photoState(i)].push(i));
    const sent = g.wait.length + g.warn.length + g.pass.length;
    const pct = its.length ? Math.round(sent / its.length * 100) : 0;
    const sec = (title, arr, extra) => arr.length ? `<div class="card"><h3>${title} (${arr.length})</h3>${arr.map(i => `
      <div class="prow" data-open="${esc(i.id)}"><span class="no">${esc(i.no)}</span><span class="grow"><b>${esc(i.name)}</b>
      <small>ครู: ${esc(i.teachers.join(', '))}</small>${extra ? extra(i) : ''}</span>${chip(photoState(i))}</div>`).join('')}</div>` : '';
    const lastNote = i => { const p = photosOf(i.id).slice(-1)[0]; return p && p.aiNote ? `<small class="warnt">${esc(p.aiNote)}</small>` : ''; };
    $('#main').innerHTML = `
      <h2>สรุปการส่งรูปรายงาน</h2>
      ${modeTabs()}
      ${dayChips('pDay')}
      <div class="progress"><i style="width:${pct}%"></i><span>ส่งแล้ว ${sent} / ${its.length} รายการ (${pct}%)</span></div>
      <div class="stats">${stat('ยังไม่ส่ง', g.none.length + g.redo.length)}${stat('รอ AI ตรวจ', g.wait.length)}${stat('AI เตือน', g.warn.length)}${stat('ผ่าน', g.pass.length)}</div>
      ${D.aiPending ? `<p class="muted">รูปในคิวรอ AI ตรวจทั้งหมด ${D.aiPending} รูป (ตรวจทุก 5 นาที ถ้าโควตา AI หมดจะตรวจต่อเองเมื่อโควตากลับมา)</p>` : ''}
      ${D.config.aiReady ? '' : '<p class="muted">ยังไม่ได้ตั้งค่า AI ตรวจรูป — รูปจะรอให้แอดมินตรวจเอง</p>'}
      ${recentCard(its)}
      ${(() => { const aw = awardMissing(its); return `<div class="card adminonly"><h3>🏅 ทวงรูปรายการที่ได้รางวัล</h3>
        <p class="muted">ได้เหรียญแล้วแต่ยังไม่มีรูปหมู่ <b>${aw.length}</b> รายการ — ใช้รูปนี้ทำภาพแสดงความยินดี ถ่ายภายหลังได้</p>
        ${aw.length ? `<button class="primary" id="copyAward">คัดลอกข้อความทวงรูป (วางใน LINE)</button><span id="amsg" class="muted"></span>` : '<p class="msg ok">✓ รายการที่ได้รางวัลมีรูปครบแล้ว</p>'}</div>`; })()}
      <div class="adminonly btnrow"><button class="sm" id="copyMissing">คัดลอกรายการที่ยังไม่ส่ง (วางใน LINE)</button>
        <button class="sm" id="aiNow">สั่ง AI ตรวจตอนนี้</button><span id="pmsg" class="muted"></span></div>
      ${sec('❗ ให้ส่งใหม่', g.redo)}${sec('ยังไม่ส่ง', g.none)}${sec('⚠ AI เตือน', g.warn, lastNote)}${sec('⏳ รอ AI ตรวจ', g.wait)}${sec('⏳ รอส่งจากเครื่องนี้', g.queue)}${sec('✓ ผ่าน', g.pass)}`;
    bindChips('pDay'); bindMode();
    document.querySelectorAll('[data-open]').forEach(r => r.onclick = () => { state.page = 'send'; state.item = r.dataset.open; render(); window.scrollTo(0, 0); });
    if (admin) {
      bindRecent();
      if ($('#copyAward')) $('#copyAward').onclick = async () => {
        const aw = awardMissing(its);
        const ic = { 'ทอง': '🥇', 'เงิน': '🥈', 'ทองแดง': '🥉' };
        const txt = `🏅 ขอรูปหมู่สำหรับทำภาพแสดงความยินดี ${aw.length} รายการ${state.pDay === 'all' ? '' : ' (แข่ง ' + state.pDay + ')'}\n` +
          `รายการเหล่านี้ได้รางวัลแล้ว แต่ยังไม่มีรูปหมู่ ถ่ายภายหลังที่โรงเรียนได้ (นักเรียนพร้อมครู ถ้ามีเหรียญหรือเกียรติบัตรถือมาด้วยยิ่งดี)\n\n` +
          aw.map(i => `${ic[i.result]} ${i.no} ${i.name} — ${i.teachers.join(', ')}${photoState(i) === 'redo' ? ' (ขอรูปใหม่)' : ''}`).join('\n') +
          `\n\nส่งรูปที่ ${location.href.split('#')[0]}\n→ เลือกรายการ → กล่องสีเขียว "รูปหมู่วันแข่ง"`;
        try { await navigator.clipboard.writeText(txt); $('#amsg').textContent = ' ✓ คัดลอกแล้ว'; }
        catch (e) { openModal(`<textarea style="width:100%;height:50vh">${esc(txt)}</textarea>`); }
      };
      $('#copyMissing').onclick = async () => {
        const miss = g.none.concat(g.redo);
        const txt = `📷 รายการที่ยังไม่ส่งรูปรายงาน${state.pDay === 'all' ? '' : ' (' + state.pDay + ')'} ${miss.length} รายการ\n` +
          miss.map(i => `• ${i.no} ${i.name} — ${i.teachers.join(', ')}${photoState(i) === 'redo' ? ' (ให้ส่งใหม่)' : ''}`).join('\n') +
          `\n\nส่งรูปได้ที่ ${location.href.split('#')[0]}`;
        try { await navigator.clipboard.writeText(txt); $('#pmsg').textContent = '✓ คัดลอกแล้ว'; }
        catch (e) { openModal(`<textarea style="width:100%;height:50vh">${esc(txt)}</textarea>`); }
      };
      $('#aiNow').onclick = async e => {
        e.target.disabled = true; $('#pmsg').textContent = 'กำลังตรวจ…';
        try { await API.post({ a: 'aiNow', pw: admin }, 330000); await load(true); } catch (err) { alertMsg(err.message); }
      };
    }
  }

  /* ---------- การส่งรูปฝึกซ้อม + PDF ---------- */
  const subjects = () => [...new Set(D.items.map(i => i.subject))];
  function pageTrain() {
    const its = D.items;
    const g = { 0: [], 1: [], 2: [] }; its.forEach(i => g[trainN(i)].push(i));
    const pct = Math.round(g[2].length / its.length * 100);
    const sec = (title, arr) => arr.length ? `<div class="card"><h3>${title} (${arr.length})</h3>${arr.map(i => `
      <div class="prow" data-open="${esc(i.id)}"><span class="no">${esc(i.no)}</span><span class="grow"><b>${esc(i.name)}</b>
      <small>${esc(i.subject)} · ครู: ${esc(i.teachers.join(', '))}</small></span>${trainChip(i)}</div>`).join('')}</div>` : '';
    $('#main').innerHTML = `
      <h2>สรุปการส่งรูปรายงาน</h2>
      ${modeTabs()}
      <p class="muted">${afterDue() ? 'เลยกำหนดส่งรูปฝึกซ้อม (8 ธ.ค.69) แล้ว' : `กำหนดส่งรูปฝึกซ้อม <b>8 ธ.ค.69</b> (${leftTxt()})`}</p>
      <div class="progress"><i style="width:${pct}%"></i><span>ครบ 2 รูปแล้ว ${g[2].length} / ${its.length} รายการ (${pct}%)</span></div>
      <div class="stats">${stat('ยังไม่ส่ง', g[0].length)}${stat('ส่ง 1 รูป', g[1].length)}${stat('ครบ 2 รูป', g[2].length)}</div>
      <div class="card adminonly"><h3>📋 ตามรูปซ้อมใน LINE</h3>
        <p class="muted">คัดลอกรายการที่ยังส่งไม่ครบ ${g[0].length + g[1].length} รายการ แยกตามกลุ่มสาระ พร้อมชื่อครูและลิงก์ส่งรูป</p>
        <button class="primary" id="copyTrain">คัดลอกข้อความลง LINE</button><span id="pmsg" class="muted"></span>
      </div>
      <div class="card adminonly"><h3>📄 PDF รายงานการฝึกซ้อม (เสนอฝ่ายบริหาร)</h3>
        <p class="muted">แยกไฟล์ตามกลุ่มสาระ · หน้าแรกเป็นหน้าสรุป · รายการละ 1 หน้า</p>
        ${subjects().map(sub => { const a = its.filter(i => i.subject === sub); const d = a.filter(i => trainN(i) === 2).length;
          return `<div class="prow"><span class="grow"><b>${esc(sub)}</b><small>${a.length} รายการ · ครบ ${d}</small></span><button class="sm" data-pdf="${esc(sub)}">PDF</button></div>`; }).join('')}
        <div class="btnrow"><button class="sm" id="pdfAll">📦 ทุกกลุ่มสาระ (ZIP)</button></div>
        <div id="pdfMsg" class="muted"></div>
      </div>
      ${sec('ยังไม่ส่ง', g[0])}${sec('ส่งแล้ว 1 รูป', g[1])}${sec('✓ ครบ 2 รูป', g[2])}`;
    bindMode();
    document.querySelectorAll('[data-open]').forEach(r => r.onclick = () => { state.page = 'send'; state.item = r.dataset.open; render(); window.scrollTo(0, 0); });
    if (!admin) return;
    document.querySelectorAll('[data-pdf]').forEach(b => b.onclick = async () => {
      const t = b.textContent; b.disabled = true;
      try { const r = await subjectPdf(b.dataset.pdf, n => b.textContent = n); saveBlob(r.blob, r.name); }
      catch (e) { alertMsg(e.message); }
      b.disabled = false; b.textContent = t;
    });
    $('#pdfAll').onclick = () => runJob('กำลังสร้างรายงานการฝึกซ้อมทุกกลุ่มสาระ', async prog => {
      const zip = new JSZip(); const subs = subjects();
      for (let k = 0; k < subs.length; k++) {
        const r = await subjectPdf(subs[k], n => prog(`กลุ่มสาระ ${k + 1}/${subs.length} (${subs[k]}) · ${n}`));
        zip.file(r.name, r.blob);
      }
      prog('กำลังรวมไฟล์ ZIP…');
      saveBlob(await zip.generateAsync({ type: 'blob', compression: 'STORE' }), `รายงานการฝึกซ้อม_ทุกกลุ่มสาระ_${new Date().toISOString().slice(0, 10)}.zip`);
      return '✓ เสร็จแล้ว ' + subs.length + ' กลุ่มสาระ';
    });
    $('#copyTrain').onclick = async () => {
      const miss = its.filter(i => trainN(i) < 2);
      const txt = `🏃 รายการที่ยังส่งรูปฝึกซ้อมไม่ครบ ${miss.length} รายการ (กำหนดส่ง 8 ธ.ค.69)\n` +
        subjects().map(sub => { const a = miss.filter(i => i.subject === sub); return a.length ? `\n【${sub}】\n` + a.map(i => `• ${i.no} ${i.name} (${trainN(i)}/2) — ${i.teachers.join(', ')}`).join('\n') : ''; }).join('') +
        `\n\nส่งรูปได้ที่ ${location.href.split('#')[0]}`;
      try { await navigator.clipboard.writeText(txt); $('#pmsg').textContent = ' ✓ คัดลอกแล้ว'; }
      catch (e) { openModal(`<textarea style="width:100%;height:50vh">${esc(txt)}</textarea>`); }
    };
  }
  let logoP = null;
  async function subjectPdf(sub, progress) {
    const items = D.items.filter(i => i.subject === sub).sort((a, b) => a.no - b.no);
    if (!logoP) logoP = R.loadImg('assets/logo74.png').catch(() => null);
    const total = Report.photoCount(items, trainOf);
    progress('กำลังโหลดรูป…');
    const blob = await Report.buildPdf(sub, items, { trainOf, photoImage: p => photoImage(p), cfg: D.config, logo: await logoP,
      onStep: n => progress(`โหลดรูป ${n}/${total}`) });
    return { blob, name: `รายงานการฝึกซ้อม_${sub.replace(/[\\/:*?"<>|]+/g, '-')}.pdf` };
  }

  /* ================= แอดมิน / modal ================= */
  function openModal(html) { $('#modalBody').innerHTML = html; $('#modal').hidden = false; }
  function alertMsg(t) { openModal(`<p>${esc(t)}</p>`); }
  $('#modalClose').onclick = () => { $('#modal').hidden = true; };
  $('#adminBtn').onclick = async () => {
    if (admin) { admin = ''; ss.del('kc74pw'); return render(); }
    openModal(`<h3>เข้าสู่ระบบแอดมิน</h3><input id="pw" type="password" class="search" placeholder="รหัสผ่าน"><button class="primary" id="pwGo">เข้าสู่ระบบ</button><div id="pwMsg" class="msg"></div>`);
    const go = async () => {
      const pw = $('#pw').value; $('#pwMsg').textContent = 'กำลังตรวจสอบ…';
      try { const r = await API.post({ a: 'login', pw }); if (!r.ok) throw new Error('รหัสผ่านไม่ถูกต้อง'); admin = pw; ss.set('kc74pw', pw); $('#modal').hidden = true; render(); }
      catch (e) { $('#pwMsg').className = 'msg err'; $('#pwMsg').textContent = e.message; }
    };
    $('#pwGo').onclick = go; $('#pw').onkeydown = e => { if (e.key === 'Enter') go(); };
  };
  document.querySelectorAll('nav button').forEach(b => b.onclick = () => {
    if (busy) return; state.page = b.dataset.p; if (b.dataset.p === 'send') state.item = null; location.hash = b.dataset.p; render(); window.scrollTo(0, 0); });
  const h = location.hash.replace('#', ''); if (['send', 'results', 'progress'].includes(h)) state.page = h;

  window.addEventListener('online', flush);
  setInterval(() => { if (localQ.length) flush(); }, 30000);
  setInterval(() => { if (!document.hidden && !busy && !exporting && !reviewing && !state.item && !document.querySelector('.edit select:focus, input:focus')) load(true); }, 60000);
  refreshQueue().then(() => { load(); if (localQ.length) flush(); });
})();
