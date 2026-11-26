/* Logic giao diện. Không chứa nghiệp vụ: mọi tính toán/kiểm tra quyền nằm ở Apps Script (Code.gs).
 * Dữ liệu người dùng luôn được render bằng textContent (không dùng innerHTML) để chống XSS.
 */
(function () {
  'use strict';

  const $ = id => document.getElementById(id);
  const money = n => new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND', maximumFractionDigits: 0 }).format(Number(n || 0));
  const pad = n => (n < 10 ? '0' : '') + n;
  const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const today = () => ymd(new Date());
  const monthStart = () => { const d = new Date(); return ymd(new Date(d.getFullYear(), d.getMonth(), 1)); };
  const vnDate = s => { const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})$/); return m ? m[3] + '/' + m[2] + '/' + m[1] : String(s || ''); };

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  const state = { txType: 'THU', historyType: 'THU', historyOffset: 0, meta: null, tab: 'home', forcePassword: false, custReq: 0 };
  const PAGE = 30;

  /* ---------- Tiện ích giao diện ---------- */
  let toastTimer;
  function toast(msg, isError) {
    const t = $('toast');
    t.textContent = msg;
    t.classList.toggle('error', !!isError);
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), isError ? 4500 : 2500);
  }
  function setMsg(id, text, isError) {
    const m = $(id);
    m.textContent = text || '';
    m.classList.toggle('error', !!isError);
  }
  let busyCount = 0;
  function busy(on) {
    busyCount = Math.max(0, busyCount + (on ? 1 : -1));
    $('busy').classList.toggle('hidden', busyCount === 0);
  }
  // Bọc hành động: hiện vòng xoay, bắt lỗi chung, xử lý hết phiên.
  async function guard(fn, opts) {
    const o = opts || {};
    if (!o.silent) busy(true);
    try { return await fn(); }
    catch (e) { handleError(e, o.msgId); }
    finally { if (!o.silent) busy(false); }
  }
  function handleError(e, msgId) {
    if (e.code === 'AUTH') { toLogin(e.message); return; }
    if (e.code === 'MUST_CHANGE') { openPassword(true); return; }
    if (msgId) setMsg(msgId, e.message, true); else toast(e.message, true);
  }
  function showInfo(title, body) {
    $('infoTitle').textContent = title;
    $('infoBody').textContent = body;
    $('infoDialog').showModal();
  }
  function fillSelect(sel, items, keep) {
    const cur = keep ? sel.value : '';
    sel.replaceChildren(...items.map(x => new Option(x, x)));
    if (cur && items.indexOf(cur) >= 0) sel.value = cur;
  }
  function parseAmount(v) { return Number(String(v || '').replace(/\D/g, '')) || 0; }
  function bindAmount(input) {
    input.addEventListener('input', () => {
      const n = String(input.value).replace(/\D/g, '').slice(0, 15);
      input.value = n ? new Intl.NumberFormat('vi-VN').format(Number(n)) : '';
    });
  }
  function debounce(fn, ms) { let t; return function () { clearTimeout(t); const a = arguments; t = setTimeout(() => fn.apply(null, a), ms); }; }

  /* ---------- Điều hướng ---------- */
  const SUBPAGES = { customers: 'more', users: 'more' };
  function showTab(name) {
    state.tab = name;
    document.querySelectorAll('.tab-panel').forEach(p => p.classList.add('hidden'));
    $('tab-' + name).classList.remove('hidden');
    const active = SUBPAGES[name] || name;
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === active));
    window.scrollTo(0, 0);
    if (name === 'home') guard(refreshDashboard);
    if (name === 'history') { state.historyOffset = 0; guard(loadHistory); }
    if (name === 'customers') { $('customerFilter').value = ''; guard(() => loadCustomers(true)); }
    if (name === 'users') guard(loadUsers);
  }
  document.querySelectorAll('.tab').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));
  document.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => showTab(b.dataset.open)));
  document.querySelectorAll('[data-goto]').forEach(b => b.addEventListener('click', () => {
    if (b.dataset.type) setTxType(b.dataset.type);
    showTab(b.dataset.goto);
  }));
  document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => b.closest('dialog').close()));

  /* ---------- Nút con mắt hiện/ẩn mật khẩu ---------- */
  function hidePasswords() {
    document.querySelectorAll('[data-eye]').forEach(b => {
      const i = b.parentElement.querySelector('input');
      i.type = 'password';
      b.setAttribute('aria-pressed', 'false');
      b.setAttribute('aria-label', 'Hiện mật khẩu');
    });
  }
  document.querySelectorAll('[data-eye]').forEach(b => b.addEventListener('click', () => {
    const i = b.parentElement.querySelector('input'), show = i.type === 'password';
    i.type = show ? 'text' : 'password';
    b.setAttribute('aria-pressed', String(show));
    b.setAttribute('aria-label', show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu');
    i.focus();
  }));

  /* ---------- Đăng nhập / phiên ---------- */
  function toLogin(message) {
    hidePasswords();
    Session.clear();
    document.querySelectorAll('dialog[open]').forEach(d => d.close());
    $('appView').classList.add('hidden');
    $('loginView').classList.remove('hidden');
    $('password').value = '';
    setMsg('loginMsg', message || '', !!message);
  }

  async function enterApp() {
    const u = Session.user;
    $('loginView').classList.add('hidden');
    $('appView').classList.remove('hidden');
    $('userName').textContent = u.name || u.phone;
    $('helloName').textContent = u.name || u.phone;
    $('userRole').textContent = u.role === 'ADMIN' ? 'Quản trị' : 'Nhân viên';
    document.querySelectorAll('.admin-only').forEach(x => x.classList.toggle('hidden', u.role !== 'ADMIN'));
    $('txDate').value = today();
    if (u.mustChange) { openPassword(true); return; }
    await loadMeta();
    showTab('home');
  }

  $('loginForm').addEventListener('submit', e => {
    e.preventDefault();
    setMsg('loginMsg', 'Đang đăng nhập...');
    $('loginBtn').disabled = true;
    guard(async () => {
      const r = await api('login', { phone: $('phone').value, password: $('password').value });
      Session.token = r.token; Session.user = r.user; Session.save();
      setMsg('loginMsg', '');
      await enterApp();
    }, { msgId: 'loginMsg' }).finally(() => { $('loginBtn').disabled = false; });
  });

  $('logoutBtn').addEventListener('click', () => {
    guard(async () => { try { await api('logout'); } catch (e) { /* vẫn đăng xuất cục bộ */ } toLogin(''); });
  });

  /* ---------- Danh mục ---------- */
  async function loadMeta() {
    if (state.meta) return;
    const m = await api('meta');
    state.meta = m;
    fillSelect($('method'), m.methods);
    fillSelect($('editMethod'), m.methods);
    setTxType(state.txType);
  }
  function groupsFor(type) { return type === 'THU' ? state.meta.groupsThu : state.meta.groupsChi; }
  function setTxType(type) {
    state.txType = type;
    document.querySelectorAll('[data-txtype]').forEach(b => b.classList.toggle('active', b.dataset.txtype === type));
    if (state.meta) fillSelect($('group'), groupsFor(type));
  }
  document.querySelectorAll('[data-txtype]').forEach(b => b.addEventListener('click', () => setTxType(b.dataset.txtype)));

  /* ---------- Tổng quan ---------- */
  $('dateFrom').value = monthStart();
  $('dateTo').value = today();
  $('reportYear').value = new Date().getFullYear();
  for (let i = 1; i <= 12; i++) $('reportMonth').add(new Option('Tháng ' + i, String(i)));
  $('reportMonth').value = String(new Date().getMonth() + 1);

  async function refreshDashboard() {
    const d = await api('dashboard', { start: $('dateFrom').value, end: $('dateTo').value });
    $('totalThu').textContent = money(d.thu);
    $('totalChi').textContent = money(d.chi);
    $('balance').textContent = money(d.balance);
    $('countThu').textContent = d.countThu + ' giao dịch';
    $('countChi').textContent = d.countChi + ' giao dịch';
  }
  $('refreshBtn').addEventListener('click', () => guard(refreshDashboard));

  /* ---------- Chọn khách hàng & ghi giao dịch ---------- */
  bindAmount($('amount'));
  bindAmount($('editAmount'));

  const searchCustomers = debounce(async () => {
    const q = $('customerSearch').value.trim(), box = $('customerResults');
    $('customerId').value = '';
    $('selectedCustomer').textContent = 'Chưa chọn khách hàng';
    box.replaceChildren();
    if (!q) { box.classList.add('hidden'); return; }
    const req = ++state.custReq;
    try {
      const r = await api('searchCustomers', { query: q, limit: 15 });
      if (req !== state.custReq) return; // bỏ kết quả cũ
      if (!r.rows.length) box.append(el('div', '', 'Không tìm thấy khách hàng'));
      r.rows.forEach(c => {
        const b = el('button');
        b.type = 'button';
        b.append(el('b', '', c.name), el('small', '', c.phone));
        b.addEventListener('click', () => pickCustomer(c));
        box.append(b);
      });
      box.classList.remove('hidden');
    } catch (e) { handleError(e); }
  }, 300);
  $('customerSearch').addEventListener('input', searchCustomers);

  function pickCustomer(c) {
    $('customerId').value = c.id;
    $('customerSearch').value = c.name + ' – ' + c.phone;
    $('selectedCustomer').textContent = 'Đã chọn: ' + c.name + ' (' + c.phone + ')';
    $('customerResults').classList.add('hidden');
  }

  $('txForm').addEventListener('submit', e => {
    e.preventDefault();
    if (!$('customerId').value) { setMsg('txMsg', 'Bắt buộc chọn khách hàng từ danh sách.', true); return; }
    const amount = parseAmount($('amount').value);
    if (amount <= 0) { setMsg('txMsg', 'Số tiền phải lớn hơn 0.', true); return; }
    setMsg('txMsg', '');
    guard(async () => {
      const r = await api('createTransaction', {
        type: state.txType, date: $('txDate').value, customerId: $('customerId').value, purpose: $('purpose').value,
        group: $('group').value, amount: amount, method: $('method').value, note: $('note').value
      });
      setMsg('txMsg', 'Đã lưu giao dịch ' + r.id);
      toast('Đã lưu giao dịch');
      ['purpose', 'amount', 'note'].forEach(id => { $(id).value = ''; });
    }, { msgId: 'txMsg' });
  });

  /* ---------- Thêm khách hàng ---------- */
  function openCustomerDialog() { setMsg('customerMsg', ''); $('customerDialog').showModal(); }
  $('quickCustomer').addEventListener('click', openCustomerDialog);
  $('addCustomer').addEventListener('click', openCustomerDialog);
  $('customerForm').addEventListener('submit', e => {
    e.preventDefault();
    guard(async () => {
      const r = await api('createCustomer', { name: $('newName').value, phone: $('newPhone').value, address: $('newAddress').value, note: $('newNote').value });
      $('customerForm').reset();
      $('customerDialog').close();
      toast('Đã thêm khách hàng');
      if (state.tab === 'add') pickCustomer(r.customer);
      if (state.tab === 'customers') await loadCustomers(true);
    }, { msgId: 'customerMsg' });
  });

  /* ---------- Lịch sử ---------- */
  document.querySelectorAll('[data-history]').forEach(b => b.addEventListener('click', () => {
    state.historyType = b.dataset.history;
    state.historyOffset = 0;
    document.querySelectorAll('[data-history]').forEach(x => x.classList.toggle('active', x === b));
    guard(loadHistory);
  }));
  $('moreBtn').addEventListener('click', () => { state.historyOffset += PAGE; guard(loadHistory); });

  async function loadHistory() {
    const r = await api('listTransactions', { type: state.historyType, start: $('dateFrom').value, end: $('dateTo').value, limit: PAGE, offset: state.historyOffset });
    const list = $('historyList');
    if (state.historyOffset === 0) list.replaceChildren();
    $('historySummary').textContent = r.activeCount + ' giao dịch hiệu lực · Tổng ' + money(r.totalAmount) + ' (' + vnDate($('dateFrom').value) + ' – ' + vnDate($('dateTo').value) + ')';
    const isAdmin = Session.user.role === 'ADMIN';
    r.rows.forEach(x => {
      const cancelled = x.status === 'Đã hủy';
      const node = el(isAdmin && !cancelled ? 'button' : 'div', 'item' + (cancelled ? ' cancelled' : ''));
      if (node.tagName === 'BUTTON') { node.type = 'button'; node.addEventListener('click', () => openEdit(x)); }
      const top = el('div', 'top');
      top.append(el('span', 'name', x.customer), el('span', 'amt ' + state.historyType.toLowerCase(), money(x.amount)));
      node.append(top, el('div', 'sub', x.purpose + (x.group ? ' · ' + x.group : '')), el('div', 'sub', vnDate(x.date) + ' · ' + x.method + (x.phone ? ' · ' + x.phone : '')));
      if (cancelled) node.append(el('span', 'badge warn', 'Đã hủy'));
      list.append(node);
    });
    if (!r.totalCount) {
      const e = el('div', 'empty');
      const img = el('img'); img.src = 'assets/images/illustrations/empty-state.svg'; img.alt = '';
      e.append(img, el('div', '', 'Chưa có giao dịch trong khoảng này'));
      list.replaceChildren(e);
    }
    $('moreBtn').classList.toggle('hidden', !r.hasMore);
  }

  /* ---------- Sửa / hủy giao dịch (ADMIN) ---------- */
  function openEdit(x) {
    $('editId').value = x.id;
    $('editType').value = state.historyType;
    $('editDate').value = x.date;
    $('editPurpose').value = x.purpose;
    fillSelect($('editGroup'), groupsFor(state.historyType));
    if (x.group && groupsFor(state.historyType).indexOf(x.group) < 0) $('editGroup').add(new Option(x.group, x.group));
    $('editGroup').value = x.group;
    if (x.method && state.meta.methods.indexOf(x.method) < 0) $('editMethod').add(new Option(x.method, x.method));
    $('editMethod').value = x.method;
    $('editAmount').value = new Intl.NumberFormat('vi-VN').format(x.amount);
    $('editNote').value = x.note;
    setMsg('editMsg', '');
    $('editDialog').showModal();
  }
  $('editForm').addEventListener('submit', e => {
    e.preventDefault();
    guard(async () => {
      await api('updateTransaction', {
        type: $('editType').value, id: $('editId').value, date: $('editDate').value, purpose: $('editPurpose').value,
        group: $('editGroup').value, amount: parseAmount($('editAmount').value), method: $('editMethod').value, note: $('editNote').value
      });
      $('editDialog').close();
      toast('Đã cập nhật giao dịch');
      await loadHistory();
    }, { msgId: 'editMsg' });
  });
  $('cancelTxBtn').addEventListener('click', () => {
    const reason = window.prompt('Lý do hủy giao dịch (giao dịch hủy không thể khôi phục):', '');
    if (reason === null) return;
    guard(async () => {
      await api('cancelTransaction', { type: $('editType').value, id: $('editId').value, reason: reason });
      $('editDialog').close();
      toast('Đã hủy giao dịch');
      state.historyOffset = 0;
      await loadHistory();
    }, { msgId: 'editMsg' });
  });

  /* ---------- Báo cáo ---------- */
  function syncPeriodFields() {
    const p = $('reportPeriod').value;
    $('monthWrap').classList.toggle('hidden', p !== 'THANG');
    $('quarterWrap').classList.toggle('hidden', p !== 'QUY');
  }
  $('reportPeriod').addEventListener('change', syncPeriodFields);
  syncPeriodFields();

  function reportParams() {
    return { type: $('reportType').value, period: $('reportPeriod').value, year: $('reportYear').value, month: $('reportMonth').value, quarter: $('reportQuarter').value };
  }
  async function runReport() {
    const r = await api('report', reportParams());
    const box = $('reportResult');
    box.classList.remove('hidden');
    box.replaceChildren(el('b', '', r.type + ' – ' + r.label), el('div', 'total', money(r.total)), el('p', 'muted small', r.count + ' giao dịch hiệu lực (không gồm giao dịch đã hủy)'));
    const list = el('div', 'list');
    r.rows.slice(0, 50).forEach(x => {
      const it = el('div', 'item'), top = el('div', 'top');
      top.append(el('span', 'name', x.customer), el('span', 'amt ' + r.type.toLowerCase(), money(x.amount)));
      it.append(top, el('div', 'sub', vnDate(x.date) + ' · ' + x.purpose));
      list.append(it);
    });
    box.append(list);
    if (r.rows.length > 50) box.append(el('p', 'muted small center', 'Hiển thị 50/' + r.rows.length + ' dòng đầu. Tải PDF/Excel để xem đầy đủ.'));
  }
  $('runReport').addEventListener('click', () => guard(runReport));

  function download(name, mime, b64) {
    const bin = atob(b64), bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
  function exportFile(format) {
    guard(async () => {
      await runReport();
      const f = await api('exportReport', Object.assign(reportParams(), { format: format }), { timeout: window.APP_CONFIG.EXPORT_TIMEOUT_MS });
      download(f.name, f.mime, f.base64);
      toast('Đã tạo file ' + f.name);
    });
  }
  $('exportPdf').addEventListener('click', () => exportFile('PDF'));
  $('exportXlsx').addEventListener('click', () => exportFile('XLSX'));

  /* ---------- Danh sách khách hàng ---------- */
  let custOffset = 0;
  async function loadCustomers(reset) {
    if (reset) custOffset = 0;
    const r = await api('listCustomers', { query: $('customerFilter').value, offset: custOffset, limit: 50 });
    const list = $('customerList');
    if (reset) list.replaceChildren();
    r.rows.forEach(c => {
      const it = el('div', 'item');
      it.append(el('div', 'name', c.name), el('div', 'sub', c.phone + (c.address ? ' · ' + c.address : '')), el('div', 'sub', c.id));
      list.append(it);
    });
    if (reset && !r.rows.length) list.append(el('div', 'empty', 'Chưa có khách hàng'));
    $('moreCustomers').classList.toggle('hidden', !r.hasMore);
    custOffset += r.rows.length;
  }
  $('customerFilter').addEventListener('input', debounce(() => guard(() => loadCustomers(true), { silent: true }), 300));
  $('moreCustomers').addEventListener('click', () => guard(() => loadCustomers(false)));

  /* ---------- Tài khoản (ADMIN) ---------- */
  async function loadUsers() {
    const r = await api('adminListUsers');
    const list = $('userList');
    list.replaceChildren();
    r.rows.forEach(u => {
      const it = el('div', 'item'), top = el('div', 'top');
      top.append(el('span', 'name', u.name || u.phone), el('span', 'badge' + (u.status === 'ACTIVE' ? '' : ' warn'), u.status === 'ACTIVE' ? u.role : 'ĐÃ KHÓA'));
      const acts = el('div', 'row2');
      const lock = el('button', 'btn outline small', u.status === 'ACTIVE' ? 'Khóa' : 'Mở khóa');
      lock.type = 'button';
      lock.addEventListener('click', () => guard(async () => { await api('adminSetUser', { phone: u.phone, status: u.status === 'ACTIVE' ? 'LOCKED' : 'ACTIVE' }); await loadUsers(); }));
      const reset = el('button', 'btn outline small', 'Đặt lại mật khẩu');
      reset.type = 'button';
      reset.addEventListener('click', () => {
        if (!window.confirm('Đặt lại mật khẩu cho ' + (u.name || u.phone) + '?')) return;
        guard(async () => { const r2 = await api('adminResetPassword', { phone: u.phone }); showInfo('Mật khẩu tạm', u.phone + ' → ' + r2.tempPassword + '\nHãy gửi riêng cho người dùng; họ phải đổi ở lần đăng nhập đầu.'); });
      });
      acts.append(lock, reset);
      it.append(top, el('div', 'sub', u.phone + (u.mustChange ? ' · chờ đổi mật khẩu' : '')), acts);
      list.append(it);
    });
  }
  $('addUser').addEventListener('click', () => { setMsg('userMsg', ''); $('userDialog').showModal(); });
  $('userForm').addEventListener('submit', e => {
    e.preventDefault();
    guard(async () => {
      const r = await api('adminCreateUser', { phone: $('uPhone').value, name: $('uName').value, role: $('uRole').value });
      $('userDialog').close();
      $('userForm').reset();
      showInfo('Tài khoản đã tạo', 'Mật khẩu tạm: ' + r.tempPassword + '\nChỉ hiển thị một lần. Người dùng sẽ phải đổi mật khẩu khi đăng nhập lần đầu.');
      await loadUsers();
    }, { msgId: 'userMsg' });
  });

  /* ---------- Đổi mật khẩu ---------- */
  function openPassword(forced) {
    state.forcePassword = !!forced;
    $('passwordForced').classList.toggle('hidden', !forced);
    $('passwordCancel').classList.toggle('hidden', !!forced);
    $('passwordTitle').textContent = forced ? 'Đổi mật khẩu bắt buộc' : 'Đổi mật khẩu';
    setMsg('passwordMsg', '');
    if (!$('passwordDialog').open) $('passwordDialog').showModal();
  }
  $('changePwBtn').addEventListener('click', () => openPassword(false));
  $('passwordDialog').addEventListener('cancel', e => { if (state.forcePassword) e.preventDefault(); });
  $('passwordForm').addEventListener('submit', e => {
    e.preventDefault();
    guard(async () => {
      await api('changePassword', { oldPassword: $('oldPassword').value, newPassword: $('newPasswordInput').value });
      Session.user.mustChange = false; Session.save();
      state.forcePassword = false;
      $('passwordForm').reset();
      hidePasswords();
      $('passwordDialog').close();
      toast('Đã đổi mật khẩu');
      await enterApp();
    }, { msgId: 'passwordMsg' });
  });

  /* ---------- Khởi động ---------- */
  async function checkApi() {
    const cfg = window.APP_CONFIG, warn = $('apiWarn');
    if (!cfg.API_URL) { warn.textContent = 'Chưa cấu hình API_URL trong assets/js/config.js.'; warn.classList.remove('hidden'); return; }
    try {
      const p = await api('ping');
      $('versionInfo').textContent = 'Giao diện ' + cfg.FRONTEND_VERSION + ' · Máy chủ ' + p.version;
      if (p.apiMajor !== cfg.EXPECTED_API_MAJOR) {
        warn.textContent = 'Phiên bản giao diện (' + cfg.FRONTEND_VERSION + ') không khớp máy chủ (' + p.version + '). Hãy cập nhật cả GitHub và Apps Script.';
        warn.classList.remove('hidden');
      }
    } catch (e) { warn.textContent = e.message; warn.classList.remove('hidden'); }
  }

  async function start() {
    Session.load();
    checkApi();
    if (!Session.token) return;
    busy(true);
    try {
      const r = await api('me');
      Session.user = r.user; Session.save();
      await enterApp();
    } catch (e) { toLogin(''); }
    finally { busy(false); }
  }
  start();

})();
