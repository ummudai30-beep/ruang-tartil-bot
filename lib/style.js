// Gaya penulisan konten (agar caption tidak monoton).
// Gaya bergiliran otomatis tiap konten baru. Fakta/poin dari pustaka tidak diubah;
// yang berubah hanya susunan kalimat pembuka dan cara menyajikan poin.
const STYLES = [
  {
    id: 'santai',
    label: 'Santai',
    hint: 'Sapaan hangat sehari-hari, akrab seperti ngobrol dengan orang tua.',
  },
  {
    id: 'tanya',
    label: 'Tanya-Jawab',
    hint: 'Buka caption dengan pertanyaan, lalu jawab dengan poin-poin singkat.',
  },
  {
    id: 'checklist',
    label: 'Checklist',
    hint: 'Sajikan poin sebagai daftar centang (✅) yang mudah diikuti.',
  },
  {
    id: 'kisah',
    label: 'Kisah Singkat',
    hint: 'Buka dengan suasana atau kebiasaan sehari-hari, lalu masuk ke poin.',
  },
  {
    id: 'mitos',
    label: 'Mitos vs Fakta',
    hint: 'Awali dengan anggapan yang keliru, lalu luruskan dengan poin yang benar.',
  },
  {
    id: 'singkat',
    label: 'Singkat Padat',
    hint: 'Kalimat pendek dan tegas, langsung ke inti, tanpa basa-basi.',
  },
  {
    id: 'langkah',
    label: 'Langkah demi Langkah',
    hint: 'Sajikan poin sebagai langkah bernomor 1, 2, 3 yang berurutan.',
  },
  {
    id: 'kuis',
    label: 'Kuis Mini',
    hint: 'Buka dengan pertanyaan cepat, lalu beri jawabannya lewat poin.',
  },
  {
    id: 'nasihat',
    label: 'Nasihat Hangat',
    hint: 'Nada lembut seperti pesan pengingat untuk orang tua dan santri.',
  },
  {
    id: 'sorot',
    label: 'Sorot Inti',
    hint: 'Tampilkan inti paling penting lebih dulu, baru poin pendukung.',
  },
];

function styleById(id) {
  return STYLES.find((s) => s.id === id) || null;
}

function styleLabel(id) {
  const s = styleById(id);
  return s ? s.label : '';
}

// Pilih gaya berikutnya: lanjut dari gaya konten terakhir yang punya gaya,
// sehingga tidak ada gaya yang muncul dua kali berurutan. options.usedKeys
// (kunci komposisi) dipakai untuk melewati gaya yang komposisinya sudah
// dipakai konten lain di hari yang sama.
function pickStyle(queue, options = {}) {
  const items = queue.items || [];
  const last = [...items].reverse().find((i) => styleById(i.style));
  const startIdx = last
    ? (STYLES.findIndex((s) => s.id === last.style) + 1) % STYLES.length
    : items.length % STYLES.length;
  const keyFor = typeof options.compositionKey === 'function' ? options.compositionKey : null;
  const used = new Set(options.usedKeys || []);
  if (keyFor && used.size) {
    for (let i = 0; i < STYLES.length; i++) {
      const s = STYLES[(startIdx + i) % STYLES.length];
      if (!used.has(keyFor(s.id))) return s;
    }
  }
  return STYLES[startIdx];
}

// Kunci komposisi gambar: dua konten dengan kunci sama tampil dengan susunan
// yang sama. Dipakai agar komposisi tiap konten dalam satu hari berbeda.
function compositionKey(styleId, info = {}) {
  if (info.arab) return `arab:${arabLayoutFor(styleId)}`;
  if (info.mode === 'carousel') return `carousel:${carouselThemeFor(styleId)}`;
  if (info.mode === 'motion' || info.mode === 'cerita') return 'video';
  return `feed:${feedLayoutFor(styleId)}`;
}

function sentence(text) {
  const t = String(text || '').trim();
  if (!t) return '';
  return /[.!?]$/.test(t) ? t : t + '.';
}

function bullets(item) {
  const points = (item.points || []).map(sentence).filter(Boolean);
  return points.map((p) => `• ${p}`).join('\n');
}

