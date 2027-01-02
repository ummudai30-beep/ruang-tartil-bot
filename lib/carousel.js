// Mode carousel: satu postingan feed berisi beberapa slide.
// Slide 1 = sampul, slide 2..n = satu poin per slide, slide terakhir = penutup.
// Ukuran tiap slide 1080x1350.
const fs = require('fs');
const path = require('path');
const { createCanvas } = require('@napi-rs/canvas');
const { C, registerFonts, getLogo, roundRect, wrapLines, fitText, drawPill, drawLogoBadge, drawCoverInRect } = require('./render');
const { visualThemeFor } = require('./style');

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

// Gambar judul baris per baris. Bila accentColor diisi, kata terakhir pada
// baris terakhir memakai warna aksen. Mengembalikan posisi bawah judul.
function drawTitleLines(ctx, head, anchor, cx, startY, color, accentColor) {
  const lh = Math.round(head.size * 1.14);
  ctx.font = `${head.size}px "Poppins ExtraBold"`;
  ctx.textBaseline = 'middle';
  head.lines.forEach((line, i) => {
    const y = startY + lh / 2 + i * lh;
    const isLast = i === head.lines.length - 1;
    const m = isLast && accentColor ? line.match(/^(.*\S)\s+(\S+)$/) : null;
    if (m) {
      const spaceW = ctx.measureText(' ').width;
      const wPrefix = ctx.measureText(m[1]).width;
      const wAll = ctx.measureText(line).width;
      const left = anchor === 'center' ? cx - wAll / 2 : cx;
      ctx.textAlign = 'left';
      ctx.fillStyle = color;
      ctx.fillText(m[1], left, y);
      ctx.fillStyle = accentColor;
      ctx.fillText(m[2], left + wPrefix + spaceW, y);
    } else {
      ctx.textAlign = anchor;
      ctx.fillStyle = color;
      ctx.fillText(line, cx, y);
    }
  });
  return startY + head.lines.length * lh;
}

// Pil label rata kiri (versi dari drawPill yang selalu di tengah).
function drawPillAt(ctx, text, x, centerY, { font = '26px "Poppins SemiBold"', h = 54, padX = 56, bg = C.navy, fg = C.white } = {}) {
  ctx.font = font;
  const label = String(text || 'Ruang Tartil').toUpperCase();
  const w = ctx.measureText(label).width + padX;
  roundRect(ctx, x, centerY - h / 2, w, h, h / 2);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.fillStyle = fg;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + padX / 2, centerY + 1);
}

async function drawLogoAt(ctx, x, top, h) {
  const logo = await getLogo();
  const w = (logo.width / logo.height) * h;
  ctx.drawImage(logo, x, top, w, h);
}

async function drawLogoBadgeAt(ctx, x, top, logoH, padX = 24, padY = 12) {
  const logo = await getLogo();
  const logoW = (logo.width / logo.height) * logoH;
  const bw = logoW + padX * 2;
  const bh = logoH + padY * 2;
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.22)';
  ctx.shadowBlur = 22;
  ctx.shadowOffsetY = 8;
  roundRect(ctx, x, top, bw, bh, 26);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
  ctx.fill();
  ctx.restore();
  ctx.drawImage(logo, x + padX, top + padY, logoW, logoH);
}

async function drawCover(item, config, ctx, W, H) {
  // Tema Terang: sampul rata kiri, judul besar, kata terakhir oranye.
  background(ctx, W, H);
  await drawLogoAt(ctx, 84, 58, 112);
  drawPillAt(ctx, item.category || 'Ruang Tartil', 84, 246);

  const head = fitText(ctx, item.title, {
    family: 'Poppins ExtraBold',
    sizes: [98, 88, 78, 68, 58],
    maxWidth: 912,
    maxLines: 4,
  });
  const lh = Math.round(head.size * 1.14);
  const blockH = head.lines.length * lh;
  const regionTop = 330;
  const regionBottom = 1030;
  const startY = regionTop + Math.max(0, (regionBottom - regionTop - blockH) / 2);
  const bottom = drawTitleLines(ctx, head, 'left', 84, startY, C.navy, C.orange);

  roundRect(ctx, 84, bottom + 30, 120, 9, 4);
  ctx.fillStyle = C.orange;
  ctx.fill();

  drawBand(ctx, W, H, config, config.cta, 1120);
}

