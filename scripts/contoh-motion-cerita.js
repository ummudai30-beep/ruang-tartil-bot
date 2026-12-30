// CONTOH / PROTOTIPE: motion cerita Ruang Tartil (5 adegan, ±15 detik, 1080x1920).
// Alur: narasi dibuat dengan edge-tts (gratis, tanpa kunci API), lalu tiap frame
// digambar dengan canvas dan digabung dengan ffmpeg menjadi MP4 bernarasi.
// Belum dipasang ke bot; ini contoh untuk melihat hasilnya dulu.
const fs = require('fs');
const path = require('path');
const { execFileSync, spawn } = require('child_process');
const { createCanvas } = require('@napi-rs/canvas');
const { C, registerFonts, getLogo, roundRect, wrapLines } = require('../lib/render');

const ROOT = path.join(__dirname, '..');
const FPS = 30;
const W = 1080;
const H = 1920;
const VOICE = (process.env.CERITA_VOICE || 'id-ID-GadisNeural').trim();
const RATE = '+12%';

// ---------- Isi cerita ----------
// Token warna: c = warna teks. "accent" memakai oranye (tema gelap) / oranye (tema terang).
const SCENES = [
  {
    theme: 'dark',
    art: 'book',
    title: [
      { t: 'Belajar', c: 'white' },
      { t: "Al-Qur'an", c: 'white' },
      { t: 'itu', c: 'white' },
      { t: 'indah.', c: 'orange' },
    ],
    narration: "Belajar Al-Qur'an itu indah.",
  },
  {
    theme: 'light',
    art: 'ayat',
    title: [
      { t: 'Satu', c: 'navy' },
      { t: 'ayat,', c: 'navy' },
      { t: 'diulang', c: 'orange' },
      { t: 'dengan', c: 'orange' },
      { t: 'sabar.', c: 'orange' },
    ],
    narration: 'Satu ayat, diulang dengan sabar.',
  },
  {
    theme: 'dark',
    art: 'wave',
    title: [
      { t: 'Dibaca', c: 'white' },
      { t: 'tartil,', c: 'orange' },
      { t: 'dipahami', c: 'white' },
      { t: 'perlahan.', c: 'white' },
    ],
    narration: 'Dibaca tartil, dipahami perlahan.',
  },
  {
    theme: 'light',
    art: 'heart',
    title: [
      { t: 'Cinta', c: 'navy' },
      { t: "Al-Qur'an", c: 'navy' },
      { t: 'tumbuh', c: 'orange' },
      { t: 'di', c: 'orange' },
      { t: 'hati.', c: 'orange' },
    ],
    narration: "Cinta Al-Qur'an tumbuh di dalam hati.",
  },
  {
    theme: 'dark',
    art: 'cta',
    title: [
      { t: 'Mari', c: 'white' },
      { t: 'semangat', c: 'orange' },
      { t: 'belajar', c: 'white' },
      { t: "Al-Qur'an!", c: 'orange' },
    ],
    narration: "Mari semangat belajar Al-Qur'an bersama Ruang Tartil.",
  },
];

const PALETTE = {
  navy: C.navy,
  deep: C.deep,
  orange: C.orange,
  white: C.white,
  ink: C.ink,
  cream: '#F4F8FF',
};

// ---------- Utilitas ----------
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const easeOut = (t) => 1 - Math.pow(1 - clamp(t), 3);
const easeInOut = (t) => {
  const x = clamp(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};
const lerp = (a, b, p) => a + (b - a) * p;

function ffmpeg(args, opts = {}) {
  return execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', ...args], {
    stdio: ['ignore', 'pipe', 'pipe'],
    ...opts,
  });
}

function probeDuration(file) {
  const out = execFileSync(
    'ffprobe',
    ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file],
    { encoding: 'utf8' }
  );
  return parseFloat(out.trim());
}

