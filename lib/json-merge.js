// Gabung dua versi data JSON (milik kita dan milik repo) memakai versi dasar
// bersama. Dipakai saat dua workflow (mis. rencana dan render) menyimpan
// perubahan ke content/queue.json pada waktu yang hampir sama, supaya
// perubahan keduanya tidak saling menimpa.

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function same(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

// Peringkat status: tahap yang lebih jauh menang bila dua proses mengubah
// status item yang sama. "rejected" adalah keputusan pimpinan, selalu menang.
const STATUS_RANK = { review: 1, revisi: 1, failed: 2, scheduled: 2, published: 3 };

function pickStatus(base, ours, theirs) {
  if (ours === 'rejected' || theirs === 'rejected') return 'rejected';
  const ro = STATUS_RANK[ours] || 0;
  const rt = STATUS_RANK[theirs] || 0;
  if (ro !== rt) return ro > rt ? ours : theirs;
  return ours;
}

// Dua perubahan pada field yang sama dan tidak bisa digabung.
function pickConflict(key, base, ours, theirs) {
  if (key === 'status' && typeof ours === 'string' && typeof theirs === 'string') {
    return pickStatus(base, ours, theirs);
  }
  return ours;
}

function mergeObject(base, ours, theirs, key) {
  const out = {};
  const keys = new Set([
    ...(isPlainObject(base) ? Object.keys(base) : []),
    ...Object.keys(ours),
    ...Object.keys(theirs),
  ]);
  for (const k of keys) {
    const inBase = isPlainObject(base) && Object.prototype.hasOwnProperty.call(base, k);
    const inOurs = Object.prototype.hasOwnProperty.call(ours, k);
    const inTheirs = Object.prototype.hasOwnProperty.call(theirs, k);
    if (inOurs && !inTheirs) {
      // Hanya kita yang mengubah: tambah baru atau hapus.
      if (inBase && same(ours[k], base[k])) continue;
      out[k] = ours[k];
      continue;
    }
    if (!inOurs && inTheirs) {
      if (inBase) continue; // kita menghapus field ini
      out[k] = theirs[k];
      continue;
    }
    out[k] = mergeValue(inBase ? base[k] : undefined, ours[k], theirs[k], k);
  }
  return out;
}

// Array of object ber-id (items, slots): digabung per id.
function mergeById(base, ours, theirs, key) {
  const baseList = Array.isArray(base) ? base : [];
  const baseMap = new Map(baseList.map((x) => [x.id, x]));
  const oursMap = new Map(ours.map((x) => [x.id, x]));
  const theirsMap = new Map(theirs.map((x) => [x.id, x]));
  const out = [];
  // Urutan repo dulu, lalu item baru milik kita di belakang.
  for (const t of theirs) {
    const o = oursMap.get(t.id);
    if (!o) {
      // Kita tidak punya item ini. Bila memang ada di dasar, kita menghapusnya.
      if (baseMap.has(t.id)) continue;
      out.push(t);
      continue;
    }
    out.push(mergeValue(baseMap.get(t.id), o, t, key));
  }
  for (const o of ours) {
    if (!theirsMap.has(o.id)) out.push(o);
  }
  return out;
}

function isIdList(list) {
  return Array.isArray(list) && list.every((x) => isPlainObject(x) && typeof x.id === 'string');
}

function mergeValue(base, ours, theirs, key) {
  if (same(ours, theirs)) return ours;
  if (base !== undefined && same(ours, base)) return theirs;
  if (base !== undefined && same(theirs, base)) return ours;

  if (isPlainObject(ours) && isPlainObject(theirs)) {
    return mergeObject(isPlainObject(base) ? base : {}, ours, theirs, key);
  }
  if (isIdList(ours) && isIdList(theirs)) {
    return mergeById(base, ours, theirs, key);
  }
  return pickConflict(key, base, ours, theirs);
}

// Gabungkan file JSON: base = versi sebelum perubahan kita (boleh null untuk
// file baru), ours = versi kita, theirs = versi repo terbaru.
function mergeJson(base, ours, theirs) {
  return mergeValue(base === null ? undefined : base, ours, theirs, '');
}

module.exports = { mergeJson };
