// Bot Telegram Ruang Tartil: koordinator tim konten otomatis.
// Berjalan dengan long polling (getUpdates). Di GitHub Actions bot hidup ~5,5 jam,
// lalu jadwal workflow berikutnya menyambung lagi sehingga bot aktif 24 jam.
const telegram = require('../lib/telegram');
const gh = require('../lib/github');
const {
  computeSchedule,
  formatWib,
  STATUS_LABEL,
  MODES,
  normalizeMode,
  normalizeModeChoice,
  newItemId,
  loadSchedule,
  normalizeSchedule,
  parseSlot,
  formatMinutes,
  normalizeAutoLimit,
  findDuplicateTitle,
  uniqueTitle,
  nextFeedSlot,
} = require('../lib/common');
const { tokenStatus, recordTokenStart, TOKEN_LIFETIME_DAYS, TOKEN_WARN_DAYS } = require('../lib/meta-token');
const supabase = require('../lib/supabase');
const {
  aiConfig,
  encryptKeys,
  storedKeys,
  KEY_NAMES,
  GEMINI,
} = require('../lib/ai');

const MAX_MINUTES = Number(process.env.BOT_MAX_MINUTES || 330);
// Pengingat konten menunggu persetujuan: cek tiap 5 menit, ingatkan bila sudah
// menunggu lebih dari 2 jam dan slot feed berikutnya kurang dari 1 jam lagi.
const REVIEW_REMINDER_AFTER_MS = 2 * 3600 * 1000;
const REVIEW_REMINDER_WINDOW_MS = 60 * 60 * 1000;
const REVIEW_CHECK_INTERVAL_MS = 5 * 60 * 1000;
const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
const OWNER = String(process.env.TELEGRAM_CHAT_ID || '');

const HELP = [
  '🤖 Bot Konten Ruang Tartil',
  '',
  'Perintah:',
  '/buat — buat konten baru sekarang juga (boleh: /buat cerita, /buat carousel, /buat single, /buat motion)',
  '/mulai — sama dengan /buat (pakai mode aktif)',
  '/mode — lihat atau ganti mode postingan: single, carousel, motion, cerita',
  '/akun — lihat atau ganti nama akun Instagram dan nomor WhatsApp',
  '/jam — lihat atau ganti jam posting otomatis harian (WIB)',
  '/jeda — lihat atau ganti jeda cerita setelah feed (menit)',
  '/acak — lihat atau ganti jam acak agar tidak selalu tepat di menit yang sama',
  '/auto — nyalakan/matikan persetujuan otomatis (/auto on, /auto off), atur batas harian (/auto batas 4) dan jam tenang (/auto tenang 22 6)',
  '/token — lihat umur token Instagram (Meta); catat token baru dengan /token baru',
  '/ulang ID — coba terbitkan lagi konten yang gagal terbit',
  '/api — lihat atau tautkan API key AI (Gemini + 2 kunci cadangan)',
  '/antri — lihat antrean dan jadwal konten (WIB)',
  '/terbit — lihat konten yang sudah terbit',
  '/bantuan — tampilkan pesan ini',
  '',
  'Ganti nama akun & nomor WhatsApp:',
  '/akun @namaakun 6281234567890  (boleh salah satu saja)',
  '/wa 6281234567890 — ganti nomor WhatsApp saja',
  '',
  'Atur jadwal posting otomatis:',
  '/jam 7 10 13 16 19 21 — atur jam feed (1–6 jam, WIB)',
  '/jam 7:30 10:00 13:00 — boleh pakai menit',
  '/jeda 30 — cerita terbit 30 menit setelah feed',
  '/acak 12 — jam feed digeser acak +-12 menit (0 = mati)',
  '',
  'Tautkan API AI dari bot:',
  '/api gemini KUNCI1 KUNCI2 KUNCI3',
  'Kunci 1 dipakai utama, kunci 2 dan 3 jadi cadangan bila kuota harian habis.',
  '/api model NAMA_MODEL — ganti nama model (bawaan: ' + GEMINI.model + ')',
  '/api hapus — hapus semua kunci AI yang tersimpan',
  '',
  'Kirim foto sendiri:',
  'Kirim 1 foto atau poster (boleh sekaligus dengan caption dalam satu pesan).',
  'Bot menyimpan foto, membuat versi feed dan cerita, lalu mengirim pratinjau.',
  'Kirim beberapa foto sekaligus (album) untuk menjadikannya carousel.',
  'Bila mode aktif carousel, 1 foto menjadi slide 1 dan slide penutup dibuat otomatis.',
  '',
  'Alur otomatis:',
  '1. 🧠 Perencana memilih ide konten (otomatis 6x sehari: 5 gambar single/carousel + 1 video cerita, 2 di antaranya fokus branding).',
  '2. ✍️ Editor menulis poin dan caption.',
  '3. 🎨 Tim render di GitHub membuat gambar feed dan cerita (atau carousel / video cerita sesuai mode).',
  '4. Anda menekan "Setujui & jadwalkan" di pratinjau (atau langsung terjadwal bila /auto on).',
  '5. 📸 Feed terbit sesuai jam di /jam (bawaan 07.00, 10.00, 13.00, 16.00, 19.00, 21.00 WIB) dengan geseran acak. 📱 Cerita terbit setelahnya (bawaan 30 menit).',
].join('\n');

const MODE_ALIASES = {
  single: 'single',
  foto: 'single',
  carousel: 'carousel',
  crousel: 'carousel',
  slide: 'carousel',
  motion: 'motion',
  cerita: 'cerita',
  story: 'cerita',
  acak: 'acak',
  random: 'acak',
  otomatis: 'acak',
  narasi: 'cerita',
  video: 'cerita',
  reel: 'cerita',
};

function cleanHandle(raw) {
  const m = String(raw || '')
    .trim()
    .match(/^@?([A-Za-z0-9._]{1,30})$/);
  return m ? `@${m[1]}` : null;
}

function cleanWhatsapp(raw) {
  let d = String(raw || '').replace(/[^\d]/g, '');
  if (d.startsWith('0')) d = `62${d.slice(1)}`;
  else if (d.startsWith('8')) d = `62${d}`;
  if (!/^62\d{8,13}$/.test(d)) return null;
  return d;
}

const isOwner = (chatId) => !OWNER || String(chatId) === OWNER;

// Versi dasar berkas JSON yang dibaca bot (antrean dan pengaturan), dipakai untuk
// menggabung perubahan dengan versi repo terbaru saat menyimpan (lihat lib/github.js).
const fileBase = new WeakMap();
const QUEUE_FILE = 'content/queue.json';
const SETTINGS_FILE = 'content/settings.json';

