// Fungsi bersama: baca/tulis data, caption, jadwal, format waktu WIB.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const QUEUE_FILE = path.join(ROOT, 'content', 'queue.json');
const POSTS_FILE = path.join(ROOT, 'content', 'posts.json');
const SETTINGS_FILE = path.join(ROOT, 'content', 'settings.json');

const MODES = {
  single: 'Satu gambar biasa',
  carousel: 'Carousel (beberapa slide dalam satu postingan)',
  motion: 'Motion (video pendek 5 detik tanpa suara)',
  cerita: 'Motion cerita (video ±15 detik dengan narasi suara)',
  acak: 'Acak (campur semua mode)',
};

const CONCRETE_MODES = ['single', 'carousel', 'motion', 'cerita'];

function normalizeMode(value) {
  const v = String(value || '').trim().toLowerCase();
  if (v === 'carousel' || v === 'crousel' || v === 'slide') return 'carousel';
  if (v === 'cerita' || v === 'story' || v === 'narasi') return 'cerita';
  if (v === 'motion') return 'motion';
  return 'single';
}

// Pilihan mode untuk pengaturan: boleh "acak" (mode dipilih acak per konten).
function normalizeModeChoice(value) {
  const v = String(value || '').trim().toLowerCase();
  if (v === 'acak' || v === 'random' || v === 'otomatis') return 'acak';
  return normalizeMode(v);
}

function randomMode(rnd = Math.random) {
  return CONCRETE_MODES[Math.floor(rnd() * CONCRETE_MODES.length) % CONCRETE_MODES.length];
}

function loadSettings() {
  if (!fs.existsSync(SETTINGS_FILE)) return { mode: 'single' };
  try {
    const data = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
    return { ...data, mode: normalizeModeChoice(data.mode) };
  } catch {
    return { mode: 'single' };
  }
}

function saveSettings(settings) {
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify({ ...settings, mode: normalizeModeChoice(settings.mode) }, null, 2) + '\n');
}

// Persetujuan otomatis: konten yang selesai dirender langsung dijadwalkan
// tanpa perlu menekan tombol Setujui di Telegram. Bawaan: mati.
function autoApproveEnabled(settings = loadSettings()) {
  return settings.autoApprove === true;
}

// Batas harian dan jam tenang untuk persetujuan otomatis.
// dailyMax: jumlah maksimal konten yang disetujui otomatis per hari (WIB).
// quietStart dan quietEnd: menit dari tengah malam WIB. Rentang boleh melewati
// tengah malam (mis. 22.00–06.00). Nilai sama = jam tenang mati.
const AUTO_LIMIT_DEFAULT = { dailyMax: 4, quietStart: 22 * 60, quietEnd: 6 * 60 };

function normalizeAutoLimit(settings = loadSettings()) {
  const src = (settings && settings.autoLimit) || {};
  const max = Number(src.dailyMax);
  const start = Number(src.quietStart);
  const end = Number(src.quietEnd);
  const validMin = (n) => Number.isInteger(n) && n >= 0 && n < 1440;
  return {
    dailyMax: Number.isInteger(max) && max >= 1 && max <= 6 ? max : AUTO_LIMIT_DEFAULT.dailyMax,
    quietStart: validMin(start) && validMin(end) ? start : AUTO_LIMIT_DEFAULT.quietStart,
    quietEnd: validMin(start) && validMin(end) ? end : AUTO_LIMIT_DEFAULT.quietEnd,
  };
}

function wibMinutes(date = new Date()) {
  const w = new Date(date.getTime() + 7 * 3600 * 1000);
  return w.getUTCHours() * 60 + w.getUTCMinutes();
}

