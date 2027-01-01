// Picu workflow lanjutan yang diminta aksi web (dijalankan setelah commit & push).
const fs = require('fs');
const path = require('path');
const { ROOT } = require('../lib/common');
const gh = require('../lib/github');

async function main() {
  const file = path.join(ROOT, 'action.json');
  if (!fs.existsSync(file)) return;
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const w of data.workflows || []) {
    await gh.dispatchWorkflow(w.file, w.inputs || {});
    console.log(`Workflow dipicu: ${w.file}`);
  }
}

main().catch((err) => {
  console.error('GAGAL:', err.message);
  process.exit(1);
});
