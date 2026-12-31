// Mode carousel: satu postingan feed berisi beberapa slide.
// Slide 1 = sampul, slide 2..n = satu poin per slide, slide terakhir = penutup.
// Ukuran tiap slide 1080x1350.
const fs = require('fs');
const path = require('path');
const { createCanvas } = require('@napi-rs/canvas');
const { C, registerFonts, getLogo, roundRect, wrapLines, fitText, drawPill, drawLogoBadge, drawCoverInRect } = require('./render');
const { carouselThemeFor } = require('./style');

function background(ctx, W, H) {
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
}

async function drawLogo(ctx, W, top, h) {
  const logo = await getLogo();
  const w = (logo.width / logo.height) * h;
  ctx.drawImage(logo, (W - w) / 2, top, w, h);
}

function drawBand(ctx, W, H, config, heading, bandY = 1120) {
  const grad = ctx.createLinearGradient(0, bandY, W, H);
  grad.addColorStop(0, C.navy);
  grad.addColorStop(1, C.deep);
  roundRect(ctx, 0, bandY, W, H - bandY + 60, 46);
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = C.white;
  ctx.font = '40px "Poppins Bold"';
  ctx.fillText(heading, W / 2, bandY + 68);

  ctx.fillStyle = C.orange;
  ctx.font = '44px "Poppins ExtraBold"';
  ctx.fillText(config.handle, W / 2, bandY + 128);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
  ctx.font = '25px "Poppins"';
  ctx.fillText(`${config.tagline} · wa.me/${config.whatsapp}`, W / 2, bandY + 184);
}

async function drawCover(item, config, ctx, W, H) {
  background(ctx, W, H);
  await drawLogo(ctx, W, 46, 130);
  drawPill(ctx, item.category || 'Ruang Tartil', 232);

  const points = item.points || [];
  const headTop = 300;
  const head = fitText(ctx, item.title, {
    family: 'Poppins ExtraBold',
    sizes: [80, 70, 62, 54],
    maxWidth: 920,
    maxLines: 3,
  });
  const headLH = Math.round(head.size * 1.16);
  ctx.fillStyle = C.navy;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  head.lines.forEach((line, i) => {
    ctx.fillText(line, W / 2, headTop + headLH / 2 + i * headLH);
  });
  const headBottom = headTop + head.lines.length * headLH;

  const lineY = headBottom + 26;
  roundRect(ctx, W / 2 - 48, lineY, 96, 8, 4);
  ctx.fillStyle = C.orange;
  ctx.fill();

  ctx.fillStyle = C.ink;
  ctx.font = '32px "Poppins SemiBold"';
  ctx.fillText(`${points.length} poin singkat di slide berikutnya`, W / 2, lineY + 74);

  // Daftar isi singkat di kartu putih
  const cardX = 84;
  const cardW = W - cardX * 2;
  const listTop = lineY + 126;
  const avail = 1076 - listTop;
  if (avail >= 150 && points.length) {
    const options = [
      [28, 2],
      [26, 2],
      [26, 1],
      [24, 1],
    ];
    let chosen = null;
    for (const [fs, maxLines] of options) {
      ctx.font = `${fs}px "Poppins SemiBold"`;
      const linesList = points.map((p) => {
        let lines = wrapLines(ctx, p, cardW - 140);
        if (lines.length > maxLines) {
          lines = lines.slice(0, maxLines);
          lines[maxLines - 1] = lines[maxLines - 1].replace(/[\s,.;:]+$/, '') + '...';
        }
        return lines;
      });
      const lh = Math.round(fs * 1.32);
      const padRow = Math.max(10, Math.round((56 - lh) / 2) + 6);
      const rowsH = linesList.reduce((s, lines) => s + lines.length * lh + padRow * 2, 0);
      const gapRow = 12;
      const total = rowsH + gapRow * (linesList.length - 1) + 56;
      if (total <= avail || !chosen) {
        chosen = { fs, linesList, lh, padRow, gapRow, total };
        if (total <= avail) break;
      }
    }

    const { fs, linesList, lh, padRow, gapRow, total } = chosen;
    const cardH = Math.min(total, avail);
    ctx.save();
    ctx.shadowColor = 'rgba(11, 62, 168, 0.12)';
    ctx.shadowBlur = 26;
    ctx.shadowOffsetY = 10;
    roundRect(ctx, cardX, listTop, cardW, cardH, 30);
    ctx.fillStyle = C.white;
    ctx.fill();
    ctx.restore();

    let y = listTop + 28;
    linesList.forEach((lines, i) => {
      const rowH = lines.length * lh + padRow * 2;
      if (y + rowH > listTop + cardH - 8) return;
      const badgeX = cardX + 48;
      const badgeY = y + rowH / 2;
      ctx.beginPath();
      ctx.arc(badgeX, badgeY, 23, 0, Math.PI * 2);
      ctx.fillStyle = C.orange;
      ctx.fill();
      ctx.fillStyle = C.white;
      ctx.font = '25px "Poppins Bold"';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1), badgeX, badgeY + 1);

      ctx.fillStyle = C.ink;
      ctx.font = `${fs}px "Poppins SemiBold"`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      lines.forEach((line, li) => {
        ctx.fillText(line, cardX + 92, y + padRow + lh / 2 + li * lh);
      });
      y += rowH + gapRow;
    });
  }

  drawBand(ctx, W, H, config, config.cta, 1120);
}