async function drawPoint(item, config, ctx, W, H, point, index, total) {
  // Tema Terang: editorial rata kiri, nomor besar oranye, garis pemisah.
  background(ctx, W, H);
  await drawLogoAt(ctx, 84, 58, 105);
  drawPillAt(ctx, `Poin ${index} dari ${total}`, 84, 232);

  const numY = 448;
  ctx.fillStyle = C.orange;
  ctx.font = '170px "Poppins ExtraBold"';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(index), 84, numY);

  roundRect(ctx, 84, 560, W - 168, 3, 2);
  ctx.fillStyle = 'rgba(11, 62, 168, 0.15)';
  ctx.fill();
  roundRect(ctx, 84, 559, 120, 6, 3);
  ctx.fillStyle = C.orange;
  ctx.fill();

  const body = fitText(ctx, point, {
    family: 'Poppins Bold',
    sizes: [66, 58, 52, 46, 40],
    maxWidth: 912,
    maxLines: 6,
  });
  const lh = Math.round(body.size * 1.3);
  const blockH = body.lines.length * lh;
  const regionTop = 620;
  const regionBottom = 1070;
  const startY = regionTop + Math.max(0, (regionBottom - regionTop - blockH) / 2);
  ctx.fillStyle = C.ink;
  ctx.font = `${body.size}px "Poppins Bold"`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  body.lines.forEach((line, i) => {
    ctx.fillText(line, 84, startY + lh / 2 + i * lh);
  });

  const heading = index < total ? 'Lanjut ke slide berikutnya' : 'Simpan postingan ini';
  drawBand(ctx, W, H, config, heading, 1120);
}

async function drawClosing(item, config, ctx, W, H) {
  // Tema Terang: penutup editorial rata kiri.
  background(ctx, W, H);
  await drawLogoAt(ctx, 84, 58, 112);
  drawPillAt(ctx, config.handle, 84, 246);

  const head = fitText(ctx, 'Simpan & bagikan', {
    family: 'Poppins ExtraBold',
    sizes: [92, 82, 72],
    maxWidth: 912,
    maxLines: 2,
  });
  const headLH = Math.round(head.size * 1.14);
  const headTop = 330;
  ctx.fillStyle = C.navy;
  ctx.font = `${head.size}px "Poppins ExtraBold"`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  head.lines.forEach((line, i) => {
    ctx.fillText(line, 84, headTop + headLH / 2 + i * headLH);
  });
  const lineY = headTop + head.lines.length * headLH + 28;
  roundRect(ctx, 84, lineY, 120, 9, 4);
  ctx.fillStyle = C.orange;
  ctx.fill();

  const cardX = 84;
  const cardW = W - cardX * 2;
  const cardY = lineY + 60;
  const cardH = 1062 - cardY;
  ctx.save();
  ctx.shadowColor = 'rgba(11, 62, 168, 0.12)';
  ctx.shadowBlur = 28;
  ctx.shadowOffsetY = 10;
  roundRect(ctx, cardX, cardY, cardW, cardH, 36);
  ctx.fillStyle = C.white;
  ctx.fill();
  ctx.restore();

  const padX = 64;
  const tx = cardX + padX;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  const cy = cardY + cardH / 2;

  ctx.fillStyle = C.navy;
  ctx.font = '38px "Poppins Bold"';
  const cta = wrapLines(ctx, config.cta, cardW - padX * 2).slice(0, 2);
  cta.forEach((line, i) => ctx.fillText(line, tx, cy - 150 + i * 50));

  ctx.fillStyle = C.orange;
  ctx.font = '62px "Poppins ExtraBold"';
  ctx.fillText(config.handle, tx, cy - 30);

  ctx.fillStyle = C.ink;
  ctx.font = '32px "Poppins SemiBold"';
  const tag = wrapLines(ctx, config.tagline, cardW - padX * 2).slice(0, 2);
  tag.forEach((line, i) => ctx.fillText(line, tx, cy + 60 + i * 44));

  const wa = `wa.me/${config.whatsapp}`;
  ctx.font = '34px "Poppins Bold"';
  const pillW = ctx.measureText(wa).width + 70;
  roundRect(ctx, tx, cy + 130, pillW, 66, 33);
  ctx.fillStyle = C.navy;
  ctx.fill();
  ctx.fillStyle = C.white;
  ctx.textAlign = 'center';
  ctx.fillText(wa, tx + pillW / 2, cy + 164);

  drawBand(ctx, W, H, config, 'Terima kasih sudah membaca', 1120);
}