function rememberBase(json) {
  if (json && typeof json === 'object') {
    fileBase.set(json, JSON.parse(JSON.stringify(json)));
  }
  return json;
}

// Salin isi hasil gabungan ke objek di memori supaya pemanggil melihat data terbaru.
function commitMerged(target, merged) {
  for (const k of Object.keys(target)) {
    if (!(k in merged)) delete target[k];
  }
  Object.assign(target, merged);
}

// Simpan berkas JSON dengan pengaman gabung. Bila tetap gagal, kirim isinya ke
// chat pemilik sebagai berkas cadangan supaya tidak ada perubahan yang hilang.
async function saveJsonFile(filePath, label, obj, message) {
  const base = fileBase.get(obj);
  try {
    if (base === undefined) {
      // Tidak dibaca lewat pembaca berkas: pakai cara lama tanpa gabung.
      await gh.putJsonFile(filePath, obj, message);
      return;
    }
    const merged = await gh.putMergedJsonFile(filePath, base, obj, message);
    if (merged && typeof merged === 'object') {
      commitMerged(obj, merged);
      fileBase.set(obj, JSON.parse(JSON.stringify(obj)));
    }
  } catch (err) {
    await backupJson(filePath, label, obj, message);
    throw new Error(`${label} gagal disimpan ke repo (${err.message}). Cadangan sudah dikirim ke chat pemilik.`);
  }
}

async function backupJson(filePath, label, obj, message) {
  const chatId = OWNER || telegram.CHAT_ID();
  if (!chatId) return;
  try {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const name = filePath.split('/').pop();
    await telegram.sendDocumentText(
      chatId,
      `cadangan-${name.replace(/\.json$/, '')}-${stamp}.json`,
      JSON.stringify(obj, null, 2) + '\n',
      `Cadangan ${filePath} saat gagal menyimpan (${message}). Simpan berkas ini; ${label.toLowerCase()} tidak hilang.`
    );
  } catch (e) {
    console.error('cadangan berkas:', e.message);
  }
}

async function loadQueue() {
  const json = (await gh.getJsonFile(QUEUE_FILE)).json;
  return rememberBase(json);
}

async function saveQueue(queue, message) {
  await saveJsonFile(QUEUE_FILE, 'Antrean', queue, message);
}

async function loadSettingsFile() {
  try {
    const { json } = await gh.getJsonFile(SETTINGS_FILE);
    return rememberBase(json) || { mode: 'single' };
  } catch {
    return { mode: 'single' };
  }
}

async function saveSettings(settings, message) {
  await saveJsonFile(SETTINGS_FILE, 'Pengaturan', settings, message);
}

async function loadMode() {
  return normalizeModeChoice((await loadSettingsFile()).mode);
}

async function saveMode(mode) {
  const settings = await loadSettingsFile();
  settings.mode = mode;
  await saveSettings(settings, `mode: ${mode}`);
}

function maskKey(key) {
  const k = String(key || '');
  if (k.length <= 10) return '****';
  return `${k.slice(0, 6)}...${k.slice(-4)}`;
}

async function handleApiCommand(chatId, text, messageId) {
  const parts = text.trim().split(/\s+/);
  const sub = String(parts[1] || 'status').toLowerCase();
  const settings = await loadSettingsFile();
  const ai = settings.ai || {};
  const secret = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const stored = storedKeys(ai);
  const envKeys = KEY_NAMES.map((n) => (process.env[n] || '').trim()).filter(Boolean);
  const allKeys = [...new Set([...stored, ...envKeys])];
  const conf = aiConfig();

  const statusText = () =>
    [
      '🔑 Status API AI:',
      `• Penyedia: ${conf.provider || 'bawaan'}`,
      `• Alamat: ${conf.base}`,
      `• Model: ${conf.model || '(belum diisi)'}`,
      `• Kunci terpakai: ${allKeys.length} (${envKeys.length} dari Secrets repo, ${stored.length} dari bot)`,
      ...(allKeys.length ? allKeys.map((k, i) => `   ${i + 1}. ${maskKey(k)}${i === 0 ? ' (utama)' : ' (cadangan)'}`) : []),
      '',
      'Tambah/ganti: /api gemini KUNCI1 KUNCI2 KUNCI3',
      'Ganti model: /api model NAMA_MODEL',
      'Hapus kunci dari bot: /api hapus',
    ].join('\n');

  if (sub === 'status') {
    await telegram.sendMessage(chatId, statusText());
    return;
  }

  if (sub === 'gemini') {
    const keys = parts
      .slice(2)
      .map((k) => k.trim())
      .filter(Boolean);
    if (!keys.length) {
      await telegram.sendMessage(
        chatId,
        'Format: /api gemini KUNCI1 KUNCI2 KUNCI3\nKunci 1 utama, kunci 2 dan 3 cadangan (boleh diisi 1 saja).'
      );
      return;
    }
    if (keys.length > 3) {
      await telegram.sendMessage(chatId, '⚠️ Maksimal 3 kunci: 1 utama + 2 cadangan.');
      return;
    }
    if (!secret) {
      await telegram.sendMessage(chatId, '⚠️ TELEGRAM_BOT_TOKEN belum diisi. Kunci tidak bisa disimpan.');
      return;
    }
    settings.ai = {
      ...ai,
      provider: 'gemini',
      base: GEMINI.base,
      model: ai.provider === 'gemini' && ai.model ? ai.model : GEMINI.model,
      keysEnc: encryptKeys(keys, secret),
    };
    await saveSettings(settings, 'api: atur kunci Gemini dari bot');
    // Hapus pesan berisi kunci dari chat bila memungkinkan.
    if (messageId) {
      try {
        await telegram.call('deleteMessage', { chat_id: chatId, message_id: messageId });
      } catch {
        // tidak wajib
      }
    }
    await telegram.sendMessage(
      chatId,
      [
        '✅ API Gemini tersimpan (terenkripsi di repo).',
        `• Model: ${settings.ai.model}`,
        ...keys.map((k, i) => `• Kunci ${i + 1}${i === 0 ? ' (utama)' : ' (cadangan)'}: ${maskKey(k)}`),
        '',
        'Bila kuota kunci utama habis, bot otomatis memakai kunci cadangan berikutnya.',
        'Konten baru berikutnya (/mulai atau jadwal otomatis) akan memakai AI.',
      ].join('\n')
    );
    return;
  }

  if (sub === 'model') {
    const model = String(parts[2] || '').trim();
    if (!model) {
      await telegram.sendMessage(chatId, 'Format: /api model NAMA_MODEL\nContoh: /api model gemini-2.5-flash');
      return;
    }
    settings.ai = { ...ai, model };
    await saveSettings(settings, `api: model ${model}`);
    await telegram.sendMessage(chatId, `✅ Model AI diganti ke: ${model}`);
    return;
  }

  if (sub === 'hapus') {
    if (settings.ai) {
      delete settings.ai.keysEnc;
      if (!Object.keys(settings.ai).length) delete settings.ai;
      await saveSettings(settings, 'api: hapus kunci AI dari bot');
    }
    await telegram.sendMessage(
      chatId,
      '🗑️ Kunci AI yang disimpan lewat bot sudah dihapus.\nBila masih ada kunci di Secrets repo (AI_API_KEY), kunci itu tetap dipakai.'
    );
    return;
  }

  await telegram.sendMessage(
    chatId,
    'Perintah /api tidak dikenal.\nGunakan: /api, /api gemini KUNCI1 KUNCI2 KUNCI3, /api model NAMA_MODEL, atau /api hapus.'
  );
}

