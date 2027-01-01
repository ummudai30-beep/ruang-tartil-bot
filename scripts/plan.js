// Tim Perencana + Editor Konten.
// Membuat satu atau beberapa ide konten baru (atau revisi), menyimpannya ke
// content/queue.json, lalu menulis meta.json untuk memicu tim render.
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
  normalizeFocus,
  findDuplicateTitle,
  uniqueTitle,
} = require('../lib/common');
const { asPlanner, asEditor, aiEnabled, pickLibraryItem, libraryDraft } = require('../lib/ai');
const { pickStyle, applyLibraryStyle } = require('../lib/style');
const telegram = require('../lib/telegram');

// Mode otomatis untuk jadwal harian: 5 konten gambar (single/carousel bergantian)
// + 1 konten video cerita. Urutan giliran video berganti tiap hari (6 posisi)
// supaya pola postingan tidak selalu sama. Dua dari enam konten harian diberi
// sudut pandang branding (indeks 2 dan 5).
const IMAGE_PER_DAY = 5;
const VIDEO_PER_DAY = 1;
const AUTO_PER_DAY = IMAGE_PER_DAY + VIDEO_PER_DAY;
const MAX_BATCH = 60;

function wibDate(value) {
  return new Date(new Date(value).getTime() + 7 * 3600 * 1000).toISOString().slice(0, 10);
}

// Pola otomatis untuk satu hari (WIB). Null bila hari itu sudah terisi penuh.
// Konten batch untuk hari mendatang ditandai field planFor, jadi tiap hari
// tetap mendapat 5 gambar + 1 video.
function autoForDay(queue, dayKey) {
  const dayItems = queue.items.filter(
    (i) => i.source !== 'foto' && !i.revisionOf && (i.planFor || wibDate(i.createdAt)) === dayKey
  );
  if (dayItems.length >= AUTO_PER_DAY) return null;
  const dayNum = Math.floor(Date.parse(`${dayKey}T00:00:00Z`) / 86400000);
  const videoPos = ((dayNum % AUTO_PER_DAY) + AUTO_PER_DAY) % AUTO_PER_DAY;
  const pattern = [];
  let img = 0;
  for (let i = 0; i < AUTO_PER_DAY; i++) {
    if (i === videoPos) pattern.push('cerita');
    else pattern.push(img++ % 2 === 0 ? 'single' : 'carousel');
  }
  const idx = dayItems.length;
  let mode = pattern[idx];
  // Bila video hari itu sudah dibuat, ganti dengan gambar.
  const videosToday = dayItems.filter((i) => normalizeMode(i.mode) === 'cerita').length;
  if (mode === 'cerita' && videosToday >= VIDEO_PER_DAY) mode = 'single';
  return { mode, index: idx, branding: idx === 2 || idx === 5, dayKey };
}

