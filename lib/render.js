// Menggambar postingan feed (1080x1350) dan cerita/story (1080x1920) Ruang Tartil.
const fs = require('fs');
const path = require('path');
const { createCanvas, GlobalFonts, loadImage } = require('@napi-rs/canvas');
const { feedLayoutFor } = require('./style');

const ROOT = path.join(__dirname, '..');

const C = {
  navy: '#0B3EA8',
  deep: '#08307F',
  orange: '#F7941D',
  ink: '#16264A',
  bg: '#F4F8FF',
  white: '#FFFFFF',
};

const FONTS = [
  ['Poppins-Regular.ttf', 'Poppins'],
  ['Poppins-SemiBold.ttf', 'Poppins SemiBold'],
  ['Poppins-Bold.ttf', 'Poppins Bold'],
  ['Poppins-ExtraBold.ttf', 'Poppins ExtraBold'],
  ['Amiri-Regular.ttf', 'Amiri'],
  ['Amiri-Bold.ttf', 'Amiri Bold'],
];
let fontsReady = false;
function registerFonts() {
  if (fontsReady) return;
  for (const [file, name] of FONTS) {
    GlobalFonts.registerFromPath(path.join(ROOT, 'assets', 'fonts', file), name);
  }
  fontsReady = true;
}

let logoCache = null;
async function getLogo() {
  if (!logoCache) logoCache = await loadImage(path.join(ROOT, 'assets', 'logo.png'));
  return logoCache;
}

function roundRect(ctx, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.arcTo(x + w, y, x + w, y + rr, rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.arcTo(x + w, y + h, x + w - rr, y + h, rr);
  ctx.lineTo(x + rr, y + h);
  ctx.arcTo(x, y + h, x, y + h - rr, rr);
  ctx.lineTo(x, y + rr);
  ctx.arcTo(x, y, x + rr, y, rr);
  ctx.closePath();
}

function wrapLines(ctx, text, maxWidth) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    const test = line ? line + ' ' + word : word;
    if (ctx.measureText(test).width <= maxWidth || !line) {
      line = test;
    } else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

// Pilih ukuran huruf terbesar yang muat dalam batas baris.
function fitText(ctx, text, { family, sizes, maxWidth, maxLines }) {
  for (const size of sizes) {
    ctx.font = `${size}px "${family}"`;
    const lines = wrapLines(ctx, text, maxWidth);
    if (lines.length <= maxLines) return { size, lines };
  }
  const size = sizes[sizes.length - 1];
  ctx.font = `${size}px "${family}"`;
  return { size, lines: wrapLines(ctx, text, maxWidth).slice(0, maxLines) };
}

// Bungkus teks Arab per baris (paragraf dipisah \n) tanpa memotong kata.
function wrapParagraphs(ctx, text, maxWidth) {
  const out = [];
  const paragraphs = String(text || '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  for (const para of paragraphs) {
    out.push(...wrapLines(ctx, para, maxWidth));
  }
  return out;
}

// Pilih ukuran huruf Arab terbesar yang muat dalam batas baris dan tinggi.
function fitArabic(ctx, text, { family = 'Amiri Bold', sizes, maxWidth, maxLines, maxHeight = Infinity, lineHeight = 1.5 }) {
  ctx.direction = 'rtl';
  let best = null;
  for (const size of sizes) {
    ctx.font = `${size}px "${family}"`;
    const lines = wrapParagraphs(ctx, text, maxWidth);
    best = { size, lines };
    if (lines.length <= maxLines && lines.length * Math.round(size * lineHeight) <= maxHeight) {
      ctx.direction = 'ltr';
      return best;
    }
  }
  const size = sizes[sizes.length - 1];
  ctx.font = `${size}px "${family}"`;
  const lines = wrapParagraphs(ctx, text, maxWidth).slice(0, maxLines);
  ctx.direction = 'ltr';
  return { size, lines };
}

function drawPill(ctx, text, centerY, { font = '26px "Poppins SemiBold"', h = 54, padX = 68, bg = C.navy, fg = C.white } = {}) {
  ctx.font = font;
  const label = String(text || 'Ruang Tartil').toUpperCase();
  const pillW = ctx.measureText(label).width + padX;
  roundRect(ctx, (ctx.canvas.width - pillW) / 2, centerY - h / 2, pillW, h, h / 2);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, ctx.canvas.width / 2, centerY + 1);
}

function drawCoverInRect(ctx, img, x, y, w, h) {
  const scale = Math.max(w / img.width, h / img.height);
  const dw = img.width * scale;
  const dh = img.height * scale;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  ctx.restore();
}

async function drawLogoBadge(ctx, W, top, logoH, padX = 28, padY = 14) {
  const logo = await getLogo();
  const logoW = (logo.width / logo.height) * logoH;
  const bw = logoW + padX * 2;
  const bh = logoH + padY * 2;
  const bx = (W - bw) / 2;
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.25)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 8;
  roundRect(ctx, bx, top, bw, bh, 30);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
  ctx.fill();
  ctx.restore();
  ctx.drawImage(logo, (W - logoW) / 2, top + padY, logoW, logoH);
}

// ---------- FEED 1080 x 1350 ----------

