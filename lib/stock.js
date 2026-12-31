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
    files: ['quran-terengganu.jpg', 'quran-mik.jpg', 'quran-calligraphy.jpg', 'quran-reading.jpg'],
  },
  {
    match: /adab|akhlak|doa|dzikir|zikir|sabar|syukur/i,
    files: ['sajadah.jpg', 'sajadah-putih.jpg', 'quran-calligraphy.jpg'],
  },
  {
    match: /anak|santri|kelas|belajar|latihan|tips|motivasi|kebiasaan|nafas/i,
    files: ['quran-reading.jpg', 'sajadah-putih.jpg', 'quran-terengganu.jpg'],
  },
  {
    match: /masjid|kaaba|kiblat|shalat|sholat|salat|ramadhan|ramadan|idul/i,
    files: ['kaaba.jpg', 'masjid-nabawi.jpg', 'sajadah.jpg', 'sajadah-putih.jpg'],
  },
];

const DEFAULT_FILES = [
  'quran-terengganu.jpg',
  'sajadah.jpg',
  'quran-mik.jpg',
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

function pickFile(item, files) {
  const text = `${item.category || ''} ${item.title || ''}`;
  const existing = new Set(files);
  const group = GROUPS.find((g) => g.match.test(text));
  const fromGroup = group ? group.files.filter((f) => existing.has(f)) : [];
  const list = fromGroup.length ? fromGroup : DEFAULT_FILES.filter((f) => existing.has(f));
  const pool = list.length ? list : files;
  return pool[hash(item.id || item.title) % pool.length];
}

// Mengembalikan { image, credit }. image null bila folder foto kosong.
async function fetchPhoto(item) {
  const files = listFiles();
  if (!files.length) {
    console.log('Foto bawaan tidak ada: latar bawaan dipakai.');
    return { image: null, credit: '' };
  }
  const name = pickFile(item, files);
  const image = await loadImage(path.join(FOTO_DIR, name));
  const kredit = loadKredit()[name] || {};
  const license = kredit.license || '';
  const artist = (kredit.artist || '').trim();
  const credit = /^CC BY/i.test(license) && artist ? `Foto: ${artist} / Wikimedia Commons (${license})` : '';
  console.log(`Foto bawaan dipakai: ${name}${credit ? ` (${credit})` : ''}`);
  return { image, credit };
}

module.exports = { fetchPhoto };
