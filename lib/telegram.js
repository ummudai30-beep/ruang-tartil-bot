// Pembantu Telegram Bot API (tanpa dependensi tambahan, pakai fetch bawaan Node).
const TOKEN = () => process.env.TELEGRAM_BOT_TOKEN || '';
const CHAT_ID = () => process.env.TELEGRAM_CHAT_ID || '';
const API = () => `https://api.telegram.org/bot${TOKEN()}`;

async function call(method, payload = {}, timeoutMs = 30000) {
  if (!TOKEN()) throw new Error('TELEGRAM_BOT_TOKEN belum diisi.');
  const res = await fetch(`${API()}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(`Telegram ${method} gagal: ${data.description || res.status}`);
  }
  return data.result;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function sendMessage(chatId, text, extra = {}) {
  return call('sendMessage', { chat_id: chatId, text, disable_web_page_preview: true, ...extra });
}

// Kirim foto dari file lokal (multipart) dengan caption dan tombol opsional.
async function sendLocalPhoto(chatId, filePath, caption, replyMarkup) {
  const fs = require('fs');
  const path = require('path');
  const form = new FormData();
  form.append('chat_id', String(chatId));
  if (caption) form.append('caption', String(caption).slice(0, 1024));
  if (replyMarkup) form.append('reply_markup', JSON.stringify(replyMarkup));
  form.append('photo', new Blob([fs.readFileSync(filePath)]), path.basename(filePath));
  const res = await fetch(`${API()}/sendPhoto`, { method: 'POST', body: form });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(`Telegram sendPhoto gagal: ${data.description || res.status}`);
  }
  return data.result;
}

// Kirim video dari file lokal (multipart) dengan caption dan tombol opsional.
async function sendLocalVideo(chatId, filePath, caption, replyMarkup) {
  const fs = require('fs');
  const path = require('path');
  const form = new FormData();
  form.append('chat_id', String(chatId));
  form.append('supports_streaming', 'true');
  if (caption) form.append('caption', String(caption).slice(0, 1024));
  if (replyMarkup) form.append('reply_markup', JSON.stringify(replyMarkup));
  form.append('video', new Blob([fs.readFileSync(filePath)]), path.basename(filePath));
  const res = await fetch(`${API()}/sendVideo`, { method: 'POST', body: form });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(`Telegram sendVideo gagal: ${data.description || res.status}`);
  }
  return data.result;
}

// Kirim file teks (mis. cadangan antrean) ke chat sebagai dokumen.
async function sendDocumentText(chatId, fileName, text, caption = '') {
  const form = new FormData();
  form.append('chat_id', String(chatId));
  if (caption) form.append('caption', String(caption).slice(0, 1024));
  form.append('document', new Blob([String(text)], { type: 'application/json' }), fileName);
  const res = await fetch(`${API()}/sendDocument`, { method: 'POST', body: form });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) {
    throw new Error(`Telegram sendDocument gagal: ${data.description || res.status}`);
  }
  return data.result;
}

// Unduh file (mis. foto) dari Telegram berdasarkan file_id.
async function downloadFile(fileId) {
  const file = await call('getFile', { file_id: fileId });
  if (!file || !file.file_path) throw new Error('Telegram tidak memberi lokasi file.');
  const res = await fetch(`https://api.telegram.org/file/bot${TOKEN()}/${file.file_path}`);
  if (!res.ok) throw new Error(`Gagal mengunduh foto dari Telegram (${res.status}).`);
  return Buffer.from(await res.arrayBuffer());
}

async function editMessageText(chatId, messageId, text, extra = {}) {
  try {
    return await call('editMessageText', { chat_id: chatId, message_id: messageId, text, ...extra });
  } catch (err) {
    console.error('editMessageText:', err.message);
    return null;
  }
}

async function answerCallback(callbackQueryId, text = '') {
  try {
    return await call('answerCallbackQuery', { callback_query_id: callbackQueryId, text });
  } catch (err) {
    console.error('answerCallback:', err.message);
    return null;
  }
}

async function getUpdates(offset, timeout = 50) {
  // Batas waktu HTTP sedikit lebih lama dari long polling Telegram supaya
  // jaringan macet tidak membuat bot diam selamanya.
  return call(
    'getUpdates',
    { offset, timeout, allowed_updates: ['message', 'callback_query'] },
    (timeout + 15) * 1000
  );
}

// Kirim pesan ke chat pemilik bot. Tidak melempar error bila token kosong.
async function notify(text) {
  const chatId = CHAT_ID();
  if (!TOKEN() || !chatId) {
    console.log('[telegram tidak aktif] ' + text);
    return null;
  }
  try {
    return await sendMessage(chatId, text);
  } catch (err) {
    console.error('notify:', err.message);
    return null;
  }
}

module.exports = {
  call,
  sleep,
  sendMessage,
  sendLocalPhoto,
  sendLocalVideo,
  sendDocumentText,
  downloadFile,
  editMessageText,
  answerCallback,
  getUpdates,
  notify,
  CHAT_ID,
};
