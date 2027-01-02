// Kirim pratinjau konten (single / carousel / motion) ke Telegram dengan tombol persetujuan.
// Bila media sudah tersimpan di Supabase, Telegram hanya menerima tautan (bukan
// gambar/video) supaya memori HP tidak penuh. Bila belum ada, pratinjau memakai
// file lokal seperti sebelumnya.
const path = require('path');
const { ROOT, loadQueue, loadPosts, composeCaption, normalizeMode, MODES, loadSchedule, formatWib } = require('../lib/common');
const { styleLabel, visualThemeFor } = require('../lib/style');
const telegram = require('../lib/telegram');

const THEME_LABEL = {
  terang: 'Terang',
  navy: 'Navy',
  hijau: 'Hijau',
  foto: 'Foto',
  krem: 'Krem',
  senja: 'Senja',
  panel: 'Panel',
  bingkai: 'Bingkai',
  kutipan: 'Kutipan',
  lengkung: 'Lengkung',
  polaroid: 'Polaroid',
  kartu: 'Kartu',
  malam: 'Malam',
};

// Daftar tautan media Supabase untuk pratinjau.
function mediaLinks(item, mode, slides) {
  const m = item.media;
  if (!m) return [];
  const lines = [];
  if (mode === 'cerita') {
    if (m.feedVideo) lines.push(`🎬 Video (reel feed & cerita): ${m.feedVideo}`);
  } else if (mode === 'motion') {
    if (m.feedVideo) lines.push(`🎬 Video reel feed: ${m.feedVideo}`);
    if (m.storyVideo) lines.push(`🎬 Video cerita: ${m.storyVideo}`);
  } else if (mode === 'carousel' && slides.length > 1) {
    slides.forEach((_, i) => {
      if (m.carousel?.[i]) lines.push(`🖼️ Slide ${i + 1}${i === 0 ? ' (sampul)' : ''}: ${m.carousel[i]}`);
    });
    if (m.story) lines.push(`📱 Cerita: ${m.story}`);
  } else {
    if (m.feed) lines.push(`🖼️ Feed: ${m.feed}`);
    if (m.story) lines.push(`📱 Cerita: ${m.story}`);
  }
  return lines;
}

