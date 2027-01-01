// Penyimpanan media di Supabase Storage (bucket publik).
// Aktif bila SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY diisi di Secrets repo.
// Bucket dibuat otomatis (publik) bila belum ada.
const fs = require('fs');
const path = require('path');

const baseUrl = () => String(process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
const serviceKey = () => String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
const bucketName = () => String(process.env.SUPABASE_BUCKET || 'konten').trim() || 'konten';

function enabled() {
  return Boolean(baseUrl() && serviceKey());
}

function apiHeaders(extra = {}) {
  return { apikey: serviceKey(), Authorization: `Bearer ${serviceKey()}`, ...extra };
}

let bucketReady = false;

async function ensureBucket() {
  if (bucketReady) return;
  const res = await fetch(`${baseUrl()}/storage/v1/bucket`, {
    method: 'POST',
    headers: apiHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ id: bucketName(), name: bucketName(), public: true }),
  });
  if (!res.ok && res.status !== 409) {
    const t = await res.text().catch(() => '');
    // Bucket yang sudah ada juga dianggap siap.
    if (!/already exists|duplicate/i.test(t)) {
      throw new Error(`Supabase bucket gagal disiapkan (${res.status}): ${t.slice(0, 200)}`);
    }
  }
  bucketReady = true;
}

function publicUrl(remotePath) {
  const clean = String(remotePath || '')
    .split('/')
    .filter(Boolean)
    .map(encodeURIComponent)
    .join('/');
  return `${baseUrl()}/storage/v1/object/public/${encodeURIComponent(bucketName())}/${clean}`;
}

// Ambil nama objek di bucket dari tautan publik Supabase.
function pathFromUrl(url) {
  const marker = `/storage/v1/object/public/${bucketName()}/`;
  const i = String(url || '').indexOf(marker);
  if (i === -1) return '';
  try {
    return decodeURIComponent(String(url).slice(i + marker.length).split('?')[0]);
  } catch {
    return '';
  }
}

function contentTypeFor(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.mp4') return 'video/mp4';
  return 'application/octet-stream';
}

async function uploadBuffer(remotePath, buffer, contentType = 'application/octet-stream') {
  if (!enabled()) throw new Error('Supabase belum diatur.');
  await ensureBucket();
  const clean = String(remotePath || '').replace(/^\/+/, '');
  const res = await fetch(
    `${baseUrl()}/storage/v1/object/${encodeURIComponent(bucketName())}/${clean
      .split('/')
      .map(encodeURIComponent)
      .join('/')}`,
    {
      method: 'POST',
      headers: apiHeaders({ 'Content-Type': contentType, 'x-upsert': 'true' }),
      body: buffer,
    }
  );
  if (!res.ok) {
    const t = await res.text().catch(() => '');
    throw new Error(`Supabase upload gagal (${res.status}): ${t.slice(0, 200)}`);
  }
  return publicUrl(clean);
}

async function uploadFile(remotePath, absPath) {
  return uploadBuffer(remotePath, fs.readFileSync(absPath), contentTypeFor(absPath));
}

async function remove(paths) {
  const list = [...new Set((paths || []).map((p) => String(p || '').replace(/^\/+/, '')).filter(Boolean))];
  if (!list.length) return 0;
  if (!enabled()) throw new Error('Supabase belum diatur.');
  const res = await fetch(`${baseUrl()}/storage/v1/object/${encodeURIComponent(bucketName())}`, {
    method: 'DELETE',
    headers: apiHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ prefixes: list }),
  });
  if (!res.ok) {
    const t = await res.text().catch(() => '');
    throw new Error(`Supabase hapus gagal (${res.status}): ${t.slice(0, 200)}`);
  }
  return list.length;
}

function mediaUrls(media) {
  const urls = [];
  if (!media) return urls;
  for (const v of Object.values(media)) {
    if (typeof v === 'string') urls.push(v);
    else if (Array.isArray(v)) urls.push(...v.filter((x) => typeof x === 'string'));
  }
  return urls.filter((u) => /^https?:\/\//.test(u));
}

function itemStoragePaths(item) {
  const paths = new Set((item.storagePaths || []).filter(Boolean));
  for (const u of mediaUrls(item.media)) {
    const p = pathFromUrl(u);
    if (p) paths.add(p);
  }
  return [...paths];
}

// Hapus semua media Supabase milik satu konten, lalu bersihkan tautannya di item.
async function deleteItemMedia(item) {
  const paths = itemStoragePaths(item);
  if (!paths.length) {
    if (item.media || item.storagePaths) {
      item.media = null;
      item.storagePaths = [];
    }
    return 0;
  }
  const n = await remove(paths);
  item.media = null;
  item.storagePaths = [];
  return n;
}

module.exports = {
  enabled,
  ensureBucket,
  publicUrl,
  pathFromUrl,
  uploadBuffer,
  uploadFile,
  remove,
  mediaUrls,
  itemStoragePaths,
  deleteItemMedia,
  bucketName,
  contentTypeFor,
};