function checklist(item) {
  const points = (item.points || []).map(sentence).filter(Boolean);
  return points.map((p) => `✅ ${p}`).join('\n');
}

// Susun ulang caption item pustaka sesuai gaya. Bila gaya tidak dikenal, pakai caption asli.
function applyLibraryStyle(draft, styleId) {
  const style = styleById(styleId);
  const orig = String(draft.caption || '').trim();
  if (!style || !orig) return orig;
  const title = String(draft.title || '').trim();
  const points = draft.points || [];
  if (!points.length) return orig;

  let out;
  switch (style.id) {
    case 'santai':
      out = `Halo, Ayah-Bunda! 👋\n\n${bullets(draft)}\n\n${orig}`;
      break;
    case 'tanya':
      out = `Sudah tahu belum?\n${title}\n\n${bullets(draft)}\n\n${orig}`;
      break;
    case 'checklist':
      out = `Checklist singkat: ${title}\n\n${checklist(draft)}\n\n${orig}`;
      break;
    case 'kisah':
      out = `Ada yang rutin mengaji tiap hari, ada juga yang masih mencari cara.\n\n${bullets(draft)}\n\n${orig}`;
      break;
    case 'mitos':
      out = `Banyak yang mengira belajar Al-Qur'an itu sulit dan harus cepat.\n\n${bullets(draft)}\n\n${orig}`;
      break;
    case 'langkah': {
      const steps = points
        .map(sentence)
        .filter(Boolean)
        .map((p, i) => `${i + 1}. ${p}`)
        .join('\n');
      out = `Langkah mudah: ${title}\n\n${steps}\n\n${orig}`;
      break;
    }
    case 'kuis': {
      const ask = title.replace(/[?!.]+$/, '');
      out = `Kuis mini: ${ask}?\n\nCoba pikirkan dulu, lalu cek jawabannya di bawah.\n\n${bullets(draft)}\n\n${orig}`;
      break;
    }
    case 'nasihat':
      out = `Pesan hangat untuk hari ini 🤍\n\n${orig}\n\n${bullets(draft)}`;
      break;
    case 'sorot': {
      const rest = points.slice(1).map(sentence).filter(Boolean).map((p) => `• ${p}`).join('\n');
      out = [`Intinya: ${sentence(points[0])}`, rest, orig].filter(Boolean).join('\n\n');
      break;
    }
    case 'singkat':
      out = `${orig}\n\nIntinya: ${sentence(points[0])}`;
      break;
    default:
      out = `${title}\n\n${bullets(draft)}\n\n${orig}`;
  }
  return out.slice(0, 900);
}

// Tata letak feed yang bergiliran, mengikuti urutan gaya tulisan.
const FEED_LAYOUTS = ['panel', 'bingkai', 'kutipan', 'navy', 'lengkung', 'polaroid'];

function feedLayoutFor(styleId) {
  const idx = STYLES.findIndex((s) => s.id === styleId);
  return FEED_LAYOUTS[(idx < 0 ? 0 : idx) % FEED_LAYOUTS.length];
}

// Tata letak khusus topik Arab (huruf hijaiyah dan ayat), bergiliran mengikuti gaya tulisan.
const ARAB_LAYOUTS = ['kartu', 'malam', 'krem'];

function arabLayoutFor(styleId) {
  const idx = STYLES.findIndex((s) => s.id === styleId);
  return ARAB_LAYOUTS[(idx < 0 ? 0 : idx) % ARAB_LAYOUTS.length];
}

// Tema slide carousel yang bergiliran, mengikuti urutan gaya tulisan.
const CAROUSEL_THEMES = ['terang', 'navy', 'hijau', 'foto'];

function carouselThemeFor(styleId) {
  const idx = STYLES.findIndex((s) => s.id === styleId);
  return CAROUSEL_THEMES[(idx < 0 ? 0 : idx) % CAROUSEL_THEMES.length];
}

module.exports = { STYLES, styleById, styleLabel, pickStyle, compositionKey, applyLibraryStyle, FEED_LAYOUTS, feedLayoutFor, ARAB_LAYOUTS, arabLayoutFor, CAROUSEL_THEMES, carouselThemeFor };