// ---------- TEMA SLIDE CAROUSEL BERGANTA (navy, hijau, foto) ----------

function altPalette(theme) {
  if (theme === 'hijau') {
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
  if (theme === 'senja') {
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, '#4B2A7B');
    grad.addColorStop(1, '#22143F');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(247, 148, 29, 0.16)';
    ctx.beginPath();
    ctx.arc(1020, 80, 200, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(40, 1290, 170, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  if (theme === 'hijau') {
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, '#EAF4EE');
    grad.addColorStop(1, '#CDE5D8');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(11, 62, 168, 0.06)';
    ctx.beginPath();
    ctx.arc(30, 50, 220, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(1060, 640, 210, 0, Math.PI * 2);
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
  if (theme === 'hijau') {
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
  if (theme === 'krem') return drawCoverKrem(item, config, ctx, W, H);
  const p = altPalette(theme);
  drawAltBackdrop(ctx, W, H, theme, photo);
  const cx = W / 2;

  if (theme === 'foto') {
    // Tema Foto: judul rata kiri di bagian bawah foto, kata terakhir oranye.
    await drawLogoBadgeAt(ctx, 72, 48, 78);
    drawPillAt(ctx, item.category || 'Ruang Tartil', 72, 250, { bg: C.orange, fg: C.white });
    const head = fitText(ctx, item.title, {
      family: 'Poppins ExtraBold',
      sizes: [92, 82, 72, 62, 54],
      maxWidth: 912,
      maxLines: 4,
    });
    const lh = Math.round(head.size * 1.14);
    const blockH = head.lines.length * lh;
    const startY = 1046 - blockH;
    roundRect(ctx, 72, startY - 46, 96, 8, 4);
    ctx.fillStyle = C.orange;
    ctx.fill();
    drawTitleLines(ctx, head, 'left', 72, startY, C.white, C.orange);
    drawAltFooter(ctx, W, H, config, config.cta, theme);
    return;
  }

  if (theme === 'hijau') {
    // Tema Hijau: judul di dalam kartu putih yang sedikit miring, pita oranye di atasnya.
    await drawLogo(ctx, W, 48, 112);
    drawPill(ctx, item.category || 'Ruang Tartil', 236, { bg: C.navy, fg: C.white });
    const cardW = 920;
    const cardH = 660;
    const cardCY = 700;
    const tilt = -0.028;
    ctx.save();
    ctx.translate(cx, cardCY);
    ctx.rotate(tilt);
    ctx.shadowColor = 'rgba(11, 62, 168, 0.20)';
    ctx.shadowBlur = 34;
    ctx.shadowOffsetY = 14;
    roundRect(ctx, -cardW / 2, -cardH / 2, cardW, cardH, 46);
    ctx.fillStyle = C.white;
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(cx, cardCY);
    ctx.rotate(tilt);
    roundRect(ctx, -66, -cardH / 2 - 14, 132, 30, 15);
    ctx.fillStyle = C.orange;
    ctx.fill();
    const head = fitText(ctx, item.title, {
      family: 'Poppins ExtraBold',
      sizes: [86, 76, 66, 58, 50],
      maxWidth: 790,
      maxLines: 4,
    });
    const lh = Math.round(head.size * 1.14);
    const blockH = head.lines.length * lh;
    const startY = -blockH / 2 + 14;
    drawTitleLines(ctx, head, 'center', 0, startY, C.navy, C.orange);
    ctx.restore();
    drawAltFooter(ctx, W, H, config, config.cta, theme);
    return;
  }

  // Tema Navy: judul di dalam kartu kaca tembus pandang, kata terakhir oranye.
  await drawLogoBadge(ctx, W, 40, 86);
  drawPill(ctx, item.category || 'Ruang Tartil', 238, { bg: p.pillBg, fg: p.pillFg });
  const cardX = 72;
  const cardY = 326;
  const cardW = W - cardX * 2;
  const cardH = 712;
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.28)';
  ctx.shadowBlur = 30;
  ctx.shadowOffsetY = 12;
  roundRect(ctx, cardX, cardY, cardW, cardH, 48);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.10)';
  ctx.fill();
  ctx.restore();
  roundRect(ctx, cardX, cardY, cardW, cardH, 48);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.26)';
  ctx.lineWidth = 2;
  ctx.stroke();
  roundRect(ctx, cardX + 52, cardY + 52, 72, 9, 4);
  ctx.fillStyle = C.orange;
  ctx.fill();

  const head = fitText(ctx, item.title, {
    family: 'Poppins ExtraBold',
    sizes: [88, 78, 68, 60, 52],
    maxWidth: 780,
    maxLines: 4,
  });
  const lh = Math.round(head.size * 1.14);
  const blockH = head.lines.length * lh;
  const regionTop = cardY + 96;
  const regionBottom = cardY + cardH - 56;
  const startY = regionTop + Math.max(0, (regionBottom - regionTop - blockH) / 2);
  drawTitleLines(ctx, head, 'center', cx, startY, p.text, C.orange);
  drawAltFooter(ctx, W, H, config, config.cta, theme);
}

async function drawAltPoint(item, config, ctx, W, H, point, index, total, theme, photo) {
  if (theme === 'foto') return drawPointFoto(ctx, W, H, config, point, index, total, photo);
  if (theme === 'krem') return drawPointKrem(ctx, W, H, config, point, index, total);
  if (theme === 'hijau') return drawPointHijau(ctx, W, H, config, point, index, total);

  // Tema Navy: kartu kaca tembus pandang, tab nomor oranye menumpuk di tepi atas.
  const p = altPalette(theme);
  drawAltBackdrop(ctx, W, H, theme, photo);
  await drawLogoBadge(ctx, W, 36, 84);
  drawPill(ctx, `Poin ${index} dari ${total}`, 208, { bg: p.pillBg, fg: p.pillFg });

  const cardX = 72;
  const cardY = 336;
  const cardW = W - cardX * 2;
  const cardH = 720;
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.28)';
  ctx.shadowBlur = 30;
  ctx.shadowOffsetY = 12;
  roundRect(ctx, cardX, cardY, cardW, cardH, 48);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.10)';
  ctx.fill();
  ctx.restore();
  roundRect(ctx, cardX, cardY, cardW, cardH, 48);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.26)';
  ctx.lineWidth = 2;
  ctx.stroke();

  const tabW = 132;
  const tabH = 116;
  const tabX = cardX + 52;
  roundRect(ctx, tabX, cardY - tabH / 2, tabW, tabH, 30);
  ctx.fillStyle = C.orange;
  ctx.fill();
  ctx.fillStyle = C.white;
  ctx.font = '72px "Poppins ExtraBold"';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(index), tabX + tabW / 2, cardY + 4);

  const padX = 72;
  const body = fitText(ctx, point, {
    family: 'Poppins Bold',
    sizes: [64, 56, 50, 44, 40],
    maxWidth: cardW - padX * 2,
    maxLines: 6,
  });
  const lh = Math.round(body.size * 1.3);
  const blockH = body.lines.length * lh;
  const regionTop = cardY + 104;
  const regionBottom = cardY + cardH - 56;
  const startY = regionTop + Math.max(0, (regionBottom - regionTop - blockH) / 2);
  ctx.fillStyle = p.text;
  ctx.font = `${body.size}px "Poppins Bold"`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  body.lines.forEach((line, i) => {
    ctx.fillText(line, cardX + padX, startY + lh / 2 + i * lh);
  });

  const heading = index < total ? 'Lanjut ke slide berikutnya' : 'Simpan postingan ini';
  drawAltFooter(ctx, W, H, config, heading, theme);
}