// Feed dengan foto latar (Pexels) — tata letak "Panel":
// foto penuh di atas, kartu judul putih menumpuk di tepi foto,
// daftar poin dalam satu panel putih, footer bersih tanpa pita.
async function renderFeedPhoto(item, config, outPath, photo) {
  const W = 1080;
  const H = 1350;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#EDF2FB';
  ctx.fillRect(0, 0, W, H);

  // Foto penuh di bagian atas, sudut bawah membulat
  ctx.save();
  roundRect(ctx, -60, -60, W + 120, 680, 64);
  ctx.clip();
  drawCoverInRect(ctx, photo, 0, 0, W, 620);
  ctx.restore();

  await drawLogoBadge(ctx, W, 26, 84);

  // Kartu judul putih yang menumpuk di tepi bawah foto
  const cardX = 60;
  const cardW = W - cardX * 2;
  const cardTop = 556;
  const pillY = cardTop + 52;

  const head = fitText(ctx, item.title, {
    family: 'Poppins ExtraBold',
    sizes: [50, 46, 42, 38],
    maxWidth: 840,
    maxLines: 2,
  });
  const headLH = Math.round(head.size * 1.14);
  const headTop = cardTop + 86;
  const cardBottom = headTop + head.lines.length * headLH + 32;

  ctx.save();
  ctx.shadowColor = 'rgba(11, 62, 168, 0.16)';
  ctx.shadowBlur = 32;
  ctx.shadowOffsetY = 12;
  roundRect(ctx, cardX, cardTop, cardW, cardBottom - cardTop, 34);
  ctx.fillStyle = C.white;
  ctx.fill();
  ctx.restore();

  drawPill(ctx, item.category || 'Ruang Tartil', pillY, {
    font: '23px "Poppins SemiBold"',
    h: 46,
    padX: 52,
    bg: C.navy,
  });

  ctx.fillStyle = C.navy;
  ctx.font = `${head.size}px "Poppins ExtraBold"`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  head.lines.forEach((line, i) => {
    ctx.fillText(line, W / 2, headTop + headLH / 2 + i * headLH);
  });

  // Satu panel putih untuk semua poin, dengan garis pemisah tipis
  const points = (item.points || []).slice(0, 4);
  const n = Math.max(points.length, 1);
  const panelTop = cardBottom + 18;
  const panelBottom = 1158;
  const panelH = panelBottom - panelTop;

  ctx.save();
  ctx.shadowColor = 'rgba(11, 62, 168, 0.10)';
  ctx.shadowBlur = 26;
  ctx.shadowOffsetY = 10;
  roundRect(ctx, cardX, panelTop, cardW, panelH, 32);
  ctx.fillStyle = C.white;
  ctx.fill();
  ctx.restore();

  const padY = 14;
  const gap = 6;
  const rowH = Math.floor((panelH - padY * 2 - gap * (n - 1)) / n);

  points.forEach((point, i) => {
    const y = panelTop + padY + i * (rowH + gap);

    if (i > 0) {
      ctx.fillStyle = 'rgba(11, 62, 168, 0.10)';
      ctx.fillRect(cardX + 34, y - gap / 2 - 1, cardW - 68, 2);
    }

    const r = 24;
    const badgeX = cardX + 36 + r;
    const badgeY = y + rowH / 2;
    ctx.beginPath();
    ctx.arc(badgeX, badgeY, r, 0, Math.PI * 2);
    ctx.fillStyle = '#FCE4C8';
    ctx.fill();
    ctx.fillStyle = '#B05F00';
    ctx.font = '25px "Poppins Bold"';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(i + 1), badgeX, badgeY + 1);

    const textX = badgeX + r + 22;
    const maxTextW = cardX + cardW - 38 - textX;
    let fsize = 26;
    ctx.font = `${fsize}px "Poppins SemiBold"`;
    let lines = wrapLines(ctx, point, maxTextW);
    let lh = Math.round(fsize * 1.3);
    while ((lines.length > 2 || lines.length * lh > rowH - 8) && fsize > 19) {
      fsize -= 2;
      lh = Math.round(fsize * 1.3);
      ctx.font = `${fsize}px "Poppins SemiBold"`;
      lines = wrapLines(ctx, point, maxTextW);
    }
    if (lines.length > 2) {
      const kept = lines.slice(0, 2);
      kept[1] = kept[1].replace(/[\s,.;:]+$/, '') + '...';
      lines = kept;
    }
    const blockH = lines.length * lh;
    ctx.fillStyle = C.ink;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    lines.forEach((line, li) => {
      ctx.fillText(line, textX, y + rowH / 2 - blockH / 2 + lh / 2 + li * lh);
    });
  });

  // Footer bersih di latar lembut
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = C.navy;
  ctx.font = '40px "Poppins Bold"';
  ctx.fillText(config.cta, W / 2, 1212);
  ctx.fillStyle = '#E07B0C';
  ctx.font = '44px "Poppins ExtraBold"';
  ctx.fillText(config.handle, W / 2, 1264);
  ctx.fillStyle = 'rgba(22, 38, 74, 0.62)';
  ctx.font = '24px "Poppins"';
  ctx.fillText(`${config.tagline} · wa.me/${config.whatsapp}`, W / 2, 1314);

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, canvas.toBuffer('image/png'));
}

// ---------- TIGA TATA LETAK FEED LAIN (dengan foto) ----------

function drawPhotoRounded(ctx, img, x, y, w, h, r, shadow = 'rgba(11, 62, 168, 0.22)') {
  ctx.save();
  ctx.shadowColor = shadow;
  ctx.shadowBlur = 30;
  ctx.shadowOffsetY = 12;
  roundRect(ctx, x, y, w, h, r);
  ctx.fillStyle = C.white;
  ctx.fill();
  ctx.restore();
  ctx.save();
  roundRect(ctx, x, y, w, h, r);
  ctx.clip();
  drawCoverInRect(ctx, img, x, y, w, h);
  ctx.restore();
}

function drawTagLeft(ctx, text, x, centerY, { bg = C.orange, fg = C.white, size = 24, padX = 30, h = 48 } = {}) {
  ctx.font = `${size}px "Poppins SemiBold"`;
  const label = String(text || 'Ruang Tartil').toUpperCase();
  const w = ctx.measureText(label).width + padX * 2;
  roundRect(ctx, x, centerY - h / 2, w, h, h / 2);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.fillStyle = fg;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + padX, centerY + 1);
  return w;
}

function drawBottomBand(ctx, W, H, bandY, config) {
  const grad = ctx.createLinearGradient(0, bandY, W, H);
  grad.addColorStop(0, C.navy);
  grad.addColorStop(1, C.deep);
  roundRect(ctx, 0, bandY, W, H - bandY + 60, 46);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = C.white;
  ctx.font = '42px "Poppins Bold"';
  ctx.fillText(config.cta, W / 2, bandY + 68);
  ctx.fillStyle = C.orange;
  ctx.font = '44px "Poppins ExtraBold"';
  ctx.fillText(config.handle, W / 2, bandY + 128);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.font = '25px "Poppins"';
  ctx.fillText(`${config.tagline} · wa.me/${config.whatsapp}`, W / 2, bandY + 184);
}

function saveCanvas(canvas, outPath) {
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, canvas.toBuffer('image/png'));
}

// Tata letak "Bingkai": foto dalam bingkai membulat, judul rata kiri, daftar bernomor.
async function renderFeedBingkai(item, config, outPath, photo) {
  const W = 1080;
  const H = 1350;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(247, 148, 29, 0.08)';
  ctx.beginPath();
  ctx.arc(30, 980, 190, 0, Math.PI * 2);
  ctx.fill();

  drawPhotoRounded(ctx, photo, 56, 50, 968, 520, 40);
  await drawLogoBadge(ctx, W, 78, 84);

  drawTagLeft(ctx, item.category || 'Ruang Tartil', 64, 620);

  const headTop = 664;
  const head = fitText(ctx, item.title, {
    family: 'Poppins ExtraBold',
    sizes: [52, 46, 42, 38],
    maxWidth: 952,
    maxLines: 2,
  });
  const headLH = Math.round(head.size * 1.14);
  ctx.fillStyle = C.navy;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  head.lines.forEach((line, i) => {
    ctx.fillText(line, 64, headTop + headLH / 2 + i * headLH);
  });
  const headBottom = headTop + head.lines.length * headLH;

  const lineY = headBottom + 16;
  roundRect(ctx, 64, lineY, 96, 8, 4);
  ctx.fillStyle = C.orange;
  ctx.fill();

  const points = (item.points || []).slice(0, 3);
  const n = Math.max(points.length, 1);
  const gap = 14;
  const listTop = lineY + 40;
  const listBottom = 1098;
  const rowH = Math.min(96, Math.floor((listBottom - listTop - gap * (n - 1)) / n));

  points.forEach((point, i) => {
    const y = listTop + i * (rowH + gap);
    const badgeX = 64 + 22;
    const badgeY = y + rowH / 2;
    ctx.beginPath();
    ctx.arc(badgeX, badgeY, 22, 0, Math.PI * 2);
    ctx.fillStyle = C.orange;
    ctx.fill();
    ctx.fillStyle = C.white;
    ctx.font = '25px "Poppins Bold"';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(i + 1), badgeX, badgeY + 1);

    const textX = badgeX + 22 + 22;
    const maxTextW = W - 64 - textX;
    let fsize = 28;
    ctx.font = `${fsize}px "Poppins SemiBold"`;
    let lines = wrapLines(ctx, point, maxTextW);
    let lh = Math.round(fsize * 1.3);
    while ((lines.length > 2 || lines.length * lh > rowH) && fsize > 20) {
      fsize -= 2;
      lh = Math.round(fsize * 1.3);
      ctx.font = `${fsize}px "Poppins SemiBold"`;
      lines = wrapLines(ctx, point, maxTextW);
    }
    if (lines.length > 2) lines = lines.slice(0, 2);
    const blockH = lines.length * lh;
    ctx.fillStyle = C.ink;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    lines.forEach((line, li) => {
      ctx.fillText(line, textX, y + rowH / 2 - blockH / 2 + lh / 2 + li * lh);
    });
  });

  drawBottomBand(ctx, W, H, 1118, config);
  saveCanvas(canvas, outPath);
}

