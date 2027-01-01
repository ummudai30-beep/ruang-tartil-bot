// Simpan perubahan ke repo dengan aman walau workflow lain (mis. rencana dan
// render) menyimpan content/queue.json pada saat yang hampir sama.
//
// Cara kerja:
// 1. Commit perubahan kita di lokal.
// 2. Ambil commit terbaru dari origin/main, lalu gabungkan.
// 3. Bila file JSON (content/queue.json, content/week-plan.json, ...) bentrok,
//    gabungkan per item/field dengan lib/json-merge.js, bukan memilih satu sisi.
// 4. Push. Bila masih ditolak (ada commit baru lagi), ulangi langkah 2-4.
// 5. Bila tetap gagal, keluar dengan kode 1 tanpa menghapus file lokal; workflow
//    menyimpan file itu sebagai artifact supaya konten tidak hilang.
//
// Pemakaian: node scripts/save-commit.js "<pesan commit>" <path> [path...]
const { spawnSync } = require('child_process');
const fs = require('fs');
const { mergeJson } = require('../lib/json-merge');

const MAX_TRIES = 6;
const message = process.argv[2] || 'simpan perubahan';
const paths = process.argv.slice(3);
if (!paths.length) {
  console.error('Path yang disimpan belum diisi.');
  process.exit(1);
}

function git(args, opts = {}) {
  const r = spawnSync('git', args, { encoding: 'utf8', ...opts });
  return {
    ok: r.status === 0,
    out: (r.stdout || '').trim(),
    err: (r.stderr || '').trim(),
  };
}

function readShow(spec) {
  const r = git(['show', spec]);
  return r.ok ? r.out : null;
}

function parseJson(text, label) {
  if (text === null || text === undefined) return null;
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`JSON tidak valid: ${label}`);
  }
}

const existing = paths.filter((p) => fs.existsSync(p));
if (!existing.length) {
  console.log('Tidak ada berkas untuk disimpan.');
  process.exit(0);
}

// Versi dasar file JSON sebelum perubahan kita (isi HEAD saat ini).
const baseJson = new Map();
for (const p of existing) {
  if (!p.endsWith('.json')) continue;
  const raw = readShow(`HEAD:${p}`);
  baseJson.set(p, raw === null ? null : parseJson(raw, `HEAD:${p}`));
}

git(['add', '--', ...existing]);
if (git(['diff', '--cached', '--quiet']).ok) {
  console.log('Tidak ada perubahan.');
  process.exit(0);
}
const c = git(['commit', '-m', message]);
if (!c.ok) {
  console.error(`Gagal commit: ${c.err || c.out}`);
  process.exit(1);
}

// Selesaikan konflik file JSON dengan menggabungkan isi kedua sisi.
function resolveConflicts() {
  const list = git(['diff', '--name-only', '--diff-filter=U']).out.split('\n').filter(Boolean);
  if (!list.length) return true;
  let ok = true;
  for (const file of list) {
    if (file.endsWith('.json') && baseJson.has(file)) {
      try {
        const base = baseJson.get(file);
        const ours = parseJson(readShow(`:2:${file}`), `:2:${file}`);
        const theirs = parseJson(readShow(`:3:${file}`), `:3:${file}`);
        const merged = mergeJson(base, ours, theirs);
        fs.writeFileSync(file, JSON.stringify(merged, null, 2) + '\n');
        git(['add', '--', file]);
        console.log(`Digabung tanpa kehilangan data: ${file}`);
      } catch (err) {
        console.error(`Gagal menggabung ${file}: ${err.message}`);
        ok = false;
      }
    } else {
      // Berkas media: pakai versi repo, berkas kita tetap aman di commit lokal.
      const t = git(['checkout', '--theirs', '--', file]);
      if (t.ok) {
        git(['add', '--', file]);
        console.log(`Berkas bentrok memakai versi repo: ${file}`);
      } else {
        console.error(`Berkas bentrok belum selesai: ${file}`);
        ok = false;
      }
    }
  }
  return ok && git(['diff', '--name-only', '--diff-filter=U']).out === '';
}

for (let attempt = 1; attempt <= MAX_TRIES; attempt++) {
  const f = git(['fetch', '-q', 'origin', 'main']);
  if (!f.ok) {
    console.error(`Gagal fetch: ${f.err}`);
    continue;
  }
  const remote = git(['rev-parse', 'origin/main']);
  if (!remote.ok) {
    console.error(`Gagal baca origin/main: ${remote.err}`);
    continue;
  }
  const hasRemote = git(['merge-base', '--is-ancestor', remote.out, 'HEAD']);
  if (!hasRemote.ok) {
    const m = git(['merge', '--no-commit', '--no-ff', remote.out]);
    if (!m.ok) {
      if (!resolveConflicts()) {
        git(['merge', '--abort']);
        console.error('Konflik tidak bisa diselesaikan otomatis. Commit lokal dibiarkan.');
        process.exit(1);
      }
    }
    // Selesaikan merge (bila semua perubahan sudah sama, tidak perlu commit).
    if (git(['rev-parse', '-q', '--verify', 'MERGE_HEAD']).ok) {
      const staged = !git(['diff', '--cached', '--quiet']).ok;
      const done = staged ? git(['commit', '-m', `gabung: ${message}`]) : git(['commit', '--no-edit']);
      if (!done.ok) {
        git(['merge', '--abort']);
        console.error(`Gagal menyelesaikan commit gabungan: ${done.err || done.out}`);
        process.exit(1);
      }
    }
  }
  const p = git(['push', 'origin', 'HEAD:main']);
  if (p.ok) {
    console.log(`Tersimpan ke repo (percobaan ${attempt}): ${message}`);
    process.exit(0);
  }
  console.error(`Push ditolak (percobaan ${attempt}): ${p.err || p.out}`);
  // Tunggu sebentar sebelum mencoba lagi.
  const waitMs = Math.min(2000 * attempt, 8000);
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, waitMs);
}

console.error(`Gagal menyimpan setelah ${MAX_TRIES} percobaan. Periksa artifact penyelamat.`);
process.exit(1);