function wibDateKey(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return '';
  return new Date(d.getTime() + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

function inQuietHours(limit, date = new Date()) {
  const { quietStart: s, quietEnd: e } = limit;
  if (s === e) return false;
  const m = wibMinutes(date);
  return s > e ? m >= s || m < e : m >= s && m < e;
}

// Putuskan apakah konten yang selesai dirender boleh disetujui otomatis.
// reason: 'ok' | 'off' | 'quiet' (jam tenang) | 'cap' (batas harian tercapai).
function autoApproveCheck(settings = loadSettings(), queue = loadQueue(), now = new Date()) {
  if (!autoApproveEnabled(settings)) return { allow: false, reason: 'off' };
  const limit = normalizeAutoLimit(settings);
  if (inQuietHours(limit, now)) return { allow: false, reason: 'quiet', limit };
  const today = wibDateKey(now);
  const autoToday = (queue.items || []).filter(
    (i) =>
      i.autoApproved &&
      wibDateKey(i.autoApprovedAt || i.approvedAt || i.renderedAt || i.createdAt) === today
  ).length;
  if (autoToday >= limit.dailyMax) return { allow: false, reason: 'cap', limit };
  return { allow: true, reason: 'ok', limit };
}

// Arahan/fokus konten dari panel web: pengguna bisa menentukan topik dan
// memberi catatan diskusi untuk perencana/editor. aktif=false berarti catatan
// disimpan tetapi tidak dipakai.
function normalizeFocus(settings = loadSettings()) {
  const f = (settings && settings.focus) || {};
  const topik = String(f.topik || '').replace(/\s+/g, ' ').trim().slice(0, 120);
  const arahan = String(f.arahan || '').trim().slice(0, 800);
  // sumber: 'ai' = AI memilih topik sendiri sesuai tema; 'manual' = topik dari pengguna.
  const sumber = f.sumber === 'ai' ? 'ai' : 'manual';
  return {
    aktif: f.aktif !== false && (Boolean(topik || arahan) || sumber === 'ai'),
    sumber,
    topik,
    arahan,
  };
}

// Semua tema (kategori) yang tersedia di pustaka konten.
function themeChoices(posts) {
  return [...new Set(((posts && posts.items) || []).map((p) => p.category).filter(Boolean))];
}

// Tema yang dipilih pengguna untuk dijadwalkan. Kosong = semua tema dipakai.
function normalizeThemes(settings = loadSettings(), posts = loadPosts()) {
  const all = themeChoices(posts);
  const raw = Array.isArray(settings && settings.themes) ? settings.themes : [];
  return [...new Set(raw.map((t) => String(t || '').trim()).filter((t) => all.includes(t)))];
}

// Enam tema per hari: tiap slot mendapat tema berbeda dalam satu hari.
const THEMES_PER_DAY = 6;

// Tema untuk satu hari (tanggal WIB). Tidak ada tema yang sama dalam satu hari.
// - Pengguna mencentang tepat 6 tema (atau sejumlah slot bila slot >= 6): keenam
//   tema itu muncul tiap hari, tidak berganti set.
// - Pilihan lebih banyak dari slot, atau slot sehari kurang dari 6: set tema
//   divariasikan antar hari (tetap berbeda semua dalam satu hari).
// - Pilihan kurang dari jumlah slot: semua pilihan dipakai tiap hari, lalu sisa
//   slot diisi tema pustaka lain yang bergiliran tiap hari.
function dayThemes(settings, posts, dayKey, count = THEMES_PER_DAY) {
  const all = themeChoices(posts);
  const chosen = normalizeThemes(settings || {}, posts || { items: [] });
  const n = Math.max(1, Math.floor(Number(count) || THEMES_PER_DAY));
  const dayNum = Math.floor(Date.parse(`${dayKey}T00:00:00Z`) / 86400000);
  const out = [];
  const shortDay = n < THEMES_PER_DAY;
  if (chosen.length >= n) {
    // Set tetap bila pilihan pas sebanyak slot dan slot tidak kurang dari 6.
    if (!shortDay && chosen.length === n) return chosen.slice(0, n);
    const start = ((dayNum % chosen.length) + chosen.length) % chosen.length;
    for (let i = 0; i < n; i++) out.push(chosen[(start + i) % chosen.length]);
    return out;
  }
  // Semua pilihan dipakai tiap hari, lalu sisa slot diisi tema lain bergiliran.
  chosen.forEach((t) => out.push(t));
  const rest = all.filter((t) => !chosen.includes(t));
  if (rest.length) {
    const start = ((dayNum % rest.length) + rest.length) % rest.length;
    const need = Math.min(n - out.length, rest.length);
    for (let i = 0; i < need; i++) out.push(rest[(start + i) % rest.length]);
  }
  return out;
}

// Pemeriksa judul ganda: samakan judul tanpa memedulikan huruf besar, tanda baca,
// dan spasi berlebih. Mengembalikan konten yang sudah memakai judul itu (selain
// yang ditolak), atau null bila judul masih baru.
function normalizeTitle(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function findDuplicateTitle(queue, title, excludeIds = []) {
  const key = normalizeTitle(title);
  if (!key) return null;
  const skip = new Set(excludeIds);
  return (
    (queue.items || []).find(
      (i) => !skip.has(i.id) && i.status !== 'rejected' && normalizeTitle(i.title) === key
    ) || null
  );
}

// Kembalikan judul yang pasti belum dipakai konten lain. Bila judul sudah ada,
// tambahkan pembeda " (Bagian N)".
function uniqueTitle(queue, title, excludeIds = []) {
  const baseTitle = String(title || '').trim() || 'Konten Ruang Tartil';
  if (!findDuplicateTitle(queue, baseTitle, excludeIds)) return baseTitle.slice(0, 80);
  let n = 2;
  for (;;) {
    const suffix = ` (Bagian ${n})`;
    const candidate = baseTitle.slice(0, 80 - suffix.length) + suffix;
    if (!findDuplicateTitle(queue, candidate, excludeIds)) return candidate;
    n += 1;
  }
}

// Ganti nama akun / nomor WA dari bot: nilai di content/settings.json
// (field profile) menang atas content/posts.json.
function loadPosts() {
  const posts = JSON.parse(fs.readFileSync(POSTS_FILE, 'utf8'));
  const profile = loadSettings().profile || {};
  if (profile.handle) posts.config.handle = profile.handle;
  if (profile.whatsapp) posts.config.whatsapp = profile.whatsapp;
  return posts;
}

function loadQueue() {
  if (!fs.existsSync(QUEUE_FILE)) return { items: [] };
  const data = JSON.parse(fs.readFileSync(QUEUE_FILE, 'utf8'));
  if (!Array.isArray(data.items)) data.items = [];
  return data;
}

function saveQueue(queue) {
  fs.writeFileSync(QUEUE_FILE, JSON.stringify(queue, null, 2) + '\n');
}

function composeCaption(item, posts, extraTags = []) {
  const c = posts.config;
  const tags = [...new Set([...(item.hashtags || []), ...(posts.hashtags || []), ...extraTags])].join(' ');
  // Untuk foto kiriman, caption pengguna dipakai apa adanya (tanpa baris judul).
  const head = item.photo || item.photos ? [] : [item.title, ''];
  return [
    ...head,
    item.caption,
    '',
    '📌 Simpan post ini untuk dibaca ulang.',
    `Ikuti ${c.handle} untuk tips tartil setiap hari.`,
    `${c.tagline} — daftar lewat WhatsApp: https://wa.me/${c.whatsapp}`,
    ...(item.photoCredit ? ['', item.photoCredit] : []),
    '',
    tags,
  ].join('\n');
}

// Jadwal konten per hari. Jam feed dalam WIB (menit dari tengah malam),
// bawaan: 07.00, 10.00, 13.00, 16.00, 19.00, 21.00 (6 slot: 5 gambar + 1 video).
// Cerita (story) terbit setelah feed.
// Jam acak (jitter) membuat waktu terbit tidak selalu tepat di menit yang sama.
const FEED_SLOTS_WIB = [7, 10, 13, 16, 19, 21];
const STORY_DELAY_MINUTES = 30;
const JITTER_MINUTES = 12;
const DEFAULT_SCHEDULE = {
  feedSlots: FEED_SLOTS_WIB.map((h) => h * 60),
  storyDelayMinutes: STORY_DELAY_MINUTES,
  jitterMinutes: JITTER_MINUTES,
};

// "7" atau "7:30" atau "07.30" -> menit dari tengah malam (0..1439). Null bila tidak valid.
function parseSlot(value) {
  const m = String(value || '').trim().match(/^(\d{1,2})(?:[:.](\d{1,2}))?$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = m[2] === undefined ? 0 : Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

function formatMinutes(total) {
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

// Baca jadwal dari settings.schedule dengan nilai bawaan yang aman.
function normalizeSchedule(raw) {
  const src = raw || {};
  let slots = Array.isArray(src.feedSlots) ? src.feedSlots : [];
  slots = slots
    .map((s) => (typeof s === 'number' ? s : parseSlot(s)))
    .filter((n) => Number.isInteger(n) && n >= 0 && n < 1440);
  slots = [...new Set(slots)].sort((a, b) => a - b).slice(0, 6);
  if (!slots.length) slots = [...DEFAULT_SCHEDULE.feedSlots];
  const delay = Number(src.storyDelayMinutes);
  const jitter = Number(src.jitterMinutes);
  return {
    feedSlots: slots,
    storyDelta: Number.isFinite(delay) && delay >= 0 && delay <= 240 ? Math.round(delay) : DEFAULT_SCHEDULE.storyDelayMinutes,
    jitterMinutes: Number.isFinite(jitter) && jitter >= 0 && jitter <= 45 ? Math.round(jitter) : DEFAULT_SCHEDULE.jitterMinutes,
  };
}

function loadSchedule(settings = loadSettings()) {
  return normalizeSchedule(settings.schedule);
}

// Pilih slot feed kosong berikutnya yang belum lewat dan belum dipakai konten lain.
// Setiap slot diberi geseran acak +- jitterMinutes (dibulatkan ke menit).
function computeSchedule(now = new Date(), takenFeedTimes = [], options = {}) {
  const schedule = options.schedule ? normalizeSchedule(options.schedule) : loadSchedule();
  const rnd = typeof options.random === 'function' ? options.random : Math.random;
  const taken = (takenFeedTimes || []).map((v) => new Date(v).getTime()).filter(Number.isFinite);
  // Awal hari ini menurut WIB, dinyatakan dalam UTC.
  const wib = new Date(now.getTime() + 7 * 3600 * 1000);
  wib.setUTCHours(0, 0, 0, 0);
  const wibMidnightUtc = wib.getTime() - 7 * 3600 * 1000;
  const dayMs = 24 * 3600 * 1000;
  const jitterMs = schedule.jitterMinutes * 60 * 1000;

  for (let d = 0; d < 60; d++) {
    for (const slotMin of schedule.feedSlots) {
      const baseMs = wibMidnightUtc + d * dayMs + slotMin * 60 * 1000;
      // Slot sudah terpakai konten lain (termasuk rentang acaknya)?
      if (taken.some((t) => Math.abs(t - baseMs) <= jitterMs + 60 * 1000)) continue;
      const shift = schedule.jitterMinutes ? Math.round((rnd() * 2 - 1) * schedule.jitterMinutes) : 0;
      const feedMs = Math.round((baseMs + shift * 60 * 1000) / 60000) * 60000;
      if (feedMs <= now.getTime()) continue;
      const storyMs = feedMs + schedule.storyDelta * 60 * 1000;
      return { feed: new Date(feedMs).toISOString(), story: new Date(storyMs).toISOString() };
    }
  }
  throw new Error('Slot jadwal penuh.');
}

// Waktu dasar slot feed berikutnya (WIB, tanpa geseran acak). Null bila tidak ada.
function nextFeedSlot(now = new Date(), settings = loadSettings()) {
  const schedule = normalizeSchedule(settings.schedule);
  const wib = new Date(now.getTime() + 7 * 3600 * 1000);
  wib.setUTCHours(0, 0, 0, 0);
  const wibMidnightUtc = wib.getTime() - 7 * 3600 * 1000;
  const dayMs = 24 * 3600 * 1000;
  for (let d = 0; d < 2; d++) {
    for (const slotMin of schedule.feedSlots) {
      const t = wibMidnightUtc + d * dayMs + slotMin * 60 * 1000;
      if (t > now.getTime()) return new Date(t);
    }
  }
  return null;
}

function formatWib(value) {
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '-';
  return (
    new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(d) + ' WIB'
  );
}

function newItemId(now = new Date()) {
  const wib = new Date(now.getTime() + 7 * 3600 * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  const stamp =
    wib.getUTCFullYear() +
    pad(wib.getUTCMonth() + 1) +
    pad(wib.getUTCDate()) +
    '-' +
    pad(wib.getUTCHours()) +
    pad(wib.getUTCMinutes());
  const rand = Math.random().toString(36).slice(2, 5);
  return `c-${stamp}-${rand}`;
}

const STATUS_LABEL = {
  review: 'Menunggu persetujuan',
  scheduled: 'Terjadwal',
  published: 'Sudah terbit',
  rejected: 'Ditolak',
  revisi: 'Direvisi',
  failed: 'Gagal terbit',
};

module.exports = {
  ROOT,
  QUEUE_FILE,
  POSTS_FILE,
  SETTINGS_FILE,
  MODES,
  FEED_SLOTS_WIB,
  DEFAULT_SCHEDULE,
  normalizeSchedule,
  loadSchedule,
  parseSlot,
  formatMinutes,
  normalizeMode,
  normalizeModeChoice,
  CONCRETE_MODES,
  randomMode,
  loadSettings,
  saveSettings,
  autoApproveEnabled,
  AUTO_LIMIT_DEFAULT,
  normalizeAutoLimit,
  wibMinutes,
  wibDateKey,
  inQuietHours,
  autoApproveCheck,
  normalizeFocus,
  themeChoices,
  normalizeThemes,
  THEMES_PER_DAY,
  dayThemes,
  normalizeTitle,
  findDuplicateTitle,
  uniqueTitle,
  loadPosts,
  loadQueue,
  saveQueue,
  composeCaption,
  computeSchedule,
  nextFeedSlot,
  formatWib,
  newItemId,
  STATUS_LABEL,
};