// Tema Foto: nomor besar oranye dan teks putih rata kiri di atas foto.
async function drawPointFoto(ctx, W, H, config, point, index, total, photo) {
  drawAltBackdrop(ctx, W, H, 'foto', photo);
  await drawLogoBadgeAt(ctx, 72, 48, 78);
  drawPillAt(ctx, `Poin ${index} dari ${total}`, 72, 250, { bg: C.orange, fg: C.white });

  roundRect(ctx, 72, 318, 96, 8, 4);
  ctx.fillStyle = C.orange;
  ctx.fill();
  ctx.fillStyle = C.orange;
  ctx.font = '150px "Poppins ExtraBold"';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(index), 72, 432);

  const body = fitText(ctx, point, {
    family: 'Poppins Bold',
    sizes: [70, 62, 54, 48, 42],
    maxWidth: 912,
    maxLines: 6,
  });
  const lh = Math.round(body.size * 1.3);
  const blockH = body.lines.length * lh;
  const regionTop = 560;
  const regionBottom = 1070;
  const startY = regionTop + Math.max(0, (regionBottom - regionTop - blockH) / 2);
  ctx.fillStyle = C.white;
  ctx.font = `${body.size}px "Poppins Bold"`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  body.lines.forEach((line, i) => {
    ctx.fillText(line, 72, startY + lh / 2 + i * lh);
  });

  const heading = index < total ? 'Lanjut ke slide berikutnya' : 'Simpan postingan ini';
  drawAltFooter(ctx, W, H, config, heading, 'foto');
}

