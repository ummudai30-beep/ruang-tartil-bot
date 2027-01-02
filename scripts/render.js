// Tim Render (GitHub): membuat bahan postingan untuk satu konten di content/queue.json.
// Mode: single (gambar feed + cerita), carousel (beberapa slide feed + cerita), motion (video reel + video cerita).
const fs = require('fs');
const path = require('path');
const {
  ROOT,
  loadPosts,
  loadQueue,
  saveQueue,
  normalizeMode,
  loadSettings,
  autoApproveEnabled,
  autoApproveCheck,
  computeSchedule,
  formatWib,
  wibDateKey,
} = require('../lib/common');
const { renderFeed, renderStory } = require('../lib/render');
const { renderCarouselSlides, renderClosingSlide } = require('../lib/carousel');
const { renderMotionFeed, renderMotionStory } = require('../lib/motion');
const { renderMotionCerita } = require('../lib/motion-story');
const { renderPhotoPost, renderPhotoSlide, renderPhotoStory } = require('../lib/photo');
const { fetchPhoto } = require('../lib/stock');
const { visualThemeFor } = require('../lib/style');
const supabase = require('../lib/supabase');

function toRel(absPath) {
  return path.relative(ROOT, absPath).split(path.sep).join('/');
}

// Unggah hasil render ke Supabase Storage (bila sudah diatur), lalu simpan
// tautan publiknya di item.media. Bila gagal, pemanggil tetap memakai tautan
// repo seperti sebelumnya (item.media tidak diisi).
async function uploadMedia(item, images) {
  const oldPaths = supabase.itemStoragePaths(item);
  if (!supabase.enabled()) {
    item.media = null;
    item.storagePaths = [];
    return;
  }
  const jobs = [];
  const add = (key, rel, idx) => {
    if (rel) jobs.push({ key, rel, idx });
  };
  add('feed', images.feed);
  if (Array.isArray(images.carousel)) images.carousel.forEach((rel, i) => add('carousel', rel, i));
  add('story', images.story);
  add('feedVideo', images.feedVideo);
  add('storyVideo', images.storyVideo);

  const media = { mode: images.mode };
  if (Array.isArray(images.carousel)) media.carousel = [];
  const uploaded = new Map();
  const paths = new Set();
  try {
    for (const job of jobs) {
      const abs = path.join(ROOT, job.rel);
      if (!fs.existsSync(abs)) continue;
      // Pakai jalur relatif (posts/... atau stories/...) supaya gambar feed dan
      // cerita tidak saling menimpa walau nama berkasnya sama.
      const remote = `items/${item.id}/${job.rel.replace(/^public\//, '')}`;
      let url = uploaded.get(remote);
      if (!url) {
        url = await supabase.uploadFile(remote, abs);
        uploaded.set(remote, url);
        paths.add(remote);
      }
      if (job.key === 'carousel') media.carousel[job.idx] = url;
      else media[job.key] = url;
    }
  } catch (err) {
    console.error(`Supabase upload gagal: ${err.message}. Media memakai tautan repo.`);
    return;
  }
  item.media = media;
  item.storagePaths = [...paths];
  console.log(`Media diunggah ke Supabase (${paths.size} berkas).`);

  // Bersihkan berkas lama yang tidak dipakai lagi (mis. dari render sebelumnya).
  const stale = oldPaths.filter((p) => !paths.has(p));
  if (stale.length) {
    try {
      await supabase.remove(stale);
      console.log(`Media lama dihapus dari Supabase (${stale.length} berkas).`);
    } catch (err) {
      console.error(`Gagal hapus media lama: ${err.message}`);
    }
  }
}

// Nama foto yang sudah dipakai konten lain di hari yang sama, supaya tiap
// postingan dalam satu hari memakai gambar yang berbeda.
function dayPhotoExcludes(queue, item) {
  const day = item.planFor || wibDateKey(item.createdAt || new Date());
  return [
    ...new Set(
      (queue.items || [])
        .filter((i) => i.id !== item.id && (i.planFor || wibDateKey(i.createdAt || new Date())) === day)
        .map((i) => i.photoFile)
        .filter(Boolean)
    ),
  ];
}

async function renderSingle(item, config, photoOptions = {}) {
  const feedAbs = path.join(ROOT, 'public', 'posts', `${item.id}.png`);
  const storyAbs = path.join(ROOT, 'public', 'stories', `${item.id}.png`);

  const { image: photo, credit, file } = item.arab
    ? { image: null, credit: '', file: '' }
    : await fetchPhoto(item, photoOptions);
  item.photoCredit = credit || '';
  item.photoFile = file || '';
  await renderFeed(item, config, feedAbs, { photo, layout: item.tampilan });
  console.log(`Feed  : ${toRel(feedAbs)}${item.arab ? ' (tata letak Arab)' : photo ? ' (foto latar)' : ''}`);

  await renderStory(item, config, storyAbs, { photo, layout: item.tampilan });
  console.log(`Cerita: ${toRel(storyAbs)}`);

  return { mode: 'single', feed: toRel(feedAbs), story: toRel(storyAbs) };
}

