// Mode motion: video pendek bergerak (MP4) untuk reel feed dan cerita.
// Gambar tiap frame digambar dengan canvas, lalu dikirim ke ffmpeg untuk jadi MP4.
// ffmpeg sudah tersedia di GitHub Actions (ubuntu-latest).
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { createCanvas } = require('@napi-rs/canvas');
const { C, registerFonts, getLogo, roundRect, wrapLines, fitText, drawPill } = require('./render');

const FPS = 30;
const easeOut = (t) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);

function framesToMp4(drawFrame, frameCount, outPath) {
  return new Promise((resolve, reject) => {
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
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
        '23',
        '-pix_fmt',
        'yuv420p',
        '-r',
        String(FPS),
        '-movflags',
        '+faststart',
        outPath,
      ],
      { stdio: ['pipe', 'inherit', 'pipe'] }
    );
    let errText = '';
    ff.stderr.on('data', (d) => (errText += d.toString()));
    ff.on('error', (err) => {
      reject(new Error(err.code === 'ENOENT' ? 'ffmpeg tidak ditemukan di komputer/GitHub.' : err.message));
    });
    ff.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg gagal (kode ${code}): ${errText.trim()}`));
    });

    (async () => {
      for (let i = 0; i < frameCount; i++) {
        const png = drawFrame(i / FPS);
        if (!ff.stdin.write(png)) {
          await new Promise((r) => ff.stdin.once('drain', r));
        }
      }
      ff.stdin.end();
    })().catch((err) => {
      ff.kill();
      reject(err);
    });
  });
}

function background(ctx, W, H) {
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
}

function drawBottomBand(ctx, W, H, config, heading, bandY, offset, alpha) {
  if (alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  const y = bandY + (1 - offset) * 180;
  const grad = ctx.createLinearGradient(0, y, W, H);
  grad.addColorStop(0, C.navy);
  grad.addColorStop(1, C.deep);
  roundRect(ctx, 0, y, W, H - y + 140, 60);
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = C.white;
  ctx.font = '46px "Poppins Bold"';
  ctx.fillText(heading, W / 2, y + 92);

  ctx.fillStyle = C.orange;
  ctx.font = '62px "Poppins ExtraBold"';
  ctx.fillText(config.handle, W / 2, y + 178);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.font = '28px "Poppins"';
  ctx.fillText(`${config.tagline} · wa.me/${config.whatsapp}`, W / 2, y + 244);
  ctx.restore();
}

function drawCard(ctx, x, y, w, h, alpha) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.shadowColor = 'rgba(11, 62, 168, 0.12)';
  ctx.shadowBlur = 26;
  ctx.shadowOffsetY = 10;
  roundRect(ctx, x, y, w, h, 30);
  ctx.fillStyle = C.white;
  ctx.fill();
  ctx.restore();
}

// ---------- MOTION FEED (Reel) 1080 x 1920 ----------

async function renderMotionFeed(item, config, outPath) {
  registerFonts();
  const W = 1080;
  const H = 1920;
  const logo = await getLogo();
  const points = (item.points || []).slice(0, 4);
  const n = Math.max(points.length, 1);

  // Hitung tata letak (tetap untuk semua frame).
  const headTop = 430;
  const measure = createCanvas(W, H).getContext('2d');
  const head = fitText(measure, item.title, {
    family: 'Poppins ExtraBold',
    sizes: [86, 76, 66, 58],
    maxWidth: 920,
    maxLines: 3,
  });
  const headLH = Math.round(head.size * 1.14);
  const headBottom = headTop + head.lines.length * headLH;
  const lineY = headBottom + 26;

  const cardsTop = lineY + 52;
  const cardsBottom = 1480;
  const gap = 24;
  const cardH = Math.min(240, Math.floor((cardsBottom - cardsTop - gap * (n - 1)) / n));
  const totalH = n * cardH + gap * (n - 1);
  const startY = cardsTop + Math.max(0, Math.floor((cardsBottom - cardsTop - totalH) / 2));
  const cardX = 60;
  const cardW = W - cardX * 2;

  const cardStart = (i) => 0.5 + i * 0.55;
  const cardDur = 0.4;
  const bandStart = cardStart(n) + 0.15;
  const duration = Math.max(5.0, bandStart + 0.4 + 1.0);
  const frameCount = Math.ceil(duration * FPS);

  const logoH = 150;
  const logoW = (logo.width / logo.height) * logoH;

  const drawFrame = (t) => {
    const canvas = createCanvas(W, H);
    const ctx = canvas.getContext('2d');
    background(ctx, W, H);

    // Logo dan label kategori
    ctx.drawImage(logo, (W - logoW) / 2, 110, logoW, logoH);
    const topAlpha = easeOut(t / 0.3);
    ctx.save();
    ctx.globalAlpha = topAlpha;
    drawPill(ctx, item.category || 'Ruang Tartil', 338, { font: '30px "Poppins SemiBold"', h: 64, padX: 78 });
    ctx.restore();

    // Judul masuk dari atas
    const titleP = easeOut(t / 0.5);
    ctx.save();
    ctx.globalAlpha = titleP;
    ctx.fillStyle = C.navy;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `${head.size}px "Poppins ExtraBold"`;
    head.lines.forEach((line, i) => {
      ctx.fillText(line, W / 2, headTop + headLH / 2 + i * headLH - (1 - titleP) * 36);
    });
    roundRect(ctx, W / 2 - 60, lineY, 120, 10, 5);
    ctx.fillStyle = C.orange;
    ctx.fill();
    ctx.restore();

    // Kartu poin muncul satu per satu
    points.forEach((point, i) => {
      const p = easeOut((t - cardStart(i)) / cardDur);
      if (p <= 0) return;
      const y = startY + i * (cardH + gap) + (1 - p) * 44;

      drawCard(ctx, cardX, y, cardW, cardH, p);

      ctx.save();
      ctx.globalAlpha = p;
      const badgeX = cardX + 70;
      const badgeY = y + cardH / 2;
      ctx.beginPath();
      ctx.arc(badgeX, badgeY, 38, 0, Math.PI * 2);
      ctx.fillStyle = C.orange;
      ctx.fill();
      ctx.fillStyle = C.white;
      ctx.font = '42px "Poppins Bold"';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1), badgeX, badgeY + 2);

      const textX = badgeX + 38 + 30;
      const maxTextW = cardX + cardW - 44 - textX;
      let fsize = 36;
      ctx.font = `${fsize}px "Poppins SemiBold"`;
      let lines = wrapLines(ctx, point, maxTextW);
      while (lines.length > 4 && fsize > 26) {
        fsize -= 2;
        ctx.font = `${fsize}px "Poppins SemiBold"`;
        lines = wrapLines(ctx, point, maxTextW);
      }
      const lh = Math.round(fsize * 1.34);
      const blockH = lines.length * lh;
      ctx.fillStyle = C.ink;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      lines.forEach((line, li) => {
        ctx.fillText(line, textX, y + cardH / 2 - blockH / 2 + lh / 2 + li * lh);
      });
      ctx.restore();
    });

    // Pita bawah naik dari bawah
    const bandP = easeOut((t - bandStart) / 0.4);
    drawBottomBand(ctx, W, H, config, config.cta, 1560, bandP, bandP);

    return canvas.toBuffer('image/png');
  };

  await framesToMp4(drawFrame, frameCount, outPath);
  return { duration, frames: frameCount };
}

// ---------- MOTION CERITA (Story) 1080 x 1920 ----------

async function renderMotionStory(item, config, outPath) {
  registerFonts();
  const W = 1080;
  const H = 1920;
  const logo = await getLogo();
  const logoH = 176;
  const logoW = (logo.width / logo.height) * logoH;

  const measure = createCanvas(W, H).getContext('2d');
  const headTop = 480;
  const head = fitText(measure, item.title, {
    family: 'Poppins ExtraBold',
    sizes: [88, 78, 68, 60],
    maxWidth: 920,
    maxLines: 3,
  });
  const headLH = Math.round(head.size * 1.12);
  const headBottom = headTop + head.lines.length * headLH;
  const lineY = headBottom + 34;

  const storyText = item.storyText || (item.points && item.points[0]) || '';
  const body = storyText
    ? fitText(measure, storyText, {
        family: 'Poppins SemiBold',
        sizes: [54, 50, 46, 42],
        maxWidth: 790,
        maxLines: 4,
      })
    : null;
  const blh = body ? Math.round(body.size * 1.4) : 0;
  const padY = 74;
  const cardH = body ? body.lines.length * blh + padY * 2 : 0;
  const regionTop = lineY + 90;
  const regionBottom = 1380;
  const cardY = regionTop + Math.max(0, Math.floor((regionBottom - regionTop - cardH) / 2));

  const duration = 5.0;
  const frameCount = Math.ceil(duration * FPS);

  const drawFrame = (t) => {
    const canvas = createCanvas(W, H);
    const ctx = canvas.getContext('2d');
    background(ctx, W, H);

    ctx.drawImage(logo, (W - logoW) / 2, 150, logoW, logoH);
    const topP = easeOut(t / 0.3);
    ctx.save();
    ctx.globalAlpha = topP;
    drawPill(ctx, item.category || 'Ruang Tartil', 400, { font: '30px "Poppins SemiBold"', h: 64, padX: 78 });
    ctx.restore();

    const titleP = easeOut(t / 0.5);
    ctx.save();
    ctx.globalAlpha = titleP;
    ctx.fillStyle = C.navy;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `${head.size}px "Poppins ExtraBold"`;
    head.lines.forEach((line, i) => {
      ctx.fillText(line, W / 2, headTop + headLH / 2 + i * headLH - (1 - titleP) * 36);
    });
    roundRect(ctx, W / 2 - 60, lineY, 120, 10, 5);
    ctx.fillStyle = C.orange;
    ctx.fill();
    ctx.restore();

    if (body) {
      const cardP = easeOut((t - 0.55) / 0.5);
      if (cardP > 0) {
        const y = cardY + (1 - cardP) * 46;
        ctx.save();
        ctx.globalAlpha = cardP;
        ctx.shadowColor = 'rgba(11, 62, 168, 0.12)';
        ctx.shadowBlur = 34;
        ctx.shadowOffsetY = 12;
        roundRect(ctx, 90, y, W - 180, cardH, 44);
        ctx.fillStyle = C.white;
        ctx.fill();
        ctx.shadowColor = 'transparent';
        ctx.shadowBlur = 0;
        ctx.shadowOffsetY = 0;

        roundRect(ctx, W / 2 - 44, y - 7, 88, 14, 7);
        ctx.fillStyle = C.orange;
        ctx.fill();

        ctx.fillStyle = C.ink;
        ctx.font = `${body.size}px "Poppins SemiBold"`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        body.lines.forEach((line, i) => {
          ctx.fillText(line, W / 2, y + padY + blh / 2 + i * blh);
        });
        ctx.restore();
      }
    }

    const bandP = easeOut((t - 1.15) / 0.45);
    drawBottomBand(ctx, W, H, config, 'Baca selengkapnya di postingan terbaru', 1470, bandP, bandP);

    return canvas.toBuffer('image/png');
  };

  await framesToMp4(drawFrame, frameCount, outPath);
  return { duration, frames: frameCount };
}

module.exports = { renderMotionFeed, renderMotionStory };