// Tema Hijau: kartu putih miring dengan lencana nomor oranye di puncak kartu.
async function drawPointHijau(ctx, W, H, config, point, index, total) {
  drawAltBackdrop(ctx, W, H, 'hijau', null);
  await drawLogo(ctx, W, 44, 100);
  drawPill(ctx, `Poin ${index} dari ${total}`, 220, { bg: C.navy, fg: C.white });

  const cardW = 900;
  const cardH = 700;
  const cardCY = 716;
  const tilt = 0.024;
  ctx.save();
  ctx.translate(W / 2, cardCY);
  ctx.rotate(tilt);
  ctx.shadowColor = 'rgba(11, 62, 168, 0.20)';
  ctx.shadowBlur = 34;
  ctx.shadowOffsetY = 14;
  roundRect(ctx, -cardW / 2, -cardH / 2, cardW, cardH, 46);
  ctx.fillStyle = C.white;
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.translate(W / 2, cardCY);
  ctx.rotate(tilt);
  ctx.beginPath();
  ctx.arc(0, -cardH / 2, 62, 0, Math.PI * 2);
  ctx.fillStyle = C.orange;
  ctx.fill();
  ctx.fillStyle = C.white;
  ctx.font = '70px "Poppins ExtraBold"';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(index), 0, -cardH / 2 + 3);

  const body = fitText(ctx, point, {
    family: 'Poppins Bold',
    sizes: [62, 56, 50, 44, 40],
    maxWidth: 740,
    maxLines: 6,
  });
  const lh = Math.round(body.size * 1.3);
  const blockH = body.lines.length * lh;
  const regionTop = -cardH / 2 + 104;
  const regionBottom = cardH / 2 - 58;
  const startY = regionTop + Math.max(0, (regionBottom - regionTop - blockH) / 2);
  ctx.fillStyle = C.ink;
  ctx.font = `${body.size}px "Poppins Bold"`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  body.lines.forEach((line, i) => {
    ctx.fillText(line, 0, startY + lh / 2 + i * lh);
  });
  ctx.restore();

  const heading = index < total ? 'Lanjut ke slide berikutnya' : 'Simpan postingan ini';
  drawAltFooter(ctx, W, H, config, heading, 'hijau');
}