async function drawPoint(item, config, ctx, W, H, point, index, total) {
  background(ctx, W, H);
  await drawLogo(ctx, W, 40, 96);
  drawPill(ctx, `Poin ${index} dari ${total}`, 204);

  // Nomor besar
  const badgeY = 396;
  ctx.beginPath();
  ctx.arc(W / 2, badgeY, 78, 0, Math.PI * 2);
  ctx.fillStyle = C.orange;
  ctx.fill();
  ctx.fillStyle = C.white;
  ctx.font = '88px "Poppins ExtraBold"';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(index), W / 2, badgeY + 4);

  // Teks poin
  const body = fitText(ctx, point, {
    family: 'Poppins Bold',
    sizes: [62, 56, 50, 44, 40],
    maxWidth: 880,
    maxLines: 6,
  });
  const lh = Math.round(body.size * 1.3);
  const blockH = body.lines.length * lh;
  const regionTop = 520;
  const regionBottom = 1040;
  const startY = regionTop + Math.max(0, (regionBottom - regionTop - blockH) / 2);
  ctx.fillStyle = C.ink;
  ctx.font = `${body.size}px "Poppins Bold"`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  body.lines.forEach((line, i) => {
    ctx.fillText(line, W / 2, startY + lh / 2 + i * lh);
  });

  const heading = index < total ? 'Lanjut ke slide berikutnya' : 'Simpan postingan ini';
  drawBand(ctx, W, H, config, heading, 1120);
}