async function handleProfileCommand(chatId, text, cmd = '') {
  const parts = text.trim().split(/\s+/);
  const sub = String(parts[1] || '').toLowerCase();
  const waOnly = cmd === '/wa';
  const settings = await loadSettingsFile();
  const profile = settings.profile || {};
  let base = {};
  try {
    const { json } = await gh.getJsonFile('content/posts.json');
    base = json?.config || {};
  } catch {
    // pakai nilai tersimpan saja
  }
  const handle = profile.handle || base.handle || '@ruang.tartil';
  const wa = profile.whatsapp || base.whatsapp || '6281234567890';

  const show = async () => {
    await telegram.sendMessage(
      chatId,
      [
        '📱 Profil konten Ruang Tartil:',
        `• Nama akun Instagram: ${handle}`,
        `• Nomor WhatsApp: ${wa} (https://wa.me/${wa})`,
        '',
        'Ganti dengan:',
        '/akun @namaakun 6281234567890',
        '/akun @namaakun — ganti nama akun saja',
        '/wa 6281234567890 — ganti nomor WhatsApp saja',
        '',
        'Perubahan dipakai untuk konten baru berikutnya (tulisan di gambar, caption, dan video).',
      ].join('\n')
    );
  };

  if (waOnly || sub === '/wa' || sub === 'wa' || sub === 'nomor') {
    const waNew = cleanWhatsapp(waOnly ? parts[1] : parts[2]);
    if (!waNew) {
      await telegram.sendMessage(chatId, 'Format: /wa 6281234567890 (angka saja, boleh awali 08).');
      return;
    }
    settings.profile = { ...profile, whatsapp: waNew };
    await saveSettings(settings, `profil: wa ${waNew}`);
    await telegram.sendMessage(chatId, `✅ Nomor WhatsApp diganti ke: ${waNew}\nhttps://wa.me/${waNew}`);
    return;
  }

  const newHandle = cleanHandle(parts[1]);
  if (!newHandle) {
    await show();
    return;
  }
  settings.profile = { ...profile, handle: newHandle };
  let msg = `✅ Nama akun Instagram diganti ke: ${newHandle}`;
  if (parts[2]) {
    const waNew = cleanWhatsapp(parts[2]);
    if (!waNew) {
      await telegram.sendMessage(chatId, 'Nama akun OK, tapi nomor WhatsApp tidak valid. Contoh: /akun @namaakun 6281234567890');
      return;
    }
    settings.profile.whatsapp = waNew;
    msg += `\n✅ Nomor WhatsApp diganti ke: ${waNew}`;
  }
  await saveSettings(settings, `profil: ${newHandle}`);
  await telegram.sendMessage(chatId, `${msg}\n\nBerlaku untuk konten baru berikutnya.`);
}

function scheduleSummary(schedule) {
  return [
    `• Jam feed: ${schedule.feedSlots.map(formatMinutes).join(', ')} WIB`,
    `• Cerita terbit: ${schedule.storyDelta > 0 ? `${schedule.storyDelta} menit setelah feed` : 'bersamaan dengan feed'}`,
    `• Jam acak: ${schedule.jitterMinutes > 0 ? `+-${schedule.jitterMinutes} menit` : 'mati'}`,
  ].join('\n');
}

async function handleScheduleCommand(chatId, cmd, text) {
  const settings = await loadSettingsFile();
  const current = loadSchedule(settings);
  const parts = text.trim().split(/[\s,]+/).slice(1).filter(Boolean);

  if (cmd === '/jam' || cmd === '/jadwal') {
    if (!parts.length) {
      await telegram.sendMessage(
        chatId,
        [
          '🕒 Jadwal posting otomatis sekarang:',
          scheduleSummary(current),
          '',
          'Ganti jam feed dengan: /jam 7 10 13 16 19 21',
          'Boleh pakai menit: /jam 7:30 10:00 13:00 (1 sampai 6 jam).',
          'Jadwal baru berlaku untuk konten yang disetujui sesudah ini.',
        ].join('\n')
      );
      return;
    }
    const slots = [];
    for (const p of parts) {
      const m = parseSlot(p);
      if (m === null) {
        await telegram.sendMessage(chatId, `⚠️ Jam tidak valid: ${p}. Contoh: /jam 7 10 13 16 19 21 atau /jam 7:30 10:00 13:00`);
        return;
      }
      slots.push(m);
    }
    if (slots.length > 6) {
      await telegram.sendMessage(chatId, '⚠️ Maksimal 6 jam feed per hari.');
      return;
    }
    const next = normalizeSchedule({ ...current, feedSlots: slots });
    settings.schedule = next;
    await saveSettings(settings, `jadwal: ${next.feedSlots.map(formatMinutes).join(',')}`);
    await telegram.sendMessage(chatId, `✅ Jadwal feed disimpan.\n${scheduleSummary(next)}\n\nJika antrean berisi lebih banyak konten dari jumlah jam, sisanya masuk ke hari berikutnya.`);
    return;
  }

  if (cmd === '/jeda') {
    const n = Number(parts[0]);
    if (!parts.length || !Number.isInteger(n) || n < 0 || n > 240) {
      await telegram.sendMessage(
        chatId,
        `⏱️ Jeda cerita sekarang: ${current.storyDelta} menit setelah feed.\nGanti dengan: /jeda 30 (angka 0 sampai 240).`
      );
      return;
    }
    const next = normalizeSchedule({ ...current, storyDelayMinutes: n });
    settings.schedule = next;
    await saveSettings(settings, `jadwal: jeda cerita ${n} menit`);
    await telegram.sendMessage(chatId, `✅ Jeda cerita disimpan.\n${scheduleSummary(next)}`);
    return;
  }

  if (cmd === '/acak') {
    const n = Number(parts[0]);
    if (!parts.length || !Number.isInteger(n) || n < 0 || n > 45) {
      await telegram.sendMessage(
        chatId,
        `🎲 Jam acak sekarang: ${current.jitterMinutes > 0 ? `+-${current.jitterMinutes} menit` : 'mati'}.\n` +
          'Jam feed digeser acak beberapa menit supaya waktu posting tidak selalu sama tepat.\n' +
          'Ganti dengan: /acak 12 (angka 0 sampai 45, 0 = mati).'
      );
      return;
    }
    const next = normalizeSchedule({ ...current, jitterMinutes: n });
    settings.schedule = next;
    await saveSettings(settings, `jadwal: acak +-${n} menit`);
    await telegram.sendMessage(chatId, `✅ Jam acak disimpan.\n${scheduleSummary(next)}`);
    return;
  }
}

