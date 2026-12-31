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
} = require('../lib/common');
const { renderFeed, renderStory } = require('../lib/render');
const { renderCarouselSlides, renderClosingSlide } = require('../lib/carousel');
const { renderMotionFeed, renderMotionStory } = require('../lib/motion');
const { renderMotionCerita } = require('../lib/motion-story');
const { renderPhotoPost, renderPhotoSlide, renderPhotoStory } = require('../lib/photo');
const { fetchPhoto } = require('../lib/stock');
const { carouselThemeFor } = require('../lib/style');

function toRel(absPath) {
  return path.relative(ROOT, absPath).split(path.sep).join('/');
}

async function renderSingle(item, config) {
  const feedAbs = path.join(ROOT, 'public', 'posts', `${item.id}.png`);
  const storyAbs = path.join(ROOT, 'public', 'stories', `${item.id}.png`);

  const { image: photo, credit } = item.arab ? { image: null, credit: '' } : await fetchPhoto(item);
  item.photoCredit = credit || '';
  await renderFeed(item, config, feedAbs, { photo });
  console.log(`Feed  : ${toRel(feedAbs)}${item.arab ? ' (tata letak Arab)' : photo ? ' (foto latar)' : ''}`);

  await renderStory(item, config, storyAbs, { photo });
  console.log(`Cerita: ${toRel(storyAbs)}`);

  return { mode: 'single', feed: toRel(feedAbs), story: toRel(storyAbs) };
}

async function renderCarousel(item, config) {
  // Tema terang tidak memakai foto sama sekali, jadi tidak perlu mengambil foto
  // atau menulis baris kredit di caption.
  const pakaiFoto = carouselThemeFor(item.style) !== 'terang';
  const { image: photo, credit } = pakaiFoto ? await fetchPhoto(item) : { image: null, credit: '' };
  item.photoCredit = credit || '';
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

async function main() {
  const itemId = (process.env.ITEM_ID || process.argv[2] || '').trim();
  if (!itemId) throw new Error('ITEM_ID kosong.');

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

  let images;
  if (isPhotoCarousel) images = await renderPhotoCarousel(item, posts.config);
  else if (isPhoto) images = await renderPhoto(item);
  else if (mode === 'carousel') images = await renderCarousel(item, posts.config);
  else if (mode === 'motion') images = await renderMotion(item, posts.config);
  else if (mode === 'cerita') images = await renderCerita(item, posts.config);
  else images = await renderSingle(item, posts.config);

  item.mode = mode;
  item.images = images;
  item.renderedAt = new Date().toISOString();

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

main().catch((err) => {
  console.error('GAGAL:', err.message);
  process.exit(1);
});