// Tata letak "Kutipan": foto penuh dengan gradasi gelap, judul besar putih, satu poin kunci.
async function renderFeedKutipan(item, config, outPath, photo) {
  const W = 1080;
  const H = 1350;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');

  drawCoverInRect(ctx, photo, 0, 0, W, H);
  const shade = ctx.createLinearGradient(0, 0, 0, H);
  shade.addColorStop(0, 'rgba(6, 28, 72, 0.10)');
  shade.addColorStop(0.34, 'rgba(6, 28, 72, 0.06)');
  shade.addColorStop(0.54, 'rgba(6, 28, 72, 0.72)');
  shade.addColorStop(0.74, 'rgba(6, 30, 80, 0.93)');
  shade.addColorStop(1, 'rgba(6, 26, 70, 0.98)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, W, H);

  await drawLogoBadge(ctx, W, 28, 88);

  const point = (item.points || [])[0] || '';
  const key = fitText(ctx, point, {
    family: 'Poppins SemiBold',
    sizes: [34, 30, 26],
    maxWidth: 880,
    maxLines: 3,
  });
  const keyLH = Math.round(key.size * 1.32);
  const keyBottom = 1150;
  const keyTop = keyBottom - key.lines.length * keyLH;

  const labelH = 44;
  const labelY = keyTop - 34;

  const head = fitText(ctx, item.title, {
    family: 'Poppins ExtraBold',
    sizes: [64, 56, 48, 42],
    maxWidth: 920,
    maxLines: 3,
  });
  const headLH = Math.round(head.size * 1.12);
  const headBottom = labelY - labelH / 2 - 36;
  const headTop = headBottom - head.lines.length * headLH;

  const catY = headTop - 46;
  drawPill(ctx, item.category || 'Ruang Tartil', catY, { bg: C.orange, h: 48, padX: 56, font: '24px "Poppins SemiBold"' });

  ctx.font = `${head.size}px "Poppins ExtraBold"`;
  ctx.fillStyle = C.white;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  head.lines.forEach((line, i) => {
    ctx.fillText(line, W / 2, headTop + headLH / 2 + i * headLH);
  });

  drawPill(ctx, 'Intinya', labelY, { bg: C.orange, font: '24px "Poppins Bold"', h: labelH, padX: 44 });

  ctx.fillStyle = C.white;
  ctx.font = `${key.size}px "Poppins SemiBold"`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  key.lines.forEach((line, i) => {
    ctx.fillText(line, W / 2, keyTop + keyLH / 2 + i * keyLH);
  });

  ctx.fillStyle = C.white;
  ctx.font = '38px "Poppins Bold"';
  ctx.fillText(config.cta, W / 2, 1206);
  ctx.fillStyle = C.orange;
  ctx.font = '44px "Poppins ExtraBold"';
  ctx.fillText(config.handle, W / 2, 1262);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.82)';
  ctx.font = '24px "Poppins"';
  ctx.fillText(`${config.tagline} · wa.me/${config.whatsapp}`, W / 2, 1312);

  saveCanvas(canvas, outPath);
}

// Tata letak "Papan Navy": latar biru tua penuh, foto berbingkai putih, teks putih.
async function renderFeedNavy(item, config, outPath, photo) {
  const W = 1080;
  const H = 1350;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');

  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, C.navy);
  grad.addColorStop(1, C.deep);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(247, 148, 29, 0.16)';
  ctx.beginPath();
  ctx.arc(1040, 60, 210, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(20, 1300, 170, 0, Math.PI * 2);
  ctx.fill();

  await drawLogoBadge(ctx, W, 30, 78);

  // foto dengan bingkai putih
  roundRect(ctx, 64, 152, 952, 466, 40);
  ctx.fillStyle = C.white;
  ctx.fill();
  drawPhotoRounded(ctx, photo, 74, 162, 932, 446, 32, 'rgba(0, 0, 0, 0.25)');

  drawPill(ctx, item.category || 'Ruang Tartil', 672, { bg: C.orange, h: 48, padX: 56, font: '24px "Poppins SemiBold"' });

  const head = fitText(ctx, item.title, {
    family: 'Poppins ExtraBold',
    sizes: [50, 44, 40, 36],
    maxWidth: 920,
    maxLines: 2,
  });
  const headLH = Math.round(head.size * 1.14);
  const headTop = 708;
  ctx.fillStyle = C.white;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  head.lines.forEach((line, i) => {
    ctx.fillText(line, W / 2, headTop + headLH / 2 + i * headLH);
  });
  const headBottom = headTop + head.lines.length * headLH;

  const lineY = headBottom + 14;
  roundRect(ctx, W / 2 - 44, lineY, 88, 8, 4);
  ctx.fillStyle = C.orange;
  ctx.fill();

  const points = (item.points || []).slice(0, 3);
  const n = Math.max(points.length, 1);
  const gap = 14;
  const listTop = lineY + 36;
  const listBottom = 1136;
  const rowH = Math.min(88, Math.floor((listBottom - listTop - gap * (n - 1)) / n));

  points.forEach((point, i) => {
    const y = listTop + i * (rowH + gap);
    const badgeX = 82;
    const badgeY = y + rowH / 2;
    ctx.beginPath();
    ctx.arc(badgeX, badgeY, 22, 0, Math.PI * 2);
    ctx.fillStyle = C.orange;
    ctx.fill();
    ctx.fillStyle = C.white;
    ctx.font = '25px "Poppins Bold"';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(i + 1), badgeX, badgeY + 1);

    const textX = badgeX + 22 + 22;
    const maxTextW = W - 70 - textX;
    let fsize = 27;
    ctx.font = `${fsize}px "Poppins SemiBold"`;
    let lines = wrapLines(ctx, point, maxTextW);
    let lh = Math.round(fsize * 1.3);
    while ((lines.length > 2 || lines.length * lh > rowH) && fsize > 20) {
      fsize -= 2;
      lh = Math.round(fsize * 1.3);
      ctx.font = `${fsize}px "Poppins SemiBold"`;
      lines = wrapLines(ctx, point, maxTextW);
    }
    if (lines.length > 2) lines = lines.slice(0, 2);
    const blockH = lines.length * lh;
    ctx.fillStyle = C.white;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    lines.forEach((line, li) => {
      ctx.fillText(line, textX, y + rowH / 2 - blockH / 2 + lh / 2 + li * lh);
    });
  });

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = C.white;
  ctx.font = '38px "Poppins Bold"';
  ctx.fillText(config.cta, W / 2, 1198);
  ctx.fillStyle = C.orange;
  ctx.font = '44px "Poppins ExtraBold"';
  ctx.fillText(config.handle, W / 2, 1254);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.82)';
  ctx.font = '24px "Poppins"';
  ctx.fillText(`${config.tagline} · wa.me/${config.whatsapp}`, W / 2, 1306);

  saveCanvas(canvas, outPath);
}