async function renderCarousel(item, config, photoOptions = {}) {
  // Tema terang tidak memakai foto sama sekali, jadi tidak perlu mengambil foto
  // atau menulis baris kredit di caption.
  const pakaiFoto = visualThemeFor(item, { mode: 'carousel' }) !== 'terang';
  const { image: photo, credit, file } = pakaiFoto
    ? await fetchPhoto(item, photoOptions)
    : { image: null, credit: '', file: '' };
  item.photoCredit = credit || '';
  item.photoFile = file || '';
  const slidesAbs = await renderCarouselSlides(
    item,
    config,
    path.join(ROOT, 'public', 'posts'),
    item.id,
    { photo }
  );
  const slides = slidesAbs.map(toRel);
  slides.forEach((s) => console.log(`Slide : ${s}`));

  const storyAbs = path.join(ROOT, 'public', 'stories', `${item.id}.png`);
  await renderStory(item, config, storyAbs, { photo });
  console.log(`Cerita: ${toRel(storyAbs)}${photo ? ' (foto latar)' : ''}`);

  return { mode: 'carousel', feed: slides[0], carousel: slides, story: toRel(storyAbs) };
}

async function renderMotion(item, config) {
  const feedAbs = path.join(ROOT, 'public', 'posts', `${item.id}.mp4`);
  const storyAbs = path.join(ROOT, 'public', 'stories', `${item.id}.mp4`);

  const f = await renderMotionFeed(item, config, feedAbs);
  console.log(`Reel  : ${toRel(feedAbs)} (${f.duration.toFixed(1)} dtk, ${f.frames} frame)`);

  const s = await renderMotionStory(item, config, storyAbs);
  console.log(`Cerita: ${toRel(storyAbs)} (${s.duration.toFixed(1)} dtk, ${s.frames} frame)`);

  return {
    mode: 'motion',
    feed: toRel(feedAbs),
    feedVideo: toRel(feedAbs),
    story: toRel(storyAbs),
    storyVideo: toRel(storyAbs),
  };
}

// Motion cerita: video bernarasi suara, 5 adegan (judul, 3 poin, ajakan).
// Video yang sama dipakai untuk reel feed dan cerita (story).
async function renderCerita(item, config) {
  const feedAbs = path.join(ROOT, 'public', 'posts', `${item.id}.mp4`);
  const storyAbs = path.join(ROOT, 'public', 'stories', `${item.id}.mp4`);

  const r = await renderMotionCerita(item, config, feedAbs);
  fs.mkdirSync(path.dirname(storyAbs), { recursive: true });
  fs.copyFileSync(feedAbs, storyAbs);
  console.log(
    `Cerita: ${toRel(feedAbs)} (${r.duration.toFixed(1)} dtk, ${r.frames} frame, ${r.scenes} adegan, narasi: ${r.voiced ? 'ada' : 'tanpa suara'})`
  );

  return {
    mode: 'cerita',
    feed: toRel(feedAbs),
    feedVideo: toRel(feedAbs),
    story: toRel(storyAbs),
    storyVideo: toRel(storyAbs),
  };
}

// Foto kiriman pengguna: gambar asli dipakai untuk feed (1080x1080) dan cerita (1080x1920).
async function renderPhoto(item) {
  const srcAbs = path.join(ROOT, item.photo);
  if (!fs.existsSync(srcAbs)) throw new Error(`Foto kiriman tidak ditemukan: ${item.photo}`);
  const feedAbs = path.join(ROOT, 'public', 'posts', `${item.id}.png`);
  const storyAbs = path.join(ROOT, 'public', 'stories', `${item.id}.png`);
  item.photoCredit = '';

  await renderPhotoPost(srcAbs, { feedPath: feedAbs, storyPath: storyAbs });
  console.log(`Feed  : ${toRel(feedAbs)} (foto kiriman)`);
  console.log(`Cerita: ${toRel(storyAbs)} (foto kiriman)`);

  return { mode: 'single', feed: toRel(feedAbs), story: toRel(storyAbs) };
}

// Carousel foto kiriman: tiap foto jadi satu slide (1080x1350). Bila hanya 1 foto,
// slide penutup ajakan dibuat otomatis sesudahnya.
async function renderPhotoCarousel(item, config) {
  item.photoCredit = '';
  const dir = path.join(ROOT, 'public', 'posts');
  fs.mkdirSync(dir, { recursive: true });
  const slides = [];

  for (const rel of item.photos) {
    const srcAbs = path.join(ROOT, rel);
    if (!fs.existsSync(srcAbs)) throw new Error(`Foto kiriman tidak ditemukan: ${rel}`);
    const outAbs = path.join(dir, `${item.id}-${slides.length + 1}-foto.png`);
    await renderPhotoSlide(srcAbs, outAbs);
    slides.push(toRel(outAbs));
    console.log(`Slide : ${toRel(outAbs)}`);
  }

  if (item.photos.length === 1) {
    const closingAbs = await renderClosingSlide(item, config, dir, item.id, 2);
    slides.push(toRel(closingAbs));
    console.log(`Slide : ${toRel(closingAbs)} (penutup)`);
  }

  const firstSrc = path.join(ROOT, item.photos[0]);
  const storyAbs = path.join(ROOT, 'public', 'stories', `${item.id}.png`);
  await renderPhotoStory(firstSrc, storyAbs);
  console.log(`Cerita: ${toRel(storyAbs)} (foto kiriman)`);

  return { mode: 'carousel', feed: slides[0], carousel: slides, story: toRel(storyAbs) };
}

