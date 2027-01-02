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
  normalizeModeChoice,
  normalizeFocus,
  normalizeThemes,
  randomMode,
  dayThemes,
  findDuplicateTitle,
  uniqueTitle,
} = require('../lib/common');
const { asPlanner, asEditor, aiEnabled, pickLibraryItem, libraryDraft, arabCategories } = require('../lib/ai');
const {
  pickStyle,
  compositionKey,
  applyLibraryStyle,
  pickVisualTheme,
  manualVisualTheme,
  visualSlotFor,
  visualThemeFor,
} = require('../lib/style');
const telegram = require('../lib/telegram');
const weekPlan = require('../lib/week-plan');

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
function isVideoMode(mode) {
  return mode === 'cerita' || mode === 'motion';
}

function autoForDay(queue, dayKey, settings, posts) {
  const dayItems = queue.items.filter(
    (i) => i.source !== 'foto' && !i.revisionOf && (i.planFor || wibDate(i.createdAt)) === dayKey
  );
  if (dayItems.length >= AUTO_PER_DAY) return null;
  // Tema satu hari: tiap konten berbeda tema (6 tema dipakai semua).
  const themesToday = dayThemes(settings || {}, posts || { items: [] }, dayKey, AUTO_PER_DAY);
  const random = String((settings && settings.mode) || '') === 'acak';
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
  // Mode "acak": gambar dipilih acak single/carousel, video acak motion/cerita.
  if (random) mode = isVideoMode(mode) ? (Math.random() < 0.5 ? 'motion' : 'cerita') : Math.random() < 0.5 ? 'single' : 'carousel';
  // Bila video hari itu sudah dibuat, ganti dengan gambar.
  const videosToday = dayItems.filter((i) => isVideoMode(normalizeMode(i.mode))).length;
  if (isVideoMode(mode) && videosToday >= VIDEO_PER_DAY) mode = random ? (Math.random() < 0.5 ? 'single' : 'carousel') : 'single';
  const category = themesToday[idx] || '';
  return { mode, index: idx, branding: category === 'Branding', dayKey, category };
}

