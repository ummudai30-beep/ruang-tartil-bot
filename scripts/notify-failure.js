// Kabari Telegram bila workflow perencana atau render gagal.
// Dipanggil dari langkah workflow dengan if: failure().
const telegram = require('../lib/telegram');

async function main() {
  const name = process.env.WORKFLOW_NAME || process.env.GITHUB_WORKFLOW || 'Workflow';
  const url = process.env.RUN_URL || '';
  const note = process.env.JOB_NOTE || '';
  const lines = [
    `⚠️ ${name} gagal di GitHub Actions.`,
    ...(note ? [note] : []),
    ...(url ? [`Cek log: ${url}`] : []),
    '',
    'Konten untuk giliran ini mungkin tidak dibuat. Lihat tab Actions untuk penyebabnya.',
  ];
  await telegram.notify(lines.join('\n'));
  console.log(lines.join('\n'));
}

main().catch((err) => {
  console.error('GAGAL kirim kabar:', err.message);
  process.exit(1);
});