async function drawAltClosing(item, config, ctx, W, H, theme, photo) {
  if (theme === 'foto') return drawClosingFoto(ctx, W, H, config, photo);
  if (theme === 'krem') return drawClosingKrem(ctx, W, H, config);
  if (theme === 'hijau') return drawClosingHijau(ctx, W, H, config);

  // Tema Navy: kartu kaca tembus pandang.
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

// Tema Foto: penutup rata kiri di atas foto dengan kartu kaca.
async function drawClosingFoto(ctx, W, H, config, photo) {
  drawAltBackdrop(ctx, W, H, 'foto', photo);
  await drawLogoBadgeAt(ctx, 72, 48, 78);
  drawPillAt(ctx, config.handle, 72, 250, { bg: C.orange, fg: C.white });

  const head = fitText(ctx, 'Simpan & bagikan', {
    family: 'Poppins ExtraBold',
    sizes: [92, 82, 72],
    maxWidth: 912,
    maxLines: 2,
  });
  const headLH = Math.round(head.size * 1.14);
  const headTop = 330;
  ctx.fillStyle = C.white;
  ctx.font = `${head.size}px "Poppins ExtraBold"`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  head.lines.forEach((line, i) => {
    ctx.fillText(line, 72, headTop + headLH / 2 + i * headLH);
  });
  const lineY = headTop + head.lines.length * headLH + 28;
  roundRect(ctx, 72, lineY, 96, 8, 4);
  ctx.fillStyle = C.orange;
  ctx.fill();

  const cardX = 72;
  const cardY = lineY + 56;
  const cardW = W - cardX * 2;
  const cardH = 1062 - cardY;
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.30)';
  ctx.shadowBlur = 30;
  ctx.shadowOffsetY = 12;
  roundRect(ctx, cardX, cardY, cardW, cardH, 40);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.fill();
  ctx.restore();
  roundRect(ctx, cardX, cardY, cardW, cardH, 40);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.26)';
  ctx.lineWidth = 2;
  ctx.stroke();

  const padX = 64;
  const tx = cardX + padX;
  const cy = cardY + cardH / 2;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  ctx.fillStyle = C.white;
  ctx.font = '38px "Poppins Bold"';
  const cta = wrapLines(ctx, config.cta, cardW - padX * 2).slice(0, 2);
  cta.forEach((line, i) => ctx.fillText(line, tx, cy - 150 + i * 50));

  ctx.fillStyle = C.orange;
  ctx.font = '62px "Poppins ExtraBold"';
  ctx.fillText(config.handle, tx, cy - 30);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.86)';
  ctx.font = '32px "Poppins SemiBold"';
  const tag = wrapLines(ctx, config.tagline, cardW - padX * 2).slice(0, 2);
  tag.forEach((line, i) => ctx.fillText(line, tx, cy + 60 + i * 44));

  const wa = `wa.me/${config.whatsapp}`;
  ctx.font = '34px "Poppins Bold"';
  const pillW = ctx.measureText(wa).width + 70;
  roundRect(ctx, tx, cy + 130, pillW, 66, 33);
  ctx.fillStyle = C.orange;
  ctx.fill();
  ctx.fillStyle = C.white;
  ctx.textAlign = 'center';
  ctx.fillText(wa, tx + pillW / 2, cy + 164);

  drawAltFooter(ctx, W, H, config, 'Terima kasih sudah membaca', 'foto');
}

