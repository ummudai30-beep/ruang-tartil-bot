// Gambar cerita/story 1080x1920 khusus topik Arab (huruf hijaiyah dan ayat Al-Qur'an).
// Gaya sama dengan feed Arab: tiga tema bergiliran (kartu, malam, krem),
// teks Arab di kotaknya sendiri, lalu judul Latin yang besar, lalu kalimat pengingat.
// Dengan begitu teks Arab tidak rapat dengan tulisan Latin dan judul lebih menonjol.
const fs = require('fs');
const path = require('path');
const { createCanvas } = require('@napi-rs/canvas');
const {
  C,
  registerFonts,
  roundRect,
  wrapLines,
  fitText,
  fitArabic,
  drawPill,
  drawLogoBadge,
} = require('./render');
const { arabPalette, drawBackdrop, drawArabBox } = require('./feed-arab');
const { arabLayoutFor } = require('./style');

const W = 1080;
const H = 1920;

function drawStoryFooter(ctx, config, p) {
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const cta = 'Baca selengkapnya di postingan terbaru';

  if (p.footer === 'band') {
    const bandY = 1508;
    const bandH = 184;
    const grad = ctx.createLinearGradient(0, bandY, W, bandY + bandH);
    grad.addColorStop(0, C.navy);
    grad.addColorStop(1, C.deep);
    ctx.save();
    ctx.shadowColor = 'rgba(11, 62, 168, 0.25)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 10;
    roundRect(ctx, 56, bandY, W - 112, bandH, 44);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = C.white;
    ctx.font = '40px "Poppins Bold"';
    ctx.fillText(cta, W / 2, bandY + 52);
    ctx.fillStyle = C.orange;
    ctx.font = '56px "Poppins ExtraBold"';
    ctx.fillText(config.handle, W / 2, bandY + 108);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.82)';
    ctx.font = '25px "Poppins"';
    ctx.fillText(`${config.tagline} · wa.me/${config.whatsapp}`, W / 2, bandY + 156);
    return;
  }

  ctx.fillStyle = p.dark ? C.white : C.navy;
  ctx.font = '44px "Poppins Bold"';
  ctx.fillText(cta, W / 2, 1580);
  ctx.fillStyle = p.dark ? C.orange : '#E07B0C';
  ctx.font = '60px "Poppins ExtraBold"';
  ctx.fillText(config.handle, W / 2, 1642);
  ctx.fillStyle = p.dark ? 'rgba(255, 255, 255, 0.82)' : 'rgba(22, 38, 74, 0.62)';
  ctx.font = '26px "Poppins"';
  ctx.fillText(`${config.tagline} · wa.me/${config.whatsapp}`, W / 2, 1698);
}

