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
];

function styleById(id) {
  return STYLES.find((s) => s.id === id) || null;
}

function styleLabel(id) {
  const s = styleById(id);
  return s ? s.label : '';
}

// Pilih gaya berikutnya berdasarkan jumlah konten yang sudah ada di antrean.
function pickStyle(queue) {
  const count = (queue.items || []).length;
  return STYLES[count % STYLES.length];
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
      out = `Sudah tahu belum tentang ${title.charAt(0).toLowerCase() + title.slice(1)}?\n\n${bullets(draft)}\n\n${orig}`;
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
    default:
      out = `${title}\n\n${bullets(draft)}\n\n${orig}`;
  }
  return out.slice(0, 900);
}

module.exports = { STYLES, styleById, styleLabel, pickStyle, applyLibraryStyle };
