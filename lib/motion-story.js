// Mode cerita: video motion bernarasi suara (1080x1920, 30 fps, ±15-30 detik).
// Isi video disusun otomatis dari konten: adegan judul, 3 poin, dan adegan ajakan.
// Narasi memakai Gemini TTS bila kunci API Gemini tersedia (kunci yang sama
// dengan Tim AI), lalu beralih ke edge-tts (gratis) bila Gemini gagal.
// Bila keduanya gagal, video tetap dibuat tanpa suara.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawn } = require('child_process');
const { createCanvas } = require('@napi-rs/canvas');
const { C, registerFonts, getLogo, roundRect, wrapLines } = require('./render');

const FPS = 30;
const W = 1080;
const H = 1920;
// Suara pria Indonesia (bawaan). Ganti lewat env CERITA_VOICE, misalnya
// id-ID-GadisNeural untuk suara wanita. Suara ini dipakai untuk edge-tts.
const VOICE = (process.env.CERITA_VOICE || 'id-ID-ArdiNeural').trim();
const RATE = '+8%';
// Sumber narasi: auto (Gemini dulu, lalu edge-tts), gemini, atau edge.
const NARRATION = (process.env.CERITA_TTS || 'auto').trim().toLowerCase();
// Gemini TTS (Interactions API v1beta). Suara prebuilt, bisa diganti lewat env
// atau lewat opsi render (dipakai untuk membuat contoh suara). Bawaan: Charon.
function geminiTts() {
  return {
    url: (process.env.CERITA_GEMINI_URL || 'https://generativelanguage.googleapis.com/v1beta/interactions').trim(),
    model: (process.env.CERITA_GEMINI_MODEL || 'gemini-3.8-flash-tts').trim(),
    voice: (process.env.CERITA_GEMINI_VOICE || 'Charon').trim(),
    style: (
      process.env.CERITA_GEMINI_STYLE ||
      'hangat, santai, dan akrab seperti sedang bercerita ke teman; intonasi natural, jelas, tidak kaku'
    ).trim(),
  };
}
const LEAD = 0.25; // jeda sebelum suara mulai
const TAIL = 0.45; // jeda setelah suara selesai
const TRANSITION = 0.45; // durasi pudar (crossfade) antar adegan

