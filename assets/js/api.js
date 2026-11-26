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

async function api(action, params, opts) {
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
