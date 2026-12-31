// Foto latar gratis (opsional). Sumber utama: Pixabay (secret PIXABAY_API_KEY).
// Bila PIXABAY_API_KEY kosong tetapi PEXELS_API_KEY diisi, Pexels dipakai.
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
// Cadangan bila kata kunci utama tidak memberi hasil.
const FALLBACK_QUERIES = ['quran', 'mosque', 'islamic'];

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

async function downloadImage(url) {
  const imgRes = await fetch(url);
  if (!imgRes.ok) throw new Error(`Gagal unduh foto (${imgRes.status})`);
  const buf = Buffer.from(await imgRes.arrayBuffer());
  return loadImage(buf);
}

// Pixabay: kunci gratis dari https://pixabay.com/api/docs/
async function pixabayPhoto(key, item, query) {
  const tryQuery = async (q, orientation) => {
    const params = new URLSearchParams({
      key,
      q,
      image_type: 'photo',
      safesearch: 'true',
      per_page: '20',
    });
    if (orientation) params.set('orientation', orientation);
    const res = await fetch(`https://pixabay.com/api/?${params.toString()}`);
    if (!res.ok) throw new Error(`Pixabay error (${res.status})`);
    const data = await res.json();
    return data.hits || [];
  };

  try {
    let q = query;
    let hits = await tryQuery(q, 'vertical');
    if (!hits.length) {
      // Coba tanpa batas orientasi, lalu kata kunci cadangan.
      hits = await tryQuery(q);
    }
    for (const alt of FALLBACK_QUERIES) {
      if (hits.length) break;
      q = alt;
      hits = await tryQuery(q, 'vertical');
      if (!hits.length) hits = await tryQuery(q);
    }
    if (!hits.length) {
      console.log(`Pixabay: foto untuk "${query}" tidak ditemukan.`);
      return null;
    }
    const photo = hits[hash(item.id || item.title) % hits.length];
    const url = photo.largeImageURL || photo.webformatURL || photo.previewURL;
    if (!url) throw new Error('Pixabay tidak memberi URL foto');
    const img = await downloadImage(url);
    console.log(`Pixabay: foto dipakai (${q}) oleh ${photo.user || '-'}`);
    return img;
  } catch (err) {
    console.log(`Pixabay dilewati: ${err.message}`);
    return null;
  }
}

// Pexels (cadangan bila PIXABAY_API_KEY kosong): https://www.pexels.com/api/
async function pexelsPhoto(key, item, query) {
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
    const img = await downloadImage(url);
    console.log(`Pexels: foto dipakai (${query}) oleh ${photo.photographer || '-'}`);
    return img;
  } catch (err) {
    console.log(`Pexels dilewati: ${err.message}`);
    return null;
  }
}

async function fetchPhoto(item) {
  const pixabayKey = (process.env.PIXABAY_API_KEY || '').trim();
  const pexelsKey = (process.env.PEXELS_API_KEY || '').trim();
  if (!pixabayKey && !pexelsKey) {
    console.log('PIXABAY_API_KEY kosong: latar bawaan dipakai.');
    return null;
  }
  const query = pickQuery(item);
  if (pixabayKey) {
    const img = await pixabayPhoto(pixabayKey, item, query);
    if (img) return img;
  }
  if (pexelsKey) return pexelsPhoto(pexelsKey, item, query);
  return null;
}

module.exports = { fetchPhoto, pickQuery };