// Tata letak "Lengkung": panggung biru tua berbentuk lengkung di atas, foto di dalamnya,
// daftar poin berbentuk pil putih, footer dalam kartu biru.
async function renderFeedLengkung(item, config, outPath, photo) {
  const W = 1080;
  const H = 1350;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, H);

  // Panggung navy berbentuk lengkung
  const cx = W / 2;
  const cy = 520;
  const r = 478;
  const stageBottom = 672;
  const grad = ctx.createLinearGradient(0, 0, W, stageBottom);
  grad.addColorStop(0, C.navy);
  grad.addColorStop(1, C.deep);
  ctx.beginPath();
  ctx.arc(cx, cy, r, Math.PI, 0);
  ctx.lineTo(cx + r, stageBottom);
  ctx.lineTo(cx - r, stageBottom);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  // Foto di dalam lengkung
  const r2 = r - 22;
  const bottom2 = stageBottom - 22;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r2, Math.PI, 0);
  ctx.lineTo(cx + r2, bottom2);
  ctx.lineTo(cx - r2, bottom2);
  ctx.closePath();
  ctx.clip();
  drawCoverInRect(ctx, photo, cx - r2, cy - r2, r2 * 2, bottom2 - (cy - r2));
  ctx.restore();

  await drawLogoBadge(ctx, W, 24, 76);

  drawPill(ctx, item.category || 'Ruang Tartil', 712, {
    font: '23px "Poppins SemiBold"',
    h: 46,
    padX: 52,
    bg: C.navy,
  });

  const head = fitText(ctx, item.title, {
    family: 'Poppins ExtraBold',
    sizes: [48, 44, 40, 36],
    maxWidth: 920,
    maxLines: 2,
  });
  const headLH = Math.round(head.size * 1.12);
  const headTop = 742;
  ctx.font = `${head.size}px "Poppins ExtraBold"`;
  ctx.fillStyle = C.navy;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  head.lines.forEach((line, i) => {
    ctx.fillText(line, W / 2, headTop + headLH / 2 + i * headLH);
  });
  const headBottom = headTop + head.lines.length * headLH;

  const lineY = headBottom + 16;
  roundRect(ctx, W / 2 - 40, lineY, 80, 7, 4);
  ctx.fillStyle = '#E88A1A';
  ctx.fill();

  // Daftar poin berupa pil putih terpisah
  const points = (item.points || []).slice(0, 3);
  const n = Math.max(points.length, 1);
  const gap = 12;
  const listTop = lineY + 28;
  const listBottom = 1112;
  const rowH = Math.min(70, Math.floor((listBottom - listTop - gap * (n - 1)) / n));
  const pillX = 60;
  const pillW = W - pillX * 2;

  points.forEach((point, i) => {
    const y = listTop + i * (rowH + gap);

    ctx.save();
    ctx.shadowColor = 'rgba(11, 62, 168, 0.12)';
    ctx.shadowBlur = 22;
    ctx.shadowOffsetY = 8;
    roundRect(ctx, pillX, y, pillW, rowH, rowH / 2);
    ctx.fillStyle = C.white;
    ctx.fill();
    ctx.restore();

    const badgeX = pillX + 38;
    const badgeY = y + rowH / 2;
    ctx.beginPath();
    ctx.arc(badgeX, badgeY, 21, 0, Math.PI * 2);
    ctx.fillStyle = C.navy;
    ctx.fill();
    ctx.fillStyle = C.white;
    ctx.font = '23px "Poppins Bold"';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(i + 1), badgeX, badgeY + 1);

    const textX = badgeX + 21 + 20;
    const maxTextW = pillX + pillW - 44 - textX;
    let fsize = 25;
    ctx.font = `${fsize}px "Poppins SemiBold"`;
    let lines = wrapLines(ctx, point, maxTextW);
    let lh = Math.round(fsize * 1.28);
    while ((lines.length > 2 || lines.length * lh > rowH - 8) && fsize > 19) {
      fsize -= 2;
      lh = Math.round(fsize * 1.28);
      ctx.font = `${fsize}px "Poppins SemiBold"`;
      lines = wrapLines(ctx, point, maxTextW);
    }
    if (lines.length > 2) lines = lines.slice(0, 2);
    const blockH = lines.length * lh;
    ctx.fillStyle = C.ink;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    lines.forEach((line, li) => {
      ctx.fillText(line, textX, y + rowH / 2 - blockH / 2 + lh / 2 + li * lh);
    });
  });

  // Footer dalam kartu navy
  const footX = 60;
  const footW = W - footX * 2;
  const footTop = 1140;
  const footH = 190;
  const fgrad = ctx.createLinearGradient(0, footTop, W, footTop + footH);
  fgrad.addColorStop(0, C.navy);
  fgrad.addColorStop(1, C.deep);
  ctx.save();
  ctx.shadowColor = 'rgba(11, 62, 168, 0.25)';
  ctx.shadowBlur = 26;
  ctx.shadowOffsetY = 10;
  roundRect(ctx, footX, footTop, footW, footH, 36);
  ctx.fillStyle = fgrad;
  ctx.fill();
  ctx.restore();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = C.white;
  ctx.font = '38px "Poppins Bold"';
  ctx.fillText(config.cta, W / 2, footTop + 52);
  ctx.fillStyle = '#F7941D';
  ctx.font = '42px "Poppins ExtraBold"';
  ctx.fillText(config.handle, W / 2, footTop + 104);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.82)';
  ctx.font = '23px "Poppins"';
  ctx.fillText(`${config.tagline} · wa.me/${config.whatsapp}`, W / 2, footTop + 150);

  saveCanvas(canvas, outPath);
}

