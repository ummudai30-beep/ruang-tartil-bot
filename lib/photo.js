// Mengolah foto kiriman pengguna (poster/desain jadi) menjadi bahan postingan:
// feed 1080x1080, slide carousel 1080x1350, dan cerita 1080x1920.
// Gambar asli tidak dipotong; sisa ruang diisi latar dari gambar itu sendiri
// yang digelapkan.
const fs = require('fs');
const path = require('path');
const { createCanvas, loadImage } = require('@napi-rs/canvas');

function drawCover(ctx, img, x, y, w, h) {
  const scale = Math.max(w / img.width, h / img.height);
  const dw = img.width * scale;
  const dh = img.height * scale;
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
}

function drawContain(ctx, img, cx, cy, maxW, maxH) {
  const scale = Math.min(maxW / img.width, maxH / img.height);
  const dw = img.width * scale;
  const dh = img.height * scale;
  const dx = cx - dw / 2;
  const dy = cy - dh / 2;
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
  ctx.shadowBlur = 40;
  ctx.shadowOffsetY = 14;
  ctx.drawImage(img, dx, dy, dw, dh);
  ctx.restore();
  return { x: dx, y: dy, w: dw, h: dh };
}

// Gambar dengan latar gelap dari gambar itu sendiri, lalu gambar asli di tengah.
async function renderContained(srcPath, outPath, W, H, centerY) {
  const img = await loadImage(srcPath);
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#06194A';
  ctx.fillRect(0, 0, W, H);
  drawCover(ctx, img, 0, 0, W, H);
  ctx.fillStyle = 'rgba(6, 25, 74, 0.62)';
  ctx.fillRect(0, 0, W, H);
  drawContain(ctx, img, W / 2, centerY, W, H);

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, canvas.toBuffer('image/png'));
}

async function renderPhotoFeed(srcPath, outPath) {
  await renderContained(srcPath, outPath, 1080, 1080, 540);
}

// Slide carousel: 1080x1350, gambar asli di tengah tanpa dipotong.
async function renderPhotoSlide(srcPath, outPath) {
  await renderContained(srcPath, outPath, 1080, 1350, 675);
}

async function renderPhotoStory(srcPath, outPath) {
  const img = await loadImage(srcPath);
  const W = 1080;
  const H = 1920;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#06194A';
  ctx.fillRect(0, 0, W, H);
  drawCover(ctx, img, 0, 0, W, H);
  ctx.fillStyle = 'rgba(6, 25, 74, 0.66)';
  ctx.fillRect(0, 0, W, H);
  // Area aman story: atas 250 px, bawah 250 px. Tengah gambar di y = 900.
  drawContain(ctx, img, W / 2, 900, W, 1240);

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, canvas.toBuffer('image/png'));
}

async function renderPhotoPost(srcPath, { feedPath, storyPath }) {
  if (!fs.existsSync(srcPath)) throw new Error(`Foto kiriman tidak ditemukan: ${srcPath}`);
  await renderPhotoFeed(srcPath, feedPath);
  await renderPhotoStory(srcPath, storyPath);
}

module.exports = { renderPhotoPost, renderPhotoFeed, renderPhotoSlide, renderPhotoStory };