async function renderOne(itemId) {
  const posts = loadPosts();
  const queue = loadQueue();
  const item = queue.items.find((i) => i.id === itemId);
  if (!item) throw new Error(`Konten tidak ditemukan: ${itemId}`);

  const isPhoto = Boolean(item.photo);
  const isPhotoCarousel = Array.isArray(item.photos) && item.photos.length > 0;
  // Topik dengan teks Arab (huruf hijaiyah / ayat) selalu memakai tata letak Arab (mode single).
  const isArab = Boolean(item.arab);
  const mode = isPhotoCarousel
    ? 'carousel'
    : isPhoto
      ? 'single'
      : isArab
        ? 'single'
        : normalizeMode(item.mode || process.env.RENDER_MODE || 'single');
  console.log(
    isPhotoCarousel
      ? `Mode render: carousel foto kiriman (${item.photos.length} foto)`
      : isPhoto
        ? `Mode render: foto kiriman (${item.photo})`
        : isArab
          ? 'Mode render: single (tata letak Arab)'
          : `Mode render: ${mode}`
  );

  const photoOptions = { exclude: dayPhotoExcludes(queue, item) };
  // Hanya mode single/carousel yang memakai foto bawaan. Mode lain tidak,
  // jadi nama foto lamanya dilepas agar tidak menahan foto untuk konten lain.
  if (isPhotoCarousel || isPhoto || mode === 'motion' || mode === 'cerita') item.photoFile = '';
  let images;
  if (isPhotoCarousel) images = await renderPhotoCarousel(item, posts.config);
  else if (isPhoto) images = await renderPhoto(item);
  else if (mode === 'carousel') images = await renderCarousel(item, posts.config, photoOptions);
  else if (mode === 'motion') images = await renderMotion(item, posts.config);
  else if (mode === 'cerita') images = await renderCerita(item, posts.config);
  else images = await renderSingle(item, posts.config, photoOptions);

  item.mode = mode;
  item.images = images;
  item.renderedAt = new Date().toISOString();
  await uploadMedia(item, images);

  // Persetujuan otomatis (bila dinyalakan lewat /auto on di bot Telegram):
  // konten baru yang masih menunggu persetujuan langsung dijadwalkan, selama
  // bukan jam tenang dan batas harian belum tercapai. Bila dilewati, konten
  // tetap menunggu tombol Setujui di Telegram.
  if (item.status === 'review' && autoApproveEnabled()) {
    const check = autoApproveCheck(loadSettings(), queue, new Date());
    if (check.allow) {
      const takenFeeds = queue.items
        .filter((i) => i.id !== item.id && i.status === 'scheduled' && i.schedule?.feed)
        .map((i) => i.schedule.feed);
      const stamp = new Date().toISOString();
      item.schedule = computeSchedule(new Date(), takenFeeds);
      item.status = 'scheduled';
      item.approvedAt = stamp;
      item.autoApproved = true;
      item.autoApprovedAt = stamp;
      delete item.autoApproveSkipped;
      console.log(
        `Disetujui otomatis: ${itemId} -> feed ${formatWib(item.schedule.feed)}, cerita ${formatWib(item.schedule.story)}`
      );
    } else {
      item.autoApproveSkipped = check.reason;
      console.log(
        `Persetujuan otomatis dilewati (${check.reason === 'quiet' ? 'jam tenang' : 'batas harian tercapai'}): ${itemId} menunggu persetujuan manual`
      );
    }
  }

  saveQueue(queue);
  console.log(`Selesai render ${itemId}`);
}

// Render bisa menerima satu ID atau beberapa ID dipisah koma (render massal
// untuk beberapa hari ke depan). Satu konten gagal tidak menghentikan yang lain.
async function main() {
  const raw = (process.env.ITEM_IDS || process.env.ITEM_ID || process.argv[2] || '').trim();
  const ids = [...new Set(raw.split(',').map((s) => s.trim()).filter(Boolean))];
  if (!ids.length) throw new Error('ITEM_ID kosong.');
  if (ids.length > 1) console.log(`Render massal: ${ids.length} konten`);

  const failed = [];
  for (const id of ids) {
    try {
      await renderOne(id);
    } catch (err) {
      console.error(`GAGAL render ${id}: ${err.message}`);
      failed.push(id);
    }
  }
  if (failed.length) {
    if (failed.length === ids.length) throw new Error(`Semua render gagal: ${failed.join(', ')}`);
    console.log(`Render selesai sebagian (${ids.length - failed.length}/${ids.length}). Gagal: ${failed.join(', ')}`);
  }
}

main().catch((err) => {
  console.error('GAGAL:', err.message);
  process.exit(1);
});