function autoQuietText(limit) {
  if (limit.quietStart === limit.quietEnd) return 'mati';
  return `${formatMinutes(limit.quietStart)}–${formatMinutes(limit.quietEnd)} WIB`;
}

async function handleAutoCommand(chatId, text) {
  const settings = await loadSettingsFile();
  const parts = text.trim().split(/\s+/);
  const arg = String(parts[1] || '').toLowerCase();
  const now = settings.autoApprove === true;
  const limit = normalizeAutoLimit(settings);
  const statusText = now
    ? 'aktif — konten yang selesai dirender langsung terjadwal ke slot kosong berikutnya, tanpa menekan Setujui.'
    : 'mati — setiap konten menunggu tombol Setujui di Telegram.';
  const limitLines = [
    `• Batas harian: ${limit.dailyMax} konten disetujui otomatis per hari`,
    `• Jam tenang: ${autoQuietText(limit)} (konten tidak disetujui otomatis, menunggu tombol Setujui)`,
  ];

  if (!arg) {
    await telegram.sendMessage(
      chatId,
      [
        `🤖 Persetujuan otomatis sekarang: ${now ? 'AKTIF' : 'MATI'}`,
        `Status: ${statusText}`,
        ...limitLines,
        '',
        'Nyalakan: /auto on',
        'Matikan: /auto off',
        'Atur batas harian: /auto batas 4 (angka 1–6)',
        'Atur jam tenang: /auto tenang 22 6 (jam WIB), /auto tenang off untuk mematikan',
        '',
        'Saat aktif, pratinjau tetap dikirim ke Telegram. Anda masih bisa menekan Revisi atau Tolak sebelum konten terbit.',
      ].join('\n')
    );
    return;
  }

  if (['on', 'nyala', 'aktif', '1', 'ya'].includes(arg)) {
    settings.autoApprove = true;
    await saveSettings(settings, 'auto: persetujuan otomatis aktif');
    await telegram.sendMessage(
      chatId,
      [
        '✅ Persetujuan otomatis AKTIF.',
        'Konten yang selesai dirender langsung dijadwalkan ke slot feed kosong berikutnya (sesuai /jam).',
        ...limitLines,
        'Pratinjau tetap dikirim ke Telegram dengan tombol Revisi dan Tolak.',
        'Matikan dengan: /auto off',
      ].join('\n')
    );
    return;
  }

  if (['off', 'mati', 'nonaktif', '0', 'tidak'].includes(arg)) {
    settings.autoApprove = false;
    await saveSettings(settings, 'auto: persetujuan otomatis mati');
    await telegram.sendMessage(
      chatId,
      '❌ Persetujuan otomatis MATI.\nSetiap konten baru menunggu tombol Setujui di Telegram.'
    );
    return;
  }

  if (['batas', 'maks', 'max'].includes(arg)) {
    const n = Number(parts[2]);
    if (!Number.isInteger(n) || n < 1 || n > 6) {
      await telegram.sendMessage(
        chatId,
        `📊 Batas harian sekarang: ${limit.dailyMax} konten per hari.\nGanti dengan: /auto batas 4 (angka 1–6).`
      );
      return;
    }
    settings.autoLimit = { ...limit, dailyMax: n };
    await saveSettings(settings, `auto: batas harian ${n} konten`);
    await telegram.sendMessage(
      chatId,
      `✅ Batas harian persetujuan otomatis disimpan: ${n} konten per hari.\n` +
        'Bila batas tercapai, konten berikutnya menunggu tombol Setujui di Telegram.'
    );
    return;
  }

  if (['tenang', 'jam', 'diam'].includes(arg)) {
    const a = String(parts[2] || '').toLowerCase();
    if (['off', 'mati', 'nonaktif'].includes(a) || (a === '0' && !parts[3])) {
      settings.autoLimit = { ...limit, quietStart: 0, quietEnd: 0 };
      await saveSettings(settings, 'auto: jam tenang mati');
      await telegram.sendMessage(chatId, '✅ Jam tenang dimatikan. Persetujuan otomatis bisa berjalan kapan saja.');
      return;
    }
    const start = parseSlot(a);
    const end = parseSlot(parts[3]);
    if (start === null || end === null || start === end) {
      await telegram.sendMessage(
        chatId,
        [
          `🌙 Jam tenang sekarang: ${autoQuietText(limit)}`,
          'Ganti dengan: /auto tenang 22 6 (jam mulai dan selesai, WIB).',
          'Rentang boleh melewati tengah malam, misalnya 22 6 untuk 22.00–06.00.',
          'Matikan dengan: /auto tenang off',
        ].join('\n')
      );
      return;
    }
    settings.autoLimit = { ...limit, quietStart: start, quietEnd: end };
    await saveSettings(settings, `auto: jam tenang ${formatMinutes(start)}-${formatMinutes(end)}`);
    await telegram.sendMessage(
      chatId,
      `✅ Jam tenang disimpan: ${formatMinutes(start)}–${formatMinutes(end)} WIB.\n` +
        'Pada jam itu konten tidak disetujui otomatis; konten menunggu tombol Setujui di Telegram.'
    );
    return;
  }

  await telegram.sendMessage(
    chatId,
    [
      'Format /auto:',
      '/auto on — nyalakan persetujuan otomatis',
      '/auto off — matikan persetujuan otomatis',
      '/auto batas 4 — batas harian (angka 1–6)',
      '/auto tenang 22 6 — jam tenang (jam WIB), /auto tenang off untuk mematikan',
    ].join('\n')
  );
}