async function planOne(opts) {
  const { posts, queue, requestedMode, auto, revisionOf, revisionNote, settings, focusAktif, silent } = opts;
  const mode = aiEnabled() ? 'AI' : 'pustaka';
  const branding = Boolean(auto && auto.branding);
  const dayKey = auto ? auto.dayKey : wibDate(new Date());

  let base = null;
  if (revisionOf) {
    base = queue.items.find((i) => i.id === revisionOf);
    if (!base) throw new Error(`Konten yang mau direvisi tidak ditemukan: ${revisionOf}`);
  }

  // Catatan batch dari panel web (untuk konten baru) digabung dengan fokus.
  const catatan = !base && revisionNote ? revisionNote : '';
  const efektif = catatan
    ? {
        aktif: true,
        topik: focusAktif ? focusAktif.topik : '',
        arahan: [focusAktif ? focusAktif.arahan : '', catatan].filter(Boolean).join(' '),
      }
    : focusAktif;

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
      storyLines: base.storyLines || [],
      hashtags: base.hashtags || [],
      arab: base.arab || '',
      arabNote: base.arabNote || '',
    };
  } else {
    draft = await asPlanner({ recentTitles, usedLibraryIds, style, branding, focus: efektif });
  }
  // Mode pustaka: susun ulang caption sesuai gaya. Mode AI: gaya diminta ke AI.
  if (draft.source === 'pustaka' && !base) {
    draft.caption = applyLibraryStyle(draft, style.id);
  }
  console.log(`[Perencana/${mode}] ${draft.category} — ${draft.title} (gaya: ${style.label})`);

  if (!silent) {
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
  }

  // 2. Editor
  const defaultRevNote = 'Ini revisi. Buat lebih menarik dan lebih jelas, tetap akurat.';
  let edited = await asEditor(draft, {
    revisionNote: base ? [defaultRevNote, revisionNote].filter(Boolean).join(' ') : '',
    style,
    focus: efektif,
  });

  // Pemeriksa judul ganda: judul yang sudah dipakai konten lain (selain yang
  // ditolak) diminta diganti sekali ke editor. Di mode pustaka tanpa AI, coba
  // item pustaka lain yang belum dipakai dan judulnya unik. Bila tetap sama,
  // judul diberi pembeda " (Bagian N)".
  if (!base) {
    let dup = findDuplicateTitle(queue, edited.title);
    if (dup && aiEnabled()) {
      console.log(`Judul ganda: "${edited.title}" sudah dipakai ${dup.id}. Minta judul baru ke editor.`);
      edited = await asEditor(
        {
          ...draft,
          title: edited.title,
          points: edited.points,
          caption: edited.caption,
          storyText: edited.storyText,
          storyLines: edited.storyLines || [],
        },
        {
          revisionNote: `Judul "${edited.title}" sudah dipakai konten lain. Tulis ulang dengan judul baru yang berbeda, maksimal 6 kata.`,
          style,
          focus: efektif,
        }
      );
      dup = findDuplicateTitle(queue, edited.title);
    }
    if (dup && !aiEnabled() && draft.source === 'pustaka') {
      const used = new Set(usedLibraryIds);
      if (draft.libraryId) used.add(draft.libraryId);
      const alt = pickLibraryItem(posts, [...used], {
        branding,
        isTitleTaken: (t) => Boolean(findDuplicateTitle(queue, t)),
      });
      if (alt) {
        const oldTitle = edited.title;
        draft = libraryDraft(alt);
        draft.caption = applyLibraryStyle(draft, style.id);
        edited = await asEditor(draft, {
          revisionNote: base ? [defaultRevNote, revisionNote].filter(Boolean).join(' ') : '',
          style,
          focus: efektif,
        });
        dup = findDuplicateTitle(queue, edited.title);
        console.log(`Judul ganda: "${oldTitle}" dipakai konten lain. Item pustaka diganti ke ${alt.id}: "${draft.title}".`);
        if (!silent) {
          await telegram.notify(
            `⚠️ Pemeriksa judul ganda: judul "${oldTitle}" sudah ada di pustaka. ` +
              `Dipilih item pustaka lain: "${edited.title}".`
          );
        }
      }
    }
    if (dup) {
      const baseTitle = String(edited.title || 'Konten Ruang Tartil');
      edited = { ...edited, title: uniqueTitle(queue, baseTitle) };
      console.log(`Judul tetap ganda, diberi pembeda: ${edited.title}`);
      if (!silent) {
        await telegram.notify(
          `⚠️ Pemeriksa judul ganda: judul "${baseTitle}" sudah dipakai konten lain. ` +
            `Judul baru diberi pembeda menjadi "${edited.title}".`
        );
      }
    }
  }
  console.log(`[Editor/${mode}] selesai: ${edited.title}`);

  // 3. Simpan ke antrean
  const id = newItemId();
  const chosenMode = base && base.mode ? base.mode : normalizeMode(requestedMode || (auto ? auto.mode : '') || settings.mode);
  const item = {
    id,
    createdAt: new Date().toISOString(),
    planFor: base ? base.planFor || dayKey : dayKey,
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
    storyLines: edited.storyLines && edited.storyLines.length ? edited.storyLines : undefined,
    images: null,
    schedule: null,
    published: {},
    revisionOf: base ? base.id : undefined,
    ...(efektif ? { brief: { topik: efektif.topik, arahan: efektif.arahan } } : {}),
  };
  if (base) {
    base.status = 'revisi';
    base.note = `Direvisi menjadi ${id}`;
  }
  queue.items.push(item);
  saveQueue(queue);

  if (!silent) {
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
  }

  console.log(
    `Konten dibuat: ${id} (${formatWib(new Date())}), mode: ${chosenMode}${branding ? ', fokus branding' : ''}` +
      `${auto ? `, untuk ${auto.dayKey}` : ''}`
  );
  return id;
}

