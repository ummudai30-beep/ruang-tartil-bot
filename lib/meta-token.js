// Pelacakan umur token Meta (Instagram). Token dari Meta berlaku sekitar 60 hari.
// Tanggal mulai dipakai dicatat di content/settings.json (field meta.tokenSince).
const TOKEN_LIFETIME_DAYS = 60;
const TOKEN_WARN_DAYS = 15;
const DAY_MS = 24 * 3600 * 1000;

function meta(settings) {
  return (settings && settings.meta) || {};
}

function wibDate(now) {
  return new Date(now.getTime() + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

// Hitung umur token dari tanggal yang tercatat.
function tokenStatus(settings, now = new Date()) {
  const since = meta(settings).tokenSince;
  const start = since ? new Date(since) : null;
  if (!start || Number.isNaN(start.getTime())) return { tracked: false };
  const usedDays = Math.max(0, Math.floor((now.getTime() - start.getTime()) / DAY_MS));
  const leftDays = Math.max(0, TOKEN_LIFETIME_DAYS - usedDays);
  return {
    tracked: true,
    since: start,
    usedDays,
    leftDays,
    expiresAt: new Date(start.getTime() + TOKEN_LIFETIME_DAYS * DAY_MS),
    warn: leftDays <= TOKEN_WARN_DAYS,
  };
}

// Catat token baru mulai dipakai sekarang.
function recordTokenStart(settings, now = new Date()) {
  settings.meta = { ...meta(settings), tokenSince: now.toISOString() };
  delete settings.meta.tokenRemindedOn;
  return settings;
}

// Ambil pesan pengingat (sekali sehari) bila token mendekati kedaluwarsa.
// Mengubah settings.meta.tokenRemindedOn; null bila belum waktunya mengingatkan.
function takeTokenReminder(settings, now = new Date()) {
  const st = tokenStatus(settings, now);
  if (!st.tracked || !st.warn) return null;
  const today = wibDate(now);
  if (meta(settings).tokenRemindedOn === today) return null;
  settings.meta = { ...meta(settings), tokenRemindedOn: today };
  const when =
    st.leftDays <= 0
      ? `sudah melewati perkiraan ${TOKEN_LIFETIME_DAYS} hari`
      : `tersisa sekitar ${st.leftDays} hari lagi`;
  return [
    '⚠️ Token Instagram (Meta) mendekati kedaluwarsa.',
    `Tercatat dipakai sejak ${st.since.toISOString().slice(0, 10)}: ${st.usedDays} hari lalu, ${when}.`,
    `Token Meta berlaku sekitar ${TOKEN_LIFETIME_DAYS} hari. Bila sudah kedaluwarsa, postingan gagal terbit (code 190).`,
    '',
    'Cara memperbarui:',
    '1. Buat token baru di Graph API Explorer.',
    '2. Pasang di GitHub Secrets repo: IG_ACCESS_TOKEN (dan FB_PAGE_TOKEN bila dipakai).',
    '3. Kirim /token baru di bot Telegram.',
  ].join('\n');
}

module.exports = {
  TOKEN_LIFETIME_DAYS,
  TOKEN_WARN_DAYS,
  tokenStatus,
  recordTokenStart,
  takeTokenReminder,
};
