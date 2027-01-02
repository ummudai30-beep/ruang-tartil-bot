// Pengawas bot Telegram: kirim peringatan ke Telegram bila bot (workflow
// telegram-bot.yml) tidak berjalan lebih dari BOT_DOWN_MINUTES menit.
// Peringatan hanya dikirim sekali per gangguan (per run bot terakhir yang berhenti).
const telegram = require('../lib/telegram');
const { formatWib } = require('../lib/common');

const REPO = () => process.env.GITHUB_REPOSITORY || '';
const TOKEN = () => process.env.GH_TOKEN || process.env.GITHUB_TOKEN || '';
const DOWN_MS = Number(process.env.BOT_DOWN_MINUTES || 20) * 60000;
const ACTIVE_STATUS = ['in_progress', 'queued', 'waiting', 'pending', 'requested'];
const STATE_FILE = 'content/bot-watchdog.json';

async function gh(pathname, options = {}) {
  const res = await fetch(`https://api.github.com${pathname}`, {
    ...options,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${TOKEN()}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    },
  });
  if (res.status === 404) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`GitHub API ${res.status}: ${data.message || pathname}`);
  return data;
}

async function readState() {
  const data = await gh(`/repos/${REPO()}/contents/${STATE_FILE}`);
  if (!data || !data.content) return {};
  try {
    return JSON.parse(Buffer.from(data.content, 'base64').toString('utf8')) || {};
  } catch {
    return {};
  }
}

async function saveState(state) {
  await gh(`/repos/${REPO()}/contents/${STATE_FILE}`, {
    method: 'PUT',
    body: JSON.stringify({
      message: 'pengawas: catat peringatan bot tidak berjalan',
      content: Buffer.from(JSON.stringify(state, null, 2) + '\n', 'utf8').toString('base64'),
      branch: process.env.GITHUB_REF_NAME || 'main',
    }),
  });
}

async function main() {
  const data = await gh(
    `/repos/${REPO()}/actions/workflows/telegram-bot.yml/runs?per_page=10`
  );
  const runs = (data && data.workflow_runs) || [];
  if (runs.some((r) => ACTIVE_STATUS.includes(r.status))) {
    console.log('Bot sedang berjalan. Tidak ada peringatan.');
    return;
  }

  const last = runs[0] || null;
  const lastEnd = last ? new Date(last.updated_at || last.created_at).getTime() : 0;
  const downMs = last ? Date.now() - lastEnd : Infinity;
  if (downMs <= DOWN_MS) {
    console.log(`Bot terakhir aktif ${Math.max(0, Math.round(downMs / 60000))} menit lalu. Masih normal.`);
    return;
  }

  const runKey = last ? String(last.id) : 'belum-pernah';
  const state = await readState();
  if (state.alertedRunId === runKey) {
    console.log('Peringatan untuk gangguan ini sudah dikirim sebelumnya.');
    return;
  }

  const menit = Number.isFinite(downMs) ? Math.round(downMs / 60000) : null;
  const lines = [
    '⚠️ Bot Telegram tidak berjalan lebih dari 20 menit.',
    ...(menit !== null ? [`Terakhir aktif: ${menit} menit lalu (${formatWib(new Date(lastEnd))}).`] : []),
    ...(last
      ? [
          `Run terakhir: ${last.html_url}`,
          last.conclusion ? `Hasil run terakhir: ${last.conclusion}` : '',
        ]
      : ['Belum ada run bot sama sekali.']),
    '',
    'Penyebab umum: jadwal GitHub tertunda atau giliran bot berhenti tanpa memicu giliran berikutnya.',
    'Cek tab Actions, atau jalankan workflow "0. Bot Telegram" lewat Run workflow.',
  ].filter(Boolean);

  const sent = await telegram.notify(lines.join('\n'));
  if (!sent) throw new Error('Peringatan tidak terkirim ke Telegram (periksa TELEGRAM_BOT_TOKEN dan TELEGRAM_CHAT_ID).');
  await saveState({ alertedRunId: runKey, alertedAt: new Date().toISOString() });
  console.log('Peringatan terkirim ke Telegram.');
}

main().catch((err) => {
  console.error('GAGAL pengawas bot:', err.message);
  process.exit(1);
});