// Tata letak "Polaroid": latar krem hangat, foto dalam bingkai polaroid miring, footer tanpa pita.
async function renderFeedPolaroid(item, config, outPath, photo) {
  const W = 1080;
  const H = 1350;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#FFF3E0';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(247, 148, 29, 0.14)';
  [[80, 120, 26], [990, 90, 34], [60, 760, 20], [1020, 720, 24], [930, 1010, 16], [120, 1010, 18]].forEach(([x, y, rr]) => {
    ctx.beginPath();
    ctx.arc(x, y, rr, 0, Math.PI * 2);
    ctx.fill();
  });

  // Bingkai polaroid, sedikit miring
  ctx.save();
  ctx.translate(W / 2, 438);
  ctx.rotate(-3.2 * Math.PI / 180);
  ctx.shadowColor = 'rgba(90, 50, 10, 0.28)';
  ctx.shadowBlur = 36;
  ctx.shadowOffsetY = 16;
  roundRect(ctx, -384, -358, 768, 716, 10);
  ctx.fillStyle = C.white;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;

  // Foto di dalam bingkai
  ctx.save();
  roundRect(ctx, -344, -318, 688, 536, 6);
  ctx.clip();
  drawCoverInRect(ctx, photo, -344, -318, 688, 536);
  ctx.restore();

  // Logo kecil di bawah foto
  const logo = await getLogo();
  const lh = 74;
  const lw = (logo.width / logo.height) * lh;
  ctx.drawImage(logo, -lw / 2, 250, lw, lh);

  // Selotip oranye di atas bingkai
  ctx.save();
  ctx.rotate(2.4 * Math.PI / 180);
  roundRect(ctx, -86, -390, 172, 46, 4);
  ctx.fillStyle = 'rgba(247, 148, 29, 0.82)';
  ctx.fill();
  ctx.restore();
  ctx.restore();

  const head = fitText(ctx, item.title, {
    family: 'Poppins ExtraBold',
    sizes: [46, 42, 38, 34],
    maxWidth: 940,
    maxLines: 2,
  });
  const headLH = Math.round(head.size * 1.12);
  const headTop = 836;
  ctx.font = `${head.size}px "Poppins ExtraBold"`;
  ctx.fillStyle = C.navy;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  head.lines.forEach((line, i) => {
    ctx.fillText(line, W / 2, headTop + headLH / 2 + i * headLH);
  });
  const headBottom = headTop + head.lines.length * headLH;

  const lineY = headBottom + 14;
  roundRect(ctx, W / 2 - 40, lineY, 80, 7, 4);
  ctx.fillStyle = C.orange;
  ctx.fill();

  const points = (item.points || []).slice(0, 3);
  const n = Math.max(points.length, 1);
  const gap = 10;
  const listTop = lineY + 32;
  const listBottom = 1130;
  const rowH = Math.min(80, Math.floor((listBottom - listTop - gap * (n - 1)) / n));

  points.forEach((point, i) => {
    const y = listTop + i * (rowH + gap);
    const dotX = 86;
    const dotY = y + rowH / 2;
    ctx.beginPath();
    ctx.arc(dotX, dotY, 9, 0, Math.PI * 2);
    ctx.fillStyle = C.orange;
    ctx.fill();

    const textX = dotX + 26;
    const maxTextW = W - 70 - textX;
    let fsize = 26;
    ctx.font = `${fsize}px "Poppins SemiBold"`;
    let lines = wrapLines(ctx, point, maxTextW);
    let lh = Math.round(fsize * 1.3);
    while ((lines.length > 2 || lines.length * lh > rowH) && fsize > 20) {
      fsize -= 2;
      lh = Math.round(fsize * 1.3);
      ctx.font = `${fsize}px "Poppins SemiBold"`;
      lines = wrapLines(ctx, point, maxTextW);
    }
    if (lines.length > 2) lines = lines.slice(0, 2);
    const blockH = lines.length * lh;
    ctx.fillStyle = C.ink;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    lines.forEach((line, li) => {
      ctx.fillText(line, textX, y + rowH / 2 - blockH / 2 + lh / 2 + li * lh);
    });
  });

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = C.navy;
  ctx.font = '36px "Poppins Bold"';
  ctx.fillText(config.cta, W / 2, 1200);
  ctx.fillStyle = C.orange;
  ctx.font = '44px "Poppins ExtraBold"';
  ctx.fillText(config.handle, W / 2, 1256);
  ctx.fillStyle = 'rgba(22, 38, 74, 0.68)';
  ctx.font = '24px "Poppins"';
  ctx.fillText(`${config.tagline} · wa.me/${config.whatsapp}`, W / 2, 1308);

  saveCanvas(canvas, outPath);
}

// Tata letak "Arab": untuk topik huruf hijaiyah dan ayat Al-Qur'an.
// Teks Arab ditampilkan besar dengan font Amiri di kartu putih, lalu judul Latin dan poin singkat.
async function renderFeedArab(item, config, outPath) {
  const W = 1080;
  const H = 1350;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#EDF2FB';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(11, 62, 168, 0.05)';
  ctx.beginPath();
  ctx.arc(1030, 60, 210, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(247, 148, 29, 0.07)';
  ctx.beginPath();
  ctx.arc(30, 1290, 190, 0, Math.PI * 2);
  ctx.fill();

  await drawLogoBadge(ctx, W, 26, 78, 26, 12);

  drawPill(ctx, item.category || 'Ayat Pilihan', 176, {
    font: '22px "Poppins SemiBold"',
    h: 44,
    padX: 48,
    bg: C.navy,
  });

  const cardX = 56;
  const cardW = W - cardX * 2;
  const innerX = cardX + 52;
  const innerW = cardW - 104;
  const minTop = 212;
  const maxBottom = 1130;
  const padTop = 38;
  const padBottom = 38;

  // 1) Ukur teks Arab
  const arab = fitArabic(ctx, item.arab, {
    family: 'Amiri Bold',
    sizes: [120, 108, 96, 88, 80, 72, 66, 60, 54, 48, 44, 40, 36, 32],
    maxWidth: innerW,
    maxLines: 10,
    maxHeight: 470,
  });
  const arabLH = Math.round(arab.size * 1.5);
  const arabH = arab.lines.length * arabLH;

  // 2) Ukur judul Latin
  const head = fitText(ctx, item.title, {
    family: 'Poppins ExtraBold',
    sizes: [40, 36, 32, 28],
    maxWidth: innerW,
    maxLines: 2,
  });
  const headLH = Math.round(head.size * 1.16);
  const headH = head.lines.length * headLH;
  const noteH = item.arabNote ? 38 : 0;

  const points = (item.points || []).slice(0, 3);
  const gap = 8;
  const rowMax = 74;
  const pointsGapTop = 20;
  const naturalPointsH = points.length ? pointsGapTop + points.length * rowMax + (points.length - 1) * gap : 0;

  // 3) Tinggi kartu mengikuti isi; bila muat, kartu diletakkan di tengah area.
  const naturalH = arabH + 12 + 7 + 26 + headH + noteH + naturalPointsH;
  const areaH = maxBottom - minTop;
  const fitAll = naturalH + padTop + padBottom <= areaH;
  const cardH = fitAll ? naturalH + padTop + padBottom : areaH;
  const cardTop = fitAll ? minTop + Math.floor((areaH - cardH) / 2) : minTop;
  const cardBottom = cardTop + cardH;

  ctx.save();
  ctx.shadowColor = 'rgba(11, 62, 168, 0.14)';
  ctx.shadowBlur = 30;
  ctx.shadowOffsetY = 12;
  roundRect(ctx, cardX, cardTop, cardW, cardH, 40);
  ctx.fillStyle = C.white;
  ctx.fill();
  ctx.restore();

  // Pita oranye lembut di tepi atas kartu
  roundRect(ctx, W / 2 - 42, cardTop - 7, 84, 14, 7);
  ctx.fillStyle = '#E88A1A';
  ctx.fill();

  // Teks Arab
  const arabTop = cardTop + padTop;
  let y = arabTop;
  ctx.fillStyle = C.navy;
  ctx.font = `${arab.size}px "Amiri Bold"`;
  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  arab.lines.forEach((line, i) => {
    ctx.fillText(line, W / 2, y + arabLH / 2 + i * arabLH);
  });
  y += arab.lines.length * arabLH;
  ctx.direction = 'ltr';

  // Garis aksen
  y += 12;
  roundRect(ctx, W / 2 - 40, y, 80, 7, 4);
  ctx.fillStyle = '#E88A1A';
  ctx.fill();
  y += 33;

  // Judul Latin
  ctx.fillStyle = C.navy;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `${head.size}px "Poppins ExtraBold"`;
  head.lines.forEach((line, i) => {
    ctx.fillText(line, W / 2, y + headLH / 2 + i * headLH);
  });
  y += headH;

  if (item.arabNote) {
    ctx.fillStyle = 'rgba(22, 38, 74, 0.62)';
    ctx.font = '24px "Poppins"';
    ctx.fillText(item.arabNote, W / 2, y + 18);
    y += noteH;
  }

  // Poin singkat (bila ruang cukup)
  const listTop = y + pointsGapTop;
  const listBottom = cardBottom - padBottom;
  if (points.length && listBottom - listTop >= 56) {
    const n = fitAll
      ? points.length
      : Math.min(points.length, Math.max(1, Math.floor((listBottom - listTop + gap) / (56 + gap))));
    const shown = points.slice(0, n);
    const rowH = fitAll
      ? rowMax
      : Math.min(rowMax, Math.floor((listBottom - listTop - gap * (shown.length - 1)) / shown.length));
    shown.forEach((point, i) => {
      const ry = listTop + i * (rowH + gap);
      roundRect(ctx, innerX, ry, innerW, rowH, Math.min(22, rowH / 2));
      ctx.fillStyle = '#F4F8FF';
      ctx.fill();

      const badgeX = innerX + 34;
      const badgeY = ry + rowH / 2;
      ctx.beginPath();
      ctx.arc(badgeX, badgeY, 18, 0, Math.PI * 2);
      ctx.fillStyle = '#FCE4C8';
      ctx.fill();
      ctx.fillStyle = '#B05F00';
      ctx.font = '20px "Poppins Bold"';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1), badgeX, badgeY + 1);

      const textX = badgeX + 18 + 18;
      const maxTextW = innerX + innerW - 28 - textX;
      let fsize = 24;
      ctx.font = `${fsize}px "Poppins SemiBold"`;
      let lines = wrapLines(ctx, point, maxTextW);
      let lh = Math.round(fsize * 1.28);
      while ((lines.length > 2 || lines.length * lh > rowH - 6) && fsize > 17) {
        fsize -= 2;
        lh = Math.round(fsize * 1.28);
        ctx.font = `${fsize}px "Poppins SemiBold"`;
        lines = wrapLines(ctx, point, maxTextW);
      }
      if (lines.length > 2) {
        const kept = lines.slice(0, 2);
        kept[1] = kept[1].replace(/[\s,.;:]+$/, '') + '...';
        lines = kept;
      }
      const blockH = lines.length * lh;
      ctx.fillStyle = C.ink;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      lines.forEach((line, li) => {
        ctx.fillText(line, textX, ry + rowH / 2 - blockH / 2 + lh / 2 + li * lh);
      });
    });
  }

  // Footer bersih
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = C.navy;
  ctx.font = '40px "Poppins Bold"';
  ctx.fillText(config.cta, W / 2, 1212);
  ctx.fillStyle = '#E07B0C';
  ctx.font = '44px "Poppins ExtraBold"';
  ctx.fillText(config.handle, W / 2, 1264);
  ctx.fillStyle = 'rgba(22, 38, 74, 0.62)';
  ctx.font = '24px "Poppins"';
  ctx.fillText(`${config.tagline} · wa.me/${config.whatsapp}`, W / 2, 1314);

  saveCanvas(canvas, outPath);
}

