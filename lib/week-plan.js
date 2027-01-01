// Rencana konten 1 minggu: laporan untuk pimpinan, disimpan di content/week-plan.json.
// Rencana disusun dari jadwal jam feed + tema pilihan + pola mode harian, lalu
// topik tiap slot diisi AI. Status: draft -> approved / rejected.
const fs = require('fs');
const path = require('path');
const {
  ROOT,
  normalizeSchedule,
  formatMinutes,
  wibDateKey,
  themeChoices,
  normalizeThemes,
  dayThemes,
} = require('./common');
const { buildWeekTopics } = require('./ai');

const WEEK_PLAN_FILE = path.join(ROOT, 'content', 'week-plan.json');
const MODE_SHORT = { single: 'Single', carousel: 'Carousel', motion: 'Motion', cerita: 'Cerita' };

function loadWeekPlan() {
  if (!fs.existsSync(WEEK_PLAN_FILE)) return null;
  try {
    const data = JSON.parse(fs.readFileSync(WEEK_PLAN_FILE, 'utf8'));
    return data && Array.isArray(data.slots) ? data : null;
  } catch {
    return null;
  }
}

function saveWeekPlan(plan) {
  fs.writeFileSync(WEEK_PLAN_FILE, JSON.stringify(plan, null, 2) + '\n');
}

function dayLabel(dateKey) {
  const d = new Date(`${dateKey}T00:00:00+07:00`);
  if (Number.isNaN(d.getTime())) return dateKey;
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(d);
}

// Susun 7 hari ke depan (mulai hari ini WIB) sesuai jam feed di pengaturan.
async function buildWeekPlan({ settings, posts, queue, now = new Date() }) {
  const schedule = normalizeSchedule(settings && settings.schedule);
  const chosen = normalizeThemes(settings || {}, posts || { items: [] });
  const fallbackThemes = themeChoices(posts || { items: [] }).filter((c) => c !== 'Branding');
  const themes = chosen.length ? chosen : fallbackThemes.length ? fallbackThemes : ['Tajwid Dasar'];
  const random = String((settings && settings.mode) || '') === 'acak';
  const slots = [];

  for (let d = 0; d < 7; d++) {
    const date = wibDateKey(new Date(now.getTime() + d * 86400000));
    const dayNum = Math.floor(Date.parse(`${date}T00:00:00Z`) / 86400000);
    const perDay = schedule.feedSlots.length;
    const videoPos = ((dayNum % perDay) + perDay) % perDay;
    // Tema satu hari: semua slot berbeda tema (6 tema dipakai semua).
    const themesToday = dayThemes(settings || {}, posts || { items: [] }, date, perDay);
    let img = 0;
    for (let i = 0; i < perDay; i++) {
      const isVideo = i === videoPos;
      let mode;
      if (isVideo) mode = random ? (Math.random() < 0.5 ? 'motion' : 'cerita') : 'cerita';
      else mode = random ? (Math.random() < 0.5 ? 'single' : 'carousel') : img++ % 2 === 0 ? 'single' : 'carousel';
      const category = themesToday[i] || themes[i % themes.length];
      slots.push({
        id: `w-${date}-${i + 1}`,
        date,
        time: formatMinutes(schedule.feedSlots[i]),
        mode,
        category,
        topik: '',
        status: 'pending',
      });
    }
  }

  // Daftar tema rencana = semua tema yang benar-benar dipakai di slot harian,
  // termasuk Branding bila dipakai mengisi slot.
  const usedThemes = [...new Set(slots.map((s) => s.category).filter(Boolean))];
  const planThemes = usedThemes.length ? usedThemes : themes;
  const recentTitles = ((queue && queue.items) || []).slice(-10).map((i) => i.title).filter(Boolean);
  // Bila mode "acak", urutan tema diacak sedikit agar variasi lebih hidup.
  const topicTheme = random ? planThemes.slice().sort(() => Math.random() - 0.5) : planThemes;
  const topics = await buildWeekTopics(slots, {
    themes: topicTheme,
    arahan: settings && settings.focus && settings.focus.arahan ? settings.focus.arahan : '',
    recentTitles,
  });
  slots.forEach((s, i) => {
    s.topik = topics[i] || s.category;
  });

  const plan = {
    createdAt: now.toISOString(),
    status: 'draft',
    themes: planThemes,
    slots,
  };
  return plan;
}

function formatWeekReport(plan) {
  if (!plan) return '';
  const statusText =
    plan.status === 'approved'
      ? 'DISETUJUI — tim perencana mulai membuat konten sesuai rencana'
      : plan.status === 'rejected'
        ? 'DITOLAK'
        : 'DRAF — menunggu keputusan pimpinan';
  const lines = [
    '🗓️ Laporan Rencana Konten 1 Minggu',
    `Status: ${statusText}`,
    `Tema: ${(plan.themes || []).join(', ') || 'semua tema'}`,
    '',
  ];
  const byDate = new Map();
  for (const s of plan.slots || []) {
    if (!byDate.has(s.date)) byDate.set(s.date, []);
    byDate.get(s.date).push(s);
  }
  for (const [date, slots] of byDate) {
    lines.push(`${dayLabel(date)}:`);
    for (const s of slots) {
      lines.push(
        `• ${s.time} ${MODE_SHORT[s.mode] || s.mode} · ${s.category} — ${s.topik}` +
          (s.queueId ? ` (sudah dibuat: ${s.queueId})` : '')
      );
    }
  }
  lines.push('', 'Buka panel untuk menyetujui atau menolak: https://ummudai30-beep.github.io/ruang-tartil-bot/#mingguan');
  return lines.join('\n').slice(0, 3900);
}

module.exports = {
  WEEK_PLAN_FILE,
  loadWeekPlan,
  saveWeekPlan,
  buildWeekPlan,
  formatWeekReport,
  dayLabel,
};
