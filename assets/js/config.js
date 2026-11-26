/* Cấu hình duy nhất cần sửa khi triển khai.
 * API_URL: dán URL Web App của Apps Script (kết thúc bằng /exec) sau khi Deploy.
 * Không đưa mật khẩu, token hay Spreadsheet ID vào file này (repository có thể công khai).
 */
window.APP_CONFIG = {
  API_URL: 'https://script.google.com/macros/s/AKfycbz6QJah87UWPy01pt4TWp8ooLkvQiopG-_Er3sFoLeY23CHlunI8G9SPMKDZ4OZY5_B0w/exec',
  EXPECTED_API_MAJOR: 6,  // phải khớp apiMajor mà Code.gs trả về từ action "ping"
  FRONTEND_VERSION: '6.0.1',
  REQUEST_TIMEOUT_MS: 45000,
  EXPORT_TIMEOUT_MS: 120000
};