async function renderFeed(item, config, outPath, opts = {}) {
  registerFonts();
  if (item.arab) return renderFeedArab(item, config, outPath);
  if (opts.photo) {
    const layout = feedLayoutFor(item.style);
    if (layout === 'bingkai') return renderFeedBingkai(item, config, outPath, opts.photo);
    if (layout === 'kutipan') return renderFeedKutipan(item, config, outPath, opts.photo);
    if (layout === 'navy') return renderFeedNavy(item, config, outPath, opts.photo);
    if (layout === 'lengkung') return renderFeedLengkung(item, config, outPath, opts.photo);
    if (layout === 'polaroid') return renderFeedPolaroid(item, config, outPath, opts.photo);
    return renderFeedPhoto(item, config, outPath, opts.photo);
  }
  const W = 1080;
  const H = 1350;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = 'rgba(11, 62, 168, 0.05)';
  ctx.beginPath();
  ctx.arc(1010, 40, 230, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(247, 148, 29, 0.07)';
  ctx.beginPath();
  ctx.arc(40, 1010, 210, 0, Math.PI * 2);
  ctx.fill();

  const logo = await getLogo();
  const logoH = 148;
  const logoW = (logo.width / logo.height) * logoH;
  ctx.drawImage(logo, (W - logoW) / 2, 44, logoW, logoH);

  drawPill(ctx, item.category || 'Ruang Tartil', 251);

  const headTop = 318;
  const head = fitText(ctx, item.title, {
    family: 'Poppins ExtraBold',
    sizes: [62, 56, 50, 44],
    maxWidth: 900,
    maxLines: 2,
  });
  const headLH = Math.round(head.size * 1.18);
  ctx.fillStyle = C.navy;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  head.lines.forEach((line, i) => {
    ctx.fillText(line, W / 2, headTop + headLH / 2 + i * headLH);
  });
  const headBottom = headTop + head.lines.length * headLH;

  const lineY = headBottom + 22;
  roundRect(ctx, W / 2 - 48, lineY, 96, 8, 4);
  ctx.fillStyle = C.orange;
  ctx.fill();

  const points = (item.points || []).slice(0, 4);
  const n = Math.max(points.length, 1);
  const gap = 20;
  const cardsTop = lineY + 46;
  const cardsBottom = 1086;
  const cardH = Math.min(168, Math.floor((cardsBottom - cardsTop - gap * (n - 1)) / n));
  const totalH = n * cardH + gap * (n - 1);
  const startY = cardsTop + Math.max(0, Math.floor((cardsBottom - cardsTop - totalH) / 2));
  const cardX = 60;
  const cardW = W - cardX * 2;

  points.forEach((point, i) => {
    const y = startY + i * (cardH + gap);

    ctx.save();
    ctx.shadowColor = 'rgba(11, 62, 168, 0.12)';
    ctx.shadowBlur = 26;
    ctx.shadowOffsetY = 10;
    roundRect(ctx, cardX, y, cardW, cardH, 28);
    ctx.fillStyle = C.white;
    ctx.fill();
    ctx.restore();

    const badgeX = cardX + 62;
    const badgeY = y + cardH / 2;
    ctx.beginPath();
    ctx.arc(badgeX, badgeY, 27, 0, Math.PI * 2);
    ctx.fillStyle = C.orange;
    ctx.fill();
    ctx.fillStyle = C.white;
    ctx.font = '30px "Poppins Bold"';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(i + 1), badgeX, badgeY + 1);

    const textX = badgeX + 27 + 28;
    const maxTextW = cardX + cardW - 44 - textX;
    let fsize = 29;
    ctx.font = `${fsize}px "Poppins SemiBold"`;
    let lines = wrapLines(ctx, point, maxTextW);
    while (lines.length > 3 && fsize > 22) {
      fsize -= 2;
      ctx.font = `${fsize}px "Poppins SemiBold"`;
      lines = wrapLines(ctx, point, maxTextW);
    }
    const lh = Math.round(fsize * 1.36);
    const blockH = lines.length * lh;
    ctx.fillStyle = C.ink;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    lines.forEach((line, li) => {
      ctx.fillText(line, textX, y + cardH / 2 - blockH / 2 + lh / 2 + li * lh);
    });
  });

  // Pita bawah
  const bandY = 1118;
  const grad = ctx.createLinearGradient(0, bandY, W, H);
  grad.addColorStop(0, C.navy);
  grad.addColorStop(1, C.deep);
  roundRect(ctx, 0, bandY, W, H - bandY + 60, 46);
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = C.white;
  ctx.font = '42px "Poppins Bold"';
  ctx.fillText(config.cta, W / 2, bandY + 68);

  ctx.fillStyle = C.orange;
  ctx.font = '44px "Poppins ExtraBold"';
  ctx.fillText(config.handle, W / 2, bandY + 128);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.font = '25px "Poppins"';
  ctx.fillText(`${config.tagline} · wa.me/${config.whatsapp}`, W / 2, bandY + 184);

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, canvas.toBuffer('image/png'));
}

