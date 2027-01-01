// Aksi dari panel web (dipicu workflow "4. Aksi Web").
// Memproses satu perintah: setujui, terbitkan sekarang, revisi, tolak, coba lagi,
// simpan mode/fokus, atau minta konten baru.
const fs = require('fs');
const path = require('path');
const {
  ROOT,
  loadQueue,
  saveQueue,
  loadSettings,
  saveSettings,
  normalizeMode,
  computeSchedule,
} = require('../lib/common');
const supabase = require('../lib/supabase');

function parsePayload() {
  try {
    const data = JSON.parse(process.env.PAYLOAD || '{}');
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
}

function tidy(value, max) {
  return String(value || '').replace(/\s+/g, ' ').trim().slice(0, max);
}

// Hapus media Supabase milik konten yang dibatalkan/direvisi.
async function dropMedia(item) {
  if (!item.media && !(item.storagePaths || []).length) return;
  if (!supabase.enabled()) return;
  try {
    const n = await supabase.deleteItemMedia(item);
    item.mediaDeletedAt = new Date().toISOString();
    item.mediaDeletedReason = 'dibatalkan';
    console.log(`Media ${item.id} dihapus dari Supabase: ${n} berkas`);
  } catch (err) {
    // Bila gagal, skrip pembersih di penjadwal akan mencoba lagi.
    console.error(`Gagal hapus media ${item.id}: ${err.message}`);
  }
}

async function main() {
  const action = String(process.env.ACTION || '').trim().toLowerCase();
  const itemId = String(process.env.ITEM_ID || '').trim();
  const payload = parsePayload();
  const queue = loadQueue();
  const settings = loadSettings();
  const now = new Date();
  const workflows = [];
  let queueChanged = false;
  let settingsChanged = false;

  const item = itemId ? queue.items.find((i) => i.id === itemId) : null;
  if (itemId && !item) throw new Error(`Konten tidak ditemukan: ${itemId}`);

  const takenFeeds = (exceptId) =>
    queue.items
      .filter((i) => i.id !== exceptId && i.status === 'scheduled' && i.schedule?.feed)
      .map((i) => i.schedule.feed);

  if (action === 'set_settings') {
    if (payload.mode !== undefined) settings.mode = normalizeMode(payload.mode);
    if (payload.focus !== undefined) {
      const f = payload.focus || {};
      settings.focus = {
        aktif: f.aktif !== false,
        topik: tidy(f.topik, 120),
        arahan: String(f.arahan || '').trim().slice(0, 800),
      };
    }
    if (typeof payload.autoApprove === 'boolean') settings.autoApprove = payload.autoApprove;
    saveSettings(settings);
    settingsChanged = true;
    console.log('Pengaturan disimpan.');
  } else if (action === 'plan') {
    const countRaw = parseInt(payload.count, 10);
    const count = Number.isInteger(countRaw) && countRaw > 0 ? Math.min(countRaw, 60) : 1;
    const mode = payload.autoMode ? '' : normalizeMode(payload.mode || settings.mode);
    workflows.push({
      file: 'plan.yml',
      inputs: {
        mode,
        revision_of: '',
        note: tidy(payload.note, 400),
        count: String(count),
      },
    });
    console.log(`Permintaan ${count} konten baru diteruskan ke tim perencana.`);
  } else if (action === 'approve') {
    if (!item) throw new Error('ID konten kosong.');
    if (item.status !== 'review') throw new Error(`Status sekarang: ${item.status}. Hanya konten menunggu persetujuan yang bisa disetujui.`);
    item.schedule = computeSchedule(now, takenFeeds(item.id));
    item.status = 'scheduled';
    item.approvedAt = now.toISOString();
    queueChanged = true;
    console.log(`Disetujui: ${item.id}`);
  } else if (action === 'now') {
    if (!item) throw new Error('ID konten kosong.');
    if (item.status !== 'review') throw new Error(`Status sekarang: ${item.status}. Hanya konten menunggu persetujuan yang bisa diterbitkan.`);
    if (!item.images) throw new Error('Gambar/video belum selesai dibuat.');
    const stamp = now.toISOString();
    item.schedule = { feed: stamp, story: stamp };
    item.status = 'scheduled';
    item.approvedAt = stamp;
    item.publishNow = true;
    queueChanged = true;
    workflows.push({ file: 'publish.yml', inputs: {} });
    console.log(`Terbit sekarang: ${item.id}`);
  } else if (action === 'reject') {
    if (!item) throw new Error('ID konten kosong.');
    const boleh = item.status === 'review' || item.status === 'failed' || (item.status === 'scheduled' && !item.published?.feed);
    if (!boleh) throw new Error(`Status sekarang: ${item.status}. Konten ini tidak bisa ditolak.`);
    await dropMedia(item);
    item.schedule = null;
    delete item.autoApproved;
    item.status = 'rejected';
    item.rejectedAt = now.toISOString();
    queueChanged = true;
    console.log(`Ditolak: ${item.id}`);
  } else if (action === 'revise') {
    if (!item) throw new Error('ID konten kosong.');
    const boleh = item.status === 'review' || (item.status === 'scheduled' && !item.published?.feed);
    if (!boleh) throw new Error(`Status sekarang: ${item.status}. Konten ini tidak bisa direvisi.`);
    const note = String(payload.note || '').trim().slice(0, 500);
    await dropMedia(item);
    item.schedule = null;
    delete item.autoApproved;
    item.status = 'revisi';
    item.note = note ? `Direvisi: ${note.slice(0, 200)}` : 'Sedang direvisi editor';
    queueChanged = true;
    workflows.push({
      file: 'plan.yml',
      inputs: { revision_of: item.id, mode: '', note: tidy(note, 400) },
    });
    console.log(`Revisi: ${item.id}`);
  } else if (action === 'retry') {
    if (!item) throw new Error('ID konten kosong.');
    if (item.status !== 'failed') throw new Error(`Status sekarang: ${item.status}. Hanya konten gagal terbit yang bisa diulang.`);
    if (!item.schedule?.feed) item.schedule = computeSchedule(now, takenFeeds(item.id));
    item.status = 'scheduled';
    delete item.publishAttempts;
    delete item.lastError;
    delete item.failedAt;
    queueChanged = true;
    workflows.push({ file: 'publish.yml', inputs: {} });
    console.log(`Dijadwalkan ulang: ${item.id}`);
  } else {
    throw new Error(`Aksi tidak dikenal: ${action}`);
  }

  if (queueChanged) saveQueue(queue);
  if (settingsChanged) saveSettings(settings);

  const dispatchFile = path.join(ROOT, 'action.json');
  if (workflows.length) {
    fs.writeFileSync(dispatchFile, JSON.stringify({ workflows }, null, 2) + '\n');
  } else if (fs.existsSync(dispatchFile)) {
    fs.unlinkSync(dispatchFile);
  }
}

main().catch((err) => {
  console.error('GAGAL:', err.message);
  process.exit(1);
});