async function main() {
  const itemId = (process.env.ITEM_ID || process.argv[2] || '').trim();
  const queue = loadQueue();
  const item = queue.items.find((i) => i.id === itemId);
  if (!item) throw new Error(`Konten tidak ditemukan: ${itemId}`);
  if (!item.images) throw new Error(`Gambar belum dibuat untuk ${itemId}`);
  if (!process.env.TELEGRAM_CHAT_ID || !process.env.TELEGRAM_BOT_TOKEN) {
    console.log('Telegram tidak aktif, pratinjau dilewati.');
    return;
  }

  const posts = loadPosts();
  const chatId = telegram.CHAT_ID();
  const mode = normalizeMode(item.mode || item.images.mode || 'single');
  const slides = item.images.carousel || [];

  const modeLabel = item.photo || item.photos ? 'foto kiriman Anda' : (MODES[mode] || mode);
  // Bila persetujuan otomatis aktif, konten sudah dijadwalkan oleh tim render.
  const auto = item.autoApproved && item.status === 'scheduled' && item.schedule;

  const autoNote = auto
    ? [
        '✅ Disetujui otomatis & sudah terjadwal (persetujuan otomatis aktif).',
        `📸 Feed: ${formatWib(item.schedule.feed)}`,
        `📱 Cerita: ${formatWib(item.schedule.story)}`,
        'Masih bisa diubah: tekan ✏️ Revisi atau ❌ Tolak. Matikan lewat /auto off.',
      ]
    : [];

  // Persetujuan otomatis aktif tetapi dilewati (jam tenang / batas harian).
  const skipNote =
    !auto && item.autoApproveSkipped
      ? [
          item.autoApproveSkipped === 'quiet'
            ? '🌙 Persetujuan otomatis dilewati: jam tenang.'
            : '📊 Persetujuan otomatis dilewati: batas harian tercapai.',
          'Tekan ✅ Setujui untuk menjadwalkan, atau tunggu lewat jam tenang / hari berikutnya.',
        ]
      : [];

  const visualName = visualThemeFor(item, { mode, arab: Boolean(item.arab) });
  const themeLine =
    mode === 'carousel'
      ? [`🎞️ Tema carousel: ${THEME_LABEL[visualName] || '-'}`]
      : visualName
        ? [`🖼️ Tema tampilan: ${THEME_LABEL[visualName] || visualName}`]
        : [];

  const storyDelay = loadSchedule().storyDelta;
  const storyNote =
    storyDelay > 0
      ? `📱 Cerita terbit ${storyDelay} menit setelah postingan feed terbit.`
      : '📱 Cerita terbit bersamaan dengan postingan feed.';

  const header = [
    `🎨 Tim render selesai! Pratinjau postingan (${modeLabel}):`,
    '',
    `📂 Kategori: ${item.category}`,
    `📝 Judul: ${item.title}`,
    ...(item.style ? [`🖋️ Gaya tulisan: ${styleLabel(item.style)}`] : []),
    ...themeLine,
    '',
    ...item.points.map((p, i) => `${i + 1}. ${p}`),
  ].join('\n');

  const links = mediaLinks(item, mode, slides);
  const linkBlock = links.length
    ? ['', '🔗 Media di Supabase (tautan saja, tersimpan 7 hari):', ...links, '', storyNote].join('\n')
    : '';

  const caption = [
    header,
    ...(linkBlock ? [linkBlock] : []),
    '',
    'Caption:',
    composeCaption(item, posts),
    '',
    ...(auto
      ? autoNote
      : [...skipNote, '✅ Setujui = masuk jadwal otomatis  •  🚀 Terbitkan = langsung terbit sekarang']),
    '',
    `ID: ${item.id}`,
  ].join('\n');

  const replyMarkup = auto
    ? {
        inline_keyboard: [
          [
            { text: '✏️ Revisi', callback_data: `revise|${item.id}` },
            { text: '❌ Tolak', callback_data: `reject|${item.id}` },
          ],
        ],
      }
    : {
        inline_keyboard: [
          [
            { text: '✅ Setujui', callback_data: `approve|${item.id}` },
            { text: '🚀 Terbitkan', callback_data: `now|${item.id}` },
          ],
          [
            { text: '✏️ Revisi', callback_data: `revise|${item.id}` },
            { text: '❌ Tolak', callback_data: `reject|${item.id}` },
          ],
        ],
      };

  // Bila media ada di Supabase: kirim SATU pesan berisi tautan (tanpa gambar/video).
  if (links.length) {
    const trimmed = caption.length > 4096 ? caption.slice(0, 4093) + '...' : caption;
    await telegram.sendMessage(chatId, trimmed, { reply_markup: replyMarkup });
    console.log(`Pratinjau berbentuk tautan (${links.length} media) dikirim ke Telegram.`);
    return;
  }

  const storyCaption = [
    '📱 Pratinjau cerita (story) — 1080x1920:',
    item.storyText || item.title,
    '',
    storyNote,
  ].join('\n');

  if (mode === 'cerita') {
    // Video bernarasi: video yang sama dipakai untuk reel feed dan cerita.
    await telegram.sendLocalVideo(
      chatId,
      path.join(ROOT, item.images.feedVideo),
      caption + '\n\n🎬 Video ini dipakai untuk reel feed dan cerita (story).',
      replyMarkup
    );
    console.log('Pratinjau motion cerita (1 video) dikirim ke Telegram.');
    return;
  }

  if (mode === 'motion') {
    // Video reel feed (dengan tombol) lalu video cerita.
    await telegram.sendLocalVideo(chatId, path.join(ROOT, item.images.feedVideo), caption, replyMarkup);
    await telegram.sendLocalVideo(chatId, path.join(ROOT, item.images.storyVideo), storyCaption);
    console.log('Pratinjau motion (2 video) dikirim ke Telegram.');
    return;
  }

  if (mode === 'carousel' && slides.length > 1) {
    // Semua slide dikirim berurutan. Tombol ada di slide pertama.
    await telegram.sendLocalPhoto(
      chatId,
      path.join(ROOT, slides[0]),
      caption + `\n\n🖼️ Slide 1 dari ${slides.length} (sampul)`,
      replyMarkup
    );
    for (let i = 1; i < slides.length; i++) {
      await telegram.sendLocalPhoto(
        chatId,
        path.join(ROOT, slides[i]),
        `🖼️ Slide ${i + 1} dari ${slides.length}`,
        null
      );
    }
    await telegram.sendLocalPhoto(chatId, path.join(ROOT, item.images.story), storyCaption);
    console.log(`Pratinjau carousel (${slides.length} slide + cerita) dikirim ke Telegram.`);
    return;
  }

  await telegram.sendLocalPhoto(chatId, path.join(ROOT, item.images.feed), caption, replyMarkup);
  await telegram.sendLocalPhoto(chatId, path.join(ROOT, item.images.story), storyCaption);
  console.log('Pratinjau dikirim ke Telegram.');
}

main().catch((err) => {
  console.error('GAGAL:', err.message);
  process.exit(1);
});
