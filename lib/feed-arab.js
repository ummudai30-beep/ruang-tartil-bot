// Gambar feed 1080x1350 khusus topik Arab (huruf hijaiyah dan ayat Al-Qur'an).
// Tiga tata letak bergiliran mengikuti gaya tulisan: kartu, malam, krem.
// Susunan semua tata letak sama: teks Arab di kotaknya sendiri, lalu judul Latin
// yang besar, lalu poin ringkas. Dengan begitu teks Arab tidak rapat dengan Latin.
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
const { arabLayoutFor } = require('./style');

const W = 1080;
const H = 1350;

function arabPalette(theme) {
  if (theme === 'malam') {
    return {
      bg: 'malam',
      dark: true,
      text: C.white,
      sub: 'rgba(255, 255, 255, 0.78)',
      accent: C.orange,
      pillBg: C.orange,
      pillFg: C.white,
      arabBox: 'rgba(255, 255, 255, 0.12)',
      arabStroke: 'rgba(255, 255, 255, 0.22)',
      arabShadow: null,
      arabRibbon: null,
      arabText: C.white,
      pointBox: 'rgba(255, 255, 255, 0.12)',
      pointStroke: 'rgba(255, 255, 255, 0.20)',
      pointShadow: null,
      pointDivider: null,
      pointText: C.white,
      badgeBg: C.orange,
      badgeFg: C.white,
      footer: 'plain-dark',
    };
  }
  if (theme === 'krem') {
    return {
      bg: 'krem',
      dark: false,
      text: C.navy,
      sub: 'rgba(22, 38, 74, 0.62)',
      accent: '#E88A1A',
      pillBg: C.navy,
      pillFg: C.white,
      arabBox: C.white,
      arabStroke: C.navy,
      arabShadow: 'rgba(120, 70, 10, 0.20)',
      arabRibbon: '#E88A1A',
      arabText: C.navy,
      pointBox: null,
      pointStroke: null,
      pointShadow: null,
      pointDivider: 'rgba(11, 62, 168, 0.12)',
      pointText: C.ink,
      badgeBg: C.navy,
      badgeFg: C.white,
      footer: 'band',
    };
  }
  return {
    bg: 'kartu',
    dark: false,
    text: C.navy,
    sub: 'rgba(22, 38, 74, 0.62)',
    accent: '#E88A1A',
    pillBg: C.navy,
    pillFg: C.white,
    arabBox: C.white,
    arabStroke: null,
    arabShadow: 'rgba(11, 62, 168, 0.14)',
    arabRibbon: '#E88A1A',
    arabText: C.navy,
    pointBox: C.white,
    pointStroke: null,
    pointShadow: 'rgba(11, 62, 168, 0.10)',
    pointDivider: null,
    pointText: C.ink,
    badgeBg: '#FCE4C8',
    badgeFg: '#B05F00',
    footer: 'plain-light',
  };
}

