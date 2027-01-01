// Penjadwal: mengunggah konten yang sudah jatuh tempo ke Instagram.
// Mendukung mode single (1 gambar), carousel (beberapa slide), dan motion (video reel + cerita).
// Dijalankan berkala oleh GitHub Actions.
const {
  loadPosts,
  loadQueue,
  saveQueue,
  loadSettings,
  saveSettings,
  composeCaption,
  formatWib,
  normalizeMode,
} = require('../lib/common');
const { tokenStatus, recordTokenStart, takeTokenReminder } = require('../lib/meta-token');
const telegram = require('../lib/telegram');

// Konten yang gagal terbit dicoba ulang tiap putaran, maksimal 3 kali.
const MAX_PUBLISH_ATTEMPTS = 3;

const token = process.env.IG_ACCESS_TOKEN || '';
const igUserId = process.env.IG_USER_ID || '';
const fbPageId = process.env.FB_PAGE_ID || '';
const fbToken = process.env.FB_PAGE_TOKEN || '';
const apiBase = `https://graph.facebook.com/${process.env.IG_API_VERSION || 'v21.0'}`;
const imageBase = (process.env.IMAGE_BASE_URL || '').replace(/\/+$/, '');

// Tautan media: utamakan Supabase (item.media) bila ada, bila tidak memakai
// file di repo publik seperti sebelumnya.
function mediaUrl(item, key, index = 0) {
  const m = item.media || {};
  const fromMedia = key === 'carousel' ? (Array.isArray(m.carousel) ? m.carousel[index] : '') : m[key];
  if (typeof fromMedia === 'string' && /^https?:\/\//.test(fromMedia)) return fromMedia;
  const imgs = item.images || {};
  if (key === 'carousel') return `${imageBase}/${(imgs.carousel || [])[index] || ''}`;
  return `${imageBase}/${imgs[key] || ''}`;
}

// Halaman Facebook opsional: aktif bila FB_PAGE_ID dan FB_PAGE_TOKEN diisi.
const fbEnabled = () => Boolean(fbPageId && fbToken);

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

// ---- Halaman Facebook ----
// Posting ke Halaman FB memakai Page access token. Cerita (story) tidak didukung API FB.
async function fbGraph(pathname, params) {
  const res = await fetch(`${apiBase}${pathname}`, {
    method: 'POST',
    body: new URLSearchParams({ ...params, access_token: fbToken }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) {
    const msg = data.error ? `${data.error.message} (code ${data.error.code})` : JSON.stringify(data);
    throw new Error(`Facebook API error: ${msg}`);
  }
  return data;
}

async function fbPermalink(objectId) {
  try {
    const res = await fetch(
      `${apiBase}/${objectId}?fields=permalink_url&access_token=${encodeURIComponent(fbToken)}`
    );
    const data = await res.json();
    if (data.permalink_url) return data.permalink_url;
  } catch {
    // tautan tidak wajib
  }
  return objectId ? `https://www.facebook.com/${objectId}` : '';
}

// Gambar tunggal ke Halaman FB.
async function fbPublishPhoto({ imageUrl, caption }) {
  const data = await fbGraph(`/${fbPageId}/photos`, {
    url: imageUrl,
    caption,
    published: 'true',
  });
  const postId = data.post_id || data.id;
  return { id: data.id, permalink: await fbPermalink(postId) };
}

// Beberapa foto dalam satu postingan (carousel jadi album foto di Halaman FB).
async function fbPublishMultiPhoto({ imageUrls, caption }) {
  const mediaIds = [];
  for (const url of imageUrls) {
    const up = await fbGraph(`/${fbPageId}/photos`, { url, published: 'false' });
    mediaIds.push(up.id);
  }
  const params = { message: caption };
  mediaIds.forEach((id, i) => {
    params[`attached_media[${i}]`] = JSON.stringify({ media_fbid: id });
  });
  const data = await fbGraph(`/${fbPageId}/feed`, params);
  return { id: data.id, permalink: await fbPermalink(data.id) };
}

// Video ke Halaman FB.
async function fbPublishVideo({ videoUrl, caption }) {
  const data = await fbGraph(`/${fbPageId}/videos`, {
    file_url: videoUrl,
    description: caption,
  });
  return { id: data.id, permalink: await fbPermalink(data.id) };
}

// Posting satu konten (bagian feed) ke Halaman Facebook. Mengembalikan hasil atau { error }.
async function publishToFacebook({ mode, item, caption }) {
  if (!fbEnabled()) return null;
  try {
    let result;
    if (mode === 'carousel' && (item.images.carousel || []).length > 1) {
      const urls = item.images.carousel.map((_, i) => mediaUrl(item, 'carousel', i));
      result = await fbPublishMultiPhoto({ imageUrls: urls, caption });
    } else if ((mode === 'motion' || mode === 'cerita') && item.images.feedVideo) {
      result = await fbPublishVideo({ videoUrl: mediaUrl(item, 'feedVideo'), caption });
    } else {
      result = await fbPublishPhoto({ imageUrl: mediaUrl(item, 'feed'), caption });
    }
    return { id: result.id, permalink: result.permalink, at: new Date().toISOString() };
  } catch (err) {
    return { error: err.message, at: new Date().toISOString() };
  }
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

// Kesalahan yang berlaku untuk semua konten (pengaturan kosong, token kedaluwarsa).
// Tidak dihitung sebagai percobaan gagal konten.
function isGlobalError(err) {
  const m = String((err && err.message) || '');
  return (
    /code 190/.test(m) ||
    /OAuthException/.test(m) ||
    /harus diisi/.test(m) ||
    /IMAGE_BASE_URL kosong/.test(m)
  );
}

async function main() {
  const posts = loadPosts();
  const queue = loadQueue();
  const settings = loadSettings();
  const now = Date.now();
  const notes = [];
  let changed = false;
  let settingsChanged = false;
  let publishedSomething = false;

  const dueItems = queue.items.filter(
    (i) => i.status === 'scheduled' && i.schedule && i.images
  );

  for (const item of dueItems) {
    item.published = item.published || {};
    const mode = normalizeMode(item.mode || item.images.mode || 'single');

    try {
    // 1. Feed
    if (!item.published.feed && item.schedule.feed && new Date(item.schedule.feed).getTime() <= now) {
      requireIgConfig();
      const caption = composeCaption(item, posts);
      let result;
      let label = '📸 Feed terbit';
      if (mode === 'carousel' && (item.images.carousel || []).length > 1) {
        result = await publishCarousel({
          imageUrls: item.images.carousel.map((_, i) => mediaUrl(item, 'carousel', i)),
          caption,
        });
        label = `📸 Carousel feed terbit (${item.images.carousel.length} slide)`;
      } else if ((mode === 'motion' || mode === 'cerita') && item.images.feedVideo) {
        result = await publishVideo({
          videoUrl: mediaUrl(item, 'feedVideo'),
          caption,
          isStory: false,
        });
        label = '🎬 Video reel feed terbit';
      } else {
        result = await publishImage({
          imageUrl: mediaUrl(item, 'feed'),
          caption,
          isStory: false,
        });
      }
      item.published.feed = { id: result.id, permalink: result.permalink, at: new Date().toISOString() };
      changed = true;
      publishedSomething = true;
      notes.push(`${label}: ${item.title}${result.permalink ? `\n${result.permalink}` : ''}`);

      // Halaman Facebook (opsional, hanya bagian feed; cerita tidak didukung API FB).
      if (fbEnabled() && !item.published.facebook) {
        const fb = await publishToFacebook({ mode, item, caption });
        if (fb && fb.error) {
          notes.push(`⚠️ Gagal posting ke Halaman Facebook: ${fb.error}`);
        } else if (fb) {
          item.published.facebook = fb;
          notes.push(`📘 Halaman Facebook terbit: ${item.title}${fb.permalink ? `\n${fb.permalink}` : ''}`);
        }
      }
    }

    // 2. Cerita (story)
    if (!item.published.story && item.schedule.story && new Date(item.schedule.story).getTime() <= now) {
      requireIgConfig();
      let result;
      let label = '📱 Cerita terbit';
      if ((mode === 'motion' || mode === 'cerita') && item.images.storyVideo) {
        result = await publishVideo({
          videoUrl: mediaUrl(item, 'storyVideo'),
          caption: '',
          isStory: true,
        });
        label = '🎬 Video cerita terbit';
      } else {
        result = await publishImage({
          imageUrl: mediaUrl(item, 'story'),
          caption: '',
          isStory: true,
        });
      }
      item.published.story = { id: result.id, at: new Date().toISOString() };
      changed = true;
      publishedSomething = true;
      notes.push(`${label}: ${item.title}`);
    }
    } catch (err) {
      // Kesalahan pengaturan atau token kedaluwarsa menghentikan semua konten sekaligus.
      if (isGlobalError(err)) throw err;
      const tries = (Number(item.publishAttempts) || 0) + 1;
      item.publishAttempts = tries;
      item.lastError = err.message;
      item.lastAttemptAt = new Date().toISOString();
      changed = true;
      if (tries >= MAX_PUBLISH_ATTEMPTS) {
        item.status = 'failed';
        item.failedAt = new Date().toISOString();
        notes.push(
          `❌ Gagal terbit ${tries} kali, konten dilewati: ${item.title}\n` +
            `Penyebab terakhir: ${err.message}\n` +
            `Perbaiki masalahnya lalu kirim /ulang ${item.id} di bot.`
        );
      } else {
        notes.push(
          `⚠️ Gagal terbit (percobaan ${tries}/${MAX_PUBLISH_ATTEMPTS}): ${item.title}\n` +
            `Penyebab: ${err.message}\nAkan dicoba lagi otomatis.`
        );
      }
      continue;
    }

    if (item.published.feed && item.published.story && item.status === 'scheduled') {
      item.status = 'published';
      item.publishedAt = new Date().toISOString();
      delete item.publishAttempts;
      delete item.lastError;
      changed = true;
      notes.push(`✅ Selesai: ${item.title} (feed + cerita${item.published.facebook ? ' + Halaman FB' : ''})`);
    }
  }

  // Catat tanggal mulai pakai token Meta pada terbitan pertama, lalu ingatkan sekali
  // sehari saat token mendekati kedaluwarsa (±60 hari).
  if (publishedSomething && !tokenStatus(settings).tracked) {
    recordTokenStart(settings, new Date());
    settingsChanged = true;
  }
  const tokenNote = takeTokenReminder(settings, new Date());
  if (tokenNote) {
    settingsChanged = true;
    notes.push(tokenNote);
    changed = true;
  }

  if (settingsChanged) saveSettings(settings);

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
