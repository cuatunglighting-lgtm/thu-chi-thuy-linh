/* Lớp gọi API tới Apps Script. Mọi lời gọi backend đi qua api(action, params).
 * Dùng Content-Type text/plain để là "simple request" → trình duyệt/iOS Safari không gửi preflight (Apps Script không hỗ trợ CORS preflight).
 *
 * Phiên đăng nhập lưu trong localStorage kèm hạn dùng (mặc định 60 phút, tự gia hạn sau mỗi thao tác thành công),
 * nên đóng trang/ứng dụng rồi mở lại trong 60 phút vẫn không phải đăng nhập lại. Máy chủ cũng giữ phiên 60 phút.
 */
const Session = {
  KEY: 'tl_session_v7',
  token: '',
  user: null,
  exp: 0,
  ms() { return (window.APP_CONFIG.SESSION_MINUTES || 60) * 60 * 1000; },
  load() {
    try {
      const s = JSON.parse(localStorage.getItem(this.KEY) || 'null');
      if (s && s.token && s.exp > Date.now()) { this.token = s.token; this.user = s.user; this.exp = s.exp; return true; }
      localStorage.removeItem(this.KEY);
    } catch (e) { /* trình duyệt chặn storage */ }
    return false;
  },
  set(token, user) { this.token = token; this.user = user; this.touch(); },
  touch() {
    if (!this.token) return;
    this.exp = Date.now() + this.ms();
    this.save();
  },
  save() {
    try { localStorage.setItem(this.KEY, JSON.stringify({ token: this.token, user: this.user, exp: this.exp })); } catch (e) { /* bỏ qua */ }
  },
  expired() { return !!this.token && this.exp <= Date.now(); },
  clear() {
    this.token = ''; this.user = null; this.exp = 0;
    try { localStorage.removeItem(this.KEY); } catch (e) { /* bỏ qua */ }
  }
};

// Máy chủ Apps Script đôi khi "ngủ" nên lần gọi đầu hay lỗi mạng/quá hạn: tự thử lại một lần cho các thao tác đọc và đăng nhập (ghi đã có Outbox + chống trùng).
async function api(action, params, opts) {
  try { return await apiOnce(action, params, opts); } catch (e) {
    if (e && e.code === 'NETWORK' && !Outbox.WRITES.has(action) && !(opts && opts.noRetry)) {
      await new Promise(r => setTimeout(r, 700));
      return apiOnce(action, params, opts);
    }
    throw e;
  }
}

async function apiOnce(action, params, opts) {
  // Đọc dữ liệu luôn đợi các khoản đang lưu nền xong để không thấy số liệu cũ.
  if (!Outbox.WRITES.has(action) && Outbox.running && !(opts && opts.nowait)) { try { await Outbox.running; } catch (e) { /* bỏ qua */ } }
  const cfg = window.APP_CONFIG;
  if (!cfg.API_URL) throw apiError('Chưa cấu hình API_URL trong assets/js/config.js.', 'CONFIG');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), (opts && opts.timeout) || cfg.REQUEST_TIMEOUT_MS);
  let res;
  try {
    res = await fetch(cfg.API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: action, token: Session.token, params: params || {} }),
      redirect: 'follow',
      credentials: 'omit',
      signal: ctrl.signal
    });
  } catch (e) {
    throw apiError(e.name === 'AbortError' ? 'Máy chủ phản hồi quá lâu. Vui lòng thử lại.' : 'Không kết nối được máy chủ. Kiểm tra mạng và API_URL.', 'NETWORK');
  } finally { clearTimeout(timer); }
  let data;
  try { data = await res.json(); } catch (e) {
    throw apiError('Máy chủ trả về dữ liệu không hợp lệ. Kiểm tra Apps Script đã Deploy với quyền "Anyone".', 'BAD_RESPONSE');
  }
  if (!data || data.ok !== true) throw apiError((data && data.error) || 'Lỗi không xác định.', (data && data.code) || 'ERROR');
  if (action !== 'login' && action !== 'ping') Session.touch(); // gia hạn phiên theo hoạt động
  return data;
}

function apiError(message, code) {
  const e = new Error(message);
  e.code = code;
  return e;
}

/* Hàng đợi lưu nền: bấm Lưu là xong ngay (một chạm), dữ liệu được gửi lên máy chủ ngay phía sau.
 * Mỗi khoản có requestId nên gửi lại khi mạng chập chờn không bao giờ bị ghi trùng. Chưa gửi được thì giữ lại trong máy và tự gửi lại. */
const Outbox = {
  KEY: 'tl_outbox_v1',
  WRITES: new Set(['createTransaction', 'createFamily']),
  running: null,
  timer: 0,
  list() { try { return JSON.parse(localStorage.getItem(this.KEY) || '[]'); } catch (e) { return []; } },
  store(l) { try { localStorage.setItem(this.KEY, JSON.stringify(l)); } catch (e) { /* bỏ qua */ } this.badge(l.length); },
  badge(n) {
    const b = document.getElementById('syncBadge');
    if (!b) return;
    b.textContent = n ? '⏳ Đang lưu ' + n + ' khoản…' : '';
    b.classList.toggle('hidden', !n);
  },
  uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 10); },
  add(action, params, onFail) {
    const l = this.list();
    l.push({ action: action, params: Object.assign({ requestId: this.uid() }, params) });
    this.store(l);
    this.onFail = onFail || this.onFail;
    this.kick();
  },
  kick() {
    if (this.running || !Session.token || !this.list().length) return;
    this.running = this.run().finally(() => { this.running = null; });
  },
  async run() {
    clearTimeout(this.timer);
    for (;;) {
      const l = this.list();
      if (!l.length) break;
      const j = l[0];
      try {
        await api(j.action, j.params, { timeout: 60000 });
        this.store(this.list().slice(1));
        if (this.onDone) this.onDone(j);
      } catch (e) {
        if (e.code === 'NETWORK' || e.code === 'BAD_RESPONSE' || e.code === 'AUTH') {
          this.timer = setTimeout(() => this.kick(), 6000); // giữ lại và thử lại
          if (e.code === 'AUTH' && this.onAuth) this.onAuth(e);
          break;
        }
        this.store(this.list().slice(1)); // lỗi nghiệp vụ: bỏ khoản này và báo cho người dùng
        if (this.onFail) this.onFail(e, j);
      }
    }
  }
};
window.addEventListener('online', () => Outbox.kick());
document.addEventListener('visibilitychange', () => { if (!document.hidden) Outbox.kick(); });