async function handleTokenCommand(chatId, text) {
  const settings = await loadSettingsFile();
  const arg = String(text.trim().split(/\s+/)[1] || '').toLowerCase();
  if (['baru', 'ganti', 'perbarui', 'reset'].includes(arg)) {
    recordTokenStart(settings, new Date());
    await saveSettings(settings, 'token: catat token Meta baru');
    await telegram.sendMessage(
      chatId,
      [
        '✅ Tanggal token baru dicatat: ' + formatWib(new Date()),
        'Bot akan mengingatkan lagi 15 hari sebelum perkiraan kedaluwarsa (sekitar 60 hari).',
        '',
        'Pastikan token baru sudah dipasang di Secrets repo: IG_ACCESS_TOKEN (dan FB_PAGE_TOKEN bila dipakai).',
      ].join('\n')
    );
    return;
  }
  const st = tokenStatus(settings, new Date());
  if (!st.tracked) {
    await telegram.sendMessage(
      chatId,
      [
        '🔑 Umur token Instagram (Meta) belum tercatat.',
        `Token Meta berlaku sekitar ${TOKEN_LIFETIME_DAYS} hari.`,
        'Tanggal mulai dicatat otomatis saat konten pertama berhasil terbit, atau kirim /token baru setelah memasang token baru di Secrets repo.',
      ].join('\n')
    );
    return;
  }
  const state = st.leftDays <= TOKEN_WARN_DAYS ? '⚠️ segera diperbarui' : '✅ masih aman';
  await telegram.sendMessage(
    chatId,
    [
      '🔑 Umur token Instagram (Meta):',
      `• Tercatat dipakai sejak: ${formatWib(st.since)}`,
      `• Umur: ${st.usedDays} hari`,
      `• Perkiraan kedaluwarsa: ${formatWib(st.expiresAt)} (${TOKEN_LIFETIME_DAYS} hari setelah mulai) — sisa sekitar ${st.leftDays} hari`,
      `• Status: ${state}`,
      '',
      'Setelah memasang token baru di Secrets repo (IG_ACCESS_TOKEN), kirim /token baru.',
    ].join('\n')
  );
}

async function handleRetryCommand(chatId, text) {
  const id = String(text.trim().split(/\s+/)[1] || '').trim();
  if (!id) {
    await telegram.sendMessage(chatId, 'Format: /ulang ID_KONTEN\nID ada di pesan peringatan gagal terbit atau di /antri.');
    return;
  }
  const queue = await loadQueue();
  const item = queue.items.find((i) => i.id === id);
  if (!item) {
    await telegram.sendMessage(chatId, `Konten tidak ditemukan: ${id}`);
    return;
  }
  if (item.status !== 'failed') {
    await telegram.sendMessage(
      chatId,
      `Status konten sekarang: ${STATUS_LABEL[item.status] || item.status}. Hanya konten berstatus Gagal terbit yang bisa diulang.`
    );
    return;
  }
  if (!item.schedule?.feed) {
    const takenFeeds = queue.items
      .filter((i) => i.id !== item.id && i.status === 'scheduled' && i.schedule?.feed)
      .map((i) => i.schedule.feed);
    item.schedule = computeSchedule(new Date(), takenFeeds);
  }
  item.status = 'scheduled';
  delete item.publishAttempts;
  delete item.lastError;
  delete item.failedAt;
  await saveQueue(queue, `ulang: ${item.id}`);
  await gh.dispatchWorkflow('publish.yml');
  await telegram.sendMessage(
    chatId,
    [
      `🔄 Konten dijadwalkan ulang: ${item.title}`,
      `📸 Feed: ${formatWib(item.schedule.feed)}`,
      `📱 Cerita: ${formatWib(item.schedule.story)}`,
      '',
      'Penjadwal dijalankan sekarang. Bila masih gagal, bot akan memberi kabar lagi.',
    ].join('\n')
  );
}

// Ingatkan konten berstatus review yang lama menunggu dan slot feed berikutnya sudah dekat.
async function remindPendingReview(chatId) {
  if (!chatId) return;
  const queue = await loadQueue();
  const now = new Date();
  const waiting = queue.items.filter((i) => i.status === 'review' && i.images && !i.reviewRemindedAt);
  if (!waiting.length) return;
  const settings = await loadSettingsFile();
  const slot = nextFeedSlot(now, settings);
  if (!slot) return;
  const untilSlot = slot.getTime() - now.getTime();
  if (untilSlot > REVIEW_REMINDER_WINDOW_MS) return;
  const old = waiting.filter(
    (i) => now.getTime() - new Date(i.renderedAt || i.createdAt).getTime() >= REVIEW_REMINDER_AFTER_MS
  );
  if (!old.length) return;
  const stamp = now.toISOString();
  for (const i of old) i.reviewRemindedAt = stamp;
  await saveQueue(queue, `ingatkan: ${old.map((i) => i.id).join(',')}`);
  await telegram.sendMessage(
    chatId,
    [
      '⏰ Pengingat: konten di bawah sudah menunggu persetujuan lebih dari 2 jam.',
      `Slot feed berikutnya: ${formatWib(slot)} (sekitar ${Math.max(1, Math.round(untilSlot / 60000))} menit lagi).`,
      'Bila belum disetujui sampai waktu itu, slot terlewat dan konten masuk slot kosong berikutnya.',
      '',
      ...old.map((i) => `• ${i.title} (ID: ${i.id})`),
      '',
      'Buka pratinjau di atas lalu tekan ✅ Setujui. Ketik /antri untuk melihat antrean.',
    ].join('\n')
  );
}

async function startPlan(chatId, text) {
  const arg = String(text.trim().split(/\s+/)[1] || '').toLowerCase();
  let mode = await loadMode();
  if (arg) {
    const picked = MODE_ALIASES[arg];
    if (!picked) {
      await telegram.sendMessage(chatId, 'Mode tidak dikenal. Pilih: single, carousel, motion, atau cerita.');
      return;
    }
    mode = picked;
  }
  await gh.dispatchWorkflow('plan.yml', { mode });
  await telegram.sendMessage(
    chatId,
    `🧠 Tim perencana mulai bekerja memilih ide konten baru (mode: ${mode})...\n` +
      '✍️ Lalu tim editor menulis poin dan caption.\n' +
      '🎨 Setelah itu tim render membuat gambar/video feed dan cerita.\n\n' +
      'Pratinjau akan dikirim di chat ini untuk Anda setujui. Bisa kapan saja, tidak perlu menunggu jadwal otomatis.'
  );
}

