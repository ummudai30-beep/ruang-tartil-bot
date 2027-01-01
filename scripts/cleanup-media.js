// Bersihkan media Supabase:
// - Konten yang dibatalkan/ditolak/diganti direvisi: media langsung dihapus.
// - Media lain (sudah terbit atau sudah diunggah) disimpan maksimal 7 hari,
//   setelah itu dihapus dari Supabase.
// Dijalankan berkala dari workflow penjadwal.
const { loadQueue, saveQueue } = require('../lib/common');
const supabase = require('../lib/supabase');

const RETENTION_DAYS = 7;
const DAY_MS = 24 * 3600 * 1000;
const CANCELLED = new Set(['rejected', 'revisi']);

async function main() {
  if (!supabase.enabled()) {
    console.log('Supabase belum diatur (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY kosong). Media tidak dibersihkan.');
    return;
  }
  const queue = loadQueue();
  const now = Date.now();
  let changed = false;

  for (const item of queue.items) {
    const hasMedia = Boolean(item.media) || (item.storagePaths || []).length > 0;
    if (!hasMedia) continue;

    const cancelled = CANCELLED.has(item.status);
    const ref = item.publishedAt || item.renderedAt || item.createdAt;
    const age = now - new Date(ref).getTime();
    const expired = Number.isFinite(age) && age >= RETENTION_DAYS * DAY_MS;
    if (!cancelled && !expired) continue;

    try {
      const n = await supabase.deleteItemMedia(item);
      item.mediaDeletedAt = new Date().toISOString();
      item.mediaDeletedReason = cancelled ? 'dibatalkan' : `kedaluwarsa ${RETENTION_DAYS} hari`;
      changed = true;
      console.log(`Hapus media ${item.id} (${item.mediaDeletedReason}): ${n} berkas`);
    } catch (err) {
      console.error(`Gagal hapus media ${item.id}: ${err.message}`);
    }
  }

  if (changed) saveQueue(queue);
  else console.log('Tidak ada media yang perlu dibersihkan.');
}

main().catch((err) => {
  console.error('GAGAL:', err.message);
  process.exit(1);
});