async function drawClosing(item, config, ctx, W, H) {
  background(ctx, W, H);
  await drawLogo(ctx, W, 46, 130);
  drawPill(ctx, config.handle, 232);

  const headTop = 306;
  const head = fitText(ctx, 'Simpan & bagikan', {
    family: 'Poppins ExtraBold',
    sizes: [88, 78, 68],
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
  const lineY = headBottom + 24;
  roundRect(ctx, W / 2 - 48, lineY, 96, 8, 4);
  ctx.fillStyle = C.orange;
  ctx.fill();

  // Kartu ajakan
  const cardX = 80;
  const cardW = W - cardX * 2;
  const cardY = lineY + 50;
  const cardH = 1060 - cardY;
  ctx.save();
  ctx.shadowColor = 'rgba(11, 62, 168, 0.12)';
  ctx.shadowBlur = 28;
  ctx.shadowOffsetY = 10;
  roundRect(ctx, cardX, cardY, cardW, cardH, 36);
  ctx.fillStyle = C.white;
  ctx.fill();
  ctx.restore();

  const cx = W / 2;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const cy = cardY + cardH / 2;

  ctx.fillStyle = C.navy;
  ctx.font = '38px "Poppins Bold"';
  const cta = wrapLines(ctx, config.cta, cardW - 120).slice(0, 2);
  cta.forEach((line, i) => ctx.fillText(line, cx, cy - 150 + i * 50));

  ctx.fillStyle = C.orange;
  ctx.font = '64px "Poppins ExtraBold"';
  ctx.fillText(config.handle, cx, cy - 30);

  ctx.fillStyle = C.ink;
  ctx.font = '32px "Poppins SemiBold"';
  const tag = wrapLines(ctx, config.tagline, cardW - 120).slice(0, 2);
  tag.forEach((line, i) => ctx.fillText(line, cx, cy + 60 + i * 44));

  const wa = `wa.me/${config.whatsapp}`;
  ctx.font = '34px "Poppins Bold"';
  const pillW = ctx.measureText(wa).width + 70;
  roundRect(ctx, cx - pillW / 2, cy + 130, pillW, 66, 33);
  ctx.fillStyle = C.navy;
  ctx.fill();
  ctx.fillStyle = C.white;
  ctx.fillText(wa, cx, cy + 164);

  drawBand(ctx, W, H, config, 'Terima kasih sudah membaca', 1120);
}

// ---------- TEMA SLIDE CAROUSEL BERGANTA (navy, oranye, foto) ----------

function altPalette(theme) {
  if (theme === 'oranye') {
    return {
      dark: false,
      text: C.navy,
      sub: 'rgba(11, 62, 168, 0.78)',
      accent: C.navy,
      pillBg: C.navy,
      pillFg: C.white,
      card: C.white,
      cardText: C.ink,
      badgeBg: C.navy,
      badgeFg: C.white,
      ring: null,
    };
  }
  return {
    dark: true,
    text: C.white,
    sub: 'rgba(255, 255, 255, 0.86)',
    accent: C.orange,
    pillBg: C.orange,
    pillFg: C.white,
    card: 'rgba(255, 255, 255, 0.12)',
    cardText: C.white,
    badgeBg: C.orange,
    badgeFg: C.white,
    ring: 'rgba(255, 255, 255, 0.28)',
  };
}

function drawAltBackdrop(ctx, W, H, theme, photo) {
  if (theme === 'oranye') {
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, '#F89B2A');
    grad.addColorStop(1, C.orange);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(11, 62, 168, 0.10)';
    ctx.beginPath();
    ctx.arc(30, 50, 210, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(1060, 620, 200, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  if (theme === 'foto' && photo) {
    drawCoverInRect(ctx, photo, 0, 0, W, H);
    const shade = ctx.createLinearGradient(0, 0, 0, H);
    shade.addColorStop(0, 'rgba(6, 28, 72, 0.34)');
    shade.addColorStop(0.45, 'rgba(6, 28, 72, 0.62)');
    shade.addColorStop(1, 'rgba(6, 26, 70, 0.94)');
    ctx.fillStyle = shade;
    ctx.fillRect(0, 0, W, H);
    return;
  }
  const grad = ctx.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, C.navy);
  grad.addColorStop(1, C.deep);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(247, 148, 29, 0.14)';
  ctx.beginPath();
  ctx.arc(1040, 60, 210, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(20, 1300, 170, 0, Math.PI * 2);
  ctx.fill();
}

function drawAltFooter(ctx, W, H, config, heading, theme) {
  if (theme === 'oranye') {
    drawBand(ctx, W, H, config, heading, 1120);
    return;
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = C.white;
  ctx.font = '40px "Poppins Bold"';
  ctx.fillText(heading, W / 2, 1198);
  ctx.fillStyle = C.orange;
  ctx.font = '44px "Poppins ExtraBold"';
  ctx.fillText(config.handle, W / 2, 1254);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.82)';
  ctx.font = '25px "Poppins"';
  ctx.fillText(`${config.tagline} · wa.me/${config.whatsapp}`, W / 2, 1306);
}

async function drawAltCover(item, config, ctx, W, H, theme, photo) {
  const p = altPalette(theme);
  drawAltBackdrop(ctx, W, H, theme, photo);
  await drawLogoBadge(ctx, W, 40, 86);
  drawPill(ctx, item.category || 'Ruang Tartil', 238, { bg: p.pillBg, fg: p.pillFg });

  const points = item.points || [];
  const headTop = 306;
  const head = fitText(ctx, item.title, {
    family: 'Poppins ExtraBold',
    sizes: [80, 70, 62, 54],
    maxWidth: 920,
    maxLines: 3,
  });
  const headLH = Math.round(head.size * 1.16);
  ctx.font = `${head.size}px "Poppins ExtraBold"`;
  ctx.fillStyle = p.text;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  head.lines.forEach((line, i) => {
    ctx.fillText(line, W / 2, headTop + headLH / 2 + i * headLH);
  });
  const headBottom = headTop + head.lines.length * headLH;

  const lineY = headBottom + 24;
  roundRect(ctx, W / 2 - 48, lineY, 96, 8, 4);
  ctx.fillStyle = p.accent;
  ctx.fill();

  ctx.fillStyle = p.sub;
  ctx.font = '30px "Poppins SemiBold"';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${points.length} poin singkat di slide berikutnya`, W / 2, lineY + 68);

  const cardX = 84;
  const cardW = W - cardX * 2;
  const listTop = lineY + 118;
  const listBottom = theme === 'oranye' ? 1078 : 1124;
  const avail = listBottom - listTop;
  if (avail >= 150 && points.length) {
    const options = [
      [28, 2],
      [26, 2],
      [26, 1],
      [24, 1],
    ];
    let chosen = null;
    for (const [fs, maxLines] of options) {
      ctx.font = `${fs}px "Poppins SemiBold"`;
      const linesList = points.map((pt) => {
        let lines = wrapLines(ctx, pt, cardW - 140);
        if (lines.length > maxLines) {
          lines = lines.slice(0, maxLines);
          lines[maxLines - 1] = lines[maxLines - 1].replace(/[\s,.;:]+$/, '') + '...';
        }
        return lines;
      });
      const lh = Math.round(fs * 1.32);
      const padRow = Math.max(10, Math.round((56 - lh) / 2) + 6);
      const rowsH = linesList.reduce((s, lines) => s + lines.length * lh + padRow * 2, 0);
      const gapRow = 12;
      const total = rowsH + gapRow * (linesList.length - 1) + 56;
      if (total <= avail || !chosen) {
        chosen = { fs, linesList, lh, padRow, gapRow, total };
        if (total <= avail) break;
      }
    }

    const { fs, linesList, lh, padRow, gapRow, total } = chosen;
    const cardH = Math.min(total, avail);
    ctx.save();
    if (p.dark) {
      ctx.shadowColor = 'rgba(0, 0, 0, 0.28)';
    } else {
      ctx.shadowColor = 'rgba(90, 45, 0, 0.25)';
    }
    ctx.shadowBlur = 26;
    ctx.shadowOffsetY = 10;
    roundRect(ctx, cardX, listTop, cardW, cardH, 30);
    ctx.fillStyle = p.card;
    ctx.fill();
    ctx.restore();
    if (p.ring) {
      roundRect(ctx, cardX, listTop, cardW, cardH, 30);
      ctx.strokeStyle = p.ring;
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    let y = listTop + 28;
    linesList.forEach((lines, i) => {
      const rowH = lines.length * lh + padRow * 2;
      if (y + rowH > listTop + cardH - 8) return;
      const badgeX = cardX + 48;
      const badgeY = y + rowH / 2;
      ctx.beginPath();
      ctx.arc(badgeX, badgeY, 23, 0, Math.PI * 2);
      ctx.fillStyle = p.badgeBg;
      ctx.fill();
      ctx.fillStyle = p.badgeFg;
      ctx.font = '25px "Poppins Bold"';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(i + 1), badgeX, badgeY + 1);

      ctx.fillStyle = p.cardText;
      ctx.font = `${fs}px "Poppins SemiBold"`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      lines.forEach((line, li) => {
        ctx.fillText(line, cardX + 92, y + padRow + lh / 2 + li * lh);
      });
      y += rowH + gapRow;
    });
  }

  drawAltFooter(ctx, W, H, config, config.cta, theme);
}

async function drawAltPoint(item, config, ctx, W, H, point, index, total, theme, photo) {
  const p = altPalette(theme);
  drawAltBackdrop(ctx, W, H, theme, photo);
  await drawLogoBadge(ctx, W, 36, 84);
  drawPill(ctx, `Poin ${index} dari ${total}`, 208, { bg: p.pillBg, fg: p.pillFg });

  const badgeY = 404;
  ctx.beginPath();
  ctx.arc(W / 2, badgeY, 76, 0, Math.PI * 2);
  ctx.fillStyle = p.badgeBg;
  ctx.fill();
  ctx.fillStyle = p.badgeFg;
  ctx.font = '86px "Poppins ExtraBold"';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(index), W / 2, badgeY + 4);

  const withCard = !p.dark;
  const cardX = 60;
  const cardTop = 546;
  const cardW = W - cardX * 2;
  const cardH = 1082 - cardTop;
  if (withCard) {
    ctx.save();
    ctx.shadowColor = 'rgba(90, 45, 0, 0.25)';
    ctx.shadowBlur = 28;
    ctx.shadowOffsetY = 10;
    roundRect(ctx, cardX, cardTop, cardW, cardH, 40);
    ctx.fillStyle = C.white;
    ctx.fill();
    ctx.restore();
  }

  const body = fitText(ctx, point, {
    family: 'Poppins Bold',
    sizes: [66, 58, 52, 46, 40],
    maxWidth: withCard ? 820 : 900,
    maxLines: 6,
  });
  const lh = Math.round(body.size * 1.3);
  const blockH = body.lines.length * lh;
  const regionTop = withCard ? cardTop + 48 : 540;
  const regionBottom = withCard ? cardTop + cardH - 48 : 1086;
  const startY = regionTop + Math.max(0, (regionBottom - regionTop - blockH) / 2);
  ctx.fillStyle = withCard ? C.ink : C.white;
  ctx.font = `${body.size}px "Poppins Bold"`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  body.lines.forEach((line, i) => {
    ctx.fillText(line, W / 2, startY + lh / 2 + i * lh);
  });

  const heading = index < total ? 'Lanjut ke slide berikutnya' : 'Simpan postingan ini';
  drawAltFooter(ctx, W, H, config, heading, theme);
}

async function drawAltClosing(item, config, ctx, W, H, theme, photo) {
  const p = altPalette(theme);
  drawAltBackdrop(ctx, W, H, theme, photo);
  await drawLogoBadge(ctx, W, 40, 86);
  drawPill(ctx, config.handle, 238, { bg: p.pillBg, fg: p.pillFg });

  const headTop = 306;
  const head = fitText(ctx, 'Simpan & bagikan', {
    family: 'Poppins ExtraBold',
    sizes: [88, 78, 68],
    maxWidth: 920,
    maxLines: 2,
  });
  const headLH = Math.round(head.size * 1.14);
  ctx.font = `${head.size}px "Poppins ExtraBold"`;
  ctx.fillStyle = p.text;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  head.lines.forEach((line, i) => {
    ctx.fillText(line, W / 2, headTop + headLH / 2 + i * headLH);
  });
  const headBottom = headTop + head.lines.length * headLH;
  const lineY = headBottom + 24;
  roundRect(ctx, W / 2 - 48, lineY, 96, 8, 4);
  ctx.fillStyle = p.accent;
  ctx.fill();

  const cardX = 80;
  const cardW = W - cardX * 2;
  const cardY = lineY + 48;
  const cardH = 1062 - cardY;
  ctx.save();
  ctx.shadowColor = p.dark ? 'rgba(0, 0, 0, 0.28)' : 'rgba(90, 45, 0, 0.25)';
  ctx.shadowBlur = 28;
  ctx.shadowOffsetY = 10;
  roundRect(ctx, cardX, cardY, cardW, cardH, 36);
  ctx.fillStyle = p.card;
  ctx.fill();
  ctx.restore();
  if (p.ring) {
    roundRect(ctx, cardX, cardY, cardW, cardH, 36);
    ctx.strokeStyle = p.ring;
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  const cx = W / 2;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const cy = cardY + cardH / 2;

  ctx.fillStyle = p.cardText;
  ctx.font = '38px "Poppins Bold"';
  const cta = wrapLines(ctx, config.cta, cardW - 120).slice(0, 2);
  cta.forEach((line, i) => ctx.fillText(line, cx, cy - 150 + i * 50));

  ctx.fillStyle = C.orange;
  ctx.font = '64px "Poppins ExtraBold"';
  ctx.fillText(config.handle, cx, cy - 30);

  ctx.fillStyle = p.dark ? 'rgba(255, 255, 255, 0.86)' : C.ink;
  ctx.font = '32px "Poppins SemiBold"';
  const tag = wrapLines(ctx, config.tagline, cardW - 120).slice(0, 2);
  tag.forEach((line, i) => ctx.fillText(line, cx, cy + 60 + i * 44));

  const wa = `wa.me/${config.whatsapp}`;
  ctx.font = '34px "Poppins Bold"';
  const pillW = ctx.measureText(wa).width + 70;
  roundRect(ctx, cx - pillW / 2, cy + 130, pillW, 66, 33);
  ctx.fillStyle = p.dark ? C.orange : C.navy;
  ctx.fill();
  ctx.fillStyle = C.white;
  ctx.fillText(wa, cx, cy + 164);

  drawAltFooter(ctx, W, H, config, 'Terima kasih sudah membaca', theme);
}

// Tentukan tema slide: tema 'foto' butuh foto, bila tidak ada pakai 'navy'.
function resolveTheme(item, photo) {
  const theme = carouselThemeFor(item.style);
  if (theme === 'foto' && !photo) return 'navy';
  return theme;
}

// Menggambar semua slide carousel. Mengembalikan daftar path relatif dari ROOT.
async function renderCarouselSlides(item, config, outDir, filePrefix, opts = {}) {
  registerFonts();
  const W = 1080;
  const H = 1350;
  const points = (item.points || []).slice(0, 4);
  const total = points.length;
  const photo = opts.photo || null;
  const theme = resolveTheme(item, photo);
  fs.mkdirSync(outDir, { recursive: true });

  const jobs = [];
  jobs.push({
    name: 'cover',
    draw: (ctx) =>
      theme === 'terang'
        ? drawCover(item, config, ctx, W, H)
        : drawAltCover(item, config, ctx, W, H, theme, photo),
  });
  points.forEach((point, i) => {
    jobs.push({
      name: `poin-${i + 1}`,
      draw: (ctx) =>
        theme === 'terang'
          ? drawPoint(item, config, ctx, W, H, point, i + 1, total)
          : drawAltPoint(item, config, ctx, W, H, point, i + 1, total, theme, photo),
    });
  });
  jobs.push({
    name: 'penutup',
    draw: (ctx) =>
      theme === 'terang'
        ? drawClosing(item, config, ctx, W, H)
        : drawAltClosing(item, config, ctx, W, H, theme, photo),
  });

  const out = [];
  for (let i = 0; i < jobs.length; i++) {
    const canvas = createCanvas(W, H);
    const ctx = canvas.getContext('2d');
    await jobs[i].draw(ctx);
    const file = path.join(outDir, `${filePrefix}-${i + 1}-${jobs[i].name}.png`);
    fs.writeFileSync(file, canvas.toBuffer('image/png'));
    out.push(file);
  }
  return out;
}

// Menggambar satu slide penutup saja (dipakai untuk carousel foto kiriman).
async function renderClosingSlide(item, config, outDir, filePrefix, index = 1, opts = {}) {
  registerFonts();
  const W = 1080;
  const H = 1350;
  const photo = opts.photo || null;
  const theme = resolveTheme(item, photo);
  fs.mkdirSync(outDir, { recursive: true });
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  if (theme === 'terang') {
    await drawClosing(item, config, ctx, W, H);
  } else {
    await drawAltClosing(item, config, ctx, W, H, theme, photo);
  }
  const file = path.join(outDir, `${filePrefix}-${index}-penutup.png`);
  fs.writeFileSync(file, canvas.toBuffer('image/png'));
  return file;
}

module.exports = { renderCarouselSlides, renderClosingSlide };
