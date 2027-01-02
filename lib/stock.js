// Foto latar bawaan repo (assets/foto). Tanpa API dan tanpa batas permintaan,
// jadi selalu tersedia saat render di GitHub Actions.
// Foto berlisensi bebas dari Wikimedia Commons; kredit ada di assets/foto/kredit.json.
// Lisensi yang mewajibkan nama pembuat (CC BY) ditulis otomatis di caption.
const fs = require('fs');
const path = require('path');
const { loadImage } = require('@napi-rs/canvas');

const FOTO_DIR = path.join(__dirname, '..', 'assets', 'foto');

// Kelompok foto sesuai kategori/topik konten.
const GROUPS = [
  {
    match: /makhraj|tajwid|mad|waqf|waqaf|ghunnah|qalqalah|hukum|mim|nun|alif|huruf|harakat|ayat|qur'an|quran|mengaji|tartil/i,
    files: ['quran-terengganu.jpg', 'quran-mik.jpg', 'quran-calligraphy.jpg', 'quran-reading.jpg', 'membaca-quran.jpg', 'quran-kayu.jpg', 'ngaji-bersama.jpg'],
  },
  {
    match: /mengaji|ngaji|belajar|santri|anak|kelas|madrasah|pesantren|latihan|tips|motivasi|kebiasaan|nafas/i,
    files: ['ngaji-halaqah.jpg', 'ngaji-anak.jpg', 'madrasah-halaman.jpg', 'ngaji-masjid.jpg', 'membaca-quran.jpg', 'quran-kayu.jpg', 'quran-reading.jpg', 'ngaji-bersama.jpg', 'sajadah-putih.jpg'],
  },
  {
    match: /adab|akhlak|doa|dzikir|zikir|sabar|syukur/i,
    files: ['sajadah.jpg', 'sajadah-putih.jpg', 'quran-calligraphy.jpg', 'quran-kayu.jpg', 'ngaji-masjid.jpg'],
  },
  {
    match: /masjid|kaaba|kiblat|shalat|sholat|salat|ramadhan|ramadan|idul/i,
    files: ['kaaba.jpg', 'masjid-nabawi.jpg', 'masjid-sultan-qaboos.jpg', 'masjid-istiqlal.jpg', 'masjid-omar-ali.jpg', 'masjid-ibu-anak.jpg', 'masjid-amman.jpg', 'masjid-kocatepe.jpg', 'masjid-al-akbar.jpg', 'masjid-al-akbar-selasar.jpg', 'masjid-diyanet.jpg', 'sajadah.jpg', 'sajadah-putih.jpg'],
  },
];

const DEFAULT_FILES = [
  'quran-terengganu.jpg',
  'sajadah.jpg',
  'ngaji-halaqah.jpg',
  'masjid-diyanet.jpg',
  'quran-mik.jpg',
  'membaca-quran.jpg',
  'ngaji-bersama.jpg',
];

function hash(text) {
  let h = 0;
  for (const ch of String(text || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

function listFiles() {
  if (!fs.existsSync(FOTO_DIR)) return [];
  return fs.readdirSync(FOTO_DIR).filter((f) => /\.(jpe?g|png)$/i.test(f));
}

function loadKredit() {
  const file = path.join(FOTO_DIR, 'kredit.json');
  if (!fs.existsSync(file)) return {};
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
}

function pickFile(item, files, exclude = []) {
  const text = `${item.category || ''} ${item.title || ''}`;
  const existing = new Set(files);
  const banned = new Set((exclude || []).filter(Boolean));
  const group = GROUPS.find((g) => g.match.test(text));
  const fromGroup = group ? group.files.filter((f) => existing.has(f)) : [];
  const preferred = fromGroup.length ? fromGroup : DEFAULT_FILES.filter((f) => existing.has(f));
  // Utamakan foto kelompok yang belum dipakai konten lain di hari yang sama.
  let pool = preferred.filter((f) => !banned.has(f));
  if (!pool.length) pool = files.filter((f) => !banned.has(f));
  if (!pool.length) pool = preferred.length ? preferred : files;
  return pool[hash(item.id || item.title) % pool.length];
}

// Mengembalikan { image, credit, file }. image null bila folder foto kosong.
// options.exclude: nama berkas foto yang sudah dipakai konten lain di hari yang sama.
async function fetchPhoto(item, options = {}) {
  const files = listFiles();
  if (!files.length) {
    console.log('Foto bawaan tidak ada: latar bawaan dipakai.');
    return { image: null, credit: '', file: '' };
  }
  const name = pickFile(item, files, options.exclude || []);
  const image = await loadImage(path.join(FOTO_DIR, name));
  const kredit = loadKredit()[name] || {};
  const license = kredit.license || '';
  const artist = (kredit.artist || '').trim();
  const credit = /^CC BY/i.test(license) && artist ? `Foto: ${artist} / Wikimedia Commons (${license})` : '';
  console.log(`Foto bawaan dipakai: ${name}${credit ? ` (${credit})` : ''}`);
  return { image, credit, file: name };
}

module.exports = { fetchPhoto };