// ---------- Utilitas ----------
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const easeOut = (t) => 1 - Math.pow(1 - clamp(t), 3);
const easeInOut = (t) => {
  const x = clamp(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};

function ffmpeg(args) {
  return execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', ...args], {
    stdio: ['ignore', 'pipe', 'pipe'],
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

// ---------- Susun adegan dari konten ----------
function shortPhrase(text, maxWords = 6) {
  const words = String(text || '')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
  if (words.length <= maxWords) return words.join(' ');
  return words.slice(0, maxWords).join(' ') + '...';
}

// Pecah teks narasi menjadi potongan pendek untuk subjudul yang berganti
// mengikuti suara (maksimal maxWords kata per potongan).
function subtitleChunks(text, maxWords = 4) {
  const words = String(text || '')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
  if (!words.length) return [];
  const count = Math.max(1, Math.ceil(words.length / maxWords));
  const per = Math.ceil(words.length / count);
  const chunks = [];
  for (let i = 0; i < words.length; i += per) chunks.push(words.slice(i, i + per).join(' '));
  return chunks;
}

function titleWords(text, dark) {
  const words = String(text || '')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
  const base = dark ? 'white' : 'navy';
  return words.map((t, i) => ({ t, c: i === words.length - 1 ? 'orange' : base }));
}

const ARTS = [
  { theme: 'dark', art: 'book' },
  { theme: 'light', art: 'ayat' },
  { theme: 'dark', art: 'wave' },
  { theme: 'light', art: 'heart' },
];

// Bersihkan kalimat tulis agar enak diucapkan: tanpa nomor/bullet dan tanpa
// tanda titik di akhir (nanti diganti tanda baca oleh kalimat sambung).
function speakable(text) {
  return String(text || '')
    .replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\s*[.!?]+$/, '');
}

// Nama diri, gelar, dan istilah yang tetap berhuruf kapital walau berada di
// tengah kalimat lisan (Allah, Rasulullah, Nabi, Al-Qur'an, dan sejenisnya).
const NAMA_KAPITAL =
  /^(?:Allah|Rasulullah|Rasul|Nabi|Muhammad|Ibrahim|Ismail|Ishaq|Yakub|Yusuf|Musa|Harun|Isa|Adam|Nuh|Daud|Sulaiman|Jibril|Malaikat|Islam|Muslim|Muslimah|Ustaz|Ustadz|Ustazah|Al-[A-Za-z]+)(?:$|[^A-Za-z])/i;

// Kata yang huruf kapitalnya dipertahankan: nama diri/gelar, singkatan kapital,
// kata berapostrof/tanda hubung, dan angka Romawi.
function keepCapital(word) {
  const w = String(word || '');
  return NAMA_KAPITAL.test(w) || /^[A-Z]{2,}/.test(w) || /['\u2019-]/.test(w) || /^[IVX]+$/.test(w);
}

// Kecilkan huruf awal kalimat, kecuali kata yang memang ditulis khusus
// (Allah, Rasulullah, Al-Qur'an, singkatan kapital).
function lowerStart(text) {
  const w = String(text).split(' ')[0] || '';
  if (keepCapital(w)) return text;
  return text.charAt(0).toLowerCase() + text.slice(1);
}

// Naskah narasi lisan yang natural. Utamakan storyLines dari AI (5 kalimat:
// pembuka, 3 isi, penutup). Bila tidak ada (mode pustaka/konten lama), poin
// diberi kata sambung alami supaya terdengar seperti orang bercerita, bukan
// membaca daftar aturan.
function naturalLines(item, pointCount) {
  const lines = (Array.isArray(item.storyLines) ? item.storyLines : [])
    .map((s) => String(s).replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  if (lines.length >= pointCount + 2) return lines;
  const title = String(item.title || '').replace(/\s+/g, ' ').trim() || 'Ruang Tartil';
  // Judul ditulis seperti kalimat lisan biasa (huruf kecil), kecuali nama diri,
  // gelar, kata berapostrof/tanda hubung, dan angka Romawi.
  const spoken = title
    .split(' ')
    .map((w, i) => {
      if (keepCapital(w)) return w;
      return i === 0 ? w.charAt(0).toLowerCase() + w.slice(1).toLowerCase() : w.toLowerCase();
    })
    .join(' ');
  const head = /\?$/.test(spoken) ? spoken : spoken.replace(/[.!?]+$/, '') + '.';

  // Pilihan kalimat pembuka, sambungan, dan penutup; dipilih bergiliran
  // menurut judul supaya tiap video tidak terdengar sama persis.
  const seed = Array.from(title).reduce((a, c) => a + c.charCodeAt(0), 0);
  const pick = (arr, n) => arr[(seed + n) % arr.length];
  const openings = [`Kali ini kita bahas ${head}`, `Halo, kali ini kita bahas ${head}`, `Yuk, kita bahas ${head}`];
  const penutup = [
    "Mari semangat belajar Al-Qur'an bersama Ruang Tartil.",
    "Yuk, semangat belajar Al-Qur'an bareng Ruang Tartil.",
    "Mari mulai biasakan baca Al-Qur'an dengan tartil bersama Ruang Tartil.",
  ];
  const sambungDef = ['Jadi, ', 'Artinya, ', 'Intinya, '];
  const sambungAwal = ['Pertama, ', 'Mulai dari sini, ', 'Pertama-tama, '];
  const sambungTengah = ['Lalu, ', 'Selain itu, ', 'Di samping itu, ', 'Nah, '];
  const sambungAkhir = ['Nah, ', 'Terakhir, ', 'Yang tak kalah penting, '];
  const sudahAdaSambung = /^(jadi|lalu|nah|pertama|selain|di samping|terakhir|artinya|intinya|mulai|yang tak|dan|atau|karena|soalnya)\b/i;

  const points = (item.points || []).slice(0, pointCount);
  let prevSambung = '';
  const middle = points.map((p, i) => {
    const clean = speakable(p);
    if (!clean) return '';
    const body = sudahAdaSambung.test(clean) ? clean : lowerStart(clean);
    if (sudahAdaSambung.test(clean)) return body.replace(/[^.!?]$/, '$&.');
    const isLast = i === points.length - 1 && points.length > 1;
    const isDef = /^[^.?!]{2,40}\s+(adalah|artinya|ialah|merupakan|yaitu)\b/i.test(clean);
    let pilihan;
    if (i === 0 && !isDef) pilihan = sambungAwal;
    else if (isDef) pilihan = sambungDef;
    else if (isLast) pilihan = sambungAkhir;
    else pilihan = sambungTengah;
    let sambung = pick(pilihan, i);
    // Jangan ulang kata sambung yang sama berturut-turut.
    for (let k = 1; k < pilihan.length && sambung === prevSambung; k++) {
      sambung = pilihan[(seed + i + k) % pilihan.length];
    }
    prevSambung = sambung;
    return `${sambung}${body}.`;
  });

  return [pick(openings, 0), ...middle, pick(penutup, 1)];
}

function buildScenes(item) {
  const points = (item.points || []).slice(0, 3);
  const scenes = [];
  const lines = naturalLines(item, points.length);
  const opening = lines[0];
  const middle = lines.slice(1, lines.length - 1);
  const closing = lines[lines.length - 1];

  // Adegan 1: judul konten
  const head = shortPhrase(item.title, 6) || 'Ruang Tartil';
  scenes.push({
    ...ARTS[0],
    title: titleWords(head, true),
    narration: opening,
  });

  // Adegan 2-4: satu poin per adegan
  points.forEach((point, i) => {
    const a = ARTS[(i + 1) % ARTS.length];
    scenes.push({
      ...a,
      title: titleWords(shortPhrase(point, 6), a.theme === 'dark'),
      narration: middle[i] || String(point),
    });
  });

  // Adegan terakhir: ajakan
  scenes.push({
    theme: 'dark',
    art: 'cta',
    title: [
      { t: 'Mari', c: 'white' },
      { t: 'semangat', c: 'orange' },
      { t: 'belajar', c: 'white' },
      { t: "Al-Qur'an!", c: 'orange' },
    ],
    narration: closing,
  });

  return scenes;
}

// ---------- Narasi ----------
// Buang hening di awal dan akhir supaya jeda antar adegan rapi.
function tidySpeech(input, wav) {
  ffmpeg([
    '-i',
    input,
    '-af',
    'silenceremove=start_periods=1:start_duration=0.02:start_threshold=-45dB,areverse,silenceremove=start_periods=1:start_duration=0.02:start_threshold=-45dB,areverse',
    '-ar',
    '44100',
    '-ac',
    '2',
    wav,
  ]);
}

// Kunci Gemini: hasil tautan bot Telegram (content/settings.json) + env AI_API_KEY dkk.
function geminiKeys() {
  try {
    return require('./ai').aiConfig().keys;
  } catch {
    return [];
  }
}

async function geminiSpeech(text, key, outWav, tts) {
  const textContent = { type: 'text', text };
  // Gaya bicara (annotations) hanya didukung model Gemini 3; model 2.5 menolaknya.
  if (/^gemini-3/i.test(tts.model)) {
    textContent.annotations = [{ type: 'speech_metadata', style: tts.style }];
  }
  const res = await fetch(tts.url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      model: tts.model,
      input: [
        {
          type: 'user_input',
          content: [textContent],
        },
      ],
      response_format: { type: 'audio' },
      generation_config: { speech_config: [{ voice: tts.voice }] },
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.error) {
    const msg = data.error?.message || JSON.stringify(data).slice(0, 200);
    throw new Error(`Gemini TTS error (${res.status}): ${msg}`);
  }
  let b64 = '';
  for (const step of data.steps || []) {
    if (step.type !== 'model_output') continue;
    for (const c of step.content || []) if (c.type === 'audio' && c.data) b64 = c.data;
  }
  if (!b64) throw new Error('Gemini TTS tidak mengembalikan audio.');
  const buf = Buffer.from(b64, 'base64');
  if (buf.subarray(0, 4).toString('latin1') === 'RIFF') {
    // Model terbaru mengembalikan WAV siap pakai.
    fs.writeFileSync(outWav, buf);
    return;
  }
  // Model lama (mis. gemini-2.5-flash-preview-tts) mengembalikan PCM mentah
  // 16-bit mono 24 kHz; ubah ke WAV 44,1 kHz stereo.
  const pcm = outWav.replace(/\.wav$/i, '.pcm');
  fs.writeFileSync(pcm, buf);
  ffmpeg(['-f', 's16le', '-ar', '24000', '-ac', '1', '-i', pcm, '-ar', '44100', '-ac', '2', outWav]);
  fs.rmSync(pcm, { force: true });
}

async function geminiNarration(scenes, workDir, keys, tts) {
  const clips = [];
  for (let i = 0; i < scenes.length; i++) {
    const raw = path.join(workDir, `suara-${i + 1}.wav`);
    const wav = path.join(workDir, `suara-${i + 1}-rapi.wav`);
    const errors = [];
    let ok = false;
    for (let k = 0; k < keys.length && !ok; k++) {
      try {
        await geminiSpeech(scenes[i].narration, keys[k], raw, tts);
        tidySpeech(raw, wav);
        clips.push({ wav, speech: probeDuration(wav) });
        ok = true;
      } catch (err) {
        errors.push(`kunci ${k + 1}: ${err.message}`);
      }
    }
    if (!ok) throw new Error(`adegan ${i + 1} gagal. ${errors.join(' | ')}`);
  }
  return clips;
}

async function edgeNarration(scenes, workDir) {
  const clips = [];
  for (let i = 0; i < scenes.length; i++) {
    const mp3 = path.join(workDir, `suara-${i + 1}.mp3`);
    const wav = path.join(workDir, `suara-${i + 1}.wav`);
    let lastErr;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        execFileSync(
          'python3',
          [
            '-m',
            'edge_tts',
            '--voice',
            VOICE,
            `--rate=${RATE}`,
            '--text',
            scenes[i].narration,
            '--write-media',
            mp3,
          ],
          { stdio: ['ignore', 'pipe', 'pipe'] }
        );
        lastErr = null;
        break;
      } catch (err) {
        lastErr = err;
      }
    }
    if (lastErr) throw new Error(`adegan ${i + 1}: ${lastErr.message}`);
    tidySpeech(mp3, wav);
    clips.push({ wav, speech: probeDuration(wav) });
  }
  return clips;
}

async function makeNarration(scenes, workDir, opts = {}) {
  const keys = geminiKeys();
  const mode = String(opts.tts || NARRATION).trim().toLowerCase();
  const tts = geminiTts();
  if (opts.voice) tts.voice = String(opts.voice).trim();
  let geminiErr = null;
  if (mode !== 'edge' && keys.length) {
    try {
      const clips = await geminiNarration(scenes, workDir, keys, tts);
      console.log(`Narasi: Gemini TTS (${tts.model}, suara ${tts.voice})`);
      return clips;
    } catch (err) {
      geminiErr = err;
      console.error('Narasi Gemini gagal, beralih ke edge-tts:', err.message);
    }
  }
  if (mode === 'gemini') {
    console.error('Narasi Gemini gagal, video dibuat tanpa suara.');
    if (opts.strict) throw geminiErr || new Error('Kunci Gemini tidak tersedia.');
    return null;
  }
  try {
    const clips = await edgeNarration(scenes, workDir);
    console.log(`Narasi: edge-tts (${VOICE})`);
    return clips;
  } catch (err) {
    console.error('Narasi edge-tts gagal, video dibuat tanpa suara:', err.message);
    return null;
  }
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

    const glow = ctx.createRadialGradient(540, 760, 60, 540, 760, 640);
    glow.addColorStop(0, 'rgba(247, 148, 29, 0.20)');
    glow.addColorStop(1, 'rgba(247, 148, 29, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    ctx.strokeStyle = 'rgba(247, 148, 29, 0.16)';
    ctx.lineWidth = 54;
    ctx.beginPath();
    ctx.arc(40, 1740, 260 + Math.sin(t * 0.9) * 10, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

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

function drawProgress(ctx, total, active, progress) {
  const x0 = 70;
  const x1 = W - 70;
  const gap = 14;
  const seg = (x1 - x0 - gap * (total - 1)) / total;
  for (let i = 0; i < total; i++) {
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

// ---------- Ilustrasi tiap adegan ----------
function drawBook(ctx, t, reveal, dark) {
  const cx = 540;
  const cy = 1170 + Math.sin(t * 1.6) * 8;
  const scale = 0.86 + 0.14 * reveal;
  const line = dark ? C.white : C.navy;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);
  ctx.globalAlpha = reveal;

  const halo = ctx.createRadialGradient(0, 0, 40, 0, 0, 280);
  halo.addColorStop(0, 'rgba(247, 148, 29, 0.30)');
  halo.addColorStop(1, 'rgba(247, 148, 29, 0)');
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(0, 0, 280, 0, Math.PI * 2);
  ctx.fill();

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

  roundRect(ctx, -9, -86, 18, 198, 9);
  ctx.fillStyle = C.orange;
  ctx.fill();

  for (let i = 0; i < 6; i++) {
    const a = t * 0.5 + (i * Math.PI) / 3;
    const x = Math.cos(a) * 330;
    const y = Math.sin(a) * 240 * 0.72;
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

  roundRect(ctx, -270, 250, 540, 34, 17);
  ctx.fillStyle = C.orange;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(0, -60, 138, 0, Math.PI * 2);
  ctx.fillStyle = C.orange;
  ctx.fill();
  ctx.fillStyle = C.white;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '190px "Poppins ExtraBold"';
  ctx.fillText('1', 0, -46);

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

  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  for (let k = 0; k < 2; k++) {
    ctx.strokeStyle = k === 0 ? C.navy : C.orange;
    ctx.globalAlpha = reveal * 0.9;
    ctx.beginPath();
    for (let x = -330; x <= 330; x += 6) {
      const y = 356 + k * 44 + Math.sin(x / 60 + t * 2.6 + k * 1.4) * 14;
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

  ctx.fillStyle = C.white;
  star8(ctx, 0, -30, 78, 0);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, -30, 30, 0, Math.PI * 2);
  ctx.fillStyle = C.orange;
  ctx.fill();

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
function drawScene(ctx, scene, idx, localT, sceneDur, aux, config, timing) {
  const positions = aux.titleLayouts[idx];
  const reveal = easeOut(localT / 0.5);
  const dark = scene.theme === 'dark';

  drawBackdrop(ctx, scene.theme, localT + idx * 2);

  if (scene.art !== 'cta') {
    ctx.drawImage(aux.logoPlates[idx], 0, 0);
  }

  // Judul: kata muncul bergantian
  const { size, lines } = positions;
  const lh = Math.round(size * 1.14);
  const blockH = lines.length * lh;
  const titleTop = 860 - blockH;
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
  else if (scene.art === 'cta') aux.drawCtaSync(ctx, localT, artP);

  // Subjudul (teks narasi) di bagian bawah: berganti potongan pendek mengikuti suara.
  const chunks = subtitleChunks(scene.narration);
  if (chunks.length) {
    const speechStart = timing ? timing.audioStart : LEAD;
    const speechLen = Math.max(0.1, (timing ? timing.end - TAIL : sceneDur) - speechStart);
    const prog = clamp((localT - LEAD) / speechLen);
    const ci = Math.min(chunks.length - 1, Math.floor(prog * chunks.length));
    const chunkT = localT - LEAD - (ci / chunks.length) * speechLen;
    const subP = Math.min(easeOut((localT - LEAD * 0.6) / 0.3), easeOut(chunkT / 0.22));
    if (subP > 0) {
      ctx.save();
      ctx.globalAlpha = subP;
      ctx.font = '36px "Poppins SemiBold"';
      const maxW = 840;
      const subLines = wrapLines(ctx, chunks[ci], maxW - 84).slice(0, 2);
      const slh = 48;
      const boxH = subLines.length * slh + 44;
      const boxW = Math.min(
        W - 120,
        Math.max(...subLines.map((l) => ctx.measureText(l).width)) + 84
      );
      const boxX = (W - boxW) / 2;
      const boxY = 1520 - (1 - subP) * 18;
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
  }

  drawProgress(ctx, aux.scenes.length, idx, clamp(localT / sceneDur));

  // Kaki merek
  ctx.save();
  ctx.globalAlpha = 0.8 * reveal;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '26px "Poppins SemiBold"';
  ctx.fillStyle = dark ? 'rgba(255, 255, 255, 0.78)' : C.navy;
  ctx.fillText(`${config.handle}  ·  ${config.tagline}`, W / 2, 1790);
  ctx.restore();
}

// ---------- Rangkaian utama ----------
async function renderMotionCerita(item, config, outPath, opts = {}) {
  registerFonts();
  const logo = await getLogo();
  const scenes = opts.scenes || buildScenes(item);
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rt-cerita-'));

  try {
    console.log(`Membuat narasi suara (${scenes.length} adegan)...`);
    const clips = await makeNarration(scenes, workDir, opts);

    // Hitung waktu tiap adegan dari durasi suara.
    const timeline = [];
    let cursor = 0;
    scenes.forEach((scene, i) => {
      const speech = clips
        ? clips[i].speech
        : Math.max(1.4, String(scene.narration).split(/\s+/).filter(Boolean).length * 0.38);
      const dur = LEAD + speech + TAIL;
      timeline.push({ start: cursor, end: cursor + dur, audioStart: cursor + LEAD, dur });
      cursor += dur;
    });
    const total = cursor;
    const frameCount = Math.round(total * FPS);

    // Tata letak judul tiap adegan
    const measure = createCanvas(W, H).getContext('2d');
    const titleLayouts = scenes.map((scene) =>
      layoutTitle(measure, scene.title, {
        family: 'Poppins ExtraBold',
        sizes: [108, 96, 86, 76, 66, 56],
        maxWidth: 920,
        maxLines: 4,
      })
    );
    titleLayouts.forEach((l, i) => {
      if (!l) throw new Error(`Judul adegan ${i + 1} tidak muat`);
    });

    // Pelat logo siap pakai
    const logoPlates = [];
    for (let i = 0; i < scenes.length; i++) {
      const c = createCanvas(W, H);
      const x = c.getContext('2d');
      await drawLogoPlate(x, logo, 360, 116);
      logoPlates.push(c);
    }

    // Teks ajakan (handle, nomor WA, tagline)
    const ctaCanvas = createCanvas(W, H);
    const ctaCtx = ctaCanvas.getContext('2d');
    ctaCtx.textAlign = 'center';
    ctaCtx.textBaseline = 'middle';
    ctaCtx.fillStyle = C.orange;
    ctaCtx.font = '76px "Poppins ExtraBold"';
    ctaCtx.fillText(config.handle, 540, 1190);
    const wa = `wa.me/${config.whatsapp}`;
    ctaCtx.font = '40px "Poppins Bold"';
    const wPill = ctaCtx.measureText(wa).width + 96;
    roundRect(ctaCtx, 540 - wPill / 2, 1262, wPill, 92, 46);
    ctaCtx.fillStyle = C.white;
    ctaCtx.fill();
    ctaCtx.fillStyle = C.navy;
    ctaCtx.fillText(wa, 540, 1310);
    ctaCtx.fillStyle = 'rgba(255, 255, 255, 0.88)';
    ctaCtx.font = '34px "Poppins SemiBold"';
    ctaCtx.fillText(config.tagline, 540, 1420);

    const drawCtaSync = (ctx, t, reveal) => {
      ctx.save();
      ctx.globalAlpha = reveal;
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
      ctx.drawImage(
        logo,
        (W - logoW) / 2,
        930 - (1 - reveal) * 26 + (138 - logoH) / 2,
        logoW,
        logoH
      );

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

    const aux = { logo, titleLayouts, logoPlates, drawCtaSync, scenes };

    console.log(`Menggambar ${frameCount} frame (${total.toFixed(1)} dtk)...`);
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
      ff.on('error', (err) =>
        reject(new Error(err.code === 'ENOENT' ? 'ffmpeg tidak ditemukan di komputer/GitHub.' : err.message))
      );
      ff.on('close', (code) => (code === 0 ? resolve() : reject(new Error(errText.trim()))));
    });

    const fadeCanvas = createCanvas(W, H);
    const fadeCtx = fadeCanvas.getContext('2d');
    // Gerakan halus: seluruh adegan membesar pelan (zoom) selama adegan berjalan.
    const renderScene = (target, sIdx, localT) => {
      const dur = timeline[sIdx].dur;
      const zoom = 1 + 0.028 * clamp(localT / dur);
      target.save();
      target.translate(W / 2, H / 2);
      target.scale(zoom, zoom);
      target.translate(-W / 2, -H / 2);
      drawScene(target, scenes[sIdx], sIdx, localT, dur, aux, config, timeline[sIdx]);
      target.restore();
    };

    for (let f = 0; f < frameCount; f++) {
      const t = f / FPS;
      const canvas = createCanvas(W, H);
      const ctx = canvas.getContext('2d');

      let idx = timeline.findIndex((s) => t < s.end);
      if (idx === -1) idx = scenes.length - 1;
      const localT = t - timeline[idx].start;

      // Transisi halus: adegan sebelumnya memudar perlahan ke adegan baru.
      if (idx > 0 && localT < TRANSITION) {
        const fade = easeInOut(localT / TRANSITION);
        renderScene(ctx, idx - 1, timeline[idx - 1].dur + localT);
        fadeCtx.clearRect(0, 0, W, H);
        renderScene(fadeCtx, idx, localT);
        ctx.save();
        ctx.globalAlpha = fade;
        ctx.drawImage(fadeCanvas, 0, 0);
        ctx.restore();
      } else {
        renderScene(ctx, idx, localT);
      }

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

    fs.mkdirSync(path.dirname(outPath), { recursive: true });

    if (!clips) {
      // Tanpa narasi: video tanpa suara.
      fs.copyFileSync(silent, outPath);
    } else {
      console.log('Menggabungkan narasi...');
      const mixArgs = [];
      clips.forEach((c) => mixArgs.push('-i', c.wav));
      const filters = clips
        .map((c, i) => {
          const ms = Math.round(timeline[i].audioStart * 1000);
          return `[${i}:a]adelay=${ms}|${ms}[s${i}]`;
        })
        .join(';');
      const mix = `${filters};${clips
        .map((_, i) => `[s${i}]`)
        .join('')}amix=inputs=${clips.length}:normalize=0,apad=whole_dur=${total.toFixed(3)},atrim=0:${total.toFixed(3)}[aout]`;
      const audioOut = path.join(workDir, 'narasi.wav');
      ffmpeg([...mixArgs, '-filter_complex', mix, '-map', '[aout]', '-ar', '44100', '-ac', '2', audioOut]);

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
    }

    timeline.forEach((s, i) => {
      console.log(
        `  Adegan ${i + 1}: ${s.start.toFixed(2)}-${s.end.toFixed(2)} dtk (${scenes[i].narration.slice(0, 50)})`
      );
    });

    return { duration: total, frames: frameCount, voiced: Boolean(clips), scenes: scenes.length };
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

module.exports = { renderMotionCerita, buildScenes, makeNarration, subtitleChunks };