// ---------- CERITA / STORY 1080 x 1920 ----------

// Cerita dengan foto latar (Pexels): foto jelas di atas, teks di panel putih.
async function renderStoryPhoto(item, config, outPath, photo) {
  const W = 1080;
  const H = 1920;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');

  const photoH = 740;
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, H);
  drawCoverInRect(ctx, photo, 0, 0, W, photoH);

  ctx.save();
  ctx.shadowColor = 'rgba(11, 62, 168, 0.18)';
  ctx.shadowBlur = 34;
  ctx.shadowOffsetY = -6;
  roundRect(ctx, -60, photoH - 30, W + 120, H - photoH + 140, 56);
  ctx.fillStyle = C.bg;
  ctx.fill();
  ctx.restore();

  await drawLogoBadge(ctx, W, 110, 104, 32, 16);

  drawPill(ctx, item.category || 'Ruang Tartil', 800, { font: '30px "Poppins SemiBold"', h: 64, padX: 78 });

  const headTop = 848;
  const head = fitText(ctx, item.title, {
    family: 'Poppins ExtraBold',
    sizes: [72, 64, 58, 52],
    maxWidth: 920,
    maxLines: 2,
  });
  const headLH = Math.round(head.size * 1.14);
  ctx.fillStyle = C.navy;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  head.lines.forEach((line, i) => {
    ctx.fillText(line, W / 2, headTop + headLH / 2 + i * headLH);
  });
  const headBottom = headTop + head.lines.length * headLH;

  const lineY = headBottom + 22;
  roundRect(ctx, W / 2 - 54, lineY, 108, 10, 5);
  ctx.fillStyle = C.orange;
  ctx.fill();

  const storyText = item.storyText || (item.points && item.points[0]) || '';
  if (storyText) {
    const body = fitText(ctx, storyText, {
      family: 'Poppins SemiBold',
      sizes: [48, 44, 40, 36],
      maxWidth: 800,
      maxLines: 3,
    });
    const blh = Math.round(body.size * 1.36);
    const blockH = body.lines.length * blh;
    const padY = 52;
    const cardH = blockH + padY * 2;
    const regionTop = lineY + 66;
    const regionBottom = 1412;
    const cardY = regionTop + Math.max(0, Math.floor((regionBottom - regionTop - cardH) / 2));

    ctx.save();
    ctx.shadowColor = 'rgba(11, 62, 168, 0.12)';
    ctx.shadowBlur = 30;
    ctx.shadowOffsetY = 10;
    roundRect(ctx, 90, cardY, W - 180, cardH, 40);
    ctx.fillStyle = C.white;
    ctx.fill();
    ctx.restore();

    roundRect(ctx, W / 2 - 42, cardY - 7, 84, 14, 7);
    ctx.fillStyle = C.orange;
    ctx.fill();

    ctx.fillStyle = C.ink;
    ctx.font = `${body.size}px "Poppins SemiBold"`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    body.lines.forEach((line, i) => {
      ctx.fillText(line, W / 2, cardY + padY + blh / 2 + i * blh);
    });
  }

  const bandY = 1470;
  const grad = ctx.createLinearGradient(0, bandY, W, H);
  grad.addColorStop(0, C.navy);
  grad.addColorStop(1, C.deep);
  roundRect(ctx, 0, bandY, W, H - bandY + 80, 60);
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = C.white;
  ctx.font = '40px "Poppins Bold"';
  ctx.fillText('Baca selengkapnya di postingan terbaru', W / 2, bandY + 86);

  ctx.fillStyle = C.orange;
  ctx.font = '58px "Poppins ExtraBold"';
  ctx.fillText(config.handle, W / 2, bandY + 166);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.font = '27px "Poppins"';
  ctx.fillText(`${config.tagline} · wa.me/${config.whatsapp}`, W / 2, bandY + 230);

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, canvas.toBuffer('image/png'));
}