async function renderArabicStory(item, config, outPath, layout) {
  registerFonts();
  const p = arabPalette(layout);
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');

  drawBackdrop(ctx, p, H);
  await drawLogoBadge(ctx, W, 100, 100, 30, 14);
  drawPill(ctx, item.category || 'Ayat Pilihan', 336, {
    font: '26px "Poppins SemiBold"',
    h: 58,
    padX: 72,
    bg: p.pillBg,
    fg: p.pillFg,
  });

  const areaTop = 404;
  const areaBottom = 1432;
  const areaH = areaBottom - areaTop;
  const cardX = 56;
  const cardW = W - cardX * 2;
  const innerW = cardW - 112;
  const padTop = 44;
  const padBottom = 38;

  // 1) Ukur judul Latin besar.
  const head = fitText(ctx, item.title, {
    family: 'Poppins ExtraBold',
    sizes: [80, 72, 64, 56, 50, 44],
    maxWidth: 940,
    maxLines: 2,
  });
  const headLH = Math.round(head.size * 1.14);
  const headH = head.lines.length * headLH;

  // 2) Ukur kalimat pengingat (satu kalimat, paling banyak 3 baris).
  const storyText = item.storyText || (item.points && item.points[0]) || '';
  const bodyPad = 34;
  const bodyMaxW = cardW - 112 - 12;
  let body = null;
  let blh = 0;
  let bodyCardH = 0;
  if (storyText) {
    for (const size of [44, 40, 36, 32, 28]) {
      ctx.font = `${size}px "Poppins SemiBold"`;
      const lines = wrapLines(ctx, storyText, bodyMaxW);
      const lh = Math.round(size * 1.34);
      const cardH = lines.length * lh + bodyPad * 2;
      if (lines.length <= 3 && cardH <= 200) {
        body = { size, lines };
        blh = lh;
        bodyCardH = cardH;
        break;
      }
    }
    if (!body) {
      body = fitText(ctx, storyText, {
        family: 'Poppins SemiBold',
        sizes: [32, 28],
        maxWidth: bodyMaxW,
        maxLines: 3,
      });
      blh = Math.round(body.size * 1.34);
      bodyCardH = body.lines.length * blh + bodyPad * 2;
    }
  }

  // 3) Sisa ruang untuk kotak teks Arab, dipisah jelas dari judul Latin.
  const gapArabHead = 36;
  const gapHeadLine = 16;
  const lineH = 8;
  const notePart = item.arabNote ? 18 + 30 : 0;
  const bodyPart = bodyCardH ? 24 + bodyCardH : 0;
  const extraGaps = gapArabHead + gapHeadLine + lineH + notePart + bodyPart;
  const arabBudget = Math.max(220, Math.min(560, areaH - extraGaps - headH - padTop - padBottom));

  // Huruf tunggal (mis. "بَ") diperbesar supaya jelas di cerita.
  const arabFlat = String(item.arab || '').replace(/\s+/g, '');
  const singleLetter = arabFlat.length > 0 && arabFlat.length <= 3 && !String(item.arab || '').includes('\n');
  const lhFactor = singleLetter ? 1.4 : 1.5;
  const arab = fitArabic(ctx, item.arab, {
    family: 'Amiri Bold',
    sizes: singleLetter
      ? [400, 360, 320, 280, 240, 210, 180, 150, 124, 108, 100, 92, 84, 76, 70, 64, 58, 52, 48, 44, 40, 36]
      : [116, 108, 100, 92, 84, 76, 70, 64, 58, 52, 48, 44, 40, 36],
    maxWidth: innerW,
    maxLines: 8,
    maxHeight: arabBudget,
    lineHeight: lhFactor,
  });
  const arabLH = Math.round(arab.size * lhFactor);
  const arabH = arab.lines.length * arabLH;
  const cardH = Math.max(180, arabH + padTop + padBottom);

  // Kelompok konten diletakkan di tengah area bila semuanya muat.
  const naturalH = cardH + extraGaps + headH + bodyCardH;
  const startY = naturalH <= areaH ? areaTop + Math.floor((areaH - naturalH) / 2) : areaTop;

  // Kotak teks Arab (hanya Arab, tanpa tulisan Latin).
  drawArabBox(ctx, cardX, startY, cardW, cardH, p);
  let y = startY + padTop + Math.max(0, Math.floor((cardH - padTop - padBottom - arabH) / 2));
  ctx.fillStyle = p.arabText;
  ctx.font = `${arab.size}px "Amiri Bold"`;
  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (singleLetter) {
    // Tengahkan huruf tunggal memakai tinggi huruf sebenarnya (termasuk harakat).
    const m = ctx.measureText(item.arab);
    const baseY = startY + cardH / 2 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2;
    ctx.fillText(item.arab, W / 2, baseY);
  } else {
    arab.lines.forEach((line, i) => {
      ctx.fillText(line, W / 2, y + arabLH / 2 + i * arabLH);
    });
  }
  ctx.direction = 'ltr';

  // Judul Latin besar.
  y = startY + cardH + gapArabHead;
  ctx.fillStyle = p.text;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `${head.size}px "Poppins ExtraBold"`;
  head.lines.forEach((line, i) => {
    ctx.fillText(line, W / 2, y + headLH / 2 + i * headLH);
  });
  y += headH + gapHeadLine;

  // Garis aksen.
  roundRect(ctx, W / 2 - 46, y, 92, lineH, 4);
  ctx.fillStyle = p.accent;
  ctx.fill();
  y += lineH;

  if (item.arabNote) {
    y += 18;
    ctx.fillStyle = p.sub;
    ctx.font = '28px "Poppins"';
    ctx.fillText(item.arabNote, W / 2, y + 15);
    y += 30;
  }

  // Kalimat pengingat.
  if (body) {
    y += 24;
    const bodyX = cardX + 28;
    const bodyW = W - bodyX * 2;
    if (p.pointBox) {
      ctx.save();
      if (p.pointShadow) {
        ctx.shadowColor = p.pointShadow;
        ctx.shadowBlur = 26;
        ctx.shadowOffsetY = 10;
      }
      roundRect(ctx, bodyX, y, bodyW, bodyCardH, 32);
      ctx.fillStyle = p.pointBox;
      ctx.fill();
      ctx.restore();
      if (p.pointStroke) {
        roundRect(ctx, bodyX, y, bodyW, bodyCardH, 32);
        ctx.strokeStyle = p.pointStroke;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
    const blockH = body.lines.length * blh;
    const textTop = y + Math.max(bodyPad, Math.floor((bodyCardH - blockH) / 2));
    ctx.fillStyle = p.pointText;
    ctx.font = `${body.size}px "Poppins SemiBold"`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    body.lines.forEach((line, i) => {
      ctx.fillText(line, W / 2, textTop + blh / 2 + i * blh);
    });
  }

  drawStoryFooter(ctx, config, p);

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, canvas.toBuffer('image/png'));
}

async function renderStoryArab(item, config, outPath, layoutOverride) {
  const layout = layoutOverride || arabLayoutFor(item.style);
  return renderArabicStory(item, config, outPath, layout);
}

module.exports = { renderStoryArab };
