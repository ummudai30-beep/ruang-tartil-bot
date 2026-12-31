// Membuat contoh video cerita dengan beberapa suara Gemini TTS untuk dibandingkan.
// Hasil disimpan di public/contoh-suara/<nama-suara>.mp4. Antrean tidak diubah.
// Pakai: ITEM_ID=c-... VOICES=Charon,Puck,Iapetus,Kore node scripts/contoh-suara.js
const fs = require('fs');
const path = require('path');
const { ROOT, loadPosts, loadQueue } = require('../lib/common');
const { renderMotionCerita } = require('../lib/motion-story');

function slug(name) {
  return (
    String(name)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'suara'
  );
}

async function main() {
  const itemId = (process.env.ITEM_ID || process.argv[2] || '').trim();
  if (!itemId) throw new Error('ITEM_ID kosong.');

  const voices = String(process.env.VOICES || process.argv[3] || 'Charon,Puck,Iapetus,Kore')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
  if (!voices.length) throw new Error('Daftar suara kosong.');

  const posts = loadPosts();
  const queue = loadQueue();
  const item = queue.items.find((i) => i.id === itemId);
  if (!item) throw new Error(`Konten tidak ditemukan: ${itemId}`);

  const outDir = path.join(ROOT, 'public', 'contoh-suara');
  fs.mkdirSync(outDir, { recursive: true });

  for (const voice of voices) {
    const rel = path.join('public', 'contoh-suara', `${slug(voice)}.mp4`);
    const outAbs = path.join(ROOT, rel);
    console.log(`=== Contoh suara: ${voice} ===`);
    const r = await renderMotionCerita(item, posts.config, outAbs, { voice, tts: 'gemini' });
    if (!r.voiced) throw new Error(`Contoh suara ${voice} tidak bernarasi (Gemini TTS gagal).`);
    console.log(
      `Selesai: ${rel.split(path.sep).join('/')} (${r.duration.toFixed(1)} dtk, ${r.frames} frame, suara ${voice})`
    );
  }
}

main().catch((err) => {
  console.error('GAGAL:', err.message);
  process.exit(1);
});