// ---------- Narasi (edge-tts gratis) ----------
function makeNarration(workDir) {
  const clips = [];
  SCENES.forEach((scene, i) => {
    const mp3 = path.join(workDir, `suara-${i + 1}.mp3`);
    const wav = path.join(workDir, `suara-${i + 1}.wav`);
    execFileSync(
      'python3',
      [
        '-m',
        'edge_tts',
        '--voice',
        VOICE,
        `--rate=${RATE}`,
        '--text',
        scene.narration,
        '--write-media',
        mp3,
      ],
      { stdio: ['ignore', 'pipe', 'pipe'] }
    );
    // Buang hening di awal dan akhir supaya jeda antar adegan rapi.
    ffmpeg([
      '-i',
      mp3,
      '-af',
      'silenceremove=start_periods=1:start_duration=0.02:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_duration=0.02:start_threshold=-45dB,areverse',
      '-ar',
      '44100',
      '-ac',
      '2',
      wav,
    ]);
    clips.push({ wav, speech: probeDuration(wav) });
  });
  return clips;
}

// ---------- Tata letak judul (kata berwarna) ----------
function layoutTitle(ctx, words, { family, sizes, maxWidth, maxLines }) {
  for (const size of sizes) {
    ctx.font = `${size}px "${family}"`;
    const spaceW = ctx.measureText(' ').width;
    const lines = [];
    let line = [];
    let lineW = 0;
    for (const word of words) {
      const w = ctx.measureText(word.t).width;
      const add = line.length ? spaceW + w : w;
      if (lineW + add > maxWidth && line.length) {
        lines.push({ words: line, width: lineW });
        line = [];
        lineW = 0;
      }
      lineW += line.length ? spaceW + w : w;
      line.push(word);
    }
    if (line.length) lines.push({ words: line, width: lineW });
    if (lines.length <= maxLines) return { size, lines };
  }
  return null;
}

