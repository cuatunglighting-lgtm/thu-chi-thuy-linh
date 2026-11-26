/* Lớp gọi API tới Apps Script. Mọi lời gọi backend đi qua api(action, params).
 * Dùng Content-Type text/plain để là "simple request" → trình duyệt/iOS Safari không gửi preflight (Apps Script không hỗ trợ CORS preflight).
 */
const Session = {
  KEY: 'tl_session_v6',
  token: '',
  user: null,
  load() {
    try {
      const s = JSON.parse(sessionStorage.getItem(this.KEY) || 'null');
      if (s && s.token) { this.token = s.token; this.user = s.user; }
    } catch (e) { /* Safari chế độ riêng tư có thể chặn storage */ }
  },
  save() {
    try { sessionStorage.setItem(this.KEY, JSON.stringify({ token: this.token, user: this.user })); } catch (e) { /* bỏ qua */ }
  },
  clear() {
    this.token = ''; this.user = null;
    try { sessionStorage.removeItem(this.KEY); } catch (e) { /* bỏ qua */ }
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
  return data;
}

function apiError(message, code) {
  const e = new Error(message);
  e.code = code;
  return e;
}