async function handleCommand(chatId, text, messageId) {
  const cmd = text.split(/\s+/)[0].toLowerCase().replace(/@\w+$/, '');

  if (cmd === '/start' || cmd === '/bantuan' || cmd === '/help') {
    await telegram.sendMessage(chatId, HELP);
    return;
  }

  if (cmd === '/api') {
    await handleApiCommand(chatId, text, messageId);
    return;
  }

  if (cmd === '/akun' || cmd === '/wa' || cmd === '/kontak') {
    await handleProfileCommand(chatId, text, cmd);
    return;
  }

  if (cmd === '/jam' || cmd === '/jadwal' || cmd === '/jeda' || cmd === '/acak') {
    await handleScheduleCommand(chatId, cmd, text);
    return;
  }

  if (cmd === '/auto' || cmd === '/otomatis') {
    await handleAutoCommand(chatId, text);
    return;
  }

  if (cmd === '/token') {
    await handleTokenCommand(chatId, text);
    return;
  }

  if (cmd === '/ulang' || cmd === '/retry') {
    await handleRetryCommand(chatId, text);
    return;
  }

  if (cmd === '/mulai' || cmd === '/buat' || cmd === '/baru') {
    await startPlan(chatId, text);
    return;
  }

  if (cmd === '/mode') {
    const arg = text.split(/\s+/)[1] || '';
    const current = await loadMode();
    const list = Object.entries(MODES)
      .map(([k, v]) => `• ${k} — ${v}${k === current ? ' (aktif)' : ''}`)
      .join('\n');
    if (!arg) {
      await telegram.sendMessage(
        chatId,
        `🎛️ Mode postingan sekarang: ${current}\n\n${list}\n\nGanti dengan: /mode single, /mode carousel, /mode motion, /mode cerita, atau /mode acak.\nMode berlaku untuk konten baru berikutnya (perintah /mulai dan foto kiriman).\nMode acak memilih mode secara acak untuk tiap konten; jadwal otomatis harian tetap 5 gambar + 1 video per hari, dengan 2 konten fokus branding.`
      );
      return;
    }
    const mode = MODE_ALIASES[String(arg).toLowerCase()];
    if (!mode) {
      await telegram.sendMessage(chatId, 'Mode tidak dikenal. Pilih: single, carousel, motion, cerita, atau acak.');
      return;
    }
    await saveMode(mode);
    await telegram.sendMessage(chatId, `✅ Mode postingan diganti ke: ${mode} (${MODES[mode]}).\nBerlaku untuk konten baru berikutnya.`);
    return;
  }

  if (cmd === '/antri') {
    const queue = await loadQueue();
    const list = queue.items
      .filter((i) => i.status === 'review' || i.status === 'scheduled' || i.status === 'failed')
      .sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    if (!list.length) {
      await telegram.sendMessage(chatId, '📭 Antrean kosong. Ketik /mulai untuk membuat konten baru.');
      return;
    }
    const lines = ['📅 Antrean konten Ruang Tartil (WIB):', ''];
    list.slice(0, 12).forEach((item, idx) => {
      lines.push(`${idx + 1}. [${STATUS_LABEL[item.status] || item.status}] ${item.title}`);
      if (item.status === 'failed') {
        lines.push(`   ⚠️ Penyebab: ${item.lastError || 'tidak diketahui'} (gagal ${item.publishAttempts || 0} kali)`);
        lines.push(`   Perbaiki lalu kirim /ulang ${item.id}`);
      } else if (item.status === 'scheduled' && item.schedule) {
        lines.push(`   📸 Feed: ${formatWib(item.schedule.feed)}`);
        lines.push(`   📱 Cerita: ${formatWib(item.schedule.story)}`);
      } else {
        lines.push('   Belum dijadwalkan — tunggu pratinjau lalu tekan Setujui.');
      }
      lines.push(`   ID: ${item.id}`);
    });
    await telegram.sendMessage(chatId, lines.join('\n'));
    return;
  }

  if (cmd === '/terbit') {
    const queue = await loadQueue();
    const list = queue.items
      .filter((i) => i.status === 'published')
      .sort((a, b) => new Date(b.publishedAt || b.createdAt) - new Date(a.publishedAt || a.createdAt));
    if (!list.length) {
      await telegram.sendMessage(chatId, 'Belum ada konten yang terbit.');
      return;
    }
    const lines = ['✅ Konten yang sudah terbit:', ''];
    list.slice(0, 8).forEach((item) => {
      const feed = item.published?.feed;
      const fb = item.published?.facebook;
      lines.push(`• ${item.title} — ${formatWib(item.publishedAt || item.createdAt)}`);
      if (feed?.permalink) lines.push(`  IG: ${feed.permalink}`);
      if (fb?.permalink) lines.push(`  FB: ${fb.permalink}`);
    });
    await telegram.sendMessage(chatId, lines.join('\n'));
    return;
  }

  await telegram.sendMessage(chatId, 'Perintah tidak dikenal. Ketik /bantuan untuk melihat daftar perintah.');
}

// Ambil foto terbesar dari pesan Telegram (foto biasa atau dokumen gambar).
function pickPhoto(message) {
  if (Array.isArray(message.photo) && message.photo.length) {
    return { fileId: message.photo[message.photo.length - 1].file_id, ext: 'jpg' };
  }
  const doc = message.document;
  if (doc && /^image\//i.test(doc.mime_type || '')) {
    const name = String(doc.file_name || '').toLowerCase();
    let ext = 'jpg';
    if (name.endsWith('.png')) ext = 'png';
    else if (name.endsWith('.webp')) ext = 'webp';
    return { fileId: doc.file_id, ext, size: doc.file_size || 0 };
  }
  return null;
}

// Album Telegram dikirim sebagai beberapa pesan terpisah dengan media_group_id yang sama.
// Kumpulkan dulu beberapa detik, lalu proses sekaligus sebagai satu carousel.
const ALBUM_WAIT_MS = 2500;
const pendingAlbums = new Map();