async function planOne(opts) {
  const { posts, queue, requestedMode, auto, revisionOf, revisionNote, settings, focusAktif, themes, silent, planSlot } = opts;
  const mode = aiEnabled() ? 'AI' : 'pustaka';
  const branding = Boolean(auto && auto.branding) || Boolean(planSlot && planSlot.category === 'Branding');
  const dayKey = auto ? auto.dayKey : planSlot ? planSlot.date : wibDate(new Date());

  let base = null;
  if (revisionOf) {
    base = queue.items.find((i) => i.id === revisionOf);
    if (!base) throw new Error(`Konten yang mau direvisi tidak ditemukan: ${revisionOf}`);
  }

  // Sumber topik: slot rencana mingguan (bila ada), lalu fokus manual/AI pengguna.
  const slotFocus = planSlot
    ? { aktif: true, sumber: 'manual', topik: planSlot.topik || planSlot.category || '', arahan: '' }
    : null;
  const baseFocus = slotFocus || focusAktif || null;
  // Catatan batch dari panel web (untuk konten baru) digabung dengan fokus.
  const catatan = !base && revisionNote ? revisionNote : '';
  const efektif = catatan
    ? {
        aktif: true,
        sumber: baseFocus ? baseFocus.sumber : 'manual',
        topik: baseFocus ? baseFocus.topik : '',
        arahan: [baseFocus ? baseFocus.arahan : '', catatan].filter(Boolean).join(' '),
      }
    : baseFocus;

  const recentTitles = queue.items.slice(-10).map((i) => i.title);
  const usedLibraryIds = queue.items.map((i) => i.libraryId).filter(Boolean);

  const id = newItemId();
  const rawMode = base && base.mode ? base.mode : planSlot ? planSlot.mode : requestedMode || (auto ? auto.mode : '') || settings.mode;
  const chosenMode =
    base && base.mode
      ? base.mode
      : normalizeMode(normalizeModeChoice(rawMode) === 'acak' ? randomMode() : rawMode);
  const forcedCategory = planSlot && planSlot.category ? planSlot.category : auto && auto.category ? auto.category : '';

  // Gaya penulisan bergiliran tiap konten agar caption tidak monoton. Konten
  // dalam satu hari tidak boleh memakai komposisi gambar yang sama.
  const arabCats = arabCategories(posts);
  const arabPredicted = Boolean((base && base.arab) || (forcedCategory && arabCats.includes(forcedCategory)));
  const usedKeys = queue.items
    .filter((i) => i.source !== 'foto' && !i.revisionOf && (i.planFor || wibDate(i.createdAt)) === dayKey)
    .map((i) => compositionKey(i.style, { mode: normalizeMode(i.mode), arab: Boolean(i.arab) }))
    .filter(Boolean);
  const style = pickStyle(queue, {
    usedKeys,
    compositionKey: (sid) => compositionKey(sid, { mode: chosenMode, arab: arabPredicted }),
  });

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
    const allowedThemes = themes && themes.length
      ? branding && !themes.includes('Branding')
        ? [...themes, 'Branding']
        : themes
      : [];
    draft = await asPlanner({
      recentTitles,
      usedLibraryIds,
      style,
      branding,
      focus: efektif,
      themes: allowedThemes,
      forcedCategory,
    });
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
  const itemDay = base ? base.planFor || dayKey : dayKey;
  const itemIsArab = Boolean(edited.arab || draft.arab || (base && base.arab));
  const dayItems = queue.items.filter(
    (i) => i.id !== id && i.source !== 'foto' && !i.revisionOf && (i.planFor || wibDate(i.createdAt)) === itemDay
  );
  const usedImage = dayItems.filter((i) => !isVideoMode(normalizeMode(i.mode)));
  const usedVisual = usedImage
    .map((i) => visualThemeFor(i, { mode: normalizeMode(i.mode), arab: Boolean(i.arab) }))
    .filter(Boolean);
  // Tema tampilan (rupa gambar): pilihan manual dari panel dipakai lebih dulu
  // (bila cocok dengan mode konten); selain itu bergiliran otomatis per hari.
  const visualInfo = { mode: chosenMode, arab: itemIsArab };
  const manualTampilan = base ? '' : manualVisualTheme(settings && settings.tampilan, visualInfo);
  const tampilan = base
    ? visualThemeFor(base, visualInfo)
    : manualTampilan ||
      pickVisualTheme({
        dayKey: itemDay,
        usedThemes: usedVisual,
        usedSlots: usedImage.map(visualSlotFor),
        info: visualInfo,
      });
  const item = {
    id,
    createdAt: new Date().toISOString(),
    planFor: itemDay,
    status: 'review',
    mode: chosenMode,
    tampilan: tampilan || undefined,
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
  const themes = normalizeThemes(settings, posts);
  const revisionNote = String(process.env.REVISION_NOTE || '').trim().slice(0, 500);

  // Rencana mingguan yang sudah disetujui pimpinan dipakai lebih dulu: tiap
  // konten baru mengikuti slot rencana berikutnya (mode, tema, topik).
  const plan = weekPlan.loadWeekPlan();
  const planActive = Boolean(plan && plan.status === 'approved');
  if (planActive) {
    const pending = plan.slots.filter((s) => s.status === 'pending').length;
    console.log(`Rencana mingguan disetujui: ${pending} slot menunggu dibuat.`);
  }
  // Rencana yang disetujui sudah dibuat semua (render massal). Giliran otomatis
  // berhenti dulu dan tidak membuat konten di luar rencana sampai ada rencana baru.
  const fromSchedule = String(process.env.EVENT_NAME || '') === 'schedule';
  if (fromSchedule && !revisionOf && planActive && !plan.slots.some((s) => s.status === 'pending')) {
    console.log('Semua slot rencana mingguan sudah dibuat. Giliran otomatis menunggu rencana baru.');
    fs.writeFileSync(
      path.join(ROOT, 'meta.json'),
      JSON.stringify({ itemId: '', itemIds: [] }, null, 2) + '\n'
    );
    return;
  }

  const silent = count > 1;
  const ids = [];
  const failed = [];
  let dayOffset = 0;

  for (let n = 0; n < count; n++) {
    // Mode otomatis: isi hari ini dulu, lalu hari-hari berikutnya sampai
    // jumlah yang diminta terpenuhi (dipakai untuk render 1 minggu ke depan).
    let auto = null;
    let planSlot = null;
    if (!revisionOf && planActive) {
      planSlot = plan.slots.find((s) => s.status === 'pending') || null;
    }
    if (!requestedMode && !revisionOf) {
      for (let guard = 0; guard < 90; guard++) {
        const key = wibDate(new Date(Date.now() + dayOffset * 86400000));
        auto = autoForDay(queue, key, settings, posts);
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
        themes,
        silent,
        planSlot,
      });
      ids.push(id);
      if (planSlot) {
        planSlot.status = 'dipakai';
        planSlot.queueId = id;
        planSlot.usedAt = new Date().toISOString();
        weekPlan.saveWeekPlan(plan);
      }
    } catch (err) {
      console.error(`GAGAL membuat konten ke-${n + 1}: ${err.message}`);
      failed.push(err.message);
      continue;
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
