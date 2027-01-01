// Akses repo GitHub lewat REST API. Dipakai bot Telegram untuk membaca/menulis antrean
// dan memicu workflow lain.
const REPO = () => process.env.GITHUB_REPOSITORY || '';
const TOKEN = () => process.env.GH_TOKEN || process.env.GITHUB_TOKEN || '';
const BRANCH = () => process.env.GITHUB_REF_NAME || 'main';
const API = 'https://api.github.com';

async function gh(pathname, options = {}) {
  const res = await fetch(`${API}${pathname}`, {
    ...options,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${TOKEN()}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.headers || {}),
    },
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(`GitHub API ${res.status}: ${data.message || pathname}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

async function getJsonFile(filePath) {
  const data = await gh(`/repos/${REPO()}/contents/${filePath}?ref=${BRANCH()}`);
  const text = Buffer.from(data.content, 'base64').toString('utf8');
  return { json: JSON.parse(text), sha: data.sha };
}

// Tulis file JSON. Bila sha berubah (ada commit lain), coba lagi dengan sha terbaru.
async function putJsonFile(filePath, obj, message, tries = 4) {
  const content = Buffer.from(JSON.stringify(obj, null, 2) + '\n', 'utf8').toString('base64');
  let lastErr;
  for (let i = 0; i < tries; i++) {
    try {
      const { sha } = await getJsonFile(filePath);
      await gh(`/repos/${REPO()}/contents/${filePath}`, {
        method: 'PUT',
        body: JSON.stringify({ message, content, sha, branch: BRANCH() }),
      });
      return;
    } catch (err) {
      lastErr = err;
      if (err.status !== 409 && err.status !== 422) throw err;
      await new Promise((r) => setTimeout(r, 1200));
    }
  }
  throw lastErr;
}

// Tulis file JSON dengan pengaman: sebelum menulis, ambil versi repo terbaru lalu
// gabungkan dengan versi kita memakai versi dasar (base = isi file saat pertama
// dibaca). Perubahan dari proses lain (mis. render) tidak hilang. Bila sha berubah
// saat menulis, ulangi dengan versi repo yang lebih baru.
async function putMergedJsonFile(filePath, base, obj, message, tries = 5) {
  const { mergeJson } = require('./json-merge');
  let lastErr;
  for (let i = 0; i < tries; i++) {
    try {
      const remote = await getJsonFile(filePath);
      const merged = mergeJson(base === undefined ? null : base, obj, remote.json);
      const content = Buffer.from(JSON.stringify(merged, null, 2) + '\n', 'utf8').toString('base64');
      await gh(`/repos/${REPO()}/contents/${filePath}`, {
        method: 'PUT',
        body: JSON.stringify({ message, content, sha: remote.sha, branch: BRANCH() }),
      });
      return merged;
    } catch (err) {
      lastErr = err;
      if (err.status !== 409 && err.status !== 422) throw err;
      await new Promise((r) => setTimeout(r, 1500 * (i + 1)));
    }
  }
  throw lastErr;
}

// Tulis file biner (foto) ke repo. Untuk file baru, sha tidak diperlukan.
async function putBinaryFile(filePath, buffer, message) {
  const content = buffer.toString('base64');
  let sha;
  try {
    const existing = await gh(`/repos/${REPO()}/contents/${filePath}?ref=${BRANCH()}`);
    sha = existing.sha;
  } catch (err) {
    if (err.status !== 404) throw err;
  }
  await gh(`/repos/${REPO()}/contents/${filePath}`, {
    method: 'PUT',
    body: JSON.stringify({ message, content, sha, branch: BRANCH() }),
  });
}

async function dispatchWorkflow(workflowFile, inputs = {}) {
  await gh(`/repos/${REPO()}/actions/workflows/${workflowFile}/dispatches`, {
    method: 'POST',
    body: JSON.stringify({ ref: BRANCH(), ...(Object.keys(inputs).length ? { inputs } : {}) }),
  });
}

module.exports = { getJsonFile, putJsonFile, putMergedJsonFile, putBinaryFile, dispatchWorkflow };