async function handlePhotoMessage(message) {
  const chatId = message.chat.id;
  const picked = pickPhoto(message);
  if (!picked) return;

  if (message.media_group_id) {
    const gid = message.media_group_id;
    let entry = pendingAlbums.get(gid);
    if (!entry) {
      entry = { chatId, photos: [], caption: '', timer: null };
      pendingAlbums.set(gid, entry);
    }
    entry.photos.push(picked);
    if (message.caption) entry.caption = String(message.caption).trim();
    if (entry.timer) clearTimeout(entry.timer);
    entry.timer = setTimeout(async () => {
      pendingAlbums.delete(gid);
      try {
        await queuePhotos(entry.chatId, entry.photos, entry.caption);
      } catch (err) {
        console.error('album:', err.message);
        await telegram.notify(`⚠️ Bot gagal memproses album foto: ${err.message}`);
      }
    }, ALBUM_WAIT_MS);
    return;
  }

  await queuePhotos(chatId, [picked], String(message.caption || '').trim());
}

async function queuePhotos(chatId, photos, caption) {
  for (const p of photos) {
    if (p.size > MAX_PHOTO_BYTES) {
      await telegram.sendMessage(chatId, '⚠️ Foto terlalu besar (maksimal 10 MB). Perkecil dulu lalu kirim lagi.');
      return;
    }
  }

  await telegram.sendMessage(
    chatId,
    photos.length > 1
      ? `⏳ ${photos.length} foto diterima. Sedang disimpan dan dibuat slide carousel...`
      : '⏳ Foto diterima. Sedang disimpan dan dibuat gambar postingan...'
  );

  const buffers = [];
  for (const p of photos) {
    const buf = await telegram.downloadFile(p.fileId);
    if (buf.length > MAX_PHOTO_BYTES) {
      await telegram.sendMessage(chatId, '⚠️ Foto terlalu besar (maksimal 10 MB). Perkecil dulu lalu kirim lagi.');
      return;
    }
    buffers.push({ buf, ext: p.ext });
  }

  const id = newItemId();
  const mode = await loadMode();
  const isCarousel = buffers.length > 1 || mode === 'carousel';
  const rels = [];
  for (let i = 0; i < buffers.length; i++) {
    const rel = `content/uploads/${id}${buffers.length > 1 ? `-${i + 1}` : ''}.${buffers[i].ext}`;
    await gh.putBinaryFile(rel, buffers[i].buf, `foto: ${id}${buffers.length > 1 ? ` (${i + 1}/${buffers.length})` : ''}`);
    rels.push(rel);
  }

  const rawTitle = caption ? caption.split(/\r?\n/)[0].slice(0, 80) : 'Foto Ruang Tartil';
  const queue = await loadQueue();
  // Pemeriksa judul ganda: judul foto kiriman tidak boleh sama dengan konten lain.
  const titleDup = findDuplicateTitle(queue, rawTitle);
  const title = uniqueTitle(queue, rawTitle);
  queue.items.push({
    id,
    createdAt: new Date().toISOString(),
    status: 'review',
    mode: isCarousel ? 'carousel' : 'single',
    source: 'foto',
    category: 'Kiriman Anda',
    title,
    points: [],
    caption: caption || "Mari semangat belajar Al-Qur'an bersama Ruang Tartil.",
    hashtags: [],
    storyText: '',
    ...(isCarousel ? { photos: rels } : { photo: rels[0] }),
    images: null,
    schedule: null,
    published: {},
  });
  await saveQueue(queue, `foto: ${id}`);
  await gh.dispatchWorkflow('render.yml', { item_id: id });

  let info = '🖼️ Foto masuk antrean sebagai postingan satu gambar.';
  if (isCarousel && rels.length > 1) {
    info = `🖼️ ${rels.length} foto masuk antrean sebagai carousel (${rels.length} slide).`;
  } else if (isCarousel) {
    info = '🖼️ Foto masuk antrean sebagai carousel: slide 1 = poster Anda, slide 2 = slide penutup otomatis.';
  }

  await telegram.sendMessage(
    chatId,
    [
      info,
      `Judul: ${title}`,
      titleDup
        ? `⚠️ Pemeriksa judul ganda: judul "${rawTitle}" sudah dipakai konten lain (${titleDup.id}), diberi pembeda menjadi "${title}".`
        : '',
      `ID: ${id}`,
      '',
      '🎨 Tim render sedang menyiapkan gambar slide dan cerita.',
      'Pratinjau akan dikirim di chat ini sebentar lagi.',
      '',
      caption ? '✅ Caption dari pesan Anda dipakai apa adanya.' : 'ℹ️ Tanpa caption, sistem memakai caption singkat bawaan. Kirim foto beserta caption dalam satu pesan bila ingin caption sendiri.',
    ]
      .filter(Boolean)
      .join('\n')
  );
}

// Hapus media Supabase milik konten yang ditolak atau direvisi (dibatalkan).
// Bila gagal, skrip pembersih di penjadwal akan mencoba lagi.
async function dropItemMedia(item) {
  if (!item.media && !(item.storagePaths || []).length) return;
  if (!supabase.enabled()) return;
  try {
    const n = await supabase.deleteItemMedia(item);
    item.mediaDeletedAt = new Date().toISOString();
    item.mediaDeletedReason = 'dibatalkan';
    console.log(`Media ${item.id} dihapus dari Supabase: ${n} berkas`);
  } catch (err) {
    console.error('hapus media:', err.message);
  }
}