function drawBackdrop(ctx, p, height = H) {
  ctx.fillStyle = '#EDF2FB';
  if (p.bg === 'malam') {
    const grad = ctx.createLinearGradient(0, 0, W, height);
    grad.addColorStop(0, C.navy);
    grad.addColorStop(1, C.deep);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, height);
    ctx.fillStyle = 'rgba(247, 148, 29, 0.16)';
    ctx.beginPath();
    ctx.arc(1040, 70, 230, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(20, height - 60, 190, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)';
    ctx.lineWidth = 42;
    ctx.beginPath();
    ctx.arc(980, height - 530, 280, 0, Math.PI * 2);
    ctx.stroke();
    return;
  }
  if (p.bg === 'krem') {
    ctx.fillStyle = '#FFF3E0';
    ctx.fillRect(0, 0, W, height);
    ctx.fillStyle = 'rgba(247, 148, 29, 0.16)';
    [[80, 120, 26], [990, 90, 34], [60, 760, 20], [1020, 720, 24], [930, height - 340, 16], [120, height - 340, 18]].forEach(([x, y, rr]) => {
      ctx.beginPath();
      ctx.arc(x, y, rr, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.strokeStyle = 'rgba(11, 62, 168, 0.08)';
    ctx.lineWidth = 40;
    ctx.beginPath();
    ctx.arc(1010, height - 100, 230, 0, Math.PI * 2);
    ctx.stroke();
    return;
  }
  ctx.fillStyle = '#EDF2FB';
  ctx.fillRect(0, 0, W, height);
  ctx.fillStyle = 'rgba(11, 62, 168, 0.05)';
  ctx.beginPath();
  ctx.arc(1030, 60, 210, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = 'rgba(247, 148, 29, 0.07)';
  ctx.beginPath();
  ctx.arc(30, height - 60, 190, 0, Math.PI * 2);
  ctx.fill();
}

function drawArabBox(ctx, x, y, w, h, p) {
  ctx.save();
  if (p.arabShadow) {
    ctx.shadowColor = p.arabShadow;
    ctx.shadowBlur = 30;
    ctx.shadowOffsetY = 12;
  } else {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.22)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 10;
  }
  roundRect(ctx, x, y, w, h, 38);
  ctx.fillStyle = p.arabBox;
  ctx.fill();
  ctx.restore();

  if (p.arabStroke === C.navy) {
    // Gaya krem: bingkai navy dengan garis oranye di dalam
    roundRect(ctx, x + 12, y + 12, w - 24, h - 24, 28);
    ctx.strokeStyle = C.navy;
    ctx.lineWidth = 5;
    ctx.stroke();
    roundRect(ctx, x + 24, y + 24, w - 48, h - 48, 20);
    ctx.strokeStyle = 'rgba(247, 148, 29, 0.70)';
    ctx.lineWidth = 2;
    ctx.stroke();
  } else if (p.arabStroke) {
    roundRect(ctx, x, y, w, h, 38);
    ctx.strokeStyle = p.arabStroke;
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  if (p.arabRibbon) {
    roundRect(ctx, W / 2 - 42, y - 7, 84, 14, 7);
    ctx.fillStyle = p.arabRibbon;
    ctx.fill();
  }
}

function drawFooter(ctx, config, p) {
  if (p.footer === 'band') {
    const bandY = 1164;
    const bandH = 152;
    const grad = ctx.createLinearGradient(0, bandY, W, bandY + bandH);
    grad.addColorStop(0, C.navy);
    grad.addColorStop(1, C.deep);
    ctx.save();
    ctx.shadowColor = 'rgba(11, 62, 168, 0.25)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 10;
    roundRect(ctx, 56, bandY, W - 112, bandH, 36);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.restore();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = C.white;
    ctx.font = '36px "Poppins Bold"';
    ctx.fillText(config.cta, W / 2, bandY + 44);
    ctx.fillStyle = C.orange;
    ctx.font = '42px "Poppins ExtraBold"';
    ctx.fillText(config.handle, W / 2, bandY + 90);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.82)';
    ctx.font = '22px "Poppins"';
    ctx.fillText(`${config.tagline} · wa.me/${config.whatsapp}`, W / 2, bandY + 128);
    return;
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = p.dark ? C.white : C.navy;
  ctx.font = '40px "Poppins Bold"';
  ctx.fillText(config.cta, W / 2, 1212);
  ctx.fillStyle = p.dark ? C.orange : '#E07B0C';
  ctx.font = '44px "Poppins ExtraBold"';
  ctx.fillText(config.handle, W / 2, 1264);
  ctx.fillStyle = p.dark ? 'rgba(255, 255, 255, 0.82)' : 'rgba(22, 38, 74, 0.62)';
  ctx.font = '24px "Poppins"';
  ctx.fillText(`${config.tagline} · wa.me/${config.whatsapp}`, W / 2, 1314);
}

async function renderArabicFeed(item, config, outPath, layout) {
  registerFonts();
  const p = arabPalette(layout);
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');

  drawBackdrop(ctx, p);
  await drawLogoBadge(ctx, W, 26, 78, 26, 12);
  drawPill(ctx, item.category || 'Ayat Pilihan', 166, {
    font: '22px "Poppins SemiBold"',
    h: 42,
    padX: 46,
    bg: p.pillBg,
    fg: p.pillFg,
  });

  // 1) Kotak teks Arab saja, tanpa tulisan Latin di dalamnya.
  const cardX = 56;
  const cardW = W - cardX * 2;
  const innerW = cardW - 112;
  const arabTop = 200;
  const padTop = 48;
  const padBottom = 38;
  const maxCardH = 430;

  // Huruf tunggal (mis. "بَ") diperbesar jauh lebih besar supaya jelas dan
  // tidak menyisakan ruang kosong di kartu.
  const arabFlat = String(item.arab || '').replace(/\s+/g, '');
  const singleLetter = arabFlat.length > 0 && arabFlat.length <= 3 && !String(item.arab || '').includes('\n');
  const lhFactor = singleLetter ? 1.4 : 1.5;
  const arab = fitArabic(ctx, item.arab, {
    family: 'Amiri Bold',
    sizes: singleLetter
      ? [240, 220, 200, 180, 160, 140, 120, 104, 96, 88, 80, 72, 66, 60, 54, 48, 44, 40, 36, 32]
      : [116, 104, 96, 88, 80, 72, 66, 60, 54, 48, 44, 40, 36, 32],
    maxWidth: innerW,
    maxLines: 6,
    maxHeight: maxCardH - padTop - padBottom,
    lineHeight: lhFactor,
  });
  const arabLH = Math.round(arab.size * lhFactor);
  const arabH = arab.lines.length * arabLH;
  const cardH = Math.max(180, Math.min(maxCardH, arabH + padTop + padBottom));
  const cardBottom = arabTop + cardH;

  drawArabBox(ctx, cardX, arabTop, cardW, cardH, p);

  let y = arabTop + padTop + Math.max(0, Math.floor((cardH - padTop - padBottom - arabH) / 2));
  ctx.fillStyle = p.arabText;
  ctx.font = `${arab.size}px "Amiri Bold"`;
  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (singleLetter) {
    // Tengahkan huruf tunggal memakai tinggi huruf sebenarnya (termasuk harakat)
    // supaya tidak menempel ke tepi kartu.
    const m = ctx.measureText(item.arab);
    const baseY = arabTop + cardH / 2 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2;
    ctx.fillText(item.arab, W / 2, baseY);
  } else {
    arab.lines.forEach((line, i) => {
      ctx.fillText(line, W / 2, y + arabLH / 2 + i * arabLH);
    });
  }
  ctx.direction = 'ltr';

  // 2) Judul Latin besar, terpisah jelas dari kotak teks Arab.
  let ty = cardBottom + 32;
  const head = fitText(ctx, item.title, {
    family: 'Poppins ExtraBold',
    sizes: [64, 58, 52, 46, 40],
    maxWidth: 940,
    maxLines: 2,
  });
  const headLH = Math.round(head.size * 1.12);
  const headH = head.lines.length * headLH;
  ctx.fillStyle = p.text;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `${head.size}px "Poppins ExtraBold"`;
  head.lines.forEach((line, i) => {
    ctx.fillText(line, W / 2, ty + headLH / 2 + i * headLH);
  });
  ty += headH;

  // Garis aksen
  ty += 16;
  roundRect(ctx, W / 2 - 46, ty, 92, 8, 4);
  ctx.fillStyle = p.accent;
  ctx.fill();
  ty += 8;

  if (item.arabNote) {
    ty += 26;
    ctx.fillStyle = p.sub;
    ctx.font = '26px "Poppins"';
    ctx.fillText(item.arabNote, W / 2, ty);
    ty += 14;
  }

  // 3) Poin ringkas di bagian bawah.
  const points = (item.points || []).slice(0, 3);
  const gap = 10;
  const listTop = ty + 24;
  const listBottom = p.footer === 'band' ? 1128 : 1130;
  if (points.length && listBottom - listTop >= 54) {
    const n = Math.min(points.length, Math.max(1, Math.floor((listBottom - listTop + gap) / (54 + gap))));
    const shown = points.slice(0, n);
    const rowH = Math.min(82, Math.floor((listBottom - listTop - gap * (shown.length - 1)) / shown.length));
    shown.forEach((point, i) => {
      const ry = listTop + i * (rowH + gap);

      if (p.pointBox) {
        ctx.save();
        if (p.pointShadow) {
          ctx.shadowColor = p.pointShadow;
          ctx.shadowBlur = 22;
          ctx.shadowOffsetY = 8;
        }
        roundRect(ctx, cardX, ry, cardW, rowH, Math.min(24, rowH / 2));
        ctx.fillStyle = p.pointBox;
        ctx.fill();
        ctx.restore();
        if (p.pointStroke) {
          roundRect(ctx, cardX, ry, cardW, rowH, Math.min(24, rowH / 2));
          ctx.strokeStyle = p.pointStroke;
          ctx.lineWidth = 2;
          ctx.stroke();
        }
      } else if (i > 0) {
        ctx.fillStyle = p.pointDivider;
        ctx.fillRect(cardX + 8, ry - gap / 2 - 1, cardW - 16, 2);
      }

      const badgeX = cardX + 44;
      const badgeY = ry + rowH / 2;
      ctx.beginPath();
      ctx.arc(badgeX, badgeY, 20, 0, Math.PI * 2);
      ctx.fillStyle = p.badgeBg;
      ctx.fill();
      ctx.fillStyle = p.badgeFg;
      ctx.font = '22px "Poppins Bold"';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1), badgeX, badgeY + 1);

      const textX = badgeX + 20 + 18;
      const maxTextW = cardX + cardW - 28 - textX;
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
      ctx.fillStyle = p.pointText;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      lines.forEach((line, li) => {
        ctx.fillText(line, textX, ry + rowH / 2 - blockH / 2 + lh / 2 + li * lh);
      });
    });
  }

  drawFooter(ctx, config, p);

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, canvas.toBuffer('image/png'));
}

async function renderFeedArab(item, config, outPath, layoutOverride) {
  const layout = layoutOverride || arabLayoutFor(item.style);
  return renderArabicFeed(item, config, outPath, layout);
}

module.exports = { renderFeedArab, arabPalette, drawBackdrop, drawArabBox };
