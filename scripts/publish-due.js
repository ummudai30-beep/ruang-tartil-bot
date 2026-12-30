// Penjadwal: mengunggah konten yang sudah jatuh tempo ke Instagram.
// Mendukung mode single (1 gambar), carousel (beberapa slide), dan motion (video reel + cerita).
// Dijalankan berkala oleh GitHub Actions.
const { loadPosts, loadQueue, saveQueue, composeCaption, formatWib, normalizeMode } = require('../lib/common');
const telegram = require('../lib/telegram');

const token = process.env.IG_ACCESS_TOKEN || '';
const igUserId = process.env.IG_USER_ID || '';
const apiBase = `https://graph.facebook.com/${process.env.IG_API_VERSION || 'v21.0'}`;
const imageBase = (process.env.IMAGE_BASE_URL || '').replace(/\/+$/, '');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function requireIgConfig() {
  if (!token || !igUserId) throw new Error('IG_USER_ID dan IG_ACCESS_TOKEN harus diisi di Secrets repo.');
  if (!imageBase) throw new Error('IMAGE_BASE_URL kosong.');
}

async function graph(url, options) {
  const res = await fetch(url, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) {
    const msg = data.error ? `${data.error.message} (code ${data.error.code})` : JSON.stringify(data);
    throw new Error(`Graph API error: ${msg}`);
  }
  return data;
}

async function createContainer(params) {
  return graph(`${apiBase}/${igUserId}/media`, {
    method: 'POST',
    body: new URLSearchParams({ ...params, access_token: token }),
  });
}

// Tunggu Instagram selesai mengambil dan memproses file.
async function waitReady(containerId, intervalMs, tries) {
  for (let i = 0; i < tries; i++) {
    await sleep(intervalMs);
    const status = await graph(
      `${apiBase}/${containerId}?fields=status_code&access_token=${encodeURIComponent(token)}`
    );
    if (status.status_code === 'FINISHED') return;
    if (status.status_code === 'ERROR' || status.status_code === 'EXPIRED') {
      throw new Error(`Instagram gagal memproses media (status ${status.status_code}).`);
    }
  }
  throw new Error('Waktu tunggu proses media habis.');
}

async function publishContainer(containerId) {
  const published = await graph(`${apiBase}/${igUserId}/media_publish`, {
    method: 'POST',
    body: new URLSearchParams({ creation_id: containerId, access_token: token }),
  });
  let permalink = '';
  try {
    const info = await graph(
      `${apiBase}/${published.id}?fields=permalink&access_token=${encodeURIComponent(token)}`
    );
    permalink = info.permalink || '';
  } catch {
    // tautan tidak wajib
  }
  return { id: published.id, permalink };
}

// Satu gambar (feed biasa atau cerita).
async function publishImage({ imageUrl, caption, isStory }) {
  const params = { image_url: imageUrl };
  if (isStory) params.media_type = 'STORIES';
  else params.caption = caption;
  const created = await createContainer(params);
  await waitReady(created.id, 3000, 20);
  return publishContainer(created.id);
}

// Carousel: beberapa gambar dalam satu postingan feed.
async function publishCarousel({ imageUrls, caption }) {
  const children = [];
  for (const url of imageUrls) {
    const child = await createContainer({ image_url: url, is_carousel_item: 'true' });
    await waitReady(child.id, 3000, 20);
    children.push(child.id);
  }
  const container = await createContainer({
    media_type: 'CAROUSEL',
    children: children.join(','),
    caption,
  });
  await waitReady(container.id, 3000, 20);
  return publishContainer(container.id);
}

// Video: reel feed (REELS) atau cerita video (STORIES).
async function publishVideo({ videoUrl, caption, isStory }) {
  const params = { media_type: isStory ? 'STORIES' : 'REELS', video_url: videoUrl };
  if (!isStory) {
    params.caption = caption;
    params.share_to_feed = 'true';
  }
  const created = await createContainer(params);
  // Video butuh waktu lebih lama: cek tiap 5 detik, maksimal 60 kali (5 menit).
  await waitReady(created.id, 5000, 60);
  return publishContainer(created.id);
}

async function main() {
  const posts = loadPosts();
  const queue = loadQueue();
  const now = Date.now();
  const notes = [];
  let changed = false;

  const dueItems = queue.items.filter(
    (i) => i.status === 'scheduled' && i.schedule && i.images
  );

  for (const item of dueItems) {
    requireIgConfig();
    item.published = item.published || {};
    const mode = normalizeMode(item.mode || item.images.mode || 'single');

    // 1. Feed
    if (!item.published.feed && item.schedule.feed && new Date(item.schedule.feed).getTime() <= now) {
      const caption = composeCaption(item, posts);
      let result;
      let label = '📸 Feed terbit';
      if (mode === 'carousel' && (item.images.carousel || []).length > 1) {
        result = await publishCarousel({
          imageUrls: item.images.carousel.map((p) => `${imageBase}/${p}`),
          caption,
        });
        label = `📸 Carousel feed terbit (${item.images.carousel.length} slide)`;
      } else if ((mode === 'motion' || mode === 'cerita') && item.images.feedVideo) {
        result = await publishVideo({
          videoUrl: `${imageBase}/${item.images.feedVideo}`,
          caption,
          isStory: false,
        });
        label = '🎬 Video reel feed terbit';
      } else {
        result = await publishImage({
          imageUrl: `${imageBase}/${item.images.feed}`,
          caption,
          isStory: false,
        });
      }
      item.published.feed = { id: result.id, permalink: result.permalink, at: new Date().toISOString() };
      changed = true;
      notes.push(`${label}: ${item.title}${result.permalink ? `\n${result.permalink}` : ''}`);
    }

    // 2. Cerita (story)
    if (!item.published.story && item.schedule.story && new Date(item.schedule.story).getTime() <= now) {
      let result;
      let label = '📱 Cerita terbit';
      if ((mode === 'motion' || mode === 'cerita') && item.images.storyVideo) {
        result = await publishVideo({
          videoUrl: `${imageBase}/${item.images.storyVideo}`,
          caption: '',
          isStory: true,
        });
        label = '🎬 Video cerita terbit';
      } else {
        result = await publishImage({
          imageUrl: `${imageBase}/${item.images.story}`,
          caption: '',
          isStory: true,
        });
      }
      item.published.story = { id: result.id, at: new Date().toISOString() };
      changed = true;
      notes.push(`${label}: ${item.title}`);
    }

    if (item.published.feed && item.published.story && item.status === 'scheduled') {
      item.status = 'published';
      item.publishedAt = new Date().toISOString();
      changed = true;
      notes.push(`✅ Selesai: ${item.title} (feed + cerita)`);
    }
  }

  if (!changed) {
    console.log(`Belum ada konten yang jatuh tempo (${formatWib(new Date())}).`);
    return;
  }

  saveQueue(queue);
  await telegram.notify(['🚀 Penjadwal Ruang Tartil:', '', ...notes].join('\n'));
  console.log(notes.join('\n'));
}

main().catch(async (err) => {
  console.error('GAGAL:', err.message);
  await telegram.notify(`⚠️ Penjadwal gagal: ${err.message}`);
  process.exit(1);
});