// Tema Hijau: penutup di dalam kartu putih miring dengan pita oranye.
async function drawClosingHijau(ctx, W, H, config) {
  drawAltBackdrop(ctx, W, H, 'hijau', null);
  await drawLogo(ctx, W, 48, 112);
  drawPill(ctx, config.handle, 236, { bg: C.navy, fg: C.white });

  const cardW = 900;
  const cardH = 660;
  const cardCY = 706;
  const tilt = -0.028;
  ctx.save();
  ctx.translate(W / 2, cardCY);
  ctx.rotate(tilt);
  ctx.shadowColor = 'rgba(11, 62, 168, 0.20)';
  ctx.shadowBlur = 34;
  ctx.shadowOffsetY = 14;
  roundRect(ctx, -cardW / 2, -cardH / 2, cardW, cardH, 46);
  ctx.fillStyle = C.white;
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.translate(W / 2, cardCY);
  ctx.rotate(tilt);
  roundRect(ctx, -66, -cardH / 2 - 14, 132, 30, 15);
  ctx.fillStyle = C.orange;
  ctx.fill();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.fillStyle = C.navy;
  ctx.font = '38px "Poppins Bold"';
  const cta = wrapLines(ctx, config.cta, cardW - 140).slice(0, 2);
  cta.forEach((line, i) => ctx.fillText(line, 0, -150 + i * 50));

  ctx.fillStyle = C.orange;
  ctx.font = '62px "Poppins ExtraBold"';
  ctx.fillText(config.handle, 0, -24);

  ctx.fillStyle = C.ink;
  ctx.font = '32px "Poppins SemiBold"';
  const tag = wrapLines(ctx, config.tagline, cardW - 140).slice(0, 2);
  tag.forEach((line, i) => ctx.fillText(line, 0, 66 + i * 44));

  const wa = `wa.me/${config.whatsapp}`;
  ctx.font = '34px "Poppins Bold"';
  const pillW = ctx.measureText(wa).width + 70;
  roundRect(ctx, -pillW / 2, 134, pillW, 66, 33);
  ctx.fillStyle = C.navy;
  ctx.fill();
  ctx.fillStyle = C.white;
  ctx.fillText(wa, 0, 168);
  ctx.restore();

  drawAltFooter(ctx, W, H, config, 'Terima kasih sudah membaca', 'hijau');
}

// ---------- TEMA KREM: latar krem hangat, kartu putih datar, teks biru tua ----------

function drawKremBackdrop(ctx, W, H) {
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, '#FFF7EA');
  grad.addColorStop(1, '#FBE3BD');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(247, 148, 29, 0.12)';
  [[70, 110, 24], [1000, 90, 32], [60, 720, 20], [1024, 690, 24], [930, 1010, 16], [120, 1010, 18]].forEach(([x, y, r]) => {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  });
}

async function drawCoverKrem(item, config, ctx, W, H) {
  drawKremBackdrop(ctx, W, H);
  await drawLogo(ctx, W, 48, 112);
  drawPill(ctx, item.category || 'Ruang Tartil', 236, { bg: C.navy, fg: C.white });

  const cardW = 936;
  const cardH = 700;
  const cardCY = 706;
  ctx.save();
  ctx.shadowColor = 'rgba(120, 70, 10, 0.20)';
  ctx.shadowBlur = 34;
  ctx.shadowOffsetY = 14;
  roundRect(ctx, W / 2 - cardW / 2, cardCY - cardH / 2, cardW, cardH, 46);
  ctx.fillStyle = C.white;
  ctx.fill();
  ctx.restore();

  roundRect(ctx, W / 2 - 66, cardCY - cardH / 2 - 15, 132, 30, 15);
  ctx.fillStyle = C.orange;
  ctx.fill();

  const head = fitText(ctx, item.title, {
    family: 'Poppins ExtraBold',
    sizes: [86, 76, 66, 58, 50],
    maxWidth: 790,
    maxLines: 4,
  });
  const lh = Math.round(head.size * 1.14);
  const blockH = head.lines.length * lh;
  drawTitleLines(ctx, head, 'center', W / 2, cardCY - blockH / 2 + 14, C.navy, C.orange);
  drawBand(ctx, W, H, config, config.cta, 1120);
}