// ---------- Latar dan hiasan ----------
function star8(ctx, cx, cy, r, rotation = 0) {
  ctx.beginPath();
  for (let k = 0; k < 2; k++) {
    const a0 = rotation + (k * Math.PI) / 4;
    for (let i = 0; i < 4; i++) {
      const a = a0 + (i * Math.PI) / 2;
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (i === 0 && k === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();
  }
}

function drawBackdrop(ctx, theme, t) {
  const dark = theme === 'dark';
  if (dark) {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#0A2C7E');
    g.addColorStop(0.55, C.navy);
    g.addColorStop(1, '#06194A');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // Cahaya oranye lembut di belakang area judul
    const glow = ctx.createRadialGradient(540, 760, 60, 540, 760, 640);
    glow.addColorStop(0, 'rgba(247, 148, 29, 0.20)');
    glow.addColorStop(1, 'rgba(247, 148, 29, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    // Cincin oranye besar di kiri bawah
    ctx.save();
    ctx.strokeStyle = 'rgba(247, 148, 29, 0.16)';
    ctx.lineWidth = 54;
    ctx.beginPath();
    ctx.arc(40, 1740, 260 + Math.sin(t * 0.9) * 10, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Pola bintang geometris samar
    ctx.save();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
    ctx.lineWidth = 4;
    [[946, 236, 74], [104, 560, 58], [980, 1330, 66], [108, 1430, 48]].forEach(([x, y, r], i) => {
      star8(ctx, x, y, r, t * 0.12 + i);
      ctx.stroke();
    });
    ctx.restore();
  } else {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#F8FAFF');
    g.addColorStop(1, '#E9F1FF');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    ctx.fillStyle = 'rgba(11, 62, 168, 0.05)';
    ctx.beginPath();
    ctx.arc(1040, 250, 300, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(30, 1600, 260, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.strokeStyle = 'rgba(247, 148, 29, 0.22)';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(540, 1170, 300 + Math.sin(t * 1.1) * 8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = 'rgba(11, 62, 168, 0.10)';
    ctx.lineWidth = 4;
    [[946, 420, 62], [110, 520, 46], [960, 1410, 54]].forEach(([x, y, r], i) => {
      star8(ctx, x, y, r, -t * 0.1 + i);
      ctx.stroke();
    });
    ctx.restore();
  }
}

// ---------- Logo di pelat putih ----------
async function drawLogoPlate(ctx, logo, width = 360, top = 120) {
  const h = 128;
  const x = (W - width) / 2;
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.22)';
  ctx.shadowBlur = 26;
  ctx.shadowOffsetY = 10;
  roundRect(ctx, x, top, width, h, 34);
  ctx.fillStyle = C.white;
  ctx.fill();
  ctx.restore();

  const logoH = 78;
  const logoW = (logo.width / logo.height) * logoH;
  ctx.drawImage(logo, (W - logoW) / 2, top + (h - logoH) / 2, logoW, logoH);
}

// ---------- Bar kemajuan (5 adegan) ----------
function drawProgress(ctx, active, progress) {
  const x0 = 70;
  const x1 = W - 70;
  const gap = 14;
  const seg = (x1 - x0 - gap * (SCENES.length - 1)) / SCENES.length;
  for (let i = 0; i < SCENES.length; i++) {
    const x = x0 + i * (seg + gap);
    roundRect(ctx, x, 70, seg, 10, 5);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.fill();
    let fill = 0;
    if (i < active) fill = 1;
    else if (i === active) fill = clamp(progress);
    if (fill > 0) {
      roundRect(ctx, x, 70, Math.max(10, seg * fill), 10, 5);
      ctx.fillStyle = i === active ? C.orange : C.white;
      ctx.fill();
    }
  }
}

// ---------- Ilustrasi tiap adegan (digambar dari bentuk sederhana) ----------
function drawBook(ctx, t, reveal, dark) {
  const cx = 540;
  const cy = 1170 + Math.sin(t * 1.6) * 8;
  const scale = 0.86 + 0.14 * reveal;
  const line = dark ? C.white : C.navy;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);
  ctx.globalAlpha = reveal;

  // Lingkaran cahaya
  const halo = ctx.createRadialGradient(0, 0, 40, 0, 0, 280);
  halo.addColorStop(0, 'rgba(247, 148, 29, 0.30)');
  halo.addColorStop(1, 'rgba(247, 148, 29, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, 0, 280, 0, Math.PI * 2);
  ctx.fill();

  // Buku terbuka: dua halaman melengkung
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.28)';
  ctx.shadowBlur = 30;
  ctx.shadowOffsetY = 14;
  ctx.fillStyle = C.white;
  ctx.beginPath();
  ctx.moveTo(0, -92);
  ctx.bezierCurveTo(-110, -150, -230, -140, -270, -96);
  ctx.lineTo(-270, 104);
  ctx.bezierCurveTo(-230, 66, -110, 58, 0, 116);
  ctx.bezierCurveTo(110, 58, 230, 66, 270, 104);
  ctx.lineTo(270, -96);
  ctx.bezierCurveTo(230, -140, 110, -150, 0, -92);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  // Garis tulisan di halaman
  ctx.strokeStyle = 'rgba(11, 62, 168, 0.45)';
  ctx.lineWidth = 9;
  ctx.lineCap = 'round';
  [-46, -12, 22, 56].forEach((y) => {
    ctx.beginPath();
    ctx.moveTo(-222, y);
    ctx.bezierCurveTo(-170, y - 22, -96, y - 26, -36, y - 10);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(36, y - 10);
    ctx.bezierCurveTo(96, y - 26, 170, y - 22, 222, y + 4);
    ctx.stroke();
  });

  // Tulang buku oranye
  roundRect(ctx, -9, -86, 18, 198, 9);
  ctx.fillStyle = C.orange;
  ctx.fill();

  // Bintang kecil berkelip di sekitar buku
  for (let i = 0; i < 6; i++) {
    const a = t * 0.5 + (i * Math.PI) / 3;
    const rx = 330;
    const ry = 240;
    const x = Math.cos(a) * rx;
    const y = Math.sin(a) * ry * 0.72;
    const tw = 0.35 + 0.65 * Math.abs(Math.sin(t * 2.2 + i));
    ctx.save();
    ctx.globalAlpha = reveal * tw;
    ctx.fillStyle = i % 2 ? C.orange : line;
    star8(ctx, x, y, 18 + tw * 10, t * 0.6 + i);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

function drawAyat(ctx, t, reveal, dark) {
  const cx = 540;
  const cy = 1140;
  const s = 0.88 + 0.12 * reveal;
  const main = dark ? C.white : C.navy;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(s, s);
  ctx.globalAlpha = reveal;

  // Lengkungan mihrab
  ctx.save();
  ctx.shadowColor = 'rgba(11, 62, 168, 0.18)';
  ctx.shadowBlur = 34;
  ctx.shadowOffsetY = 12;
  ctx.beginPath();
  ctx.moveTo(-230, 250);
  ctx.lineTo(-230, -40);
  ctx.bezierCurveTo(-230, -220, -112, -292, 0, -292);
  ctx.bezierCurveTo(112, -292, 230, -220, 230, -40);
  ctx.lineTo(230, 250);
  ctx.closePath();
  ctx.fillStyle = dark ? 'rgba(255, 255, 255, 0.10)' : C.white;
  ctx.fill();
  ctx.restore();

  ctx.strokeStyle = C.orange;
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.moveTo(-230, 250);
  ctx.lineTo(-230, -40);
  ctx.bezierCurveTo(-230, -220, -112, -292, 0, -292);
  ctx.bezierCurveTo(112, -292, 230, -220, 230, -40);
  ctx.lineTo(230, 250);
  ctx.stroke();

  // Karpet kecil di dasar
  roundRect(ctx, -270, 250, 540, 34, 17);
  ctx.fillStyle = C.orange;
  ctx.fill();

  // Angka 1 besar -> satu ayat
  ctx.beginPath();
  ctx.arc(0, -60, 138, 0, Math.PI * 2);
  ctx.fillStyle = C.orange;
  ctx.fill();
  ctx.fillStyle = C.white;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '190px "Poppins ExtraBold"';
  ctx.fillText('1', 0, -46);

  // Bulan sabit kecil
  ctx.save();
  ctx.globalAlpha = reveal * 0.95;
  ctx.fillStyle = main;
  ctx.beginPath();
  ctx.arc(-150, -250, 44, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.beginPath();
  ctx.arc(-128, -262, 40, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Bintang berkelip
  const stars = [[150, -252, 20], [215, -160, 13], [-212, -150, 14], [176, 160, 16], [-176, 176, 12]];
  stars.forEach(([x, y, r], i) => {
    const tw = 0.4 + 0.6 * Math.abs(Math.sin(t * 2.4 + i * 1.3));
    ctx.save();
    ctx.globalAlpha = reveal * tw;
    ctx.fillStyle = i % 2 ? C.orange : main;
    star8(ctx, x, y, r + tw * 5, t * 0.5 + i);
    ctx.fill();
    ctx.restore();
  });

  // Gelombang pengulangan: garis lengkung berulang di bawah
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  for (let k = 0; k < 2; k++) {
    ctx.strokeStyle = k === 0 ? C.navy : C.orange;
    ctx.globalAlpha = reveal * 0.9;
    ctx.beginPath();
    for (let x = -330; x <= 330; x += 6) {
      const y = 356 + k * 44 + Math.sin((x / 60) + t * 2.6 + k * 1.4) * 14;
      if (x === -330) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function drawWave(ctx, t, reveal, dark) {
  const cx = 540;
  const cy = 1180;
  const line = dark ? C.white : C.navy;
  ctx.save();
  ctx.globalAlpha = reveal;

  // Gelombang suara tartil: 13 batang, tinggi mengikuti irama
  const bars = 13;
  const gap = 36;
  const barW = 30;
  const totalW = bars * barW + (bars - 1) * gap;
  const startX = cx - totalW / 2;

  for (let i = 0; i < bars; i++) {
    const phase = t * 3.4 + i * 0.55;
    const amp = 0.45 + 0.55 * Math.abs(Math.sin(phase));
    const h = (70 + amp * 250) * (0.55 + 0.45 * Math.sin((i / (bars - 1)) * Math.PI));
    const x = startX + i * (barW + gap);
    const y = cy - h / 2;
    roundRect(ctx, x, y, barW, h, barW / 2);
    ctx.fillStyle = i % 3 === 1 ? C.orange : line;
    ctx.fill();
  }

  // Garis irama halus di atas dan bawah
  ctx.strokeStyle = C.orange;
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  for (let k = 0; k < 2; k++) {
    ctx.beginPath();
    for (let x = -380; x <= 380; x += 6) {
      const y = (k === 0 ? -250 : 250) + Math.sin(x / 55 + t * 3 + k * Math.PI) * 22;
      if (x === -380) ctx.moveTo(cx + x, cy + y);
      else ctx.lineTo(cx + x, cy + y);
    }
    ctx.stroke();
  }

  // Bintang kecil di ujung
  const tw = 0.5 + 0.5 * Math.abs(Math.sin(t * 2.1));
  ctx.fillStyle = C.orange;
  star8(ctx, cx, cy - 340, 30 + tw * 8, t * 0.7);
  ctx.fill();
  ctx.restore();
}

function drawHeart(ctx, t, reveal, dark) {
  const cx = 540;
  const cy = 1160;
  const beat = 1 + Math.sin(t * 4.2) * 0.035;
  const s = (0.86 + 0.14 * reveal) * beat;
  const main = dark ? C.white : C.navy;

  ctx.save();
  ctx.translate(cx, cy + Math.sin(t * 1.4) * 6);
  ctx.scale(s, s);
  ctx.globalAlpha = reveal;

  const halo = ctx.createRadialGradient(0, 0, 50, 0, 0, 360);
  halo.addColorStop(0, 'rgba(247, 148, 29, 0.28)');
  halo.addColorStop(1, 'rgba(247, 148, 29, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, 0, 360, 0, Math.PI * 2);
  ctx.fill();

  // Hati oranye
  ctx.save();
  ctx.shadowColor = 'rgba(247, 148, 29, 0.35)';
  ctx.shadowBlur = 36;
  ctx.shadowOffsetY = 16;
  ctx.beginPath();
  ctx.moveTo(0, 190);
  ctx.bezierCurveTo(-260, 20, -230, -200, -100, -200);
  ctx.bezierCurveTo(-40, -200, 0, -150, 0, -100);
  ctx.bezierCurveTo(0, -150, 40, -200, 100, -200);
  ctx.bezierCurveTo(230, -200, 260, 20, 0, 190);
  ctx.closePath();
  ctx.fillStyle = C.orange;
  ctx.fill();
  ctx.restore();

  // Bintang putih di dalam hati
  ctx.fillStyle = C.white;
  star8(ctx, 0, -30, 78, 0);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, -30, 30, 0, Math.PI * 2);
  ctx.fillStyle = C.orange;
  ctx.fill();

  // Titik dan bintang mengelilingi hati
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + t * 0.45;
    const x = Math.cos(a) * 310;
    const y = Math.sin(a) * 270;
    ctx.save();
    ctx.globalAlpha = reveal * (0.35 + 0.65 * Math.abs(Math.sin(t * 2 + i)));
    ctx.fillStyle = i % 2 ? C.orange : main;
    star8(ctx, x, y, i % 2 ? 16 : 11, a);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

// ---------- Adegan ----------
function drawScene(ctx, scene, idx, localT, sceneDur, aux) {
  const { logo } = aux;
  const positions = aux.titleLayouts[idx];
  const reveal = easeOut(localT / 0.5);
  const dark = scene.theme === 'dark';

  drawBackdrop(ctx, scene.theme, localT + idx * 2);

  // Logo pada semua adegan kecuali penutup (penutup punya pelat sendiri)
  if (scene.art !== 'cta') {
    // Pelat logo digambar lewat fungsi async; sudah disiapkan di aux.logoPlates
    ctx.drawImage(aux.logoPlates[idx], 0, 0);
  }

  // Judul: kata muncul bergantian
  const { size, lines } = positions;
  const lh = Math.round(size * 1.14);
  const blockH = lines.length * lh;
  const titleTop = 860 - blockH; // blok judul berakhir di sekitar y = 860
  const palette = { white: C.white, navy: C.navy, orange: C.orange, ink: C.ink };
  ctx.textBaseline = 'middle';
  ctx.font = `${size}px "Poppins ExtraBold"`;
  ctx.textAlign = 'left';
  let wordIndex = 0;
  lines.forEach((line, li) => {
    let x = (W - line.width) / 2;
    const y = titleTop + lh / 2 + li * lh;
    line.words.forEach((word) => {
      const delay = 0.12 + wordIndex * 0.07;
      const p = easeOut((localT - delay) / 0.42);
      const w = ctx.measureText(word.t).width;
      if (p > 0) {
        ctx.save();
        ctx.globalAlpha = p;
        ctx.fillStyle = palette[word.c] || C.white;
        ctx.fillText(word.t, x, y + (1 - p) * 34);
        ctx.restore();
      }
      x += w + ctx.measureText(' ').width;
      wordIndex++;
    });
  });

  // Garis oranye di bawah judul
  const lineY = 860 + 34;
  const lineP = easeOut((localT - 0.35) / 0.4);
  if (lineP > 0) {
    roundRect(ctx, W / 2 - 64 * lineP, lineY, 128 * lineP, 10, 5);
    ctx.fillStyle = C.orange;
    ctx.fill();
  }

  // Ilustrasi
  const artP = easeOut((localT - 0.2) / 0.55);
  if (scene.art === 'book') drawBook(ctx, localT, artP, dark);
  else if (scene.art === 'ayat') drawAyat(ctx, localT, artP, dark);
  else if (scene.art === 'wave') drawWave(ctx, localT, artP, dark);
  else if (scene.art === 'heart') drawHeart(ctx, localT, artP, dark);
  else if (scene.art === 'cta') {
    // drawCta async disiapkan pada frame awal; versi sinkron di bawah.
    aux.drawCtaSync(ctx, localT, artP);
  }

  // Subjudul (teks narasi) di bagian bawah
  const subP = easeOut((localT - 0.25) / 0.35);
  if (subP > 0) {
    ctx.save();
    ctx.globalAlpha = subP;
    ctx.font = '34px "Poppins SemiBold"';
    const maxW = 840;
    const subLines = wrapLines(ctx, scene.narration, maxW - 84).slice(0, 2);
    const slh = 46;
    const boxH = subLines.length * slh + 44;
    const boxW = Math.min(
      W - 120,
      Math.max(...subLines.map((l) => ctx.measureText(l).width)) + 84
    );
    const boxX = (W - boxW) / 2;
    const boxY = 1520 - (1 - subP) * 24;
    roundRect(ctx, boxX, boxY, boxW, boxH, 32);
    ctx.fillStyle = dark ? 'rgba(4, 18, 58, 0.72)' : 'rgba(11, 42, 116, 0.88)';
    ctx.fill();
    ctx.fillStyle = C.white;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    subLines.forEach((line, i) => {
      ctx.fillText(line, W / 2, boxY + 22 + slh / 2 + i * slh);
    });
    ctx.restore();
  }

  // Bar kemajuan
  drawProgress(ctx, idx, clamp(localT / sceneDur));

  // Kaki merek
  ctx.save();
  ctx.globalAlpha = 0.8 * reveal;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '26px "Poppins SemiBold"';
  ctx.fillStyle = dark ? 'rgba(255, 255, 255, 0.78)' : C.navy;
  ctx.fillText('@ruang.tartil  ·  Wadah Belajar Al-Qur\'an', W / 2, 1790);
  ctx.restore();
}

// Sapuan transisi oranye di antara adegan
function drawWipe(ctx, p) {
  if (p <= 0 || p >= 1) return;
  const xBase = W - easeInOut(p) * (2 * W + 360);
  const skew = 90;
  const grad = ctx.createLinearGradient(xBase, 0, xBase + W + 460, H);
  grad.addColorStop(0, C.orange);
  grad.addColorStop(1, '#F9A63F');

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(xBase + skew, -20);
  ctx.lineTo(xBase + W + 460, -20);
  ctx.bezierCurveTo(
    xBase + W + 520,
    H * 0.35,
    xBase + W + 380,
    H * 0.7,
    xBase + W + 440,
    H + 20
  );
  ctx.lineTo(xBase - skew + 60, H + 20);
  ctx.bezierCurveTo(xBase - 40, H * 0.7, xBase + 20, H * 0.35, xBase + skew, -20);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  // Garis putih dan navy di sisi depan sapuan
  ctx.strokeStyle = C.white;
  ctx.lineWidth = 14;
  ctx.beginPath();
  ctx.moveTo(xBase + skew, -20);
  ctx.bezierCurveTo(xBase + 20, H * 0.35, xBase - 40, H * 0.7, xBase - skew + 60, H + 20);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(11, 62, 168, 0.9)';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.moveTo(xBase - skew, -20);
  ctx.bezierCurveTo(xBase - 80, H * 0.35, xBase - 140, H * 0.7, xBase - skew - 40, H + 20);
  ctx.stroke();
  ctx.restore();
}

// ---------- Rangkaian utama ----------
async function main() {
  registerFonts();
  const logo = await getLogo();
  const workDir = path.join(ROOT, 'public', '_contoh-motion-cerita');
  fs.mkdirSync(workDir, { recursive: true });

  console.log('1/4 Membuat narasi suara (edge-tts)...');
  const clips = makeNarration(workDir);

  // Hitung waktu tiap adegan dari durasi suara: 0,22 dtk sebelum suara, 0,33 dtk sesudahnya.
  const LEAD = 0.22;
  const TAIL = 0.33;
  const timeline = [];
  let cursor = 0;
  SCENES.forEach((scene, i) => {
    const dur = LEAD + clips[i].speech + TAIL;
    timeline.push({ start: cursor, end: cursor + dur, audioStart: cursor + LEAD, dur });
    cursor += dur;
  });
  const total = cursor;
  const frameCount = Math.round(total * FPS);

  console.log('2/4 Menyiapkan tata letak...');
  const measure = createCanvas(W, H).getContext('2d');
  const titleLayouts = SCENES.map((scene) =>
    layoutTitle(measure, scene.title, {
      family: 'Poppins ExtraBold',
      sizes: [108, 96, 86, 76, 66],
      maxWidth: 920,
      maxLines: 4,
    })
  );
  titleLayouts.forEach((l, i) => {
    if (!l) throw new Error(`Judul adegan ${i + 1} tidak muat`);
  });

  // Pelat logo siap pakai (digambar sekali)
  const logoPlates = [];
  for (let i = 0; i < SCENES.length; i++) {
    const c = createCanvas(W, H);
    const x = c.getContext('2d');
    await drawLogoPlate(x, logo, 360, 116);
    logoPlates.push(c);
  }

  // Tombol CTA (digambar sekali, lalu ditempel tiap frame dengan animasi)
  const ctaCanvas = createCanvas(W, H);
  const ctaCtx = ctaCanvas.getContext('2d');
  ctaCtx.textAlign = 'center';
  ctaCtx.textBaseline = 'middle';
  ctaCtx.fillStyle = C.orange;
  ctaCtx.font = '76px "Poppins ExtraBold"';
  ctaCtx.fillText('@ruang.tartil', 540, 1190);
  const wa = 'wa.me/6281234567890';
  ctaCtx.font = '40px "Poppins Bold"';
  const wPill = ctaCtx.measureText(wa).width + 96;
  roundRect(ctaCtx, 540 - wPill / 2, 1262, wPill, 92, 46);
  ctaCtx.fillStyle = C.white;
  ctaCtx.fill();
  ctaCtx.fillStyle = C.navy;
  ctaCtx.fillText(wa, 540, 1310);
  ctaCtx.fillStyle = 'rgba(255, 255, 255, 0.88)';
  ctaCtx.font = '34px "Poppins SemiBold"';
  ctaCtx.fillText('Kelas online anak TK–SMP', 540, 1420);

  async function prepareCtaPlate() {
    // Pelat logo khusus adegan CTA digambar ulang dengan posisi lebih tinggi.
    return null;
  }
  await prepareCtaPlate();

  const drawCtaSync = (ctx, t, reveal) => {
    ctx.save();
    ctx.globalAlpha = reveal;
    // Pelat logo CTA
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.22)';
    ctx.shadowBlur = 26;
    ctx.shadowOffsetY = 10;
    roundRect(ctx, (W - 420) / 2, 930 - (1 - reveal) * 26, 420, 138, 36);
    ctx.fillStyle = C.white;
    ctx.fill();
    ctx.restore();
    const logoH = 84;
    const logoW = (logo.width / logo.height) * logoH;
    ctx.drawImage(logo, (W - logoW) / 2, 930 - (1 - reveal) * 26 + (138 - logoH) / 2, logoW, logoH);

    ctx.drawImage(ctaCanvas, 0, (1 - reveal) * 34);

    [[150, 1000, 22], [926, 1040, 18], [920, 1400, 22], [150, 1390, 16], [540, 1490, 14]].forEach(
      ([x, y, r], i) => {
        const tw = 0.4 + 0.6 * Math.abs(Math.sin(t * 2.6 + i * 1.2));
        ctx.save();
        ctx.globalAlpha = reveal * tw;
        ctx.fillStyle = i % 2 ? C.orange : C.white;
        star8(ctx, x, y, r * (0.8 + tw * 0.4), t * 0.5 + i);
        ctx.fill();
        ctx.restore();
      }
    );
    ctx.restore();
  };

  const aux = { logo, titleLayouts, logoPlates, drawCtaSync };

  console.log(`3/4 Menggambar ${frameCount} frame (${total.toFixed(1)} dtk)...`);
  const silent = path.join(workDir, 'video-tanpa-suara.mp4');
  const ff = spawn(
    'ffmpeg',
    [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'image2pipe',
      '-framerate',
      String(FPS),
      '-i',
      '-',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '21',
      '-pix_fmt',
      'yuv420p',
      '-r',
      String(FPS),
      '-movflags',
      '+faststart',
      silent,
    ],
    { stdio: ['pipe', 'inherit', 'pipe'] }
  );
  let errText = '';
  ff.stderr.on('data', (d) => (errText += d.toString()));
  const ffDone = new Promise((resolve, reject) => {
    ff.on('error', reject);
    ff.on('close', (code) => (code === 0 ? resolve() : reject(new Error(errText.trim()))));
  });

  const HALF = 0.3;
  for (let f = 0; f < frameCount; f++) {
    const t = f / FPS;
    const canvas = createCanvas(W, H);
    const ctx = canvas.getContext('2d');

    // Adegan aktif: pada jendela transisi kita ganti adegan tepat di tengah.
    let idx = timeline.findIndex((s) => t < s.end);
    if (idx === -1) idx = SCENES.length - 1;
    let localT = t - timeline[idx].start;

    // Sebelum batas, masih adegan ini; sesudah batas, adegan berikutnya.
    const boundary = timeline[idx].end;
    const inWipe = t > boundary - HALF && idx < SCENES.length - 1;

    drawScene(ctx, SCENES[idx], idx, localT, timeline[idx].dur, aux);

    // Sapuan transisi ke adegan berikutnya (masker menutup layar di tengah).
    if (inWipe) {
      const p = (t - (boundary - HALF)) / (2 * HALF);
      drawWipe(ctx, p);
    }
    // Awal video: pudar dari navy.
    if (t < 0.35) {
      ctx.fillStyle = `rgba(6, 25, 74, ${(1 - easeOut(t / 0.35)) * 0.85})`;
      ctx.fillRect(0, 0, W, H);
    }

    const png = canvas.toBuffer('image/png');
    if (!ff.stdin.write(png)) {
      await new Promise((r) => ff.stdin.once('drain', r));
    }
  }
  ff.stdin.end();
  await ffDone;

  console.log('4/4 Menggabungkan narasi...');
  const mixArgs = [];
  clips.forEach((c) => mixArgs.push('-i', c.wav));
  const filters = clips
    .map((c, i) => {
      const ms = Math.round(timeline[i].audioStart * 1000);
      return `[${i}:a]adelay=${ms}|${ms}[s${i}]`;
    })
    .join(';');
  const mix = `${filters};${clips.map((_, i) => `[s${i}]`).join('')}amix=inputs=${clips.length}:normalize=0,apad=whole_dur=${total.toFixed(3)},atrim=0:${total.toFixed(3)}[aout]`;
  const audioOut = path.join(workDir, 'narasi.wav');
  ffmpeg([...mixArgs, '-filter_complex', mix, '-map', '[aout]', '-ar', '44100', '-ac', '2', audioOut]);

  const outPath = path.join(
    ROOT,
    'public',
    (process.env.CONTOH_OUT || 'contoh-motion-cerita.mp4').trim()
  );
  ffmpeg([
    '-i',
    silent,
    '-i',
    audioOut,
    '-c:v',
    'copy',
    '-c:a',
    'aac',
    '-b:a',
    '160k',
    '-shortest',
    '-movflags',
    '+faststart',
    outPath,
  ]);

  console.log(`Selesai: ${outPath}`);
  console.log(`Durasi total: ${total.toFixed(2)} dtk, ${frameCount} frame.`);
  timeline.forEach((s, i) => {
    console.log(
      `  Adegan ${i + 1}: ${s.start.toFixed(2)}-${s.end.toFixed(2)} dtk (suara ${clips[i].speech.toFixed(2)} dtk)`
    );
  });
  console.log(`Folder kerja: ${workDir} (boleh dihapus).`);
}

main().catch((err) => {
  console.error('GAGAL:', err.message);
  process.exit(1);
});