async function handleCallback(cb) {
  const chatId = cb.message?.chat?.id;
  if (!isOwner(chatId)) return;
  const messageId = cb.message?.message_id;
  const baseCaption = cb.message?.caption || '';

  const [action, id] = String(cb.data || '').split('|');
  if (!action || !id) {
    await telegram.answerCallback(cb.id, 'Tombol tidak dikenali.');
    return;
  }

  const queue = await loadQueue();
  const item = queue.items.find((i) => i.id === id);
  if (!item) {
    await telegram.answerCallback(cb.id, 'Konten tidak ditemukan.');
    return;
  }

  if (action === 'approve') {
    if (item.status !== 'review') {
      await telegram.answerCallback(cb.id, `Status sekarang: ${STATUS_LABEL[item.status] || item.status}`);
      return;
    }
    // Cari slot feed kosong berikutnya sesuai jam di /jam (bawaan 6 jam: 07.00–21.00 WIB).
    const takenFeeds = queue.items
      .filter((i) => i.id !== item.id && i.status === 'scheduled' && i.schedule?.feed)
      .map((i) => i.schedule.feed);
    item.schedule = computeSchedule(new Date(), takenFeeds);
    item.status = 'scheduled';
    item.approvedAt = new Date().toISOString();
    await saveQueue(queue, `setujui: ${item.id}`);
    await telegram.answerCallback(cb.id, 'Terjadwal ✅');
    await telegram.editMessageText(
      chatId,
      messageId,
      baseCaption +
        `\n\n✅ Disetujui & terjadwal.\n📸 Feed: ${formatWib(item.schedule.feed)}\n📱 Cerita: ${formatWib(item.schedule.story)}`,
      { reply_markup: { inline_keyboard: [] } }
    );
    return;
  }

  if (action === 'now') {
    if (item.status !== 'review') {
      await telegram.answerCallback(cb.id, `Status sekarang: ${STATUS_LABEL[item.status] || item.status}`);
      return;
    }
    if (!item.images) {
      await telegram.answerCallback(cb.id, 'Gambar/video belum selesai dibuat.');
      return;
    }
    const now = new Date().toISOString();
    // Feed dan cerita dijadwalkan tepat sekarang, lalu penjadwal dijalankan langsung.
    item.schedule = { feed: now, story: now };
    item.status = 'scheduled';
    item.approvedAt = now;
    item.publishNow = true;
    await saveQueue(queue, `terbitkan sekarang: ${item.id}`);
    await gh.dispatchWorkflow('publish.yml');
    await telegram.answerCallback(cb.id, 'Diterbitkan sekarang 🚀');
    await telegram.editMessageText(
      chatId,
      messageId,
      baseCaption +
        '\n\n🚀 Disetujui & sedang diterbitkan sekarang.\nFeed dan cerita diunggah ke Instagram tanpa menunggu jam jadwal.\nHasil (tautan postingan) akan dikirim di chat ini beberapa menit lagi.',
      { reply_markup: { inline_keyboard: [] } }
    );
    return;
  }

  // Konten yang sudah dijadwalkan lewat persetujuan otomatis masih boleh direvisi/ditolak
  // selama belum terbit.
  const canUndoAuto = item.status === 'scheduled' && item.autoApproved && !item.published?.feed;

  if (action === 'revise') {
    if (item.status !== 'review' && !canUndoAuto) {
      await telegram.answerCallback(cb.id, `Status sekarang: ${STATUS_LABEL[item.status] || item.status}`);
      return;
    }
    if (canUndoAuto) {
      item.schedule = null;
      delete item.autoApproved;
    }
    await dropItemMedia(item);
    item.status = 'revisi';
    item.note = 'Sedang direvisi editor';
    await saveQueue(queue, `revisi: ${item.id}`);
    await gh.dispatchWorkflow('plan.yml', { revision_of: item.id });
    await telegram.answerCallback(cb.id, 'Dikirim ke editor ✏️');
    await telegram.editMessageText(chatId, messageId, baseCaption + '\n\n✏️ Sedang direvisi tim editor. Pratinjau baru akan dikirim.', {
      reply_markup: { inline_keyboard: [] },
    });
    return;
  }

  if (action === 'reject') {
    if (item.status !== 'review' && !canUndoAuto) {
      await telegram.answerCallback(cb.id, `Status sekarang: ${STATUS_LABEL[item.status] || item.status}`);
      return;
    }
    if (canUndoAuto) {
      item.schedule = null;
      delete item.autoApproved;
    }
    await dropItemMedia(item);
    item.status = 'rejected';
    item.rejectedAt = new Date().toISOString();
    await saveQueue(queue, `tolak: ${item.id}`);
    await telegram.answerCallback(cb.id, 'Ditolak ❌');
    await telegram.editMessageText(chatId, messageId, baseCaption + '\n\n❌ Ditolak. Tidak akan diposting.', {
      reply_markup: { inline_keyboard: [] },
    });
    return;
  }

  await telegram.answerCallback(cb.id, 'Aksi tidak dikenal.');
}

async function main() {
  if (!process.env.TELEGRAM_BOT_TOKEN) throw new Error('TELEGRAM_BOT_TOKEN belum diisi.');
  const endAt = Date.now() + MAX_MINUTES * 60 * 1000;
  console.log(`Bot mulai. Aktif sampai ${new Date(endAt).toISOString()} (sekitar ${MAX_MINUTES} menit).`);

  let offset = 0;
  let lastReviewCheck = 0;
  while (Date.now() < endAt) {
    if (Date.now() - lastReviewCheck >= REVIEW_CHECK_INTERVAL_MS) {
      lastReviewCheck = Date.now();
      try {
        await remindPendingReview(OWNER || telegram.CHAT_ID());
      } catch (err) {
        console.error('pengingat:', err.message);
      }
    }
    let updates;
    try {
      updates = await telegram.getUpdates(offset, 50);
    } catch (err) {
      console.error('poll:', err.message);
      await telegram.sleep(5000);
      continue;
    }
    for (const u of updates) {
      offset = u.update_id + 1;
      try {
        if (u.message) {
          const chatId = u.message.chat?.id;
          if (!isOwner(chatId)) continue;
          if (u.message.photo || (u.message.document && /^image\//i.test(u.message.document.mime_type || ''))) {
            await handlePhotoMessage(u.message);
          } else if (u.message.text && u.message.text.trim().startsWith('/')) {
            await handleCommand(chatId, u.message.text.trim(), u.message.message_id);
          } else {
            await telegram.sendMessage(chatId, 'Ketik /bantuan untuk melihat perintah yang tersedia, atau kirim foto untuk dijadwalkan.');
          }
        } else if (u.callback_query) {
          await handleCallback(u.callback_query);
        }
      } catch (err) {
        console.error('handler:', err.message);
        await telegram.notify(`⚠️ Bot error: ${err.message}`);
      }
    }
  }
  // Konfirmasi update terakhir supaya tidak diproses ulang oleh bot berikutnya.
  try {
    await telegram.getUpdates(offset, 0);
  } catch {
    // tidak wajib
  }
  console.log('Bot berhenti sementara. Meneruskan ke giliran berikutnya.');
  // Picu sendiri giliran bot berikutnya supaya tidak ada jeda menunggu jadwal
  // GitHub (jadwal bisa tertunda lebih dari 1 jam). Bila gagal, jadwal tetap
  // menjadi cadangan.
  try {
    await gh.dispatchWorkflow('telegram-bot.yml');
    console.log('Giliran bot berikutnya sudah dipicu.');
  } catch (err) {
    console.error('Gagal memicu giliran berikutnya:', err.message);
  }
}

main().catch((err) => {
  console.error('GAGAL:', err.message);
  process.exit(1);
});