async function main() {
  const posts = loadPosts();
  const queue = loadQueue();
  const settings = loadSettings();

  const revisionOf = (process.env.REVISION_OF || process.argv[2] || '').trim();
  const requestedMode = String(process.env.MODE || '').trim();
  const countRaw = Number(process.env.COUNT || 1);
  let count = Number.isInteger(countRaw) && countRaw > 0 ? Math.min(countRaw, MAX_BATCH) : 1;
  if (revisionOf) count = 1;

  // Fokus/arahan konten dari panel web (settings.focus), dan catatan revisi
  // dari tombol Revisi di web (REVISION_NOTE).
  const focus = normalizeFocus(settings);
  const focusAktif = focus.aktif ? focus : null;
  const revisionNote = String(process.env.REVISION_NOTE || '').trim().slice(0, 500);

  const silent = count > 1;
  const ids = [];
  const failed = [];
  let dayOffset = 0;

  for (let n = 0; n < count; n++) {
    // Mode otomatis: isi hari ini dulu, lalu hari-hari berikutnya sampai
    // jumlah yang diminta terpenuhi (dipakai untuk render 1 minggu ke depan).
    let auto = null;
    if (!requestedMode && !revisionOf) {
      for (let guard = 0; guard < 90; guard++) {
        const key = wibDate(new Date(Date.now() + dayOffset * 86400000));
        auto = autoForDay(queue, key);
        if (auto) break;
        dayOffset += 1;
      }
      if (!auto) {
        failed.push(`hari ke-${n + 1}: jadwal penuh`);
        break;
      }
    }

    try {
      const id = await planOne({
        posts,
        queue,
        requestedMode,
        auto,
        revisionOf,
        revisionNote,
        settings,
        focusAktif,
        silent,
      });
      ids.push(id);
    } catch (err) {
      console.error(`GAGAL membuat konten ke-${n + 1}: ${err.message}`);
      failed.push(err.message);
      break;
    }
  }

  if (!ids.length) {
    throw new Error(failed[0] || 'Tidak ada konten yang dibuat.');
  }

  fs.writeFileSync(
    path.join(ROOT, 'meta.json'),
    JSON.stringify({ itemId: ids[ids.length - 1], itemIds: ids }, null, 2) + '\n'
  );

  if (silent || count > 1) {
    await telegram.notify(
      [
        `🗂️ Perencana selesai: ${ids.length} konten baru dibuat`,
        `Mode: ${requestedMode || 'otomatis (5 gambar + 1 video per hari)'}`,
        failed.length ? `⚠️ Sebagian gagal: ${failed[0]}` : '',
        'Semua dikirim ke tim render. Pratinjau menyusul setelah render selesai.',
      ]
        .filter(Boolean)
        .join('\n')
    );
  }
}

main().catch(async (err) => {
  console.error('GAGAL:', err.message);
  await telegram.notify(`⚠️ Tim perencana/editor gagal: ${err.message}`);
  process.exit(1);
});
