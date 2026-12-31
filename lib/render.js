// Menggambar postingan feed (1080x1350) dan cerita/story (1080x1920) Ruang Tartil.
const fs = require('fs');
const path = require('path');
const { createCanvas, GlobalFonts, loadImage } = require('@napi-rs/canvas');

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

// Feed dengan foto latar (Pexels): foto tampil jelas di bagian atas,
// teks konten di panel putih di bawahnya.
async function renderFeedPhoto(item, config, outPath, photo) {
  const W = 1080;
  const H = 1350;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');

  const photoH = 460;
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, W, H);
  drawCoverInRect(ctx, photo, 0, 0, W, photoH);

  // Panel putih dengan sudut atas membulat
  ctx.save();
  ctx.shadowColor = 'rgba(11, 62, 168, 0.18)';
  ctx.shadowBlur = 30;
  ctx.shadowOffsetY = -6;
  roundRect(ctx, -60, photoH - 30, W + 120, H - photoH + 120, 48);
  ctx.fillStyle = C.bg;
  ctx.fill();
  ctx.restore();

  await drawLogoBadge(ctx, W, 24, 92);

  drawPill(ctx, item.category || 'Ruang Tartil', 520, { font: '26px "Poppins SemiBold"', h: 54, padX: 68 });

  const headTop = 562;
  const head = fitText(ctx, item.title, {
    family: 'Poppins ExtraBold',
    sizes: [56, 50, 44, 40],
    maxWidth: 920,
    maxLines: 2,
  });
  const headLH = Math.round(head.size * 1.16);
  ctx.fillStyle = C.navy;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  head.lines.forEach((line, i) => {
    ctx.fillText(line, W / 2, headTop + headLH / 2 + i * headLH);
  });
  const headBottom = headTop + head.lines.length * headLH;

  const lineY = headBottom + 20;
  roundRect(ctx, W / 2 - 44, lineY, 88, 8, 4);
  ctx.fillStyle = C.orange;
  ctx.fill();

  const points = (item.points || []).slice(0, 4);
  const n = Math.max(points.length, 1);
  const gap = 16;
  const cardsTop = lineY + 34;
  const cardsBottom = 1090;
  const cardH = Math.min(150, Math.floor((cardsBottom - cardsTop - gap * (n - 1)) / n));
  const totalH = n * cardH + gap * (n - 1);
  const startY = cardsTop + Math.max(0, Math.floor((cardsBottom - cardsTop - totalH) / 2));
  const cardX = 60;
  const cardW = W - cardX * 2;

  points.forEach((point, i) => {
    const y = startY + i * (cardH + gap);

    ctx.save();
    ctx.shadowColor = 'rgba(11, 62, 168, 0.12)';
    ctx.shadowBlur = 22;
    ctx.shadowOffsetY = 8;
    roundRect(ctx, cardX, y, cardW, cardH, 24);
    ctx.fillStyle = C.white;
    ctx.fill();
    ctx.restore();

    const r = Math.min(26, Math.max(16, cardH / 2 - 10));
    const badgeX = cardX + 30 + r;
    const badgeY = y + cardH / 2;
    ctx.beginPath();
    ctx.arc(badgeX, badgeY, r, 0, Math.PI * 2);
    ctx.fillStyle = C.orange;
    ctx.fill();
    ctx.fillStyle = C.white;
    ctx.font = `${Math.round(r * 1.15)}px "Poppins Bold"`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(i + 1), badgeX, badgeY + 1);

    const textX = badgeX + r + 22;
    const maxTextW = cardX + cardW - 38 - textX;
    let fsize = 28;
    ctx.font = `${fsize}px "Poppins SemiBold"`;
    let lines = wrapLines(ctx, point, maxTextW);
    let lh = Math.round(fsize * 1.3);
    while ((lines.length > 2 || lines.length * lh > cardH - 14) && fsize > 18) {
      fsize -= 2;
      lh = Math.round(fsize * 1.3);
      ctx.font = `${fsize}px "Poppins SemiBold"`;
      lines = wrapLines(ctx, point, maxTextW);
      if (lines.length > 2) {
        const kept = lines.slice(0, 2);
        kept[1] = kept[1].replace(/[\s,.;:]+$/, '') + '...';
        lines = kept;
      }
    }
    const blockH = lines.length * lh;
    ctx.fillStyle = C.ink;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    lines.forEach((line, li) => {
      ctx.fillText(line, textX, y + cardH / 2 - blockH / 2 + lh / 2 + li * lh);
    });
  });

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

async function renderFeed(item, config, outPath, opts = {}) {
  registerFonts();
  if (opts.photo) return renderFeedPhoto(item, config, outPath, opts.photo);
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

async function renderStory(item, config, outPath, opts = {}) {
  registerFonts();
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
};
