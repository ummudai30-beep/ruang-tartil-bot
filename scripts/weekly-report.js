// Laporan ringkas mingguan ke Telegram (dipanggil workflow penjadwal).
// Dikirim sekali seminggu: pada putaran pertama di minggu baru (Senin–Minggu WIB).
// Penanda minggu terakhir disimpan di content/settings.json (meta.weeklyReportWeek).
const { loadQueue, loadSettings, saveSettings, wibDateKey } = require('../lib/common');
const { tokenStatus } = require('../lib/meta-token');
const telegram = require('../lib/telegram');

const DAY_MS = 24 * 3600 * 1000;

// Kunci minggu = tanggal Senin (WIB) dari minggu berjalan, format YYYY-MM-DD.
function weekKey(now = new Date()) {
  const key = wibDateKey(now);
  const [y, m, d] = key.split('-').map(Number);
  const utc = Date.UTC(y, m - 1, d);
  const offset = (new Date(utc).getUTCDay() + 6) % 7; // Senin = 0
  return new Date(utc - offset * DAY_MS).toISOString().slice(0, 10);
}

function formatDay(value) {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '-';
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

function itemPublishedAt(item) {
  return item.publishedAt || (item.published && item.published.feed && item.published.feed.at) || '';
}

// Susun teks laporan dari antrean dan pengaturan. Dapat diuji dengan data tiruan.
function buildReport(queue, settings, now = new Date()) {
  const items = (queue && queue.items) || [];
  const from = now.getTime() - 7 * DAY_MS;
  const inPeriod = (value) => {
    const t = value ? new Date(value).getTime() : NaN;
    return !Number.isNaN(t) && t >= from && t <= now.getTime();
  };

  const published = items.filter(
    (i) => (i.status === 'published' || i.publishedAt) && inPeriod(itemPublishedAt(i))
  );
  const failed = items.filter((i) => i.status === 'failed' && inPeriod(i.failedAt || i.lastAttemptAt));
  const waiting = items.filter((i) => i.status === 'review');

  const themeCount = new Map();
  for (const item of published) {
    const name = item.category || 'Tanpa tema';
    themeCount.set(name, (themeCount.get(name) || 0) + 1);
  }
  const themes = [...themeCount.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([name, n]) => `${name} (${n})`);

  const st = tokenStatus(settings, now);
  let tokenLine;
  if (!st.tracked) tokenLine = 'belum tercatat (kirim /token baru setelah memasang token)';
  else if (st.leftDays <= 0) tokenLine = `habis (perkiraan habis ${formatDay(st.expiresAt)})`;
  else tokenLine = `${st.leftDays} hari lagi (perkiraan habis ${formatDay(st.expiresAt)})`;

  const lines = [
    '📊 Laporan Mingguan Ruang Tartil',
    `Periode: ${formatDay(new Date(from))} – ${formatDay(now)}`,
    '',
    `✅ Konten terbit: ${published.length}`,
    `❌ Konten gagal terbit: ${failed.length}`,
    `⏳ Menunggu persetujuan: ${waiting.length}`,
    `🎨 Tema terpakai: ${themes.length ? themes.join(', ') : 'belum ada'}`,
    `🔑 Sisa umur token Instagram: ${tokenLine}`,
  ];
  if (failed.length) {
    lines.push('', 'Konten gagal:', ...failed.slice(0, 5).map((i) => `- ${i.title || i.id} (${i.id})`));
    if (failed.length > 5) lines.push(`- dan ${failed.length - 5} lainnya`);
  }
  return lines.join('\n');
}

async function main() {
  const now = new Date();
  const settings = loadSettings();
  settings.meta = settings.meta || {};
  const key = weekKey(now);
  if (settings.meta.weeklyReportWeek === key) {
    console.log(`Laporan mingguan minggu ${key} sudah dikirim.`);
    return;
  }
  const queue = loadQueue();
  const text = buildReport(queue, settings, now);
  const sent = await telegram.notify(text);
  if (!sent) {
    console.log('Laporan mingguan belum terkirim (Telegram tidak aktif atau gagal). Dicoba lagi di putaran berikutnya.');
    return;
  }
  settings.meta.weeklyReportWeek = key;
  saveSettings(settings);
  console.log(text);
}

if (require.main === module) {
  main().catch((err) => {
    console.error('GAGAL laporan mingguan:', err.message);
    process.exit(1);
  });
}

module.exports = { weekKey, buildReport };
