// Tim Perencana + Editor Konten.
// Membuat satu ide konten baru (atau revisi), menyimpannya ke content/queue.json,
// lalu memberi tahu Telegram dan menulis meta.json untuk memicu tim render.
const fs = require('fs');
const path = require('path');
const {
  ROOT,
  loadPosts,
  loadQueue,
  saveQueue,
  newItemId,
  formatWib,
  loadSettings,
  normalizeMode,
} = require('../lib/common');
const { asPlanner, asEditor, aiEnabled } = require('../lib/ai');
const { pickStyle, applyLibraryStyle } = require('../lib/style');
const telegram = require('../lib/telegram');

// Mode otomatis untuk jadwal harian: 2 konten gambar + 1 konten video cerita.
// Urutan giliran video berganti tiap hari (hari ke-1: awal, ke-2: tengah, ke-3: akhir)
// supaya pola postingan tidak selalu sama.
const AUTO_PATTERN = ['single', 'carousel', 'cerita'];
function wibDate(value) {
  return new Date(new Date(value).getTime() + 7 * 3600 * 1000).toISOString().slice(0, 10);
}
function autoModeForToday(queue) {
  const today = wibDate(new Date());
  const todayItems = queue.items.filter(
    (i) => i.source !== 'foto' && !i.revisionOf && wibDate(i.createdAt) === today
  );
  const dayNum = Math.floor(Date.parse(`${today}T00:00:00Z`) / 86400000);
  const videoPos = ((dayNum % 3) + 3) % 3;
  const pattern = ['single', 'carousel'];
  pattern.splice(videoPos, 0, 'cerita');
  return pattern[todayItems.length % pattern.length];
}

async function main() {
  const posts = loadPosts();
  const queue = loadQueue();
  const revisionOf = (process.env.REVISION_OF || process.argv[2] || '').trim();
  const mode = aiEnabled() ? 'AI' : 'pustaka';
  // Mode dari input workflow (bila dijalankan manual / lewat /mulai).
  // Bila kosong (jadwal otomatis harian), pakai pola 2 gambar + 1 video.
  const requestedMode = String(process.env.MODE || '').trim();
  const autoMode = requestedMode ? '' : autoModeForToday(queue);

  let base = null;
  if (revisionOf) {
    base = queue.items.find((i) => i.id === revisionOf);
    if (!base) throw new Error(`Konten yang mau direvisi tidak ditemukan: ${revisionOf}`);
  }

  const recentTitles = queue.items.slice(-10).map((i) => i.title);
  const usedLibraryIds = queue.items.map((i) => i.libraryId).filter(Boolean);

  // Gaya penulisan bergiliran tiap konten agar caption tidak monoton.
  const style = pickStyle(queue);

  // 1. Perencana
  let draft;
  if (base) {
    draft = {
      source: base.source || 'ai',
      libraryId: base.libraryId,
      category: base.category,
      title: base.title,
      points: base.points,
      caption: base.caption,
      storyText: base.storyText,
      hashtags: base.hashtags || [],
      arab: base.arab || '',
      arabNote: base.arabNote || '',
    };
  } else {
    draft = await asPlanner({ recentTitles, usedLibraryIds, style });
  }
  // Mode pustaka: susun ulang caption sesuai gaya. Mode AI: gaya diminta ke AI.
  if (draft.source === 'pustaka' && !base) {
    draft.caption = applyLibraryStyle(draft, style.id);
  }
  console.log(`[Perencana/${mode}] ${draft.category} — ${draft.title} (gaya: ${style.label})`);

  await telegram.notify(
    [
      `🧠 Perencana konten (${mode}): ide dipilih`,
      `Kategori: ${draft.category}`,
      `Judul: ${draft.title}`,
      `Gaya tulisan: ${style.label}`,
      '',
      ...draft.points.map((p, i) => `${i + 1}. ${p}`),
    ].join('\n')
  );

  // 2. Editor
  const edited = await asEditor(draft, {
    revisionNote: base ? 'Ini revisi. Buat lebih menarik dan lebih jelas, tetap akurat.' : '',
    style,
  });
  console.log(`[Editor/${mode}] selesai: ${edited.title}`);

  // 3. Simpan ke antrean
  const settings = loadSettings();
  const id = newItemId();
  const chosenMode = base && base.mode ? base.mode : normalizeMode(requestedMode || autoMode || settings.mode);
  const item = {
    id,
    createdAt: new Date().toISOString(),
    status: 'review',
    mode: chosenMode,
    source: draft.source,
    libraryId: draft.libraryId || undefined,
    category: draft.category,
    style: style.id,
    title: edited.title,
    points: edited.points,
    arab: edited.arab || draft.arab || undefined,
    arabNote: edited.arabNote || draft.arabNote || undefined,
    caption: edited.caption,
    hashtags: edited.hashtags.length ? edited.hashtags : [],
    storyText: edited.storyText,
    images: null,
    schedule: null,
    published: {},
    revisionOf: base ? base.id : undefined,
  };
  if (base) {
    base.status = 'revisi';
    base.note = `Direvisi menjadi ${id}`;
  }
  queue.items.push(item);
  saveQueue(queue);

  fs.writeFileSync(path.join(ROOT, 'meta.json'), JSON.stringify({ itemId: id }, null, 2) + '\n');

  await telegram.notify(
    [
      `✍️ Editor konten (${mode}): caption & poin siap`,
      `Judul: ${edited.title}`,
      `Gaya tulisan: ${style.label}`,
      '',
      'Dikirim ke tim render di GitHub. Pratinjau akan dikirim sebentar lagi.',
      `ID konten: ${id}`,
      base ? `(Revisi dari ${base.id})` : '',
    ]
      .filter(Boolean)
      .join('\n')
  );

  console.log(`Konten dibuat: ${id} (${formatWib(new Date())}), mode: ${chosenMode}`);
}

main().catch(async (err) => {
  console.error('GAGAL:', err.message);
  await telegram.notify(`⚠️ Tim perencana/editor gagal: ${err.message}`);
  process.exit(1);
});