async function drawPointKrem(ctx, W, H, config, point, index, total) {
  drawKremBackdrop(ctx, W, H);
  await drawLogo(ctx, W, 44, 100);
  drawPill(ctx, `Poin ${index} dari ${total}`, 220, { bg: C.navy, fg: C.white });

  const cardW = 936;
  const cardH = 720;
  const cardCY = 716;
  const cardX = W / 2 - cardW / 2;
  const cardY = cardCY - cardH / 2;
  ctx.save();
  ctx.shadowColor = 'rgba(120, 70, 10, 0.20)';
  ctx.shadowBlur = 34;
  ctx.shadowOffsetY = 14;
  roundRect(ctx, cardX, cardY, cardW, cardH, 46);
  ctx.fillStyle = C.white;
  ctx.fill();
  ctx.restore();

  ctx.beginPath();
  ctx.arc(W / 2, cardY, 60, 0, Math.PI * 2);
  ctx.fillStyle = C.orange;
  ctx.fill();
  ctx.fillStyle = C.white;
  ctx.font = '68px "Poppins ExtraBold"';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(index), W / 2, cardY + 4);

  const body = fitText(ctx, point, {
    family: 'Poppins Bold',
    sizes: [62, 56, 50, 44, 40],
    maxWidth: cardW - 160,
    maxLines: 6,
  });
  const lh = Math.round(body.size * 1.3);
  const blockH = body.lines.length * lh;
  const regionTop = cardY + 104;
  const regionBottom = cardY + cardH - 58;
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

async function drawClosingKrem(ctx, W, H, config) {
  drawKremBackdrop(ctx, W, H);
  await drawLogo(ctx, W, 48, 112);
  drawPill(ctx, config.handle, 236, { bg: C.navy, fg: C.white });

  const cardW = 936;
  const cardH = 680;
  const cardCY = 708;
  ctx.save();
  ctx.shadowColor = 'rgba(120, 70, 10, 0.20)';
  ctx.shadowBlur = 34;
  ctx.shadowOffsetY = 14;
  roundRect(ctx, W / 2 - cardW / 2, cardCY - cardH / 2, cardW, cardH, 46);
  ctx.fillStyle = C.white;
  ctx.fill();
  ctx.restore();

  roundRect(ctx, W / 2 - 66, cardCY - cardH / 2 - 15, 132, 30, 15);
  ctx.fillStyle = C.orange;
  ctx.fill();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = C.navy;
  ctx.font = '38px "Poppins Bold"';
  const cta = wrapLines(ctx, config.cta, cardW - 140).slice(0, 2);
  cta.forEach((line, i) => ctx.fillText(line, W / 2, cardCY - 130 + i * 50));

  ctx.fillStyle = C.orange;
  ctx.font = '62px "Poppins ExtraBold"';
  ctx.fillText(config.handle, W / 2, cardCY - 6);

  ctx.fillStyle = C.ink;
  ctx.font = '32px "Poppins SemiBold"';
  const tag = wrapLines(ctx, config.tagline, cardW - 140).slice(0, 2);
  tag.forEach((line, i) => ctx.fillText(line, W / 2, cardCY + 84 + i * 44));

  const wa = `wa.me/${config.whatsapp}`;
  ctx.font = '34px "Poppins Bold"';
  const pillW = ctx.measureText(wa).width + 70;
  roundRect(ctx, W / 2 - pillW / 2, cardCY + 152, pillW, 66, 33);
  ctx.fillStyle = C.navy;
  ctx.fill();
  ctx.fillStyle = C.white;
  ctx.fillText(wa, W / 2, cardCY + 186);

  drawBand(ctx, W, H, config, 'Terima kasih sudah membaca', 1120);
}

// Tentukan tema slide: tema 'foto' butuh foto, bila tidak ada pakai 'navy'.
function resolveTheme(item, photo) {
  const theme = visualThemeFor(item, { mode: 'carousel' });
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