// Cerita untuk topik Arab: teks Arab besar di kartu putih, judul Latin dan kalimat pengingat.
async function renderStoryArab(item, config, outPath) {
  const W = 1080;
  const H = 1920;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(11, 62, 168, 0.05)';
  ctx.beginPath();
  ctx.arc(1030, 120, 300, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(247, 148, 29, 0.14)';
  ctx.lineWidth = 46;
  ctx.beginPath();
  ctx.arc(60, 1180, 240, 0, Math.PI * 2);
  ctx.stroke();

  await drawLogoBadge(ctx, W, 110, 104, 32, 16);

  drawPill(ctx, item.category || 'Ayat Pilihan', 356, {
    font: '28px "Poppins SemiBold"',
    h: 62,
    padX: 74,
    bg: C.navy,
  });

  const cardX = 74;
  const cardW = W - cardX * 2;
  const innerX = cardX + 56;
  const innerW = cardW - 112;
  const minTop = 420;
  const maxBottom = 1392;
  const padTop = 46;
  const padBottom = 46;

  // 1) Ukur teks Arab
  const arab = fitArabic(ctx, item.arab, {
    family: 'Amiri Bold',
    sizes: [104, 96, 88, 80, 72, 66, 60, 54, 48, 44, 40, 36, 32],
    maxWidth: innerW,
    maxLines: 10,
    maxHeight: 560,
  });
  const arabLH = Math.round(arab.size * 1.5);
  const arabH = arab.lines.length * arabLH;

  // 2) Ukur judul Latin
  const head = fitText(ctx, item.title, {
    family: 'Poppins ExtraBold',
    sizes: [52, 46, 40, 36, 32],
    maxWidth: innerW - 20,
    maxLines: 2,
  });
  const headLH = Math.round(head.size * 1.16);
  const headH = head.lines.length * headLH;
  const noteH = item.arabNote ? 44 : 0;

  // 3) Ukur kalimat pengingat
  const storyText = item.storyText || (item.points && item.points[0]) || '';
  let body = null;
  let blh = 0;
  let storyH = 0;
  if (storyText) {
    body = fitText(ctx, storyText, {
      family: 'Poppins SemiBold',
      sizes: [36, 32, 29, 26],
      maxWidth: innerW - 30,
      maxLines: 3,
    });
    blh = Math.round(body.size * 1.34);
    storyH = 26 + body.lines.length * blh;
  }

  // 4) Tinggi kartu mengikuti isi; bila muat, kartu diletakkan di tengah area.
  const naturalH = arabH + 18 + 8 + 26 + headH + noteH + storyH;
  const areaH = maxBottom - minTop;
  const fitAll = naturalH + padTop + padBottom <= areaH;
  const cardH = fitAll ? naturalH + padTop + padBottom : areaH;
  const cardTop = fitAll ? minTop + Math.floor((areaH - cardH) / 2) : minTop;
  const cardBottom = cardTop + cardH;

  ctx.save();
  ctx.shadowColor = 'rgba(11, 62, 168, 0.14)';
  ctx.shadowBlur = 34;
  ctx.shadowOffsetY = 12;
  roundRect(ctx, cardX, cardTop, cardW, cardH, 44);
  ctx.fillStyle = C.white;
  ctx.fill();
  ctx.restore();

  roundRect(ctx, W / 2 - 44, cardTop - 7, 88, 14, 7);
  ctx.fillStyle = '#E88A1A';
  ctx.fill();

  // Teks Arab
  let y = cardTop + padTop;
  ctx.fillStyle = C.navy;
  ctx.font = `${arab.size}px "Amiri Bold"`;
  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  arab.lines.forEach((line, i) => {
    ctx.fillText(line, W / 2, y + arabLH / 2 + i * arabLH);
  });
  y += arab.lines.length * arabLH;
  ctx.direction = 'ltr';

  // Garis aksen
  y += 18;
  roundRect(ctx, W / 2 - 46, y, 92, 8, 4);
  ctx.fillStyle = '#E88A1A';
  ctx.fill();
  y += 34;

  // Judul Latin
  ctx.fillStyle = C.navy;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `${head.size}px "Poppins ExtraBold"`;
  head.lines.forEach((line, i) => {
    ctx.fillText(line, W / 2, y + headLH / 2 + i * headLH);
  });
  y += headH;

  if (item.arabNote) {
    y += 8;
    ctx.fillStyle = 'rgba(22, 38, 74, 0.62)';
    ctx.font = '28px "Poppins"';
    ctx.fillText(item.arabNote, W / 2, y + 17);
    y += 36;
  }

  // Kalimat pengingat
  if (body && storyH) {
    const textTop = y + 26;
    const textBottom = cardBottom - padBottom;
    let lines = body.lines;
    if (lines.length * blh > textBottom - textTop) {
      const maxN = Math.max(1, Math.floor((textBottom - textTop) / blh));
      lines = lines.slice(0, maxN);
    }
    ctx.fillStyle = C.ink;
    ctx.font = `${body.size}px "Poppins SemiBold"`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    lines.forEach((line, i) => {
      ctx.fillText(line, W / 2, textTop + blh / 2 + i * blh);
    });
  }

  // Pita bawah
  const bandY = 1470;
  const grad = ctx.createLinearGradient(0, bandY, W, H);
  grad.addColorStop(0, C.navy);
  grad.addColorStop(1, C.deep);
  roundRect(ctx, 0, bandY, W, H - bandY + 80, 60);
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = C.white;
  ctx.font = '40px "Poppins Bold"';
  ctx.fillText('Baca selengkapnya di postingan terbaru', W / 2, bandY + 86);

  ctx.fillStyle = C.orange;
  ctx.font = '58px "Poppins ExtraBold"';
  ctx.fillText(config.handle, W / 2, bandY + 166);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.font = '27px "Poppins"';
  ctx.fillText(`${config.tagline} · wa.me/${config.whatsapp}`, W / 2, bandY + 230);

  saveCanvas(canvas, outPath);
}

async function renderStory(item, config, outPath, opts = {}) {
  registerFonts();
  if (item.arab) return renderStoryArab(item, config, outPath);
  if (opts.photo) return renderStoryPhoto(item, config, outPath, opts.photo);
  const W = 1080;
  const H = 1920;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');

  // Latar
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = 'rgba(11, 62, 168, 0.05)';
  ctx.beginPath();
  ctx.arc(1030, 120, 300, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(247, 148, 29, 0.14)';
  ctx.lineWidth = 46;
  ctx.beginPath();
  ctx.arc(60, 1180, 240, 0, Math.PI * 2);
  ctx.stroke();

  // Logo (di dalam area aman story)
  const logo = await getLogo();
  const logoH = 176;
  const logoW = (logo.width / logo.height) * logoH;
  ctx.drawImage(logo, (W - logoW) / 2, 150, logoW, logoH);

  // Label kategori
  drawPill(ctx, item.category || 'Ruang Tartil', 400, { font: '30px "Poppins SemiBold"', h: 64, padX: 78 });

  // Judul
  const headTop = 480;
  const head = fitText(ctx, item.title, {
    family: 'Poppins ExtraBold',
    sizes: [88, 78, 68, 60],
    maxWidth: 920,
    maxLines: 3,
  });
  const headLH = Math.round(head.size * 1.12);
  ctx.fillStyle = C.navy;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  head.lines.forEach((line, i) => {
    ctx.fillText(line, W / 2, headTop + headLH / 2 + i * headLH);
  });
  const headBottom = headTop + head.lines.length * headLH;

  // Garis aksen
  const lineY = headBottom + 34;
  roundRect(ctx, W / 2 - 60, lineY, 120, 10, 5);
  ctx.fillStyle = C.orange;
  ctx.fill();

  // Kalimat pengingat (storyText) di dalam kartu putih
  const storyText = item.storyText || (item.points && item.points[0]) || '';
  if (storyText) {
    const body = fitText(ctx, storyText, {
      family: 'Poppins SemiBold',
      sizes: [54, 50, 46, 42],
      maxWidth: 790,
      maxLines: 4,
    });
    const blh = Math.round(body.size * 1.4);
    const blockH = body.lines.length * blh;
    const padY = 74;
    const cardH = blockH + padY * 2;
    const regionTop = lineY + 90;
    const regionBottom = 1380;
    const cardY = regionTop + Math.max(0, Math.floor((regionBottom - regionTop - cardH) / 2));

    ctx.save();
    ctx.shadowColor = 'rgba(11, 62, 168, 0.12)';
    ctx.shadowBlur = 34;
    ctx.shadowOffsetY = 12;
    roundRect(ctx, 90, cardY, W - 180, cardH, 44);
    ctx.fillStyle = C.white;
    ctx.fill();
    ctx.restore();

    // Pita oranye kecil di atas kartu
    roundRect(ctx, W / 2 - 44, cardY - 7, 88, 14, 7);
    ctx.fillStyle = C.orange;
    ctx.fill();

    ctx.fillStyle = C.ink;
    ctx.font = `${body.size}px "Poppins SemiBold"`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    body.lines.forEach((line, i) => {
      ctx.fillText(line, W / 2, cardY + padY + blh / 2 + i * blh);
    });
  }

  // Pita bawah
  const bandY = 1470;
  const grad = ctx.createLinearGradient(0, bandY, W, H);
  grad.addColorStop(0, C.navy);
  grad.addColorStop(1, C.deep);
  roundRect(ctx, 0, bandY, W, H - bandY + 80, 60);
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = C.white;
  ctx.font = '40px "Poppins Bold"';
  ctx.fillText('Baca selengkapnya di postingan terbaru', W / 2, bandY + 86);

  ctx.fillStyle = C.orange;
  ctx.font = '58px "Poppins ExtraBold"';
  ctx.fillText(config.handle, W / 2, bandY + 166);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.font = '27px "Poppins"';
  ctx.fillText(`${config.tagline} · wa.me/${config.whatsapp}`, W / 2, bandY + 230);

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, canvas.toBuffer('image/png'));
}

module.exports = {
  C,
  registerFonts,
  getLogo,
  roundRect,
  wrapLines,
  fitText,
  drawPill,
  renderFeed,
  renderStory,
  drawLogoBadge,
  drawCoverInRect,
};
