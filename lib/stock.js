// Foto latar gratis dari Pexels (opsional).
// Mengisi secret PEXELS_API_KEY di GitHub untuk mengaktifkan.
// Bila kunci kosong atau gagal ambil foto, gambar dibuat dengan latar bawaan (tidak error).
const { loadImage } = require('@napi-rs/canvas');

// Kata kunci pencarian foto sesuai kategori/topik konten.
const KEYWORDS = [
  { match: /makhraj|tajwid|mad|waqaf|ghunnah|qalqalah|hukum|mim|nun|alif|huruf|harakat/i, queries: ['quran reading', 'al quran book', 'quran study'] },
  { match: /adab|akhlak/i, queries: ['quran on table', 'prayer mat', 'quran book'] },
  { match: /latihan|tips|motivasi|kebiasaan|nafas/i, queries: ['reading book study', 'child learning', 'notebook study'] },
  { match: /anak|santri|kelas|belajar/i, queries: ['child reading quran', 'muslim child learning', 'kids study'] },
];

const DEFAULT_QUERIES = ['quran reading', 'mosque interior', 'quran book', 'muslim family learning', 'prayer beads'];

function hash(text) {
  let h = 0;
  for (const ch of String(text || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h;
}

function pickQuery(item) {
  const text = `${item.category || ''} ${item.title || ''}`;
  const group = KEYWORDS.find((k) => k.match.test(text));
  const list = group ? group.queries : DEFAULT_QUERIES;
  return list[hash(item.id || item.title) % list.length];
}

async function fetchPhoto(item) {
  const key = (process.env.PEXELS_API_KEY || '').trim();
  if (!key) {
    console.log('PEXELS_API_KEY kosong: latar bawaan dipakai.');
    return null;
  }
  const query = pickQuery(item);
  try {
    const res = await fetch(
      `https://api.pexels.com/v1/search?query=${encodeURIComponent(query)}&orientation=portrait&per_page=12`,
      { headers: { Authorization: key } }
    );
    if (!res.ok) throw new Error(`Pexels error (${res.status})`);
    const data = await res.json();
    const photos = data.photos || [];
    if (!photos.length) {
      console.log(`Pexels: foto untuk "${query}" tidak ditemukan.`);
      return null;
    }
    const photo = photos[hash(item.id || item.title) % photos.length];
    const url = photo.src?.large2x || photo.src?.original || photo.src?.large;
    const imgRes = await fetch(url);
    if (!imgRes.ok) throw new Error(`Gagal unduh foto Pexels (${imgRes.status})`);
    const buf = Buffer.from(await imgRes.arrayBuffer());
    const img = await loadImage(buf);
    console.log(`Pexels: foto dipakai (${query}) oleh ${photo.photographer || '-'}`);
    return img;
  } catch (err) {
    console.log(`Pexels dilewati: ${err.message}`);
    return null;
  }
}

module.exports = { fetchPhoto, pickQuery };
