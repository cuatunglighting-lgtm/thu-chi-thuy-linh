/* Giao diện Quản lý thu chi – Thuỳ Linh V7. Chỉ xử lý hiển thị; nghiệp vụ nằm ở Apps Script (api.js). */
(function () {
  'use strict';
  const CFG = window.APP_CONFIG;
  const $ = id => document.getElementById(id);
  const state = { meta: { groupsThu: [], groupsChi: [], methods: [] }, customers: [], customersLoaded: false, addType: 'THU', mode: 'search', last: null, file: null, custQuery: '', custOffset: 0 };

  /* ---------- Tiện ích ---------- */
  const money = n => String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ' ₫';
  const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim();
  const digits = s => String(s || '').replace(/\D/g, '');
  const pad = n => (n < 10 ? '0' : '') + n;
  const todayStr = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
  const vnDate = s => { const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? m[3] + '/' + m[2] + '/' + m[1] : String(s || ''); };
  function el(tag, props, kids) {
    const e = document.createElement(tag);
    if (props) for (const k in props) { if (k === 'class') e.className = props[k]; else if (k === 'text') e.textContent = props[k]; else e.setAttribute(k, props[k]); }
    (kids || []).filter(Boolean).forEach(c => e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c));
    return e;
  }
  const clear = n => { while (n.firstChild) n.removeChild(n.firstChild); };
  function toast(msg, err) {
    const t = $('toast'); t.textContent = msg; t.className = 'toast show' + (err ? ' error' : '');
    clearTimeout(toast.t); toast.t = setTimeout(() => { t.className = 'toast'; }, 3200);
  }
  function setMsg(id, text, err) { const m = $(id); if (!m) return; m.textContent = text || ''; m.className = 'message' + (err ? ' error' : ''); }
  let busyN = 0;
  function busy(on) { busyN = Math.max(0, busyN + (on ? 1 : -1)); $('busy').classList.toggle('hidden', busyN === 0); }
  async function guard(fn, msgId) {
    busy(true);
    try { return await fn(); }
    catch (e) { handleError(e, msgId); return undefined; }
    finally { busy(false); }
  }
  function handleError(e, msgId) {
    if (e && e.code === 'AUTH') { toLogin('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.'); return; }
    if (e && e.code === 'MUST_CHANGE') { openPassword(true); return; }
    if (msgId) setMsg(msgId, e.message, true); else toast(e.message, true);
  }
  function openDialog(d) { if (!d.open) { if (d.showModal) d.showModal(); else d.setAttribute('open', ''); } }
  function closeDialog(d) { if (d.open) { if (d.close) d.close(); else d.removeAttribute('open'); } }
  const isAdmin = () => !!(Session.user && Session.user.role === 'ADMIN');

  document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('[data-close]'); if (b) { const d = b.closest('dialog'); if (d) closeDialog(d); } });

  /* ---------- Con mắt hiện/ẩn mật khẩu ---------- */
  function hidePasswords() {
    document.querySelectorAll('.pw input').forEach(i => { i.type = 'password'; });
    document.querySelectorAll('[data-eye]').forEach(b => { b.setAttribute('aria-pressed', 'false'); b.setAttribute('aria-label', 'Hiện mật khẩu'); });
  }
  document.querySelectorAll('[data-eye]').forEach(b => b.addEventListener('click', () => {
    const inp = b.parentNode.querySelector('input'), show = inp.type === 'password';
    inp.type = show ? 'text' : 'password';
    b.setAttribute('aria-pressed', String(show)); b.setAttribute('aria-label', show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu');
  }));

  /* ---------- Điều hướng: mỗi chức năng một màn hình, có nút Quay lại ---------- */
  const TITLES = { home: '', grid: 'Chi tiết theo ngày', add: 'Ghi giao dịch', filter: 'Tìm kiếm', result: 'Kết quả', collect: 'Đã thu / Chưa thu', loans: 'Khách vay', lover: 'Báo cáo tổng quan', ldetail: 'Chi tiết khoản vay', family: 'Chi tiêu gia đình', famadd: 'Ghi chép', ffilter: 'Thống kê', fresult: 'Kết quả', loanadd: 'Khoản vay', lfilter: 'Khoản vay', lresult: 'Kết quả', customers: 'Khách hàng', users: 'Tài khoản' };
  const nav = {
    stack: [],
    reset() { this.stack = [{ name: 'home', ctx: {} }]; try { history.replaceState({ d: 1 }, ''); } catch (e) { /* bỏ qua */ } this.show(); },
    go(name, ctx) {
      this.stack.push({ name: name, ctx: ctx || {} });
      try { history.pushState({ d: this.stack.length }, ''); } catch (e) { /* bỏ qua */ }
      this.show();
    },
    back() { if (this.stack.length > 1) { try { history.back(); } catch (e) { this.pop(); } } },
    pop() { if (this.stack.length > 1) { this.stack.pop(); this.show(); } },
    cur() { return this.stack[this.stack.length - 1]; },
    show() {
      const c = this.cur(), home = c.name === 'home';
      document.querySelectorAll('.screen').forEach(s => s.classList.toggle('hidden', s.id !== 'scr-' + c.name));
      document.body.setAttribute('data-screen', c.name); // để CSS máy tính chỉnh bề rộng theo từng màn hình
      $('backBtn').classList.toggle('hidden', home);
      $('brand').classList.toggle('hidden', !home);
      $('who').classList.toggle('hidden', !home);
      let title = TITLES[c.name] || '';
      if (c.name === 'add') title = c.ctx.type === 'CHI' ? 'Ghi chi' : 'Ghi thu';
      if (c.name === 'filter') title = c.ctx.mode === 'report' ? 'Báo cáo' : 'Tìm kiếm';
      if (c.name === 'result') title = c.ctx.mode === 'report' ? 'Báo cáo' : 'Kết quả tìm kiếm';
      if (c.name === 'loanadd') title = c.ctx.kind === 'TRA' ? 'Trả khoản vay' : 'Tạo khoản vay';
      if (c.name === 'lfilter') title = c.ctx.mode === 'report' ? 'Báo cáo khoản vay' : 'Tìm kiếm khoản vay';
      if (c.name === 'lresult') title = c.ctx.mode === 'report' ? 'Báo cáo khoản vay' : 'Kết quả khoản vay';
      if (c.name === 'famadd') title = c.ctx.kind === 'QUY' ? 'Quỹ tiền mặt' : 'Ghi chi tiêu';
      if (c.name === 'ffilter') title = c.ctx.mode === 'report' ? 'Báo cáo chi tiêu' : 'Thống kê chi tiêu';
      if (c.name === 'fresult') title = c.ctx.mode === 'report' ? 'Báo cáo chi tiêu' : 'Thống kê chi tiêu';
      $('topTitle').textContent = title;
      $('topTitle').classList.toggle('hidden', home);
      window.scrollTo(0, 0);
      hidePasswords();
      const hook = ENTER[c.name]; if (hook) hook(c.ctx);
    }
  };
  window.addEventListener('popstate', () => {
    if (!Session.token) return;
    if (nav.stack.length > 1) nav.pop();
    else { try { history.pushState({ d: 1 }, ''); } catch (e) { /* bỏ qua */ } }
  });
  $('backBtn').addEventListener('click', () => nav.back());

  /* ---------- Ô chọn khách hàng dạng xổ, gợi ý khi gõ ---------- */
  function createPicker(root, opts) {
    opts = opts || {};
    const input = el('input', { type: 'text', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', placeholder: opts.allowAll ? 'Tất cả khách hàng (gõ để chọn 1 khách)' : 'Gõ tên hoặc số điện thoại…', role: 'combobox', 'aria-expanded': 'false' });
    const arrow = el('button', { type: 'button', class: 'combo-arrow', 'aria-label': 'Mở danh sách', text: '▾', tabindex: '-1' });
    const list = el('div', { class: 'combo-list hidden', role: 'listbox' });
    const box = el('div', { class: 'combo' }, [input, arrow, list]);
    root.appendChild(box);
    const P = { value: null, items: [], active: -1, closeTimer: 0 }; // value: null (chưa chọn) | 'ALL' | {id,name,phone}
    function setChosen(v) {
      P.value = v;
      box.classList.toggle('chosen', !!v);
      input.value = v === 'ALL' ? '' : v ? v.name + (v.phone ? ' – ' + v.phone : '') : input.value;
      if (v === 'ALL') input.value = '';
    }
    function matches(q) {
      const nq = norm(q), dq = digits(q);
      if (!nq && !dq) return state.customers.slice(0, 40);
      const out = [];
      state.customers.forEach(c => {
        const n = c._n; let score = -1;
        if (n.indexOf(nq) === 0) score = 0;
        else if (n.indexOf(' ' + nq) >= 0) score = 1;
        else if (n.indexOf(nq) >= 0) score = 2;
        else if (dq.length >= 2 && c.phone.indexOf(dq) >= 0) score = 3;
        if (score >= 0) out.push({ c: c, s: score });
      });
      out.sort((a, b) => a.s - b.s || a.c.name.localeCompare(b.c.name, 'vi'));
      return out.slice(0, 40).map(x => x.c);
    }
    function render() {
      clear(list); P.items = []; P.active = -1;
      const q = input.value;
      if (opts.allowAll && !q.trim()) { P.items.push('ALL'); }
      matches(q).forEach(c => P.items.push(c));
      if (!P.items.length) list.appendChild(el('div', { class: 'combo-note', text: state.customersLoaded ? 'Không có khách hàng phù hợp.' : 'Đang tải danh sách khách hàng…' }));
      P.items.forEach((it, i) => {
        const b = el('button', { type: 'button', class: 'combo-item' + (it === 'ALL' ? ' all' : ''), role: 'option' },
          it === 'ALL' ? [el('b', { text: 'Tất cả khách hàng' })] : [el('b', { text: it.name }), el('small', { text: it.phone || '' })]);
        b.addEventListener('pointerdown', ev => ev.preventDefault()); // giữ focus ở ô nhập để bàn phím không tụt
        b.addEventListener('click', () => choose(i));
        list.appendChild(b);
      });
    }
    function open() { clearTimeout(P.closeTimer); render(); list.classList.remove('hidden'); input.setAttribute('aria-expanded', 'true'); }
    function close() { list.classList.add('hidden'); input.setAttribute('aria-expanded', 'false'); }
    function choose(i) {
      const it = P.items[i]; if (it === undefined) return;
      setChosen(it); if (it === 'ALL') input.value = '';
      close(); input.blur();
      if (opts.onChange) opts.onChange(P.value);
    }
    function mark(d) {
      const btns = list.querySelectorAll('.combo-item'); if (!btns.length) return;
      P.active = (P.active + d + btns.length) % btns.length;
      btns.forEach((b, i) => b.classList.toggle('active', i === P.active));
      btns[P.active].scrollIntoView({ block: 'nearest' });
    }
    input.addEventListener('focus', () => { ensureCustomers().then(() => { if (document.activeElement === input) open(); }); open(); });
    input.addEventListener('input', () => { if (P.value) { P.value = null; box.classList.remove('chosen'); } open(); });
    input.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown') { e.preventDefault(); if (list.classList.contains('hidden')) open(); mark(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); mark(-1); }
      else if (e.key === 'Enter') { if (!list.classList.contains('hidden') && P.items.length) { e.preventDefault(); choose(P.active >= 0 ? P.active : 0); } }
      else if (e.key === 'Escape') close();
    });
    input.addEventListener('blur', () => { P.closeTimer = setTimeout(() => { close(); if (!P.value && opts.allowAll && !input.value.trim()) { P.value = 'ALL'; } }, 150); });
    arrow.addEventListener('click', () => { if (list.classList.contains('hidden')) { input.focus(); open(); } else close(); });
    return {
      get value() { return P.value; },
      set(v) { setChosen(v); },
      reset() { P.value = opts.allowAll ? 'ALL' : null; box.classList.remove('chosen'); input.value = ''; close(); },
      refresh() { if (!list.classList.contains('hidden')) render(); },
      focus() { input.focus(); }
    };
  }

  async function ensureCustomers(force) {
    if (state.customersLoaded && !force) return;
    if (!state.customers.length) { // hiện ngay danh sách đã lưu lần trước, rồi cập nhật khi máy chủ trả lời
      try {
        const c = JSON.parse(localStorage.getItem('tl_cust_v1') || 'null');
        if (c && c.u === (Session.user && Session.user.phone) && Array.isArray(c.rows)) { state.customers = c.rows.map(x => ({ id: x.id, name: x.name, phone: x.phone, _n: norm(x.name) })); pickers.forEach(p => p.refresh()); }
      } catch (e) { /* bỏ qua */ }
    }
    try {
      const r = await api('customerOptions');
      state.customers = r.rows.map(c => ({ id: c.id, name: c.name, phone: c.phone, _n: norm(c.name) }));
      state.customersLoaded = true;
      try { localStorage.setItem('tl_cust_v1', JSON.stringify({ u: Session.user && Session.user.phone, rows: r.rows.map(c => ({ id: c.id, name: c.name, phone: c.phone })) })); } catch (e) { /* bỏ qua */ }
      pickers.forEach(p => p.refresh());
    } catch (e) { if (e.code === 'AUTH') handleError(e); }
  }
  const pickers = [];
  const pickAdd = createPicker($('pickAdd'), { onChange: () => checkDup() }); pickers.push(pickAdd);
  const pickFilter = createPicker($('pickFilter'), { allowAll: true }); pickers.push(pickFilter);

  /* ---------- Lịch âm: chọn ngày/tháng/năm âm lịch ---------- */
  const lunarNow = () => Lunar.toLunar(todayStr());
  function lunarYearList(extra) {
    const cy = lunarNow().y, out = [];
    for (let y = cy + 1; y >= 2020; y--) out.push(y);
    if (extra && out.indexOf(extra) < 0) { out.push(extra); out.sort((p, q) => q - p); }
    return out;
  }
  function fillLunarMonths(sel, y, keep) {
    clear(sel);
    const lm = Lunar.leapMonth(y);
    for (let m = 1; m <= 12; m++) {
      sel.appendChild(el('option', { value: String(m), text: sel.dataset.compact ? String(m) : 'Tháng ' + m }));
      if (lm === m) sel.appendChild(el('option', { value: m + 'n', text: (sel.dataset.compact ? '' : 'Tháng ') + m + ' nhuận' }));
    }
    if (keep && sel.querySelector('option[value="' + keep + '"]')) sel.value = keep;
  }
  const monthVal = sel => ({ m: parseInt(sel.value, 10), leap: /n$/.test(sel.value) });
  function lunarPicker(hidden) {
    const sy = el('select', { 'aria-label': 'Năm âm lịch' }), sm = el('select', { 'aria-label': 'Tháng âm lịch', 'data-compact': '1' }), sd = el('select', { 'aria-label': 'Ngày âm lịch' });
    const info = el('small', { class: 'muted' });
    const col = (t, s) => el('div', { class: 'lp-col' }, [el('small', { text: t }), s]);
    const wrap = el('div', { class: 'lunar-pick' }, [col('Ngày', sd), col('Tháng', sm), col('Năm', sy)]);
    hidden.parentNode.appendChild(wrap); hidden.parentNode.appendChild(info);
    let iso = '';
    const fillDays = keep => {
      const y = Number(sy.value), mv = monthVal(sm), n = Lunar.monthLength(mv.m, y, mv.leap);
      clear(sd); for (let d = 1; d <= n; d++) sd.appendChild(el('option', { value: String(d), text: String(d) }));
      sd.value = String(Math.min(keep || 1, n));
    };
    const read = (user) => {
      const mv = monthVal(sm); iso = Lunar.toSolar(Number(sd.value), mv.m, Number(sy.value), mv.leap);
      info.textContent = iso ? 'Dương lịch: ' + vnDate(iso) : '';
      if (user === true) hidden.dispatchEvent(new Event('change'));
    };
    const set = v => {
      const l = Lunar.toLunar(v) || lunarNow();
      clear(sy); lunarYearList(l.y).forEach(y => sy.appendChild(el('option', { value: String(y), text: String(y) }))); sy.value = String(l.y);
      fillLunarMonths(sm, l.y, l.m + (l.leap ? 'n' : '')); fillDays(l.d); read();
    };
    sy.addEventListener('change', () => { const keep = sm.value; fillLunarMonths(sm, Number(sy.value), keep); fillDays(Number(sd.value)); read(true); });
    sm.addEventListener('change', () => { fillDays(Number(sd.value)); read(true); });
    sd.addEventListener('change', () => read(true));
    Object.defineProperty(hidden, 'value', { configurable: true, get: () => iso, set: v => set(v || todayStr()) });
    set(todayStr());
  }
  ['txDate', 'fDate', 'editDate', 'cDate'].forEach(id => lunarPicker($(id)));

  /* ---------- Mục đích thu/chi (thay cho ô Nhóm) ---------- */
  const PURPOSES = {
    THU: ['Thu tiết kiệm ngày', 'Thu bổ sung', 'Thu nợ', 'Thu khác'],
    CHI: ['Tạm ứng', 'Gửi tiết kiệm', 'Tất toán khách hàng', 'Chi khác']
  };
  const isOther = v => /khác$/i.test(v);

  /* ---------- Đọc số tiền bằng chữ ---------- */
  function readNumberVi(n) {
    if (!n) return '';
    const dg = ['không', 'một', 'hai', 'ba', 'bốn', 'năm', 'sáu', 'bảy', 'tám', 'chín'];
    const three = (x, full) => {
      const tr = Math.floor(x / 100), ch = Math.floor((x % 100) / 10), dv = x % 10, p = [];
      if (tr || full) p.push(dg[tr] + ' trăm');
      if (ch > 1) p.push(dg[ch] + ' mươi'); else if (ch === 1) p.push('mười'); else if ((tr || full) && dv) p.push('lẻ');
      if (dv) { if (dv === 1 && ch > 1) p.push('mốt'); else if (dv === 5 && ch > 0) p.push('lăm'); else p.push(dg[dv]); }
      return p.join(' ');
    };
    const units = ['', ' nghìn', ' triệu', ' tỷ', ' nghìn tỷ', ' triệu tỷ'];
    const groups = []; let x = n;
    while (x > 0) { groups.push(x % 1000); x = Math.floor(x / 1000); }
    const out = [];
    for (let i = groups.length - 1; i >= 0; i--) {
      if (!groups[i]) continue;
      out.push(three(groups[i], i < groups.length - 1) + units[i]);
    }
    const s = out.join(' ').replace(/\s+/g, ' ').trim();
    return s.charAt(0).toUpperCase() + s.slice(1) + ' đồng';
  }

  /* ---------- Ô số tiền có dấu chấm ngăn cách ---------- */
  function bindAmount(inp) {
    inp.addEventListener('input', () => { const d = digits(inp.value).replace(/^0+/, ''); inp.value = d.replace(/\B(?=(\d{3})+(?!\d))/g, '.'); });
  }
  bindAmount($('amount')); bindAmount($('editAmount'));
  $('amount').addEventListener('input', () => { const v = Number(digits($('amount').value)); $('amountWords').textContent = Number.isSafeInteger(v) ? readNumberVi(v) : ''; });
  const amountVal = inp => Number(digits(inp.value));

  /* ---------- Trang chủ ---------- */
  // Tổng quan = trong NGÀY hôm nay (âm lịch), tách tiền mặt / chuyển khoản. Mặc định: tiền mặt.
  const home = { method: 'cash', data: null };
  function showHome() {
    const d = home.data; if (!d) return;
    const m = d[home.method] || { thu: 0, chi: 0, balance: 0, countThu: 0, countChi: 0 }, name = home.method === 'cash' ? 'TIỀN MẶT' : 'CHUYỂN KHOẢN';
    $('lblThu').textContent = 'TỔNG THU · ' + name; $('lblChi').textContent = 'TỔNG CHI · ' + name; $('lblBal').textContent = 'CHÊNH LỆCH · ' + name;
    $('totalThu').textContent = money(m.thu); $('totalChi').textContent = money(m.chi); $('balance').textContent = money(m.balance);
    $('countThu').textContent = m.countThu + ' giao dịch'; $('countChi').textContent = m.countChi + ' giao dịch';
    $('methodSwitch').querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.method === home.method));
  }
  $('methodSwitch').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; home.method = b.dataset.method; showHome(); });
  async function loadHome() {
    const today = todayStr(), l = Lunar.toLunar(today);
    $('homePeriod').textContent = 'Ngày ' + Lunar.format(today) + ' âm lịch (dương lịch ' + vnDate(today) + ')';
    home.method = 'cash';
    if (home.day === today && home.data) showHome(); // hiện ngay số liệu đã có, cập nhật lại ngay sau đó
    try {
      home.data = await api('dashboard', { start: today, end: today }); home.day = today;
      showHome();
    } catch (e) { handleError(e); }
  }
  // Cộng thẳng khoản vừa lưu vào số liệu đang hiển thị (không chờ máy chủ); lần tải kế tiếp sẽ đối chiếu lại.
  function bumpHome(type, date, amount, method) {
    if (!home.data || home.day !== todayStr() || date !== home.day) return;
    const d = home.data, k = method === 'Tiền mặt' ? 'cash' : 'bank', s = type === 'THU' ? 1 : -1;
    [d, d[k]].forEach(o => { if (!o) return; if (type === 'THU') { o.thu += amount; o.countThu++; } else { o.chi += amount; o.countChi++; } o.balance += s * amount; });
  }
  document.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => {
    nav.go(b.dataset.go, { type: b.dataset.type, mode: b.dataset.mode, kind: b.dataset.kind });
  }));

  /* ---------- Màn hình ghi thu / chi ---------- */
  function fillSelect(sel, list, keep) {
    clear(sel);
    const arr = list.slice(); if (keep && arr.indexOf(keep) < 0) arr.push(keep);
    arr.forEach(v => sel.appendChild(el('option', { value: v, text: v })));
    if (keep) sel.value = keep;
  }
  function fillMethods(sel, keep) { fillSelect(sel, state.meta.methods, keep); }
  document.addEventListener('change', e => { if (e.target && e.target.id === 'purposeSel') { const o = isOther(e.target.value); $('purposeOtherWrap').classList.toggle('hidden', !o); if (o) $('purpose').focus(); } });
  // Cảnh báo khi khách hàng đã có giao dịch THU trong ngày đang chọn (chỉ ở Ghi thu).
  function pendingTx(cid, date) {
    return Outbox.list().filter(x => x.action === 'createTransaction' && x.params.customerId === cid && x.params.date === date && x.params.type === 'THU')
      .map(x => ({ amount: Number(x.params.amount) || 0 }));
  }
  let dupSeq = 0;
  function hideDup() { dupSeq++; $('dupWarn').classList.add('hidden'); }
  async function checkDup() {
    const c = pickAdd.value, date = $('txDate').value, my = ++dupSeq;
    if (state.addType !== 'THU' || !c || c === 'ALL' || !c.id || !date) { $('dupWarn').classList.add('hidden'); return; }
    // Các khoản vừa bấm Lưu nhưng còn đang gửi: hiện cảnh báo NGAY, không chờ máy chủ.
    const pend = pendingTx(c.id, date).map(x => x.amount);
    const show = (amts) => {
      if (!amts.length) { $('dupWarn').classList.add('hidden'); return; }
      const tot = amts.reduce((s, v) => s + v, 0);
      $('dupWarnTitle').textContent = '⚠ Khách hàng đã có ' + amts.length + ' giao dịch trong ngày';
      $('dupWarnAmt').textContent = 'Số tiền giao dịch: ' + (amts.length > 1 ? amts.map(v => money(v)).join(' + ') + ' = ' : '') + money(tot);
      $('dupWarn').classList.remove('hidden');
    };
    if (pend.length) show(pend);
    let r; try { r = await api('report', { type: 'THU', period: 'NGAY', date: date, customerId: c.id }, { nowait: true }); } catch (e) { return; }
    if (my !== dupSeq) return;
    const srv = (r && r.rows ? r.rows : []).map(x => Number(x.amount) || 0);
    // gộp: khoản đang gửi chưa có trên máy chủ thì cộng thêm (khoản đã lên máy chủ thì không đếm hai lần)
    const left = srv.slice(), extra = [];
    pend.forEach(v => { const k = left.indexOf(v); if (k >= 0) left.splice(k, 1); else extra.push(v); });
    show(srv.concat(extra));
  }
  $('txDate').addEventListener('change', checkDup);
  $('pickAdd').addEventListener('input', hideDup);
  // Gợi ý số tiền theo số đang gõ: gõ 1 → 10.000 · 100.000 · 1.000.000; gõ 25 → 25.000 · 250.000 · 2.500.000. Ô trống: 50k/100k/200k/500k.
  function quickSuggest(inp, box, hideWhenBlur) {
    const fmt = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    const sugg = () => {
      const d = digits(inp.value).replace(/^0+/, '');
      if (!d) return [50000, 100000, 200000, 500000];
      if (d.length > 5) return []; // đã gõ đủ số lớn, không gợi ý nữa
      const n = Number(d), k = n < 10 ? 4 : 3;
      return [n * Math.pow(10, k), n * Math.pow(10, k + 1), n * Math.pow(10, k + 2)];
    };
    let picked = false, focused = !hideWhenBlur;
    const render = () => {
      const list = picked ? [] : sugg();
      clear(box);
      list.forEach(v => box.appendChild(el('button', { type: 'button', 'data-amt': String(v), text: fmt(v) })));
      box.classList.toggle('hidden', !list.length || !focused);
    };
    inp.addEventListener('input', () => { render(); });
    if (hideWhenBlur) {
      inp.addEventListener('focus', () => { focused = true; render(); });
      inp.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== inp) { focused = false; render(); } }, 200));
    }
    box.addEventListener('pointerdown', e => e.preventDefault()); // giữ bàn phím, không mất focus
    box.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      picked = true; // đã chọn xong thì ẩn gợi ý cho tới khi gõ lại
      inp.value = fmt(b.dataset.amt); inp.dispatchEvent(new Event('input', { bubbles: true })); inp.focus();
      picked = false; box.classList.add('hidden');
    });
    inp.quickRender = render; // cho phép đặt lại khi mở màn hình/hộp thoại
    render();
  }
  quickSuggest($('amount'), $('quickAmts'), true);
  function enterAdd(ctx) {
    state.addType = ctx.type === 'CHI' ? 'CHI' : 'THU';
    const chi = state.addType === 'CHI';
    $('txSave').textContent = chi ? 'Lưu khoản chi' : 'Lưu khoản thu';
    $('txSave').className = 'btn full ' + (chi ? 'danger' : 'primary');
    const opts = PURPOSES[state.addType], ps = $('purposeSel');
    clear(ps);
    opts.forEach((o, i) => ps.appendChild(el('option', { value: o, text: (isOther(o) ? o + ' (tự điền nội dung)' : o) + (i === 0 ? ' (mặc định)' : '') })));
    ps.value = opts[0];
    $('purposeOtherWrap').classList.add('hidden'); $('amountWords').textContent = '';
    fillMethods($('method'));
    $('txDate').value = todayStr();
    ['purpose', 'amount', 'note'].forEach(i => { $(i).value = ''; }); $('amount').quickRender();
    $('purposeSel').value = PURPOSES[state.addType][0];
    pickAdd.reset(); setMsg('txMsg', ''); hideDup();
    ensureCustomers();
  }
  $('txForm').addEventListener('submit', async ev => {
    ev.preventDefault(); setMsg('txMsg', '');
    const cust = pickAdd.value;
    if (!cust || cust === 'ALL') { setMsg('txMsg', 'Vui lòng chọn khách hàng từ danh sách gợi ý.', true); pickAdd.focus(); return; }
    const amount = amountVal($('amount'));
    if (!amount) { setMsg('txMsg', 'Vui lòng nhập số tiền hợp lệ.', true); return; }
    const type = state.addType, sel = $('purposeSel').value || PURPOSES[state.addType][0], other = $('purpose').value.trim();
    if (isOther(sel) && !other) { setMsg('txMsg', 'Vui lòng tự điền nội dung cho mục "' + sel + '".', true); $('purpose').focus(); return; }
    // Chống bấm lưu lặp: khoản y hệt vừa bấm và còn đang gửi lên máy chủ.
    const same = Outbox.list().some(x => x.action === 'createTransaction' && x.params.customerId === cust.id && x.params.date === $('txDate').value && x.params.type === type && Number(x.params.amount) === amount);
    if (same && !confirm('Khoản này (cùng khách, ngày, số tiền) vừa được lưu và ĐANG gửi lên hệ thống, không cần bấm lại.\n\nBạn vẫn muốn lưu thêm một khoản nữa?')) { return; }
    // Lưu một chạm: báo đã lưu và quay lại ngay, gửi lên máy chủ ở nền (xem Outbox trong api.js).
    Outbox.add('createTransaction', {
      type: type, date: $('txDate').value, customerId: cust.id, purpose: isOther(sel) ? other : sel, group: sel,
      amount: amount, method: $('method').value, note: $('note').value.trim()
    });
    bumpHome(type, $('txDate').value, amount, $('method').value);
    toast((type === 'CHI' ? 'Đã nhận khoản chi' : 'Đã nhận khoản thu') + ' – đang gửi lên hệ thống…'); nav.back();
  });
  function openCustomerDialog(c) {
    $('customerForm').reset(); setMsg('customerMsg', '');
    $('customerId').value = c ? c.id : '';
    $('customerTitle').textContent = c ? 'Sửa khách hàng' : 'Khách hàng mới';
    if (c) { $('newName').value = c.name; $('newPhone').value = c.phone; $('newAddress').value = c.address || ''; $('newNote').value = c.note || ''; }
    $('deleteCustomerBtn').classList.toggle('hidden', !(c && isAdmin()));
    openDialog($('customerDialog'));
  }
  $('quickCustomer').addEventListener('click', () => openCustomerDialog(null));

  /* ---------- Màn hình tìm kiếm / báo cáo (bộ lọc) ---------- */
  const F = { period: 'NGAY', type: 'THU' };
  function setSeg(box, attr, val) { box.querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset[attr] === val)); box.classList.toggle('expense-on', attr !== 'period' && val === 'CHI'); }
  function applyPeriod() {
    $('fDateWrap').classList.toggle('hidden', F.period !== 'NGAY');
    $('fMonthYear').classList.toggle('hidden', F.period === 'NGAY');
    $('fMonthWrap').classList.toggle('hidden', F.period !== 'THANG');
    setSeg($('periodSwitch'), 'period', F.period);
  }
  $('periodSwitch').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; F.period = b.dataset.period; applyPeriod(); });
  $('fTypeSwitch').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; F.type = b.dataset.ftype; setSeg($('fTypeSwitch'), 'ftype', F.type); });
  (function initYears() {
    const s = $('fYear'); lunarYearList().forEach(y => s.appendChild(el('option', { value: String(y), text: 'Năm ' + y })));
    fillLunarMonths($('fMonth'), Number(s.value));
    s.addEventListener('change', () => fillLunarMonths($('fMonth'), Number(s.value), $('fMonth').value));
  })();
  function enterFilter(ctx) {
    state.mode = ctx.mode === 'report' ? 'report' : 'search';
    const l = lunarNow();
    F.period = 'NGAY'; F.type = 'THU';
    $('fDate').value = todayStr(); $('fYear').value = String(l.y); fillLunarMonths($('fMonth'), l.y, l.m + (l.leap ? 'n' : ''));
    applyPeriod(); setSeg($('fTypeSwitch'), 'ftype', 'THU');
    pickFilter.reset(); setMsg('filterMsg', '');
    $('runFilter').textContent = state.mode === 'report' ? 'Xem báo cáo' : 'Tìm kiếm';
    ensureCustomers();
  }
  function filterParams() {
    const p = { period: F.period, customerId: pickFilter.value && pickFilter.value !== 'ALL' ? pickFilter.value.id : 'ALL' };
    if (F.period === 'NGAY') p.date = $('fDate').value;
    else { p.year = Number($('fYear').value); if (F.period === 'THANG') { const mv = monthVal($('fMonth')); p.month = mv.m; p.leap = mv.leap; } }
    return p;
  }
  $('runFilter').addEventListener('click', async () => {
    setMsg('filterMsg', '');
    const p = filterParams();
    if (F.period === 'NGAY' && !p.date) { setMsg('filterMsg', 'Vui lòng chọn ngày.', true); return; }
    if (F.period !== 'NGAY' && !(p.year >= 2000 && p.year <= 2100)) { setMsg('filterMsg', 'Năm không hợp lệ.', true); return; }
    if (pickFilter.value === null) { setMsg('filterMsg', 'Chọn "Tất cả khách hàng" hoặc một khách hàng trong danh sách gợi ý.', true); return; }
    p.type = F.type;
    const ok = await runQuery(p, 'filterMsg');
    if (ok) nav.go('result', { mode: state.mode });
  });

  /* ---------- Màn hình kết quả: lưới như Excel ---------- */
  async function runQuery(params, msgId) {
    const r = await guard(() => api('report', params), msgId);
    if (!r) return false;
    state.last = { params: params, data: r };
    renderResult();
    return true;
  }
  async function drillCustomer(customerId) {
    const cur = nav.cur(); cur.ctx.snapshot = state.last;
    const params = Object.assign({}, state.last.params, { customerId: customerId });
    if (await runQuery(params)) nav.go('result', { mode: state.mode });
  }
  function renderResult() {
    const L = state.last; if (!L) return;
    const d = L.data;
    $('resTitle').textContent = d.label;
    $('resCustomer').textContent = d.customerName ? 'Khách hàng: ' + d.customerName : 'Tất cả khách hàng';
    $('rThu').textContent = money(d.thu.amount); $('rThuN').textContent = d.thu.count + ' GD';
    $('rChi').textContent = money(d.chi.amount); $('rChiN').textContent = d.chi.count + ' GD';
    $('rBal').textContent = money(d.balance);
    setSeg($('resTypeSwitch'), 'rtype', d.type);
    const report = state.mode === 'report';
    $('exportBar').classList.remove('hidden'); // xuất file có ở cả Tìm kiếm và Báo cáo
    $('resHint').textContent = (d.type === 'THU' ? 'Chi tiết THU' : 'Chi tiết CHI') + ' · ' + d.count + ' giao dịch' + (isAdmin() ? ' · Chạm vào dòng để sửa/hủy' : '');
    $('gridBtn').classList.toggle('hidden', !(d.grouped && d.period === 'THANG'));
    const g = $('grid'); clear(g); clear($('extraGrids')); $('cap1').classList.add('hidden'); g.parentNode.classList.remove('wide');
    // Tháng/năm + tất cả khách: tổng tiền từng khách; chạm vào khách để xem chi tiết tháng/năm của khách đó.
    if (d.grouped) {
      $('resHint').textContent = 'Tổng ' + (d.type === 'THU' ? 'THU' : 'CHI') + ' theo khách hàng · ' + d.groups.length + ' khách · Chạm vào khách hàng để xem chi tiết';
      $('buoiBar').classList.add('hidden'); $('payLegend').classList.add('hidden'); $('cap1').classList.add('hidden'); g.parentNode.classList.add('wide');
      const th0 = el('tr'); ['STT', 'Khách hàng', 'Số GD', 'Số GD TM', 'Số GD CK', 'Tổng tiền'].forEach(h => th0.appendChild(el('th', { text: h })));
      g.appendChild(el('thead', null, [th0]));
      const tb0 = el('tbody');
      if (!d.groups.length) tb0.appendChild(el('tr', { class: 'empty-row' }, [el('td', { colspan: '6', text: 'Không có giao dịch nào trong kỳ này.' })]));
      d.groups.forEach((x, i) => {
        const tr = el('tr', { class: 'clickable' }, [el('td', { class: 'c', text: String(i + 1) }), el('td', { class: 'wrap', text: x.customer }), el('td', { class: 'c', text: String(x.count) }), el('td', { class: 'c', text: String(x.tm || 0) }), el('td', { class: 'c', text: String(x.ck || 0) }), el('td', { class: 'r amt', text: money(x.amount) })]);
        tr.addEventListener('click', () => drillCustomer(x.customerId));
        tb0.appendChild(tr);
      });
      g.appendChild(tb0);
      const sm = k => d.groups.reduce((z, x) => z + (x[k] || 0), 0);
      g.appendChild(el('tfoot', null, [el('tr', null, [el('td', { colspan: '2', text: 'TỔNG ' + (d.type === 'THU' ? 'THU' : 'CHI') }), el('td', { class: 'c', text: String(d.count) }), el('td', { class: 'c', text: String(sm('tm')) }), el('td', { class: 'c', text: String(sm('ck')) }), el('td', { class: 'r', text: money(d.total) })])]));
      g.className = 'grid rp ' + (d.type === 'THU' ? 'income' : 'expense');
      return;
    }
    // Theo ngày: bỏ cột ngày (đã chọn sẵn). Thứ tự: STT, Khách hàng, Số tiền, Hình thức, Mục đích, SĐT, Ghi chú, Giờ.
    const byDay = d.period === 'NGAY';
    // Nút SÁNG / CHIỀU (chỉ báo cáo/tìm kiếm theo ngày): lọc theo giờ ghi nhận; bấm lại để xem cả ngày.
    $('buoiBar').classList.toggle('hidden', !byDay);
    if (!byDay) L.buoi = '';
    const hrOf = t => { const m = /^(\d{1,2}):(\d{2})/.exec(t.time || ''); return m ? Number(m[1]) + Number(m[2]) / 60 : -1; };
    const buoi = L.buoi || '';
    $('buoiSang').classList.toggle('active', buoi === 'SANG'); $('buoiChieu').classList.toggle('active', buoi === 'CHIEU'); $('buoiToi').classList.toggle('active', buoi === 'TOI');
    const SH = { SANG: ['SÁNG', 'SÁNG (6h–12h)', 6, 12], CHIEU: ['CHIỀU', 'CHIỀU (12h–19h)', 12, 19], TOI: ['TỐI', 'TỐI (19h–24h)', 19, 24] };
    const rows = !byDay || !buoi ? d.rows : d.rows.filter(t => hrOf(t) >= SH[buoi][2] && hrOf(t) < SH[buoi][3]);
    if (byDay && buoi) $('resHint').textContent = 'Cung giờ ' + SH[buoi][1] + ' · ' + rows.length + ' giao dịch · bấm lại nút để xem cả ngày' + (isAdmin() ? ' · Chạm vào dòng để sửa/hủy' : '');
    const cols = [{ h: 'STT', k: 'c' }, byDay ? null : { h: 'Ngày (âm lịch)', k: 'c' }, { h: 'Khách hàng', k: 'wrap' }, { h: 'Số tiền', k: 'r amt' }, { h: 'Hình thức', k: 'wrap' }, { h: 'Mục đích', k: 'wrap' }, { h: 'SĐT', k: 'c' }, { h: 'Ghi chú', k: 'wrap' }, { h: 'Giờ', k: 'c' }].filter(Boolean);
    // Tách riêng 2 bảng: TIỀN MẶT và CHUYỂN KHOẢN (hình thức khác → bảng thứ 3, chỉ hiện khi có).
    const isCK = t => /chuy[eể]n/i.test(t.method || '');
    const isTM = t => !isCK(t) && (!t.method || /ti[eề]n m[aặ]t/i.test(t.method));
    // Theo ngày: 2 bảng riêng. Theo tháng/năm của một khách: 1 bảng, số tiền tô màu theo hình thức.
    const parts = byDay ? [
      { name: 'TIỀN MẶT', list: rows.filter(isTM), always: true },
      { name: 'CHUYỂN KHOẢN', list: rows.filter(isCK), always: true },
      { name: 'HÌNH THỨC KHÁC', list: rows.filter(t => !isTM(t) && !isCK(t)), always: false }
    ].filter(x => x.always || x.list.length) : [{ name: '', list: rows, always: true }];
    const payCls = t => (isCK(t) ? 'ck' : isTM(t) ? 'tm' : 'ot');
    $('payLegend').className = 'pay-legend' + (d.type === 'CHI' ? ' chi' : '') + (byDay || !rows.length ? ' hidden' : '');
    clear($('payLegend'));
    $('payLegend').appendChild(el('span', { class: 'lg tm', text: '● Tiền mặt' })); $('payLegend').appendChild(el('span', { class: 'lg ck', text: '● Chuyển khoản' }));
    const tag = (d.type === 'THU' ? 'THU' : 'CHI') + (byDay && buoi ? ' ' + SH[buoi][0] : '');
    const holder = $('extraGrids'); clear(holder);
    const build = (tbl, part, idx) => {
      clear(tbl);
      const th = el('tr'); cols.forEach(c => th.appendChild(el('th', { text: c.h })));
      tbl.appendChild(el('thead', null, [th]));
      const tb = el('tbody');
      if (!part.list.length) tb.appendChild(el('tr', { class: 'empty-row' }, [el('td', { colspan: String(cols.length), text: part.name ? 'Không có giao dịch ' + part.name.toLowerCase() + '.' : 'Không có giao dịch nào trong kỳ này.' })]));
      part.list.forEach((t, i) => {
        const val = { 'STT': String(i + 1), 'Ngày (âm lịch)': t.lunar || vnDate(t.date), 'Giờ': t.time || '', 'Khách hàng': t.customer, 'Số tiền': money(t.amount), 'Hình thức': t.method || '', 'Mục đích': t.purpose, 'SĐT': t.phone, 'Ghi chú': t.note };
        const tr = el('tr', null, cols.map(c => el('td', { class: c.k + (c.h === 'Số tiền' ? ' ' + payCls(t) : ''), text: val[c.h] })));
        if (isAdmin()) { tr.className = 'clickable'; tr.addEventListener('click', () => openEdit(t, d.type)); }
        tb.appendChild(tr);
      });
      tbl.appendChild(tb);
      const amtIdx = cols.findIndex(c => c.h === 'Số tiền');
      const foot = el('tr');
      foot.appendChild(el('td', { colspan: String(amtIdx), text: 'TỔNG ' + tag + (part.name ? ' ' + part.name : '') + ' (' + part.list.length + ' GD)' }));
      foot.appendChild(el('td', { class: 'r', text: money(part.list.reduce((z, x) => z + x.amount, 0)) }));
      foot.appendChild(el('td', { colspan: String(cols.length - amtIdx - 1), text: '' }));
      tbl.appendChild(el('tfoot', null, [foot]));
      tbl.className = 'grid ' + (d.type === 'THU' ? 'income' : 'expense');
    };
    $('cap1').textContent = parts[0].name + ' · ' + parts[0].list.length + ' giao dịch'; $('cap1').classList.toggle('hidden', !byDay);
    build(g, parts[0], 0);
    parts.slice(1).forEach((pt, i) => {
      holder.appendChild(el('h4', { class: 'tbl-cap', text: pt.name + ' · ' + pt.list.length + ' giao dịch' }));
      const t2 = el('table', { class: 'grid' });
      holder.appendChild(el('div', { class: 'grid-wrap' }, [t2]));
      build(t2, pt, i + 1);
    });
  }
  // Nút "Xuất file": bấm ra 2 lựa chọn PDF / Excel; chạm ra ngoài hoặc chọn xong thì đóng.
  document.addEventListener('click', e => {
    const main = e.target.closest('.exp-main');
    document.querySelectorAll('.exp-menu').forEach(m => { if (!main || m !== main.parentNode.querySelector('.exp-menu')) m.classList.add('hidden'); });
    if (main) { main.parentNode.querySelector('.exp-menu').classList.toggle('hidden'); return; }
    if (e.target.closest('.exp-menu')) e.target.closest('.exp-menu').classList.add('hidden');
  });
  [['buoiSang', 'SANG'], ['buoiChieu', 'CHIEU'], ['buoiToi', 'TOI']].forEach(([id, v]) => $(id).addEventListener('click', () => {
    if (!state.last) return;
    state.last.buoi = state.last.buoi === v ? '' : v;
    renderResult();
  }));
  $('resTypeSwitch').addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b || !state.last) return;
    const t = b.dataset.rtype; if (t === state.last.data.type) return;
    await runQuery(Object.assign({}, state.last.params, { type: t }));
  });

  /* ---------- Chi tiết theo ngày: bảng lịch tháng (khách × ngày 1–30) ---------- */
  const GD = { params: null, data: null };
  const kfmt = v => (v % 1000 === 0 ? String(v / 1000) : (v / 1000).toFixed(1).replace('.', ',')).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  $('gridBtn').addEventListener('click', () => {
    if (!state.last) return;
    const p = state.last.params;
    nav.go('grid', { params: { type: p.type, period: 'THANG', year: p.year, month: p.month, leap: p.leap } });
  });
  async function loadGrid() {
    setMsg('gdMsg', '');
    const r = await guard(() => api('monthGrid', GD.params), 'gdMsg'); if (!r) return;
    GD.data = r; renderGrid();
  }
  async function openGridCell(r, di) {
    const d = GD.data; if (!d) return;
    const params = { period: 'NGAY', date: d.solar[di], customerId: r.customerId, type: d.type };
    const prevMode = state.mode; state.mode = 'search';
    if (await runQuery(params, 'gdMsg')) nav.go('result', { mode: 'search' }); else state.mode = prevMode;
  }
  function renderGrid() {
    const d = GD.data; if (!d) return;
    const lab = d.type === 'CHI' ? 'chi' : 'thu';
    $('gdTitle').textContent = d.label;
    $('gdSub').textContent = 'Tổng ' + lab + ': ' + money(d.total) + ' · ' + d.rows.length + ' khách · ' + d.emptyDays.length + ' ngày không có ' + lab;
    setSeg($('gdTypeSwitch'), 'gtype', d.type);
    // MỘT bảng duy nhất: mỗi khách có dòng Tiền mặt (TM) và/hoặc Chuyển khoản (CK), số tiền tô màu theo hình thức.
    const t = $('gdTable'); clear(t); t.className = 'gd' + (d.type === 'CHI' ? ' chi' : '');
    $('gdLegend').className = 'gd-legend' + (d.type === 'CHI' ? ' chi' : '');
    const empty = {}; d.emptyDays.forEach(x => { empty[x] = true; });
    const HT = { TM: 'TM', CK: 'CK', KHAC: 'Khác' }, CL = { TM: 'tm', CK: 'ck', KHAC: 'ot' };
    const hr = el('tr', null, [el('th', { class: 'stt', text: 'STT' }), el('th', { class: 'nm', text: 'Họ tên' }), el('th', { class: 'ht', text: 'HT' })]);
    for (let i = 1; i <= d.n; i++) hr.appendChild(el('th', { class: empty[i] ? 'nod' : '', text: String(i) }));
    hr.appendChild(el('th', { class: 'tt', text: 'TỔNG ' + lab.toUpperCase() }));
    t.appendChild(el('thead', null, [hr]));
    const tb = el('tbody');
    if (!d.rows.length) tb.appendChild(el('tr', null, [el('td', { colspan: String(d.n + 4), class: 'gd-empty', text: 'Không có giao dịch nào trong tháng này.' })]));
    d.rows.forEach((r, i) => {
      r.lines.forEach((ln, li) => {
        const tr = el('tr', { class: li === 0 ? 'first' : 'second' });
        if (li === 0) {
          tr.appendChild(el('td', { class: 'stt', rowspan: String(r.lines.length), text: String(i + 1) }));
          tr.appendChild(el('td', { class: 'nm', rowspan: String(r.lines.length), text: r.customer }));
        }
        tr.appendChild(el('td', { class: 'ht ' + CL[ln.k], text: HT[ln.k] }));
        ln.days.forEach((v, di) => {
          const td = el('td', { class: 'd ' + CL[ln.k] + (v ? ' has' : ''), text: v ? kfmt(v) : '' });
          // Admin: chạm ô có tiền → mở đúng giao dịch của khách trong ngày đó để sửa/hủy
          if (v && isAdmin()) { td.classList.add('edit'); td.addEventListener('click', () => openGridCell(r, di)); }
          tr.appendChild(td);
        });
        tr.appendChild(el('td', { class: 'tt ' + CL[ln.k], text: money(ln.total).replace(' ₫', '') }));
        tb.appendChild(tr);
      });
    });
    t.appendChild(tb);
    if (d.rows.length) {
      const tf = el('tfoot');
      ['TM', 'CK', 'KHAC'].forEach(k => {
        if (k === 'KHAC' && !d.totBy[k]) return;
        const fr = el('tr', { class: 'foot sub ' + CL[k] }, [el('td', { class: 'stt', text: '' }), el('td', { class: 'nm', text: 'TỔNG ' + HT[k] }), el('td', { class: 'ht', text: '' })]);
        d.colBy[k].forEach(v => fr.appendChild(el('td', { class: 'd', text: v ? kfmt(v) : '' })));
        fr.appendChild(el('td', { class: 'tt', text: money(d.totBy[k]).replace(' ₫', '') }));
        tf.appendChild(fr);
      });
      const fr = el('tr', { class: 'foot' }, [el('td', { class: 'stt', text: '' }), el('td', { class: 'nm', text: 'TỔNG NGÀY' }), el('td', { class: 'ht', text: '' })]);
      d.colTotals.forEach(v => fr.appendChild(el('td', { class: 'd' + (v ? '' : ' no'), text: v ? kfmt(v) : '—' })));
      fr.appendChild(el('td', { class: 'tt', text: money(d.total).replace(' ₫', '') }));
      tf.appendChild(fr);
      t.appendChild(tf);
    }
    $('gdTypeSwitch').classList.toggle('expense-on', d.type === 'CHI');
  }
  $('gdTypeSwitch').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || !GD.params || b.dataset.gtype === GD.params.type) return;
    GD.params = Object.assign({}, GD.params, { type: b.dataset.gtype }); loadGrid();
  });
  async function doExportGrid(format) {
    if (!GD.params) return;
    const r = await guard(() => api('exportMonthGrid', Object.assign({}, GD.params, { format: format }), { timeout: CFG.EXPORT_TIMEOUT_MS }), 'gdMsg');
    if (!r) return;
    state.file = { name: r.name, blob: b64ToBlob(r.base64, r.mime), mime: r.mime };
    $('saveName').textContent = r.name;
    $('saveHint').textContent = 'Chạm "Lưu về máy" để chọn nơi lưu (trên iPhone: chọn "Lưu vào Tệp").';
    openDialog($('saveDialog'));
  }
  $('gdPdf').addEventListener('click', () => doExportGrid('PDF'));
  $('gdXlsx').addEventListener('click', () => doExportGrid('XLSX'));

  /* ---------- Sửa / hủy giao dịch (chỉ quản trị, mở từ kết quả tìm kiếm) ---------- */
  function openEdit(t, type) {
    $('editId').value = t.id; $('editType').value = type; $('editDate').value = t.date;
    $('editPurpose').value = t.purpose; $('editAmount').value = String(t.amount).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    $('editNote').value = t.note;
    fillSelect($('editGroup'), PURPOSES[type === 'CHI' ? 'CHI' : 'THU'], t.group || '');
    fillMethods($('editMethod'), t.method || '');
    setMsg('editMsg', ''); openDialog($('editDialog'));
  }
  $('editDialog').addEventListener('click', e => { if (e.target === $('editDialog')) closeDialog($('editDialog')); });
  $('editForm').addEventListener('submit', async ev => {
    ev.preventDefault();
    const amount = amountVal($('editAmount'));
    if (!amount) { setMsg('editMsg', 'Số tiền không hợp lệ.', true); return; }
    const r = await guard(() => api('updateTransaction', {
      id: $('editId').value, type: $('editType').value, date: $('editDate').value, purpose: $('editPurpose').value.trim(),
      group: $('editGroup').value, amount: amount, method: $('editMethod').value, note: $('editNote').value.trim()
    }), 'editMsg');
    if (r) { closeDialog($('editDialog')); toast('Đã cập nhật'); if (nav.cur().name === 'collect') await loadCollect(); else await runQuery(state.last.params); }
  });
  $('cancelTxBtn').addEventListener('click', async () => {
    if (!confirm('Hủy giao dịch này? Giao dịch bị hủy sẽ không còn được tính vào tổng.')) return;
    const r = await guard(() => api('cancelTransaction', { id: $('editId').value, type: $('editType').value }), 'editMsg');
    if (r) { closeDialog($('editDialog')); toast('Đã hủy giao dịch'); if (nav.cur().name === 'collect') await loadCollect(); else await runQuery(state.last.params); }
  });

  /* ---------- Xuất PDF / Excel và hỏi nơi lưu ---------- */
  function b64ToBlob(b64, mime) {
    const bin = atob(b64), arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], { type: mime });
  }
  async function doExport(format) {
    if (!state.last) return;
    const r = await guard(() => api('exportReport', Object.assign({}, state.last.params, { format: format }, state.last.buoi && state.last.params.period === 'NGAY' ? { buoi: state.last.buoi } : {}), { timeout: CFG.EXPORT_TIMEOUT_MS }), 'resHint');
    if (!r) return;
    state.file = { name: r.name, blob: b64ToBlob(r.base64, r.mime), mime: r.mime };
    $('saveName').textContent = r.name;
    $('saveHint').textContent = 'Chạm "Lưu về máy" để chọn nơi lưu (trên iPhone: chọn "Lưu vào Tệp").';
    openDialog($('saveDialog'));
  }
  $('exportPdf').addEventListener('click', () => doExport('PDF'));
  $('exportXlsx').addEventListener('click', () => doExport('XLSX'));
  async function doExportCust(format) {
    const r = await guard(() => api('exportCustomers', { format: format }, { timeout: CFG.EXPORT_TIMEOUT_MS }), 'custMsg');
    if (!r) return;
    state.file = { name: r.name, blob: b64ToBlob(r.base64, r.mime), mime: r.mime };
    $('saveName').textContent = r.name;
    $('saveHint').textContent = 'Chạm "Lưu về máy" để chọn nơi lưu (trên iPhone: chọn "Lưu vào Tệp").';
    openDialog($('saveDialog'));
  }
  $('custPdf').addEventListener('click', () => doExportCust('PDF'));
  $('custXlsx').addEventListener('click', () => doExportCust('XLSX'));
  async function saveFile() {
    const f = state.file; if (!f) return;
    const ext = f.name.split('.').pop();
    try {
      if (window.showSaveFilePicker) {
        const h = await window.showSaveFilePicker({ suggestedName: f.name, types: [{ description: ext.toUpperCase(), accept: { [f.mime]: ['.' + ext] } }] });
        const w = await h.createWritable(); await w.write(f.blob); await w.close(); toast('Đã lưu file'); return;
      }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    try {
      const file = new File([f.blob], f.name, { type: f.mime });
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: f.name }); return; }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    const url = URL.createObjectURL(f.blob), a = el('a', { href: url, download: f.name });
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 60000);
    toast('Đã tải file xuống');
  }
  $('saveBtn').addEventListener('click', saveFile);
  $('viewBtn').addEventListener('click', () => {
    if (!state.file) return;
    const url = URL.createObjectURL(state.file.blob); window.open(url, '_blank'); setTimeout(() => URL.revokeObjectURL(url), 120000);
  });
  $('saveDialog').addEventListener('click', e => { if (e.target === $('saveDialog')) closeDialog($('saveDialog')); });

  /* ---------- Khách hàng ---------- */
  let custTimer = 0;
  async function loadCustomers(append) {
    if (!append) { state.custOffset = 0; }
    const r = await guard(() => api('listCustomers', { query: state.custQuery, offset: state.custOffset, limit: 100 }));
    if (!r) return;
    const box = $('customerList'); if (!append) clear(box);
    if (!r.rows.length && !append) box.appendChild(el('div', { class: 'empty', text: 'Chưa có khách hàng phù hợp.' }));
    r.rows.forEach(c => {
      const it = el('button', { type: 'button', class: 'item' }, [
        el('div', { class: 'top' }, [el('span', { class: 'name', text: c.name }), el('span', { class: 'badge', text: c.phone || 'Chưa có SĐT' })]),
        el('div', { class: 'sub', text: [c.address, c.note].filter(Boolean).join(' · ') || 'Chạm để sửa' })
      ]);
      it.addEventListener('click', () => openCustomerDialog(c));
      box.appendChild(it);
    });
    state.custOffset = r.offset + r.rows.length;
    $('moreCustomers').classList.toggle('hidden', !r.hasMore);
  }
  $('customerFilter').addEventListener('input', e => { clearTimeout(custTimer); custTimer = setTimeout(() => { state.custQuery = e.target.value; loadCustomers(false); }, 300); });
  $('moreCustomers').addEventListener('click', () => loadCustomers(true));
  $('addCustomer').addEventListener('click', () => openCustomerDialog(null));
  $('customerDialog').addEventListener('click', e => { if (e.target === $('customerDialog')) closeDialog($('customerDialog')); });
  let custSaving = false;
  $('customerForm').addEventListener('submit', async ev => {
    ev.preventDefault();
    const editing = $('customerId').value;
    const data = { name: $('newName').value.trim(), phone: $('newPhone').value.trim(), address: $('newAddress').value.trim(), note: $('newNote').value.trim() };
    if (editing) data.id = editing;
    if (custSaving) return;
    if (!data.name) { setMsg('customerMsg', 'Vui lòng nhập tên khách hàng.', true); return; }
    const key = norm(data.name).replace(/\s+/g, ' '), dup = state.customers.find(c => c.id !== editing && c._n.replace(/\s+/g, ' ') === key);
    if (dup) { setMsg('customerMsg', 'Tên "' + dup.name + '" đã tồn tại. Không thể lưu trùng tên.', true); $('newName').focus(); return; }
    custSaving = true; const sb = $('customerForm').querySelector('button.primary'); sb.disabled = true;
    const r = await guard(() => api(editing ? 'updateCustomer' : 'createCustomer', data), 'customerMsg');
    custSaving = false; sb.disabled = false;
    if (!r) return;
    closeDialog($('customerDialog')); toast(editing ? 'Đã cập nhật khách hàng' : 'Đã thêm khách hàng');
    await ensureCustomers(true);
    if (nav.cur().name === 'add' && !editing) { const c = state.customers.find(x => x.id === r.customer.id); if (c) pickAdd.set(c); }
    if (nav.cur().name === 'customers') loadCustomers(false);
  });
  $('deleteCustomerBtn').addEventListener('click', async () => {
    const id = $('customerId').value; if (!id) return;
    if (!confirm('Xóa khách hàng "' + $('newName').value.trim() + '"?\nKhách sẽ không còn trong danh sách chọn. Các giao dịch cũ vẫn được giữ trong báo cáo.')) return;
    const r = await guard(() => api('deleteCustomer', { id: id }), 'customerMsg');
    if (!r) return;
    closeDialog($('customerDialog')); toast('Đã xóa khách hàng');
    await ensureCustomers(true); loadCustomers(false);
  });

  /* ---------- Tài khoản (quản trị) ---------- */
  // ----- Sao lưu dữ liệu (admin) -----
  async function loadBackup() {
    if (!isAdmin()) { $('backupBox').classList.add('hidden'); return; }
    $('backupBox').classList.remove('hidden');
    const r = await guard(() => api('backupInfo'), 'bkMsg'); if (!r) return;
    $('bkAuto').checked = !!r.auto;
    $('bkInfo').textContent = 'Lưu trong thư mục Drive "SAO LƯU THU CHI" · giữ ' + r.keep + ' bản gần nhất · tên file theo tháng.' + (r.auto ? '' : ' Tự động đang TẮT.');
    const box = $('bkList'); clear(box);
    if (!r.files.length) box.appendChild(el('p', { class: 'muted small', text: 'Chưa có bản sao lưu nào.' }));
    r.files.forEach(f => box.appendChild(el('a', { class: 'bk-item', href: f.url, target: '_blank', rel: 'noopener' }, [el('b', { text: f.name.replace(/^THUY_LINH_SAO_LUU_(\d{4})-(\d{2})$/, 'Tháng $2/$1') }), el('small', { text: 'Cập nhật ' + f.updated + ' · Mở trên Drive' })])));
  }
  $('bkRun').addEventListener('click', async () => {
    setMsg('bkMsg', '');
    const r = await guard(() => api('backupRun', {}, { timeout: 120000 }), 'bkMsg'); if (!r) return;
    toast('Đã sao lưu dữ liệu: ' + r.name); loadBackup();
  });
  $('bkAuto').addEventListener('change', async () => {
    const want = $('bkAuto').checked;
    const r = await guard(() => api('backupAuto', { enable: want }), 'bkMsg');
    if (!r) { $('bkAuto').checked = !want; return; }
    toast(r.auto ? 'Đã bật tự động sao lưu hằng tháng' : 'Đã tắt tự động sao lưu'); loadBackup();
  });
  async function loadUsers() {
    loadBackup();
    const r = await guard(() => api('adminListUsers')); if (!r) return;
    const box = $('userList'); clear(box);
    r.rows.forEach(u => {
      const locked = u.status !== 'ACTIVE';
      const me = Session.user && Session.user.phone === u.phone;
      const actions = el('div', { class: 'row2' }, [
        el('button', { type: 'button', class: 'btn outline small', text: locked ? 'Mở khóa' : 'Khóa' }),
        el('button', { type: 'button', class: 'btn outline small', text: 'Cấp lại mật khẩu' }),
        el('button', { type: 'button', class: 'btn outline small', text: 'Sửa' }),
        el('button', { type: 'button', class: 'btn danger small', text: 'Xóa' })
      ]);
      actions.children[2].addEventListener('click', () => openUserDialog(u));
      actions.children[3].addEventListener('click', async () => {
        if (me) { toast('Không thể tự xóa tài khoản đang đăng nhập.', true); return; }
        if (!confirm('Xóa vĩnh viễn tài khoản ' + u.name + ' (' + u.phone + ')?')) return;
        const ok = await guard(() => api('adminDeleteUser', { phone: u.phone }));
        if (ok) { toast('Đã xóa tài khoản'); loadUsers(); }
      });
      actions.children[0].addEventListener('click', async () => {
        const ok = await guard(() => api('adminSetUser', { phone: u.phone, status: locked ? 'ACTIVE' : 'LOCKED' }));
        if (ok) loadUsers();
      });
      actions.children[1].addEventListener('click', async () => {
        if (!confirm('Cấp lại mật khẩu tạm cho ' + u.name + '?')) return;
        const x = await guard(() => api('adminResetPassword', { phone: u.phone }));
        if (x) showInfo('Mật khẩu tạm', u.name + ' (' + u.phone + ')\nMật khẩu tạm: ' + x.tempPassword + '\nNgười dùng phải đổi mật khẩu khi đăng nhập.');
      });
      box.appendChild(el('div', { class: 'item' + (u.resetRequested ? ' reset-req' : '') }, [
        u.resetRequested ? el('div', { class: 'reset-note', text: '🔔 Đang xin cấp lại mật khẩu — bấm "Cấp lại mật khẩu"' }) : null,
        el('div', { class: 'top' }, [el('span', { class: 'name', text: u.name }), el('span', { class: 'badge' + (locked ? ' warn' : ''), text: locked ? 'Đã khóa' : (u.role === 'ADMIN' ? 'Quản trị' : 'Nhân viên') })]),
        el('div', { class: 'sub', text: u.phone + (u.email ? ' · ' + u.email : ' · chưa có email') + (u.mustChange ? ' · chờ đổi mật khẩu' : '') }), actions
      ]));
    });
  }
  function showInfo(title, body) { $('infoTitle').textContent = title; $('infoBody').textContent = body; openDialog($('infoDialog')); }
  $('infoDialog').addEventListener('click', e => { if (e.target === $('infoDialog') || e.target.closest('[data-close]')) closeDialog($('infoDialog')); });
  function openUserDialog(u) {
    $('userForm').reset(); setMsg('userMsg', '');
    $('uEditing').value = u ? u.phone : '';
    $('userTitle').textContent = u ? 'Sửa tài khoản' : 'Tài khoản mới';
    $('userSubmit').textContent = u ? 'Lưu thay đổi' : 'Tạo tài khoản';
    $('uPhone').readOnly = !!u;
    if (u) { $('uPhone').value = u.phone; $('uName').value = u.name; $('uEmail').value = u.email || ''; $('uRole').value = u.role === 'ADMIN' ? 'ADMIN' : 'USER'; }
    openDialog($('userDialog'));
  }
  $('addUser').addEventListener('click', () => openUserDialog(null));
  $('userDialog').addEventListener('click', e => { if (e.target === $('userDialog')) closeDialog($('userDialog')); });
  let userSaving = false;
  $('userForm').addEventListener('submit', async ev => {
    ev.preventDefault();
    if (userSaving) return;
    userSaving = true; const ub = $('userSubmit'); ub.disabled = true;
    try { await submitUser(); } finally { userSaving = false; ub.disabled = false; }
  });
  async function submitUser() {
    if ($('uEditing').value) {
      const ok = await guard(() => api('adminUpdateUser', { phone: $('uEditing').value, name: $('uName').value.trim(), role: $('uRole').value, email: $('uEmail').value.trim() }), 'userMsg');
      if (ok) { closeDialog($('userDialog')); toast('Đã cập nhật tài khoản'); loadUsers(); }
      return;
    }
    const r = await guard(() => api('adminCreateUser', { phone: $('uPhone').value.trim(), name: $('uName').value.trim(), role: $('uRole').value, email: $('uEmail').value.trim() }), 'userMsg');
    if (!r) return;
    closeDialog($('userDialog'));
    showInfo('Đã tạo tài khoản', $('uName').value.trim() + ' (' + $('uPhone').value.trim() + ')\nMật khẩu tạm: ' + r.tempPassword + '\nNgười dùng phải đổi mật khẩu khi đăng nhập lần đầu.');
    loadUsers();
  }

  /* ---------- Đổi mật khẩu ---------- */
  let pwForced = false;
  function openPassword(forced) {
    pwForced = !!forced;
    $('passwordForm').reset(); setMsg('passwordMsg', ''); hidePasswords();
    $('passwordForced').classList.toggle('hidden', !forced);
    $('passwordCancel').classList.toggle('hidden', !!forced);
    $('passwordTitle').textContent = 'Đổi mật khẩu';
    openDialog($('passwordDialog'));
  }
  $('changePwBtn').addEventListener('click', () => openPassword(false));
  $('passwordCancel').addEventListener('click', () => closeDialog($('passwordDialog')));
  $('passwordDialog').addEventListener('cancel', e => { if (pwForced) e.preventDefault(); });
  $('passwordForm').addEventListener('submit', async ev => {
    ev.preventDefault();
    const np = $('newPasswordInput').value;
    if (np.length < 8) { setMsg('passwordMsg', 'Mật khẩu mới tối thiểu 8 ký tự.', true); return; }
    const r = await guard(() => api('changePassword', { oldPassword: $('oldPassword').value, newPassword: np }), 'passwordMsg');
    if (r) { pwForced = false; closeDialog($('passwordDialog')); if (Session.user) { Session.user.mustChange = false; Session.save(); } toast('Đã đổi mật khẩu'); }
  });

  /* ---------- Hook khi vào màn hình ---------- */
  /* ---------- Đã thu / Chưa thu trong ngày ---------- */
  const C = { view: 'paid', data: null };
  function renderCollect() {
    const d = C.data, box = $('collectList'); clear(box);
    const sw = $('collectSwitch').querySelectorAll('button');
    sw[0].textContent = 'Đã thu (' + (d ? d.paidCount : 0) + ')'; sw[1].textContent = 'Chưa thu (' + (d ? d.unpaidCount : 0) + ')';
    sw.forEach(b => b.classList.toggle('active', b.dataset.cview === C.view));
    if (!d) return;
    const rows = C.view === 'paid' ? d.paid : d.unpaid;
    if (!rows.length) { box.appendChild(el('p', { class: 'muted center', text: C.view === 'paid' ? 'Chưa có khách hàng nào nộp trong ngày.' : 'Tất cả khách hàng đã thu.' })); return; }
    $('collectHint').textContent = C.view === 'paid'
      ? 'Tổng đã thu: ' + money(d.totalAmount) + (isAdmin() ? ' · Chạm vào khoản tiền để sửa' : '')
      : 'Chạm vào khách hàng để thu tiền ngay.';
    rows.forEach(c => {
      const sub = [c.phone].filter(Boolean).join(' · ');
      const kids = [el('b', { text: c.name })];
      if (sub) kids.push(el('small', { class: 'muted', text: sub }));
      if (C.view === 'paid') {
        if (c.pending || !c.tx || !isAdmin()) {
          kids.push(el('small', { text: money(c.amount) + ' · ' + c.methods.map(m => m.method + ' ' + money(m.amount)).join(' + ') + (c.pending ? ' · đang gửi…' : '') }));
        } else {
          // Admin: mỗi khoản thu là một nút để sửa số tiền
          c.tx.forEach(t => kids.push(el('button', { type: 'button', class: 'tx-chip', 'data-txid': t.id, text: money(t.amount) + ' · ' + (t.method || 'Khác') + '  ✎' })));
        }
        box.appendChild(el('div', { class: 'item paid' }, kids));
      } else {
        box.appendChild(el('button', { type: 'button', class: 'item unpaid tap', 'data-cid': c.id }, kids));
      }
    });
  }
  async function loadCollect() {
    try { C.data = await api('collectionStatus', { date: $('cDate').value }); renderCollect(); } catch (e) { handleError(e); }
  }
  $('cDate').addEventListener('change', loadCollect);
  // Chạm khoản tiền (đã thu) → admin sửa; chạm khách (chưa thu) → thu trực tiếp tại đây
  $('collectList').addEventListener('click', e => {
    const chip = e.target.closest('.tx-chip'), row = e.target.closest('.item.unpaid');
    if (chip && C.data) {
      const t = C.data.paid.reduce((f, c) => f || (c.tx || []).find(x => x.id === chip.dataset.txid), null);
      if (t) openEdit(t, 'THU');
    } else if (row && C.data) {
      const c = C.data.unpaid.find(x => x.id === row.dataset.cid); if (c) openCollectDlg(c);
    }
  });
  let cdCust = null;
  bindAmount($('cdAmount'));
  function openCollectDlg(c) {
    cdCust = c; setMsg('cdMsg', '');
    $('cdTitle').textContent = 'Thu tiền: ' + c.name;
    $('cdSub').textContent = 'Ngày thu: ' + $('cDate').value.split('-').reverse().join('/') + ' (dương lịch)';
    $('cdAmount').value = ''; $('cdOther').value = ''; $('cdAmount').quickRender();
    const ps = $('cdPurpose'); clear(ps);
    PURPOSES.THU.forEach(o => ps.appendChild(el('option', { value: o, text: isOther(o) ? o + ' (tự điền nội dung)' : o })));
    ps.value = PURPOSES.THU[0]; $('cdOtherWrap').classList.add('hidden');
    fillMethods($('cdMethod'));
    openDialog($('collectDialog')); setTimeout(() => $('cdAmount').focus(), 150);
  }
  $('cdPurpose').addEventListener('change', () => $('cdOtherWrap').classList.toggle('hidden', !isOther($('cdPurpose').value)));
  quickSuggest($('cdAmount'), $('cdQuick'), false);
  $('collectForm').addEventListener('submit', ev => {
    ev.preventDefault();
    const amount = amountVal($('cdAmount')), sel = $('cdPurpose').value, other = $('cdOther').value.trim();
    if (!amount) { setMsg('cdMsg', 'Vui lòng nhập số tiền hợp lệ.', true); return; }
    if (isOther(sel) && !other) { setMsg('cdMsg', 'Vui lòng tự điền nội dung.', true); $('cdOther').focus(); return; }
    const date = $('cDate').value, method = $('cdMethod').value;
    Outbox.add('createTransaction', { type: 'THU', date: date, customerId: cdCust.id, purpose: isOther(sel) ? other : sel, group: sel, amount: amount, method: method, note: '' });
    bumpHome('THU', date, amount, method);
    // Cập nhật ngay trên màn hình: chuyển khách sang "Đã thu", ở lại màn hình này để thu tiếp
    const d = C.data;
    if (d) {
      d.unpaid = d.unpaid.filter(x => x.id !== cdCust.id); d.unpaidCount = d.unpaid.length;
      d.paid.push({ id: cdCust.id, name: cdCust.name, phone: cdCust.phone, amount: amount, count: 1, pending: true, methods: [{ method: method || 'Khác', amount: amount }] });
      d.paid.sort((a, b) => a.name.localeCompare(b.name, 'vi')); d.paidCount = d.paid.length; d.totalAmount += amount;
    }
    closeDialog($('collectDialog')); toast('Đã thu ' + money(amount) + ' – ' + cdCust.name); renderCollect();
  });
  $('collectSwitch').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; C.view = b.dataset.cview; renderCollect(); });
  function enterCollect() { C.view = 'paid'; C.data = null; $('cDate').value = todayStr(); renderCollect(); loadCollect(); }

  /* ---------- Quản lý khách vay (riêng với khách thu/chi) ---------- */
  const LN = { borrowers: [], totals: null, query: '', kind: 'VAY', mode: 'search', period: 'NGAY', type: 'VAY', last: null, saving: false };
  const debtText = c => c.debt > 0 ? 'Dư nợ ' + money(c.debt) : 'Hết nợ';
  async function loadBorrowers() {
    const r = await guard(() => api('loanBorrowers', { query: LN.query })); if (!r) return;
    LN.borrowers = r.rows; LN.totals = r.totals;
    $('lsVay').textContent = money(r.totals.vay); $('lsTra').textContent = money(r.totals.tra); $('lsDebt').textContent = money(r.totals.debt);
    const box = $('borrowerList'); clear(box);
    if (!r.rows.length) box.appendChild(el('div', { class: 'empty', text: 'Chưa có khách vay phù hợp.' }));
    r.rows.forEach(c => {
      const it = el('button', { type: 'button', class: 'item' }, [
        el('div', { class: 'top' }, [el('span', { class: 'name', text: c.name }), el('span', { class: 'badge', text: debtText(c) })]),
        el('div', { class: 'sub', text: [c.phone, c.address, c.note].filter(Boolean).join(' · ') || 'Chạm để sửa' })
      ]);
      it.addEventListener('click', () => openBorrowerDialog(c));
      box.appendChild(it);
    });
  }
  let bTimer = 0;
  $('borrowerFilter').addEventListener('input', () => { clearTimeout(bTimer); bTimer = setTimeout(() => { LN.query = $('borrowerFilter').value.trim(); loadBorrowers(); }, 250); });
  function openBorrowerDialog(c) {
    $('borrowerForm').reset(); setMsg('borrowerMsg', '');
    $('borrowerId').value = c ? c.id : '';
    $('borrowerTitle').textContent = c ? 'Sửa khách vay' : 'Khách vay mới';
    if (c) { $('bName').value = c.name; $('bPhone').value = c.phone; $('bAddress').value = c.address || ''; $('bNote').value = c.note || ''; }
    $('deleteBorrowerBtn').classList.toggle('hidden', !(c && isAdmin()));
    openDialog($('borrowerDialog'));
  }
  $('addBorrower').addEventListener('click', () => openBorrowerDialog(null));
  $('borrowerForm').addEventListener('submit', async ev => {
    ev.preventDefault();
    const editing = $('borrowerId').value;
    const data = { name: $('bName').value.trim(), phone: $('bPhone').value.trim(), address: $('bAddress').value.trim(), note: $('bNote').value.trim() };
    if (editing) data.id = editing;
    if (LN.saving) return;
    if (!data.name) { setMsg('borrowerMsg', 'Vui lòng nhập tên khách vay.', true); return; }
    const key = norm(data.name).replace(/\s+/g, ' '), dup = LN.borrowers.find(c => c.id !== editing && norm(c.name).replace(/\s+/g, ' ') === key);
    if (dup) { setMsg('borrowerMsg', 'Tên "' + dup.name + '" đã tồn tại. Không thể lưu trùng tên.', true); return; }
    LN.saving = true; const sb = $('borrowerForm').querySelector('button.primary'); sb.disabled = true;
    const r = await guard(() => api(editing ? 'updateBorrower' : 'createBorrower', data), 'borrowerMsg');
    LN.saving = false; sb.disabled = false;
    if (!r) return;
    closeDialog($('borrowerDialog')); toast(editing ? 'Đã cập nhật khách vay' : 'Đã thêm khách vay'); loadBorrowers();
  });
  $('deleteBorrowerBtn').addEventListener('click', async () => {
    const id = $('borrowerId').value; if (!id) return;
    if (!confirm('Xóa khách vay "' + $('bName').value.trim() + '"? (Chỉ xóa được khi đã hết nợ; lịch sử vẫn giữ trong báo cáo.)')) return;
    const r = await guard(() => api('deleteBorrower', { id: id }), 'borrowerMsg');
    if (r) { closeDialog($('borrowerDialog')); toast('Đã xóa khách vay'); loadBorrowers(); }
  });

  // Tạo khoản vay / trả khoản vay
  lunarPicker($('lDate')); lunarPicker($('lFDate')); bindAmount($('lAmount'));
  $('lAmount').addEventListener('input', () => { const v = amountVal($('lAmount')); $('lWords').textContent = Number.isSafeInteger(v) && v > 0 ? readNumberVi(v) : ''; });
  const findBorrower = name => { const k = norm(name).replace(/\s+/g, ' '); return k ? LN.borrowers.find(c => norm(c.name).replace(/\s+/g, ' ') === k) : null; };
  function loanHint() {
    const c = findBorrower($('lName').value), tra = LN.kind === 'TRA';
    $('lPhoneWrap').classList.toggle('hidden', tra || !!c || !$('lName').value.trim());
    $('lHint').textContent = !$('lName').value.trim() ? '' : c ? 'Dư nợ hiện tại: ' + money(c.debt) : (tra ? 'Chưa có khách vay tên này.' : 'Khách mới – sẽ được thêm vào danh sách khách vay.');
  }
  // Gợi ý tên khách vay từ danh sách đã tạo (trả nợ: chỉ khách còn dư nợ). Hiện khi chạm vào ô, lọc khi gõ.
  function renderSuggest() {
    const box = $('lSuggest'), q = norm($('lName').value).trim(); clear(box);
    const list = LN.borrowers.filter(c => (LN.kind === 'VAY' || c.debt > 0) && (!q || norm(c.name).indexOf(q) >= 0 || (c.phone || '').indexOf(q) >= 0)).slice(0, 30);
    if (!list.length) {
      box.appendChild(el('div', { class: 'sg-empty', text: LN.kind === 'TRA' ? 'Không có khách vay nào còn dư nợ phù hợp.' : 'Chưa có khách vay – điền tên để tạo mới.' }));
    }
    list.forEach(c => {
      const b = el('button', { type: 'button', class: 'sg-item' }, [el('span', { text: c.name }), el('small', { text: debtText(c) })]);
      b.addEventListener('mousedown', e => e.preventDefault());
      b.addEventListener('click', () => { $('lName').value = c.name; box.classList.add('hidden'); loanHint(); $('lAmount').focus(); });
      box.appendChild(b);
    });
    box.classList.remove('hidden');
  }
  $('lName').addEventListener('focus', renderSuggest);
  $('lName').addEventListener('input', () => { loanHint(); renderSuggest(); });
  $('lName').addEventListener('blur', () => setTimeout(() => $('lSuggest').classList.add('hidden'), 150));
  async function enterLoanAdd(ctx) {
    LN.kind = ctx.kind === 'TRA' ? 'TRA' : 'VAY';
    $('lSave').textContent = LN.kind === 'TRA' ? 'Lưu khoản trả' : 'Lưu khoản vay';
    $('lSave').className = 'btn full ' + (LN.kind === 'TRA' ? 'outline' : 'primary');
    $('lDate').value = todayStr(); ['lName', 'lPhone', 'lAmount', 'lNote'].forEach(i => { $(i).value = ''; });
    $('lWords').textContent = ''; $('lHint').textContent = ''; $('lPhoneWrap').classList.add('hidden'); setMsg('lMsg', '');
    if (!LN.borrowers.length) await loadBorrowers();
    $('lSuggest').classList.add('hidden');
  }
  $('loanForm').addEventListener('submit', async ev => {
    ev.preventDefault(); setMsg('lMsg', '');
    const name = $('lName').value.trim(), amount = amountVal($('lAmount'));
    if (!name) { setMsg('lMsg', 'Vui lòng điền tên khách hàng.', true); return; }
    if (!amount) { setMsg('lMsg', 'Vui lòng nhập số tiền hợp lệ.', true); return; }
    const c = findBorrower(name);
    if (LN.kind === 'TRA') {
      if (!c) { setMsg('lMsg', 'Không có khách vay tên này. Hãy chọn đúng tên trong danh sách.', true); return; }
      if (amount > c.debt) { setMsg('lMsg', 'Số tiền trả lớn hơn dư nợ hiện tại (' + money(c.debt) + ').', true); return; }
    }
    $('lSave').disabled = true;
    const r = await guard(() => api('createLoan', { kind: LN.kind, date: $('lDate').value, customerId: c ? c.id : '', name: name, phone: $('lPhone').value.trim(), amount: amount, note: $('lNote').value.trim() }), 'lMsg');
    $('lSave').disabled = false;
    if (r) { toast(LN.kind === 'TRA' ? 'Đã lưu khoản trả. Dư nợ còn ' + money(r.debt) : 'Đã lưu khoản vay. Dư nợ ' + money(r.debt)); LN.borrowers = []; nav.back(); }
  });

  // Tìm kiếm / báo cáo khoản vay
  (function () {
    const s = $('lFYear'); lunarYearList().forEach(y => s.appendChild(el('option', { value: String(y), text: 'Năm ' + y })));
    fillLunarMonths($('lFMonth'), Number(s.value));
    s.addEventListener('change', () => fillLunarMonths($('lFMonth'), Number(s.value), $('lFMonth').value));
  })();
  function lApplyPeriod() {
    $('lDateWrap').classList.toggle('hidden', LN.period !== 'NGAY');
    $('lMonthYear').classList.toggle('hidden', LN.period === 'NGAY');
    $('lMonthWrap').classList.toggle('hidden', LN.period !== 'THANG');
    $('lPeriodSwitch').querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.period === LN.period));
  }
  const lSetType = (box, v) => box.querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.ltype === v));
  $('lPeriodSwitch').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; LN.period = b.dataset.period; lApplyPeriod(); });
  $('lTypeSwitch').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; LN.type = b.dataset.ltype; lSetType($('lTypeSwitch'), LN.type); });
  async function enterLFilter(ctx) {
    LN.mode = ctx.mode === 'report' ? 'report' : 'search';
    const l = lunarNow(); LN.period = 'NGAY'; LN.type = 'VAY';
    $('lFDate').value = todayStr(); $('lFYear').value = String(l.y); fillLunarMonths($('lFMonth'), l.y, l.m + (l.leap ? 'n' : ''));
    lApplyPeriod(); lSetType($('lTypeSwitch'), 'VAY'); setMsg('lFMsg', '');
    $('lRun').textContent = LN.mode === 'report' ? 'Xem báo cáo' : 'Tìm kiếm';
    if (!LN.borrowers.length) await loadBorrowers();
    const sel = $('lFBorrower'); clear(sel);
    sel.appendChild(el('option', { value: 'ALL', text: 'Tất cả khách vay' }));
    LN.borrowers.forEach(c => sel.appendChild(el('option', { value: c.id, text: c.name + (c.phone ? ' – ' + c.phone : '') })));
  }
  async function runLoanQuery(params, msgId) {
    const r = await guard(() => api('loanReport', params), msgId); if (!r) return false;
    LN.last = { params: params, data: r }; renderLoanResult(); return true;
  }
  $('lRun').addEventListener('click', async () => {
    setMsg('lFMsg', '');
    const p = { period: LN.period, customerId: $('lFBorrower').value || 'ALL', kind: LN.type };
    if (LN.period === 'NGAY') { p.date = $('lFDate').value; if (!p.date) { setMsg('lFMsg', 'Vui lòng chọn ngày.', true); return; } }
    else { p.year = Number($('lFYear').value); if (LN.period === 'THANG') { const mv = monthVal($('lFMonth')); p.month = mv.m; p.leap = mv.leap; } }
    if (await runLoanQuery(p, 'lFMsg')) nav.go('lresult', { mode: LN.mode });
  });
  function renderLoanResult() {
    const d = LN.last.data;
    $('lResTitle').textContent = d.label;
    $('lResCustomer').textContent = d.customerName ? 'Khách vay: ' + d.customerName : 'Tất cả khách vay';
    $('lrVay').textContent = money(d.vay.amount); $('lrVayN').textContent = d.vay.count + ' GD';
    $('lrTra').textContent = money(d.tra.amount); $('lrTraN').textContent = d.tra.count + ' GD';
    $('lrDebt').textContent = money(d.debtEnd);
    lSetType($('lResType'), d.kind);
    $('lrExport').classList.toggle('hidden', LN.mode !== 'report');
    const canCancel = isAdmin();
    $('lResHint').textContent = (d.kind === 'VAY' ? 'Chi tiết cho vay' : 'Chi tiết trả nợ') + ' · ' + d.count + ' giao dịch' + (canCancel ? ' · Chạm vào dòng để sửa/hủy' : '');
    const g = $('lgrid'); clear(g);
    const th = el('tr'); ['STT', 'Ngày (âm lịch)', 'Khách vay', 'SĐT', 'Loại', 'Số tiền', 'Ghi chú', 'Giờ'].forEach(h => th.appendChild(el('th', { text: h })));
    g.appendChild(el('thead', null, [th]));
    const tb = el('tbody');
    if (!d.rows.length) tb.appendChild(el('tr', { class: 'empty-row' }, [el('td', { colspan: '8', text: 'Không có giao dịch nào trong kỳ này.' })]));
    d.rows.forEach((t, i) => {
      const tr = el('tr', null, [
        el('td', { class: 'c', text: String(i + 1) }), el('td', { class: 'c', text: t.lunar || vnDate(t.date), title: 'Dương lịch: ' + vnDate(t.date) }),
        el('td', { class: 'wrap', text: t.customer }), el('td', { class: 'c', text: t.phone }),
        el('td', { class: 'c', text: t.kind === 'TRA' ? 'Trả nợ' : 'Cho vay' }), el('td', { class: 'r amt', text: money(t.amount) }), el('td', { class: 'wrap', text: t.note }), el('td', { class: 'c', text: t.time || '' })
      ]);
      if (canCancel) { tr.className = 'clickable'; tr.addEventListener('click', () => openLoanTx(t)); }
      tb.appendChild(tr);
    });
    g.appendChild(tb);
    g.appendChild(el('tfoot', null, [el('tr', null, [el('td', { colspan: '5', text: 'TỔNG ' + (d.kind === 'VAY' ? 'CHO VAY' : 'TRẢ NỢ') + ' (' + d.count + ' giao dịch)' }), el('td', { class: 'r', text: money(d.total) }), el('td', { colspan: '2', text: '' })])]));
    g.className = 'grid ' + (d.kind === 'VAY' ? 'income' : 'expense');
  }
  $('lResType').addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b || !LN.last || b.dataset.ltype === LN.last.data.kind) return;
    await runLoanQuery(Object.assign({}, LN.last.params, { kind: b.dataset.ltype }));
  });
  async function doExportLoan(format) {
    if (!LN.last) return;
    const r = await guard(() => api('exportLoan', Object.assign({}, LN.last.params, { format: format }), { timeout: CFG.EXPORT_TIMEOUT_MS }), 'lResHint');
    if (!r) return;
    state.file = { name: r.name, blob: b64ToBlob(r.base64, r.mime), mime: r.mime };
    $('saveName').textContent = r.name;
    $('saveHint').textContent = 'Chạm "Lưu về máy" để chọn nơi lưu (trên iPhone: chọn "Lưu vào Tệp").';
    openDialog($('saveDialog'));
  }
  $('lrPdf').addEventListener('click', () => doExportLoan('PDF'));
  $('lrXlsx').addEventListener('click', () => doExportLoan('XLSX'));
  const grp = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  bindAmount($('ltxAmount')); bindAmount($('ftxAmount'));
  lunarPicker($('ltxDate')); lunarPicker($('ftxDate'));
  function openLoanTx(t) {
    $('loanTxId').value = t.id; $('ltxDate').value = t.date; $('ltxAmount').value = grp(t.amount); $('ltxNote').value = t.note || '';
    $('loanTxInfo').textContent = (t.kind === 'TRA' ? 'Trả nợ' : 'Cho vay') + ' – ' + t.customer;
    setMsg('loanTxMsg', ''); openDialog($('loanTxDialog'));
  }
  async function afterLoanChange() {
    LN.borrowers = [];
    if (nav.cur().name === 'ldetail') await loadLoanDetail(); else if (LN.last) await runLoanQuery(LN.last.params);
  }
  $('saveLoanTxBtn').addEventListener('click', async () => {
    const amount = amountVal($('ltxAmount'));
    if (!amount) { setMsg('loanTxMsg', 'Số tiền không hợp lệ.', true); return; }
    const r = await guard(() => api('updateLoanTx', { id: $('loanTxId').value, date: $('ltxDate').value, amount: amount, note: $('ltxNote').value.trim() }), 'loanTxMsg');
    if (r) { closeDialog($('loanTxDialog')); toast('Đã cập nhật'); await afterLoanChange(); }
  });
  $('cancelLoanBtn').addEventListener('click', async () => {
    if (!confirm('Hủy giao dịch này? Giao dịch bị hủy sẽ không còn được tính vào dư nợ.')) return;
    const r = await guard(() => api('cancelLoanTx', { id: $('loanTxId').value }), 'loanTxMsg');
    if (r) { closeDialog($('loanTxDialog')); toast('Đã hủy giao dịch'); await afterLoanChange(); }
  });
  $('loanTxDialog').addEventListener('click', e => { if (e.target === $('loanTxDialog')) closeDialog($('loanTxDialog')); });

  /* ---------- Khách vay: báo cáo tổng quan + chi tiết từng khách ---------- */
  const LO = { sel: 'ALL', cid: '' };
  async function enterLover() {
    setMsg('loMsg', ''); clear($('loTable'));
    if (!LN.borrowers.length) await loadBorrowers();
    const sel = $('loSel'); clear(sel);
    sel.appendChild(el('option', { value: 'ALL', text: 'Tất cả khách vay' }));
    LN.borrowers.forEach(c => sel.appendChild(el('option', { value: c.id, text: c.name + (c.phone ? ' – ' + c.phone : '') })));
    sel.value = LO.sel in { ALL: 1 } || LN.borrowers.some(c => c.id === LO.sel) ? LO.sel : 'ALL';
    loadLover();
  }
  const mn = v => money(v);
  async function loadLover() {
    LO.sel = $('loSel').value || 'ALL';
    const r = await guard(() => api('loanOverview', { customerId: LO.sel }), 'loMsg'); if (!r) return;
    const t = $('loTable'); clear(t);
    t.appendChild(el('thead', null, [el('tr', null, ['STT', 'Tên khách hàng', 'Số tiền vay', 'Đã trả', 'Còn lại'].map(h => el('th', { text: h })))]));
    const tb = el('tbody');
    if (!r.rows.length) tb.appendChild(el('tr', { class: 'empty-row' }, [el('td', { colspan: '5', text: 'Chưa có khoản vay nào.' })]));
    r.rows.forEach((x, i) => {
      const tr = el('tr', { class: 'clickable' }, [el('td', { class: 'c', text: String(i + 1) }), el('td', { class: 'wrap', text: x.name }), el('td', { class: 'r', text: mn(x.vay) }), el('td', { class: 'r', text: mn(x.tra) }), el('td', { class: 'r amt', text: mn(x.remain) })]);
      tr.addEventListener('click', () => nav.go('ldetail', { customerId: x.customerId }));
      tb.appendChild(tr);
    });
    t.appendChild(tb);
    t.appendChild(el('tfoot', null, [el('tr', null, [el('td', { text: '' }), el('td', { text: 'TỔNG (' + r.count + ' khách)' }), el('td', { class: 'r', text: mn(r.totals.vay) }), el('td', { class: 'r', text: mn(r.totals.tra) }), el('td', { class: 'r', text: mn(r.totals.remain) })])]));
    t.className = 'grid lo';
    $('loHint').textContent = 'Chạm vào khách hàng để xem chi tiết · Kéo ngang để xem hết các cột.';
  }
  $('loSel').addEventListener('change', loadLover);
  async function doExportLover(format) {
    const r = await guard(() => api('exportLoanOverview', { customerId: $('loSel').value || 'ALL', format: format }, { timeout: CFG.EXPORT_TIMEOUT_MS }), 'loMsg');
    if (!r) return;
    state.file = { name: r.name, blob: b64ToBlob(r.base64, r.mime), mime: r.mime };
    $('saveName').textContent = r.name;
    $('saveHint').textContent = 'Chạm "Lưu về máy" để chọn nơi lưu (trên iPhone: chọn "Lưu vào Tệp").';
    openDialog($('saveDialog'));
  }
  $('loPdf').addEventListener('click', () => doExportLover('PDF'));
  $('loXlsx').addEventListener('click', () => doExportLover('XLSX'));
  async function loadLoanDetail() {
    const r = await guard(() => api('loanDetail', { customerId: LO.cid }), 'ldMsg'); if (!r) return;
    $('ldTitle').textContent = r.customer.name + (r.customer.phone ? ' – ' + r.customer.phone : '');
    $('ldVay').textContent = money(r.vay); $('ldTra').textContent = money(r.tra); $('ldRemain').textContent = money(r.remain);
    $('ldHint').textContent = r.rows.length + ' giao dịch' + (isAdmin() ? ' · Chạm vào dòng để sửa/hủy' : '');
    const t = $('ldTable'); clear(t);
    t.appendChild(el('thead', null, [el('tr', null, ['STT', 'Ngày (âm lịch)', 'Loại', 'Số tiền', 'Ghi chú'].map(h => el('th', { text: h })))]));
    const tb = el('tbody');
    if (!r.rows.length) tb.appendChild(el('tr', { class: 'empty-row' }, [el('td', { colspan: '5', text: 'Chưa có giao dịch.' })]));
    r.rows.forEach((x, i) => {
      const tr = el('tr', { class: isAdmin() ? 'clickable' : '' }, [el('td', { class: 'c', text: String(i + 1) }), el('td', { class: 'c', text: x.lunar || vnDate(x.date), title: 'Dương lịch: ' + vnDate(x.date) }),
        el('td', { class: 'c', text: x.kind === 'TRA' ? 'Trả nợ' : 'Cho vay' }), el('td', { class: 'r amt', text: money(x.amount) }), el('td', { class: 'wrap', text: x.note })]);
      if (isAdmin()) tr.addEventListener('click', () => openLoanTx(x));
      tb.appendChild(tr);
    });
    t.appendChild(tb);
    t.appendChild(el('tfoot', null, [el('tr', null, [el('td', { text: '' }), el('td', { text: 'CÒN LẠI' }), el('td', { text: '' }), el('td', { class: 'r', text: money(r.remain) }), el('td', { text: '' })])]));
    t.className = 'grid ld';
  }

  /* ---------- Chi tiêu gia đình ---------- */
  const FM = { kind: 'CHI', mode: 'search', period: 'NGAY', type: 'CHI', last: null };
  const FS = { day: '', label: '', quy: 0, chi: 0, bal: 0 };
  function showFam() {
    if (FS.label) $('famToday').textContent = 'Hôm nay: ' + FS.label;
    $('fsQuy').textContent = money(FS.quy); $('fsChi').textContent = money(FS.chi); $('fsBal').textContent = money(FS.bal);
  }
  async function loadFamily() {
    const today = todayStr();
    if (FS.day === today) showFam(); // hiện ngay số đã biết, không chờ máy chủ
    let r;
    try { r = await api('familyReport', { kind: 'CHI', period: 'NGAY', date: today }); } catch (e) { handleError(e); return; }
    Object.assign(FS, { day: today, label: r.label, quy: r.quy.amount, chi: r.chi.amount, bal: r.fundEnd }); showFam();
  }
  function bumpFam(kind, date, amount) {
    if (FS.day !== todayStr()) return;
    if (date === FS.day) { if (kind === 'QUY') FS.quy += amount; else FS.chi += amount; }
    if (date <= FS.day) FS.bal += kind === 'QUY' ? amount : -amount;
  }
  lunarPicker($('faDate')); lunarPicker($('fpDate')); bindAmount($('faAmount'));
  $('faAmount').addEventListener('input', () => { const v = amountVal($('faAmount')); $('faWords').textContent = Number.isSafeInteger(v) && v > 0 ? readNumberVi(v) : ''; });
  function enterFamAdd(ctx) {
    FM.kind = ctx.kind === 'QUY' ? 'QUY' : 'CHI';
    $('faDate').value = todayStr(); $('faContent').value = ''; $('faAmount').value = ''; $('faWords').textContent = ''; setMsg('faMsg', '');
    $('faContent').placeholder = FM.kind === 'QUY' ? 'Nội dung quỹ (VD: rút tiền mặt đầu tháng)' : 'Nội dung chi (VD: đi chợ)';
  }
  $('famForm').addEventListener('submit', async ev => {
    ev.preventDefault(); setMsg('faMsg', '');
    const content = $('faContent').value.trim(), amount = amountVal($('faAmount'));
    if (!content) { setMsg('faMsg', 'Vui lòng nhập nội dung.', true); return; }
    if (!amount) { setMsg('faMsg', 'Vui lòng nhập số tiền hợp lệ.', true); return; }
    Outbox.add('createFamily', { kind: FM.kind, date: $('faDate').value, content: content, amount: amount });
    bumpFam(FM.kind, $('faDate').value, amount);
    toast(FM.kind === 'QUY' ? 'Đã lưu vào quỹ tiền mặt' : 'Đã lưu chi tiêu'); nav.back();
  });
  (function () {
    const s = $('fpYear'); lunarYearList().forEach(y => s.appendChild(el('option', { value: String(y), text: 'Năm ' + y })));
    fillLunarMonths($('fpMonth'), Number(s.value));
    s.addEventListener('change', () => fillLunarMonths($('fpMonth'), Number(s.value), $('fpMonth').value));
  })();
  function fApplyPeriod() {
    $('fpDateWrap').classList.toggle('hidden', FM.period !== 'NGAY');
    $('fpMonthYear').classList.toggle('hidden', FM.period === 'NGAY');
    $('fpMonthWrap').classList.toggle('hidden', FM.period !== 'THANG');
    $('fpSwitch').querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.period === FM.period));
  }
  const fSetType = (box, v) => box.querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.ftype === v));
  $('fpSwitch').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; FM.period = b.dataset.period; fApplyPeriod(); });
  $('fpTypeSwitch').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; FM.type = b.dataset.ftype; fSetType($('fpTypeSwitch'), FM.type); });
  function enterFFilter(ctx) {
    FM.mode = ctx.mode === 'report' ? 'report' : 'search';
    const l = lunarNow(); FM.period = 'NGAY'; FM.type = 'CHI';
    $('fpDate').value = todayStr(); $('fpYear').value = String(l.y); fillLunarMonths($('fpMonth'), l.y, l.m + (l.leap ? 'n' : ''));
    fApplyPeriod(); fSetType($('fpTypeSwitch'), 'CHI'); setMsg('fpMsg', '');
    $('fpRun').textContent = FM.mode === 'report' ? 'Xem báo cáo' : 'Xem thống kê';
  }
  async function runFamQuery(params, msgId) {
    const r = await guard(() => api('familyReport', params), msgId); if (!r) return false;
    FM.last = { params: params, data: r }; renderFamResult(); return true;
  }
  $('fpRun').addEventListener('click', async () => {
    setMsg('fpMsg', '');
    const p = { period: FM.period, kind: FM.type };
    if (FM.period === 'NGAY') { p.date = $('fpDate').value; if (!p.date) { setMsg('fpMsg', 'Vui lòng chọn ngày.', true); return; } }
    else { p.year = Number($('fpYear').value); if (FM.period === 'THANG') { const mv = monthVal($('fpMonth')); p.month = mv.m; p.leap = mv.leap; } }
    if (await runFamQuery(p, 'fpMsg')) nav.go('fresult', { mode: FM.mode });
  });
  function renderFamResult() {
    const d = FM.last.data, report = FM.mode === 'report';
    $('frTitle').textContent = d.label;
    $('frQuy').textContent = money(d.quy.amount); $('frQuyN').textContent = d.quy.count + ' GD';
    $('frChi').textContent = money(d.chi.amount); $('frChiN').textContent = d.chi.count + ' GD';
    $('frBal').textContent = money(d.balance);
    fSetType($('frType'), d.kind);
    const canCancel = isAdmin();
    $('frHint').textContent = (d.kind === 'CHI' ? 'Chi tiết chi tiêu' : 'Chi tiết quỹ tiền mặt') + ' · ' + d.count + ' giao dịch' + (canCancel ? ' · Chạm vào dòng để sửa/hủy' : '');
    $('frExport').classList.toggle('hidden', !report);
    const g = $('fgrid'); clear(g);
    const th = el('tr'); ['STT', 'Ngày tháng', 'Nội dung', 'Số tiền', 'Giờ'].forEach(h => th.appendChild(el('th', { text: h })));
    g.appendChild(el('thead', null, [th]));
    const tb = el('tbody');
    if (!d.rows.length) tb.appendChild(el('tr', { class: 'empty-row' }, [el('td', { colspan: '5', text: 'Không có giao dịch nào trong kỳ này.' })]));
    d.rows.forEach((t, i) => {
      const tr = el('tr', null, [el('td', { class: 'c', text: String(i + 1) }), el('td', { class: 'c', text: t.lunar || vnDate(t.date), title: 'Dương lịch: ' + vnDate(t.date) }), el('td', { class: 'wrap', text: t.content }), el('td', { class: 'r amt', text: money(t.amount) }), el('td', { class: 'c', text: t.time || '' })]);
      if (canCancel) { tr.className = 'clickable'; tr.addEventListener('click', () => openFamTx(t)); }
      tb.appendChild(tr);
    });
    g.appendChild(tb);
    g.appendChild(el('tfoot', null, [el('tr', null, [el('td', { colspan: '3', text: 'TỔNG ' + (d.kind === 'CHI' ? 'CHI' : 'QUỸ') + ' (' + d.count + ' giao dịch)' }), el('td', { class: 'r', text: money(d.total) }), el('td', { text: '' })])]));
    g.className = 'grid fam ' + (d.kind === 'CHI' ? 'expense' : 'income');
  }
  $('frType').addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b || !FM.last || b.dataset.ftype === FM.last.data.kind) return;
    await runFamQuery(Object.assign({}, FM.last.params, { kind: b.dataset.ftype }));
  });
  function openFamTx(t) {
    $('famTxId').value = t.id; $('ftxDate').value = t.date; $('ftxContent').value = t.content || ''; $('ftxAmount').value = grp(t.amount);
    $('famTxInfo').textContent = t.kind === 'QUY' ? 'Quỹ tiền mặt' : 'Chi tiêu gia đình';
    setMsg('famTxMsg', ''); openDialog($('famTxDialog'));
  }
  $('saveFamTxBtn').addEventListener('click', async () => {
    const amount = amountVal($('ftxAmount')), content = $('ftxContent').value.trim();
    if (!amount || !content) { setMsg('famTxMsg', 'Vui lòng nhập nội dung và số tiền hợp lệ.', true); return; }
    const r = await guard(() => api('updateFamily', { id: $('famTxId').value, date: $('ftxDate').value, content: content, amount: amount }), 'famTxMsg');
    if (r) { closeDialog($('famTxDialog')); toast('Đã cập nhật'); await runFamQuery(FM.last.params); loadFamily(); }
  });
  $('cancelFamBtn').addEventListener('click', async () => {
    if (!confirm('Hủy giao dịch này? Giao dịch bị hủy sẽ không còn được tính vào tổng.')) return;
    const r = await guard(() => api('cancelFamily', { id: $('famTxId').value }), 'famTxMsg');
    if (r) { closeDialog($('famTxDialog')); toast('Đã hủy giao dịch'); await runFamQuery(FM.last.params); loadFamily(); }
  });
  $('famTxDialog').addEventListener('click', e => { if (e.target === $('famTxDialog')) closeDialog($('famTxDialog')); });
  async function doExportFam(format) {
    if (!FM.last) return;
    const r = await guard(() => api('exportFamily', Object.assign({}, FM.last.params, { format: format }), { timeout: CFG.EXPORT_TIMEOUT_MS }), 'frHint');
    if (!r) return;
    state.file = { name: r.name, blob: b64ToBlob(r.base64, r.mime), mime: r.mime };
    $('saveName').textContent = r.name;
    $('saveHint').textContent = 'Chạm "Lưu về máy" để chọn nơi lưu (trên iPhone: chọn "Lưu vào Tệp").';
    openDialog($('saveDialog'));
  }
  $('frPdf').addEventListener('click', () => doExportFam('PDF'));
  $('frXlsx').addEventListener('click', () => doExportFam('XLSX'));

  Outbox.onFail = (e, job) => toast('Không lưu được một khoản: ' + e.message + ' (' + (job.params.amount ? money(job.params.amount) : '') + ')', true);
  Outbox.onDone = (job) => { if (!Outbox.list().length) { toast('✓ Đã lưu xong lên hệ thống'); if (nav.cur().name === 'collect') loadCollect(); } };
  Outbox.onAuth = () => { /* hết phiên: khoản được giữ lại, tự gửi sau khi đăng nhập lại */ };
  Outbox.store(Outbox.list()); Outbox.kick();
  const ENTER = {
    grid: ctx => { GD.params = ctx.params; GD.data = null; clear($('gdTable')); loadGrid(); },
    home: () => { loadHome(); },
    add: enterAdd,
    filter: enterFilter,
    collect: enterCollect,
    result: ctx => { if (ctx.snapshot) { state.last = ctx.snapshot; renderResult(); runQuery(ctx.snapshot.params); } },
    family: loadFamily,
    famadd: enterFamAdd,
    ffilter: enterFFilter,
    loans: () => { LN.query = ''; $('borrowerFilter').value = ''; loadBorrowers(); },
    loanadd: enterLoanAdd,
    lfilter: enterLFilter,
    lover: enterLover,
    ldetail: ctx => { LO.cid = ctx.customerId; clear($('ldTable')); loadLoanDetail(); },
    customers: () => { state.custQuery = ''; $('customerFilter').value = ''; loadCustomers(false); },
    users: () => { loadUsers(); }
  };

  /* ---------- Quên mật khẩu: bước 1 gửi mã qua email, bước 2 nhập mã + mật khẩu mới ---------- */
  const FG = { step: 1 };
  function forgotStep(n) {
    FG.step = n;
    $('forgotStep2').classList.toggle('hidden', n !== 2);
    $('forgotPhone').readOnly = n === 2;
    $('forgotSend').textContent = n === 2 ? 'Đặt mật khẩu mới' : 'Gửi mã';
    $('forgotSend').disabled = false;
    $('forgotCode').required = $('forgotNew').required = n === 2;
  }
  $('forgotBtn').addEventListener('click', () => { $('forgotPhone').value = $('phone').value.trim(); $('forgotCode').value = ''; $('forgotNew').value = ''; setMsg('forgotMsg', ''); forgotStep(1); openDialog($('forgotDialog')); });
  $('forgotCancel').addEventListener('click', () => closeDialog($('forgotDialog')));
  $('forgotForm').addEventListener('submit', async ev => {
    ev.preventDefault(); setMsg('forgotMsg', '');
    $('forgotSend').disabled = true;
    try {
      if (FG.step === 1) {
        const r = await api('forgotRequest', { phone: $('forgotPhone').value.trim() });
        setMsg('forgotMsg', r.message || 'Đã gửi yêu cầu.'); forgotStep(2);
      } else {
        await api('forgotReset', { phone: $('forgotPhone').value.trim(), code: $('forgotCode').value.trim(), newPassword: $('forgotNew').value });
        closeDialog($('forgotDialog')); $('phone').value = $('forgotPhone').value.trim(); $('password').value = '';
        setMsg('loginMsg', 'Đã đặt mật khẩu mới. Hãy đăng nhập.'); $('password').focus();
      }
    } catch (e) { setMsg('forgotMsg', e.message, true); $('forgotSend').disabled = false; }
  });

  /* ---------- Đăng nhập / vào ứng dụng ---------- */
  function toLogin(msg) {
    Session.clear();
    ['bioDialog', 'passwordDialog', 'editDialog', 'customerDialog', 'userDialog', 'saveDialog', 'infoDialog'].forEach(i => closeDialog($(i)));
    $('appView').classList.add('hidden'); $('loginView').classList.remove('hidden');
    $('password').value = ''; hidePasswords(); setMsg('loginMsg', msg || '', !!msg);
    state.customers = []; state.customersLoaded = false; state.last = null; state.file = null;
    try { localStorage.removeItem('tl_cust_v1'); } catch (e) { /* bỏ qua */ }
    if (typeof bioRefreshLoginBtn === 'function') bioRefreshLoginBtn();
  }
  async function enterApp() {
    const u = Session.user || {};
    $('userName').textContent = u.name || ''; $('userRole').textContent = u.role === 'ADMIN' ? 'Quản trị' : 'Nhân viên';
    $('helloName').textContent = u.name || '';
    document.querySelectorAll('.admin-only').forEach(n => n.classList.toggle('hidden', u.role !== 'ADMIN'));
    $('loginView').classList.add('hidden'); $('appView').classList.remove('hidden');
    $('versionInfo').textContent = 'Phiên bản ' + CFG.FRONTEND_VERSION + ' · đăng nhập giữ ' + CFG.SESSION_MINUTES + ' phút';
    nav.reset();
    if (u.mustChange) openPassword(true);
    // Mở nhanh: dùng ngay danh mục + danh sách khách đã lưu trong máy, đồng thời tải mới song song ở nền.
    try { const c = JSON.parse(localStorage.getItem('tl_meta_v1') || 'null'); if (c && c.methods) state.meta = c; } catch (e) { /* bỏ qua */ }
    Outbox.kick();
    ensureCustomers(true);
    try {
      const m = await api('meta'); state.meta = { groupsThu: m.groupsThu, groupsChi: m.groupsChi, methods: m.methods };
      try { localStorage.setItem('tl_meta_v1', JSON.stringify(state.meta)); } catch (e) { /* bỏ qua */ }
    } catch (e) { handleError(e); }
  }
  /* ---------- Đăng nhập Face ID / vân tay (WebAuthn) — chỉ thêm, không thay đăng nhập mật khẩu ---------- */
  const BIO_KEY = 'tl_bio_v1';
  const bioSupported = () => !!(window.PublicKeyCredential && navigator.credentials && window.isSecureContext);
  const b64u = buf => btoa(String.fromCharCode.apply(null, new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const fromB64u = s => { const t = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4); const bin = atob(t), a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return a; };
  const bioLocal = () => { try { return JSON.parse(localStorage.getItem(BIO_KEY) || 'null'); } catch (e) { return null; } };
  const bioSave = v => { try { if (v) localStorage.setItem(BIO_KEY, JSON.stringify(v)); else localStorage.removeItem(BIO_KEY); } catch (e) { /* bỏ qua */ } };
  const bioDevice = () => /iPhone/.test(navigator.userAgent) ? 'iPhone' : /iPad/.test(navigator.userAgent) ? 'iPad' : /Android/.test(navigator.userAgent) ? 'Android' : 'Máy tính';
  function bioError(e, msgId) {
    const msg = e && (e.name === 'NotAllowedError' || e.name === 'AbortError') ? 'Đã hủy hoặc Face ID / vân tay không nhận diện được. Hãy thử lại hoặc dùng mật khẩu.'
      : e && e.name === 'InvalidStateError' ? 'Thiết bị này đã đăng ký sinh trắc rồi.'
      : e && e.name === 'NotSupportedError' ? 'Thiết bị hoặc trình duyệt không hỗ trợ khóa ES256 / Face ID.'
      : (e && e.message) || 'Không thực hiện được. Vui lòng dùng mật khẩu.';
    setMsg(msgId, msg, true);
  }
  async function bioRefreshLoginBtn() {
    let show = false;
    try { show = bioSupported() && !!bioLocal() && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()); } catch (e) { show = false; }
    $('bioWrap').classList.toggle('hidden', !show);
  }
  $('bioLoginBtn').addEventListener('click', async () => {
    const loc = bioLocal(); if (!loc) { bioRefreshLoginBtn(); return; }
    setMsg('loginMsg', ''); $('bioLoginBtn').disabled = true;
    try {
      const c = await api('bioChallenge', { purpose: 'login' });
      const cred = await navigator.credentials.get({ publicKey: { challenge: fromB64u(c.challenge), rpId: location.hostname, allowCredentials: [{ type: 'public-key', id: fromB64u(loc.credId) }], userVerification: 'required', timeout: 60000 } });
      const r = await api('bioLogin', { challengeId: c.challengeId, rpId: location.hostname, credentialId: b64u(cred.rawId), clientDataJSON: b64u(cred.response.clientDataJSON), authenticatorData: b64u(cred.response.authenticatorData), signature: b64u(cred.response.signature) });
      Session.set(r.token, r.user); $('password').value = ''; enterApp();
    } catch (e) { bioError(e, 'loginMsg'); }
    $('bioLoginBtn').disabled = false;
  });
  async function openBio() {
    setMsg('bioMsg', ''); $('bioEnableBtn').classList.add('hidden'); $('bioDisableBtn').classList.add('hidden');
    $('bioStatus').textContent = 'Đang kiểm tra…'; openDialog($('bioDialog'));
    if (!bioSupported()) { $('bioStatus').textContent = 'Thiết bị / trình duyệt này không hỗ trợ Face ID hoặc vân tay (cần HTTPS và Safari/Chrome mới).'; return; }
    let enabled = false;
    try { const r = await api('bioList'); const loc = bioLocal(); enabled = !!(loc && r.rows.some(x => x.id === loc.credId)); if (loc && !enabled) bioSave(null); } catch (e) { handleError(e); }
    $('bioStatus').textContent = enabled ? '✅ Đã bật trên thiết bị này.' : 'Chưa bật trên thiết bị này.';
    $('bioEnableBtn').classList.toggle('hidden', enabled); $('bioDisableBtn').classList.toggle('hidden', !enabled);
  }
  $('bioBtn').addEventListener('click', openBio);
  $('bioEnableBtn').addEventListener('click', async () => {
    setMsg('bioMsg', ''); $('bioEnableBtn').disabled = true;
    try {
      const u = Session.user || {}, c = await api('bioRegisterStart');
      const cred = await navigator.credentials.create({ publicKey: {
        rp: { id: location.hostname, name: 'Quản lý thu chi' },
        user: { id: new TextEncoder().encode(u.phone || 'user'), name: u.phone || 'user', displayName: u.name || u.phone || 'Người dùng' },
        challenge: fromB64u(c.challenge), pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
        authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
        attestation: 'none', timeout: 60000
      } });
      const r = await api('bioRegister', { challengeId: c.challengeId, rpId: location.hostname, credentialId: b64u(cred.rawId), clientDataJSON: b64u(cred.response.clientDataJSON), attestationObject: b64u(cred.response.attestationObject), deviceName: bioDevice() });
      bioSave({ credId: r.credentialId, phone: u.phone });
      toast('Đã bật đăng nhập bằng Face ID / vân tay'); closeDialog($('bioDialog'));
    } catch (e) { bioError(e, 'bioMsg'); }
    $('bioEnableBtn').disabled = false;
  });
  $('bioDisableBtn').addEventListener('click', async () => {
    const loc = bioLocal(); setMsg('bioMsg', ''); $('bioDisableBtn').disabled = true;
    try { if (loc) await api('bioRemove', { credentialId: loc.credId }); bioSave(null); toast('Đã tắt Face ID / vân tay trên thiết bị này'); closeDialog($('bioDialog')); }
    catch (e) { bioError(e, 'bioMsg'); }
    $('bioDisableBtn').disabled = false;
  });
  bioRefreshLoginBtn();

  $('loginForm').addEventListener('submit', async ev => {
    ev.preventDefault(); setMsg('loginMsg', '');
    $('loginBtn').disabled = true;
    const r = await guard(() => api('login', { phone: $('phone').value.trim(), password: $('password').value }), 'loginMsg');
    $('loginBtn').disabled = false;
    if (r) { Session.set(r.token, r.user); $('password').value = ''; enterApp(); }
  });
  $('logoutBtn').addEventListener('click', async () => {
    busy(true); try { await api('logout'); } catch (e) { /* bỏ qua */ } busy(false);
    toLogin('');
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Session.token && Session.expired()) toLogin('Phiên đăng nhập 60 phút đã hết. Vui lòng đăng nhập lại.');
  });

  async function checkApi() {
    try {
      const p = await api('ping');
      if (p.apiMajor !== CFG.EXPECTED_API_MAJOR) {
        const w = $('apiWarn'); w.textContent = 'Phiên bản Apps Script (' + p.version + ') chưa khớp giao diện. Hãy dán Code.gs mới và Deploy → New version.'; w.classList.remove('hidden');
      }
    } catch (e) { const w = $('apiWarn'); w.textContent = e.message; w.classList.remove('hidden'); }
  }

  async function start() {
    checkApi();
    if (Session.load()) {
      busy(true);
      try { const r = await api('me'); Session.user = r.user; Session.save(); busy(false); await enterApp(); return; }
      catch (e) { busy(false); if (e.code !== 'AUTH' && e.code !== 'NETWORK' && e.code !== 'MUST_CHANGE') { /* tiếp tục về đăng nhập */ } if (e.code === 'MUST_CHANGE') { await enterApp(); return; } Session.clear(); }
    }
    $('loginView').classList.remove('hidden'); $('appView').classList.add('hidden');
  }
  start();
})();
