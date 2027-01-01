// Tim AI: Perencana Konten dan Editor Konten.
// Memakai API yang kompatibel dengan OpenAI Chat Completions
// (misalnya Gemini, BytePlus ModelArk, atau OpenAI).
// Mendukung beberapa kunci API: kunci utama + 2 kunci cadangan.
// Bila satu kunci gagal (misalnya kuota harian habis), sistem mencoba kunci berikutnya.
// Kunci yang diisi lewat bot Telegram disimpan terenkripsi di content/settings.json.
const crypto = require('crypto');
const { loadPosts, loadSettings } = require('./common');

const KEY_NAMES = ['AI_API_KEY', 'AI_API_KEY_2', 'AI_API_KEY_3'];
const GEMINI = {
  base: 'https://generativelanguage.googleapis.com/v1beta/openai',
  model: 'gemini-2.5-flash',
};
const DEFAULT_BASE = 'https://ark.ap-southeast.bytepluses.com/api/v3';

// ---------- Enkripsi kunci (AES-256-GCM, kunci turunan dari TELEGRAM_BOT_TOKEN) ----------
function deriveKey(secret) {
  return crypto.createHash('sha256').update('ruang-tartil-ai-keys:' + String(secret)).digest();
}

function encryptKeys(keys, secret) {
  if (!secret) throw new Error('TELEGRAM_BOT_TOKEN belum diisi, kunci tidak bisa disimpan.');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', deriveKey(secret), iv);
  const enc = Buffer.concat([cipher.update(JSON.stringify(keys), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]).toString('base64');
}

function decryptKeys(blob, secret) {
  try {
    if (!blob || !secret) return [];
    const buf = Buffer.from(String(blob), 'base64');
    const iv = buf.subarray(0, 12);
    const tag = buf.subarray(12, 28);
    const enc = buf.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', deriveKey(secret), iv);
    decipher.setAuthTag(tag);
    const out = Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
    const arr = JSON.parse(out);
    return Array.isArray(arr) ? arr.map((k) => String(k).trim()).filter(Boolean) : [];
  } catch {
    return [];
  }
}

function botSecret() {
  return (process.env.TELEGRAM_BOT_TOKEN || '').trim();
}

// Daftar kunci tersimpan di settings (hasil enkripsi dari bot Telegram).
function storedKeys(aiSettings) {
  const a = aiSettings || loadSettings().ai || {};
  return a.keysEnc ? decryptKeys(a.keysEnc, botSecret()) : [];
}

function aiConfig() {
  const a = loadSettings().ai || {};
  const envKeys = KEY_NAMES.map((n) => (process.env[n] || '').trim()).filter(Boolean);
  const keys = [...new Set([...storedKeys(a), ...envKeys])];
  return {
    keys,
    model: String(a.model || process.env.AI_MODEL || '').trim(),
    base: String(a.base || process.env.AI_BASE_URL || DEFAULT_BASE)
      .trim()
      .replace(/\/+$/, ''),
    provider: a.provider || '',
  };
}

function aiEnabled() {
  const c = aiConfig();
  return Boolean(c.keys.length && c.model);
}

function parseJson(text) {
  const cleaned = String(text)
    .replace(/```json/gi, '')
    .replace(/```/g, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1) throw new Error('Balasan AI bukan JSON.');
  return JSON.parse(cleaned.slice(start, end + 1));
}

// Kode yang biasanya sementara (sibuk / kuota per menit penuh): tunggu lalu ulangi.
const RETRYABLE = new Set([429, 500, 503]);
const MAX_TRIES = 4;

// Lama tunggu dari pesan error (mis. "Please retry in 44.5s" atau retryDelay 44s).
function retryDelayMs(message) {
  const s = String(message || '');
  const m = /retry in ([\d.]+)s/i.exec(s) || /retryDelay[^\d]*(\d+)s/i.exec(s);
  if (m) return Math.min(65000, Math.max(3000, Math.ceil(parseFloat(m[1]) * 1000) + 1500));
  return 15000;
}

async function chatJSON(system, user) {
  const c = aiConfig();
  if (!c.keys.length) throw new Error('API key AI belum diisi.');
  if (!c.model) throw new Error('Nama model AI belum diisi.');

  const errors = [];
  for (let i = 0; i < c.keys.length; i++) {
    if (i > 0) console.log(`Mencoba kunci AI cadangan ke-${i} ...`);
    for (let attempt = 1; attempt <= MAX_TRIES; attempt++) {
      try {
        const res = await fetch(`${c.base}/chat/completions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${c.keys[i]}` },
          body: JSON.stringify({
            model: c.model,
            temperature: 0.8,
            messages: [
              { role: 'system', content: system },
              { role: 'user', content: user },
            ],
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || data.error) {
          const msg = data.error?.message || JSON.stringify(data);
          throw new Error(`AI error (${res.status}): ${msg}`);
        }
        const text = data.choices?.[0]?.message?.content || '';
        return parseJson(text);
      } catch (err) {
        const st = Number((/AI error \((\d+)\)/.exec(err.message) || [])[1] || 0);
        if (RETRYABLE.has(st) && attempt < MAX_TRIES) {
          const wait = retryDelayMs(err.message);
          console.log(
            `AI sibuk/kuota penuh (kunci ${i + 1}, coba ${attempt}/${MAX_TRIES}). Tunggu ${Math.round(wait / 1000)} dtk ...`
          );
          await new Promise((r) => setTimeout(r, wait));
          continue;
        }
        errors.push(`kunci ${i + 1}: ${err.message}`);
        console.error(`AI gagal dengan kunci ${i + 1}: ${err.message}`);
        break;
      }
    }
  }
  throw new Error(`Semua kunci AI gagal dipakai. ${errors.join(' | ')}`);
}

function cleanList(value, maxItems, maxWords) {
  const arr = Array.isArray(value) ? value : [];
  return arr
    .map((s) => String(s).replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .slice(0, maxItems)
    .map((s) => s.split(' ').slice(0, maxWords).join(' '));
}

// ---------- PERENCANA KONTEN ----------

function libraryDraft(libraryItem) {
  return {
    source: 'pustaka',
    libraryId: libraryItem.id,
    category: libraryItem.category,
    title: libraryItem.title,
    points: libraryItem.points.slice(0, 4),
    caption: libraryItem.caption,
    storyText: libraryItem.points[0],
    storyLines: [],
    hashtags: [],
    arab: libraryItem.arab || '',
    arabNote: libraryItem.arabNote || '',
  };
}

// Kata kunci fokus pengguna (dari panel web) untuk mencocokkan item pustaka.
const FOCUS_STOP = new Set([
  'yang', 'dan', 'di', 'ke', 'dari', 'untuk', 'dengan', 'pada', 'dalam', 'atau', 'agar',
  'itu', 'ini', 'tidak', 'juga', 'bisa', 'akan', 'lebih', 'saat', 'cara', 'tips', 'anak',
  'belajar', 'konten', 'postingan', 'tentang', 'buat', 'bikin', 'mau', 'ingin', 'fokus',
]);

function focusKeywords(focus) {
  const text = [focus && focus.topik, focus && focus.arahan].filter(Boolean).join(' ').toLowerCase();
  return [...new Set(text.split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !FOCUS_STOP.has(w)))];
}

// Kategori yang pustakanya memuat teks Arab (huruf hijaiyah / ayat Al-Qur'an).
// Tema ini wajib diambil dari pustaka, bukan ditulis AI, supaya teks Arabnya benar.
function arabCategories(posts) {
  const items = (posts && posts.items) || [];
  return [...new Set(items.filter((p) => p.arab).map((p) => p.category).filter(Boolean))];
}

function isArabCategory(category, posts) {
  return arabCategories(posts).includes(String(category || '').trim());
}

// Ambil item pustaka bertema Arab: utamakan yang belum dipakai; bila stok
// habis, ulangi dari awal pustaka supaya konten tetap dari pustaka.
function pickArabLibrary(posts, usedIds, options = {}) {
  const cats = arabCategories(posts);
  const needCat = String(options.category || '').trim();
  const themes = (Array.isArray(options.themes) ? options.themes : []).filter((t) => cats.includes(t));
  const opt = {
    branding: false,
    focus: options.focus || null,
    category: cats.includes(needCat) ? needCat : '',
    themes: cats.includes(needCat) ? [] : themes,
  };
  let next = pickLibraryItem(posts, usedIds || [], opt);
  if (!next) next = pickLibraryItem(posts, [], opt);
  return next;
}

// Pilih item pustaka yang belum dipakai. Untuk konten branding, utamakan
// item kategori Branding. Bila pengguna memberi fokus (topik/arahan di panel
// web), utamakan item yang cocok dengan fokus itu. options.isTitleTaken(nilai)
// boleh dipakai untuk melewati item yang judulnya sudah dipakai konten lain.
function pickLibraryItem(posts, usedIds = [], options = {}) {
  const used = new Set(usedIds);
  const isTaken = typeof options.isTitleTaken === 'function' ? options.isTitleTaken : () => false;
  const themes = Array.isArray(options.themes) ? options.themes.filter(Boolean) : [];
  const needCat = String(options.category || '').trim();
  const ok = (p) =>
    !used.has(p.id) &&
    !isTaken(p.title) &&
    (!needCat || p.category === needCat) &&
    (!themes.length || themes.includes(p.category) || p.category === needCat);
  const fokus = options.focus && options.focus.aktif ? options.focus : null;
  const keywords = fokus ? focusKeywords(fokus) : [];
  if (keywords.length) {
    const scored = posts.items
      .filter(ok)
      .map((p) => {
        const hay = `${p.category} ${p.title} ${(p.points || []).join(' ')} ${p.caption || ''}`.toLowerCase();
        return { p, score: keywords.reduce((n, w) => n + (hay.includes(w) ? 1 : 0), 0) };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score);
    if (scored.length) return scored[0].p;
  }
  let next = null;
  if (options.branding) next = posts.items.find((p) => ok(p) && p.category === 'Branding');
  if (!next && options.branding) {
    // Stok branding habis: pakai konten biasa dengan caption bernuansa branding.
    next = posts.items.find((p) => ok(p) && p.category !== 'Branding');
  }
  if (!next) next = posts.items.find(ok);
  return next || null;
}

async function asPlanner(context) {
  const posts = loadPosts();
  const recentTitles = context.recentTitles || [];
  const autoTopic = Boolean(context.focus && context.focus.sumber === 'ai');
  const manualFocus = context.focus && context.focus.aktif && !autoTopic ? context.focus : null;
  const themes = Array.isArray(context.themes) ? context.themes.map((t) => String(t || '').trim()).filter(Boolean) : [];
  const forcedCategory = String(context.forcedCategory || '').trim();
  const arabCats = arabCategories(posts);
  // Tema huruf hijaiyah / ayat Al-Qur'an: teks Arab diambil dari pustaka.
  const libTheme =
    (forcedCategory && arabCats.includes(forcedCategory)) ||
    (!forcedCategory && themes.length > 0 && themes.every((t) => arabCats.includes(t)));
  if (libTheme) {
    const next = pickArabLibrary(posts, context.usedLibraryIds || [], {
      category: forcedCategory,
      themes,
      focus: manualFocus,
    });
    if (next) return libraryDraft(next);
  }
  if (!aiEnabled()) {
    // Mode pustaka: ambil item perpustakaan yang belum pernah dipakai.
    const next =
      pickLibraryItem(posts, context.usedLibraryIds || [], {
        branding: context.branding,
        focus: manualFocus,
        themes,
        category: forcedCategory,
      }) || posts.items[0];
    return libraryDraft(next);
  }

  const focus = context.focus && context.focus.aktif ? context.focus : null;
  let focusRules = [];
  if (focus && autoTopic) {
    focusRules = [
      'TOPIK OTOMATIS DARI AI: pengguna memilih topik dipilih otomatis oleh AI. Tentukan sendiri topik yang segar, bermanfaat, dan sesuai tema atau jadwal yang dipilih.',
      focus.arahan ? `- Catatan pengguna: ${focus.arahan}` : '',
      '- Jangan menunggu topik manual; pilih topik yang belum ada di daftar judul.',
    ].filter(Boolean);
  } else if (focus) {
    focusRules = [
      'FOKUS DARI PENGGUNA (wajib diikuti): pengguna mengarahkan konten berikutnya.',
      focus.topik ? `- Topik yang diminta: ${focus.topik}` : '',
      focus.arahan ? `- Arahan/diskusi pengguna: ${focus.arahan}` : '',
      '- Pilih ide dan sudut pandang yang sesuai fokus itu. Arahan pengguna lebih utama daripada variasi otomatis.',
    ].filter(Boolean);
  }
  const themeRules = [];
  if (forcedCategory) themeRules.push(`- Kategori konten wajib: "${forcedCategory}".`);
  else if (themes.length) themeRules.push(`- Pilih kategori dari tema yang dipilih pengguna: ${themes.join(', ')}.`);

  const brandingRules = [
    'Misi utama akun ini adalah BRANDING Ruang Tartil: membangun kepercayaan orang tua dan mengenalkan kelas belajar Al-Qur\'an online untuk anak TK–SMP.',
    'Setiap konten harus terasa membangun citra Ruang Tartil: hangat, terpercaya, dan mengajak bergabung, tanpa menyebut harga, diskon, jumlah murid, sertifikat, atau garansi yang tidak ada di data.',
  ];
  const brandingExtra = context.branding
    ? [
        'Konten ini khusus BRANDING: pakai kategori "Branding" dan pilih sudut pandang yang membuat orang tua percaya dan ingin mendaftar, misalnya pentingnya bimbingan guru, belajar tartil secara terarah, atau mendampingi anak sejak dini.',
      ]
    : [];

  const system = [
    'Kamu adalah PERENCANA KONTEN untuk Ruang Tartil (@ruang.tartil), wadah belajar Al-Qur\'an online untuk anak TK–SMP di Indonesia.',
    'Tugasmu memilih SATU ide konten Instagram baru: tips praktis seputar membaca Al-Qur\'an dengan tartil (tajwid dasar, makhraj, adab, kebiasaan belajar) untuk orang tua dan santri pemula.',
    ...brandingRules,
    ...brandingExtra,
    ...themeRules,
    ...focusRules,
    'Aturan wajib:',
    '- Gunakan hanya pengetahuan tajwid yang mapan dan umum. Jangan mengarang hadis, ayat, nomor, atau dalil.',
    '- Tanpa tulisan Arab; gunakan huruf Latin.',
    `- Jangan memilih kategori ${arabCats.join(', ')}; tema itu memakai teks Arab dari pustaka.`,
    '- Bahasa Indonesia sederhana dan hangat.',
    '- Judul maksimal 6 kata, tanpa tanda seru.',
    '- Tepat 3 poin, tiap poin maksimal 16 kata.',
    '- storyText: 1 kalimat pengingat maksimal 14 kata untuk Instagram Stories.',
    '- storyLines: 5 kalimat pendek untuk narasi video, gaya bicara lisan yang hangat dan santai seperti sedang ngobrol dengan teman. Susunannya: 1 kalimat pembuka, 3 kalimat isi (satu per poin, pakai kata-kata sendiri, jangan menyalin poin), 1 kalimat penutup berisi ajakan. Tiap kalimat maksimal 12 kata, tanpa istilah kaku, tanpa basa-basi panjang.',
    '- Pilih topik yang berbeda dari daftar yang sudah ada.',
    'Balas HANYA JSON valid dengan bentuk: {"category":"...","title":"...","points":["...","...","..."],"storyText":"...","storyLines":["...","...","...","...","..."]}',
  ].join('\n');

  const user = JSON.stringify({
    kategori_yang_sering_dipakai: [...new Set(posts.items.map((p) => p.category))],
    judul_yang_sudah_ada: [...recentTitles, ...posts.items.map((p) => p.title)].slice(0, 60),
    gaya_penulisan: context.style ? `${context.style.label}: ${context.style.hint}` : '',
    fokus_branding: context.branding ? 'ya, wajib' : 'halus, cukup di caption',
    topik_otomatis_ai: autoTopic ? 'ya' : '',
    tema_dipilih: themes.length ? themes : '',
    fokus_konten: focus && !autoTopic ? { topik: focus.topik, arahan: focus.arahan } : '',
  });

  const out = await chatJSON(system, user);
  let category = forcedCategory || String(out.category || 'Tajwid Dasar').slice(0, 40);
  if (!forcedCategory && themes.length && !themes.includes(category) && !(context.branding && category === 'Branding')) {
    category = themes[0];
  }
  // Bila AI tetap memilih tema Arab, pakai item pustaka untuk tema itu.
  if (arabCats.includes(category)) {
    const next = pickArabLibrary(posts, context.usedLibraryIds || [], { category, focus: manualFocus });
    if (next) return libraryDraft(next);
  }
  return {
    source: 'ai',
    category,
    title: String(out.title || '').slice(0, 80),
    points: cleanList(out.points, 4, 20),
    storyText: String(out.storyText || '').slice(0, 140),
    storyLines: cleanList(out.storyLines, 5, 16),
    caption: '',
    hashtags: [],
  };
}

// ---------- EDITOR KONTEN ----------

async function asEditor(draft, context = {}) {
  const posts = loadPosts();
  if (!aiEnabled()) {
    // Mode pustaka: pakai caption yang sudah ada.
    return {
      title: draft.title,
      points: draft.points,
      caption: draft.caption,
      hashtags: [],
      storyText: draft.storyText || draft.points[0],
      storyLines: draft.storyLines || [],
      arab: draft.arab || '',
      arabNote: draft.arabNote || '',
    };
  }

  const focus = context.focus && context.focus.aktif ? context.focus : null;
  const system = [
    'Kamu adalah EDITOR KONTEN untuk Ruang Tartil (@ruang.tartil), wadah belajar Al-Qur\'an online untuk anak TK–SMP.',
    'Tugasmu menyempurnakan draf dari Perencana Konten.',
    '- Bila ada fokus_konten atau permintaan_khusus dari pengguna, ikuti arahan itu (nada, sudut pandang, atau bagian yang diminta) selama tidak melanggar aturan di bawah.',
    'Aturan wajib:',
    '- Perbaiki poin agar jelas, akurat, dan mudah dipahami. Tetap 3 poin (maksimal 4), tiap poin maksimal 16 kata.',
    '- Tulis caption Instagram 2–4 kalimat: hangat, mengajak, diakhiri pertanyaan atau ajakan singkat. Tanpa hashtag dan tanpa tulisan Arab.',
    '- Caption harus memperkuat branding: sebut Ruang Tartil atau kelas tartil online untuk anak TK–SMP secara halus di salah satu kalimat (jangan berulang-ulang). Jangan menyebut harga, diskon, jumlah murid, sertifikat, atau garansi.',
    '- Bila draf memuat teks Arab (arab), salin teks Arab dan arabNote itu apa adanya, jangan diubah.',
    draft.arab ? '- Teks Arab berasal dari pustaka Al-Qur\'an. Jangan mengubah arti poin dan jangan mengarang ayat atau dalil.' : '',
    '- Ikuti gaya penulisan pada data user (gaya_penulisan) untuk nada dan susunan caption. Gaya boleh berbeda tiap konten.',
    '- Tulis 5–7 hashtag relevan berbahasa Indonesia/Inggris, diawali #, tanpa spasi.',
    '- Pertahankan atau pertajam storyText (1 kalimat pengingat, maksimal 14 kata).',
    '- Pertahankan atau pertajam storyLines: 5 kalimat narasi video (pembuka, 3 isi, penutup) dengan bahasa lisan yang hangat dan natural seperti bercerita ke teman. Jangan menyalin poin mentah-mentah, tiap kalimat maksimal 12 kata.',
    '- Jangan mengarang dalil, hadis, atau nomor.',
    'Balas HANYA JSON valid: {"title":"...","points":["...","...","..."],"caption":"...","hashtags":["#..."],"storyText":"...","storyLines":["...","...","...","...","..."]}',
  ].join('\n');

  const user = JSON.stringify({
    draf: {
      category: draft.category,
      title: draft.title,
      points: draft.points,
      storyText: draft.storyText,
      storyLines: draft.storyLines || [],
      arab: draft.arab || '',
      arabNote: draft.arabNote || '',
    },
    permintaan_khusus: context.revisionNote || '',
    fokus_konten: focus ? { topik: focus.topik, arahan: focus.arahan } : '',
    gaya_penulisan: context.style ? `${context.style.label}: ${context.style.hint}` : '',
    hashtag_bawaan: posts.hashtags,
  });

  const out = await chatJSON(system, user);
  const points = cleanList(out.points, 4, 20);
  const hashtags = cleanList(out.hashtags, 7, 3)
    .map((t) => (t.startsWith('#') ? t : '#' + t))
    .map((t) => t.replace(/\s+/g, ''));
  const storyLines = cleanList(out.storyLines, 5, 16);
  return {
    title: String(out.title || draft.title).slice(0, 80),
    points: points.length ? points : draft.points,
    caption: String(out.caption || draft.caption || '').slice(0, 700),
    hashtags,
    storyText: String(out.storyText || draft.storyText || points[0] || '').slice(0, 140),
    storyLines: storyLines.length ? storyLines : draft.storyLines || [],
    arab: draft.arab || '',
    arabNote: draft.arabNote || '',
  };
}

// ---------- RENCANA MINGGUAN ----------
// Minta AI mengisi topik singkat untuk tiap slot rencana 7 hari. Mode dan tema
// tiap slot sudah ditentukan pemanggil; AI hanya melengkapi topiknya.
async function buildWeekTopics(slots, context = {}) {
  const list = Array.isArray(slots) ? slots : [];
  const fallback = () => {
    const posts = loadPosts();
    const used = new Set(context.recentTitles || []);
    const items = posts.items || [];
    return list.map((s) => {
      const pick = items.find((p) => p.category === s.category && !used.has(p.title));
      if (pick) {
        used.add(pick.title);
        return pick.title;
      }
      return String(s.topik || s.category || 'Tips tartil');
    });
  };
  if (!list.length) return [];
  if (!aiEnabled()) return fallback();
  const system = [
    'Kamu adalah PERENCANA KONTEN untuk Ruang Tartil (@ruang.tartil), wadah belajar Al-Qur\'an online untuk anak TK–SMP di Indonesia.',
    'Tugasmu melengkapi RENCANA KONTEN 1 MINGGU: tulis satu topik singkat (3–7 kata) untuk tiap slot yang diberikan.',
    'Aturan wajib:',
    '- Topik harus berbeda satu sama lain, bermanfaat, praktis, dan sesuai tema (kategori) tiap slot.',
    '- Gunakan hanya pengetahuan tajwid yang mapan. Jangan mengarang hadis, ayat, nomor, atau dalil.',
    '- Tanpa tulisan Arab; pakai huruf Latin. Bahasa Indonesia sederhana dan hangat.',
    '- Untuk slot bertema Branding, tulis topik yang membangun kepercayaan orang tua dan mengajak bergabung (tanpa harga, diskon, atau garansi).',
    '- Jangan mengulang judul yang sudah ada di daftar.',
    'Balas HANYA JSON valid: {"topik":["...","..."]} dengan jumlah sama dengan jumlah slot.',
  ].join('\n');
  const user = JSON.stringify({
    tema_dipilih: context.themes || [],
    catatan_pengguna: context.arahan || '',
    judul_yang_sudah_ada: context.recentTitles || [],
    slot: list.map((s, i) => ({ no: i + 1, tanggal: s.date, mode: s.mode, tema: s.category })),
  });
  try {
    const out = await chatJSON(system, user);
    const arr = Array.isArray(out.topik) ? out.topik : [];
    return list.map((s, i) => {
      const t = String(arr[i] || '').replace(/\s+/g, ' ').trim().slice(0, 120);
      return t || String(s.category || 'Tips tartil');
    });
  } catch (err) {
    console.error('Gagal membuat topik rencana mingguan dengan AI: ' + err.message);
    return fallback();
  }
}

module.exports = {
  aiEnabled,
  aiConfig,
  libraryDraft,
  pickLibraryItem,
  arabCategories,
  isArabCategory,
  pickArabLibrary,
  asPlanner,
  asEditor,
  buildWeekTopics,
  encryptKeys,
  decryptKeys,
  storedKeys,
  KEY_NAMES,
  GEMINI,
};
