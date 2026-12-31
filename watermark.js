// Vẽ dấu lên canvas. Dùng chung cho khung ngắm và ảnh xuất ra nên hai bên luôn giống nhau.
const FONT = '-apple-system, "SF Pro Text", "Segoe UI", Roboto, sans-serif';
const font = (px, w = 500) => `${w} ${px}px ${FONT}`;
export const TAGS = {
  in: ['VÀO CA', '#2fb765'], out: ['TAN CA', '#e5533d'], patrol: ['TUẦN TRA', '#3d8bfd'],
  done: ['VIỆC ĐÃ XONG', '#2fb765'], before: ['TRƯỚC', '#e08a00'], after: ['SAU', '#159a8c'],
};

function wrap(ctx, text, max, maxLines = 4) {
  const lines = []; let cur = '';
  for (let word of String(text).split(/\s+/)) {
    while (ctx.measureText(word).width > max && word.length > 1) {
      let n = word.length;
      while (n > 1 && ctx.measureText((cur ? cur + ' ' : '') + word.slice(0, n)).width > max) n--;
      if (n <= 1 && cur) { lines.push(cur); cur = ''; continue; }
      lines.push((cur ? cur + ' ' : '') + word.slice(0, n)); cur = ''; word = word.slice(n);
    }
    const next = cur ? cur + ' ' + word : word;
    if (ctx.measureText(next).width > max && cur) { lines.push(cur); cur = word; } else cur = next;
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    lines.length = maxLines;
    let last = lines[maxLines - 1];
    while (last && ctx.measureText(last + '…').width > max) last = last.slice(0, -1);
    lines[maxLines - 1] = last + '…';
  }
  return lines;
}
function box(ctx, x, y, w, h, r, fill) {
  ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fillStyle = fill; ctx.fill();
}
function shadow(ctx, u, on = true) {
  ctx.shadowColor = on ? 'rgba(0,0,0,.75)' : 'transparent';
  ctx.shadowBlur = on ? u * 0.9 : 0; ctx.shadowOffsetY = on ? u * 0.15 : 0;
}

function rows(d, s) {
  const r = [];
  if (s.project) r.push(['Dự án', s.project]);
  if (s.note) r.push(['Nội dung', s.note]);
  if (s.person) r.push(['Người chụp', s.person]);
  if (s.showAddress) r.push(['Địa điểm', d.address || 'Chưa có địa chỉ']);
  if (s.showGps) r.push(['GPS', d.gps]);
  if (s.showWeather && d.weather) r.push(['Thời tiết', d.weather]);
  if (s.showAlt && d.alt != null) r.push(['Độ cao', `${Math.round(d.alt)} m`]);
  if (s.showCompass && d.compass) r.push(['Hướng', d.compass]);
  return r;
}
// Dạng chữ trơn: gộp các mục ngắn vào một dòng
function plain(d, s) {
  const r = rows(d, s), out = [];
  const short = r.filter(([k]) => ['Thời tiết', 'Độ cao', 'Hướng'].includes(k));
  for (const [k, v] of r) {
    if (k === 'Người chụp' && s.corner === 'card' && d.portrait) continue; // đã có trên thẻ
    if (short.some((x) => x[0] === k)) continue;
    out.push(k === 'Địa điểm' || k === 'Nội dung' || k === 'GPS' ? v : `${k}: ${v}`);
  }
  if (short.length) out.push(short.map(([k, v]) => (k === 'Độ cao' ? `Cao ${v}` : v)).join('  ·  '));
  return out;
}

// Trả về khung của khối chữ để màn hình chụp vẽ viền đứt quanh dấu
export function drawWatermark(ctx, W, H, d, s) {
  const base = Math.min(W, H) / 100, u = base * ({ s: 0.82, m: 1, l: 1.22 }[s.size] || 1), m = base * 3;
  const open = s.template === 'basic' || s.template === 'tag', top = s.position === 'top';
  const card = open && s.corner === 'card' && d.portrait, side = card || (open && s.corner === 'map' && d.map) ? u * 26 * (card ? (s.cardSize || 100) / 100 : 1) : 0;
  let logo = null;
  if (d.logo) {
    const k = Math.min((u * 26) / d.logo.width, (u * (side || !open ? 13 : 24)) / d.logo.height);
    logo = { w: d.logo.width * k, h: d.logo.height * k };
  }
  // Hình đại diện: neo theo góc phải, cộng khoảng người dùng đã kéo
  const ch0 = side * 1.18, cx = card ? Math.max(0, Math.min(W - side, W - side - (s.cardX || 0) * base * 100)) : 0;
  const cy = card ? Math.max(0, Math.min(H - ch0, (top ? 0 : H - ch0) - (s.cardY || 0) * base * 100)) : 0;
  const beside = !card || (cx > W * 0.45 && (top ? cy < H * 0.2 : cy + ch0 > H - u * 24));
  const taken = (side && (beside ? (card ? W - m - cx : side) : 0)) || (!side && open && logo ? logo.w : 0);
  const maxW = Math.min(W - 2 * m - (taken ? taken + 3 * u : 0), u * 92);
  ctx.save();
  ctx.textBaseline = 'top'; ctx.textAlign = 'left';
  const block = { basic, site, tag, map }[s.template](ctx, u, maxW, d, s);
  const y = top ? m : H - m - block.h;
  block.draw(m, y);
  shadow(ctx, u, false);
  if (card) drawCard(ctx, cx, cy, side, ch0, side / 26, d, s);
  else if (side) drawMap(ctx, W - m - side, top ? m : H - m - side, side, d);
  if (logo) ctx.drawImage(d.logo, W - m - logo.w, top === (open && !side) ? m : H - m - logo.h, logo.w, logo.h);
  ctx.restore();
  const cs = side || u * 20, ch = cs;
  return { x: m, y, w: Math.min(maxW, block.w || maxW), h: block.h, corner: open && (card ? { x: cx, y: cy, w: side, h: ch0, card: true } : { x: W - m - cs, y: top ? m : H - m - ch, w: cs, h: ch, empty: !side && !logo }) };
}

// Hình đại diện: đã tách nền thì đứng thẳng lên ảnh, chưa tách thì cắt đầy khung
function drawCard(ctx, x, y, w, h, u, d, s) {
  const im = d.portrait;
  ctx.save();
  if (d.cut) {
    const k = Math.min(w / im.width, h / im.height), iw = im.width * k, ih = im.height * k;
    ctx.drawImage(im, x + (w - iw) / 2, y + h - ih, iw, ih);
  } else {
    const k = Math.max(w / im.width, h / im.height), sw = w / k, sh = h / k;
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 1.6 * u); ctx.clip();
    ctx.drawImage(im, (im.width - sw) / 2, (im.height - sh) / 2, sw, sh, x, y, w, h);
  }
  if (s.person) {
    const b = 4.6 * u, g = ctx.createLinearGradient(x, 0, x + w, 0);
    g.addColorStop(0, 'rgba(23,60,140,.15)'); g.addColorStop(0.3, 'rgba(27,79,174,.92)'); g.addColorStop(1, '#2f6fd6');
    ctx.fillStyle = g; ctx.fillRect(x, y + h - b, w, b);
    ctx.font = font(3.3 * u, 600);
    const tw = ctx.measureText(s.person).width, sx = Math.min(NARROW, (w - 2 * u) / tw);
    ctx.translate(x + (w - tw * sx) / 2, y + h - b + 0.5 * u); ctx.scale(sx, 1);
    ctx.fillStyle = '#fff'; ctx.fillText(s.person, 0, 0);
  }
  ctx.restore();
}

// Bản đồ vuông viền trắng, ghim xanh, vệt màu chỉ hướng máy
function drawMap(ctx, x, y, side, d) {
  const b = side * 0.018, r = side * 0.05, cx = x + side / 2, cy = y + side / 2, p = side * 0.075;
  box(ctx, x, y, side, side, r, '#fff');
  ctx.save();
  ctx.beginPath(); ctx.roundRect(x + b, y + b, side - 2 * b, side - 2 * b, r * 0.7); ctx.clip();
  ctx.drawImage(d.map, x, y, side, side);
  if (d.heading != null) {
    const a = ((d.heading - 90) * Math.PI) / 180, R = side * 0.3, g = ctx.createRadialGradient(cx, cy, 0, cx, cy, R);
    g.addColorStop(0, 'rgba(0,170,130,.75)'); g.addColorStop(1, 'rgba(0,170,130,.08)');
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, R, a - 0.5, a + 0.5); ctx.closePath(); ctx.fillStyle = g; ctx.fill();
  }
  ctx.beginPath(); ctx.arc(cx, cy - p * 1.7, p, Math.PI * 0.85, Math.PI * 0.15); ctx.lineTo(cx, cy); ctx.closePath();
  ctx.fillStyle = '#1378e8'; ctx.fill(); ctx.lineWidth = side * 0.012; ctx.strokeStyle = '#fff'; ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cy - p * 1.7, p * 0.45, 0, 7); ctx.fillStyle = '#fff'; ctx.fill();
  ctx.restore();
}

// Khối chữ: danh sách dòng {t, px, w, c}
// sx < 1: bóp ngang để có kiểu chữ hẹp mà vẫn đủ dấu tiếng Việt
function textBlock(ctx, items, maxW, sx = 1) {
  const lines = []; let h = 0, w = 0;
  for (const it of items) {
    ctx.font = font(it.px, it.w);
    for (const t of wrap(ctx, it.t, maxW / sx, it.max)) { lines.push({ ...it, t, y: h }); w = Math.max(w, ctx.measureText(t).width * sx); h += it.px * 1.3; }
    h += it.gap || 0;
  }
  return { h, w, draw(x, y) {
    ctx.save(); ctx.translate(x, y); ctx.scale(sx, 1);
    for (const l of lines) { ctx.font = font(l.px, l.w); ctx.fillStyle = l.c; ctx.fillText(l.t, 0, l.y); }
    ctx.restore();
  } };
}
const NARROW = 0.86;
// Chỉ in khi giờ chưa được đối chiếu, để người xem không hiểu nhầm
const proof = (d, u, c) => (d.proof ? [{ t: d.proof, px: u * 2.6, w: 500, c }] : []);

function timeHead(ctx, u, d, color) {
  const h = 8.8 * u, fam = (px) => `600 ${px}px "DIN Condensed", Bahnschrift, ${FONT}`;
  ctx.font = fam(100); ctx.textBaseline = 'alphabetic';
  const px = (100 * h) / (ctx.measureText('0').actualBoundingBoxAscent || 71);
  ctx.font = fam(px);
  const w = ctx.measureText(d.time).width, sx = Math.max(0.58, Math.min(1, (2.3 * h * d.time.length) / 5 / w)), tw = w * sx;
  ctx.textBaseline = 'top';
  const right = textBlock(ctx, [{ t: d.date, px: 3.4 * u, w: 500, c: color }, { t: d.weekday, px: 3.4 * u, w: 500, c: color }], 60 * u, NARROW);
  return {
    h, w: tw + 5 * u + right.w,
    draw(x, y) {
      ctx.save(); ctx.translate(x, y + h); ctx.scale(sx, 1); ctx.textBaseline = 'alphabetic';
      ctx.fillStyle = color; ctx.font = fam(px); ctx.fillText(d.time, 0, 0); ctx.restore();
      ctx.fillStyle = '#ffb81c'; ctx.fillRect(x + tw + 2.3 * u, y, 0.5 * u, h);
      right.draw(x + tw + 5 * u, y); 
    },
  };
}

function basic(ctx, u, maxW, d, s) {
  const head = timeHead(ctx, u, d, s.color), gap = 2.2 * u;
  const body = textBlock(ctx, [
    ...(s.company ? [{ t: s.company, px: 3.6 * u, w: 700, c: s.color, max: 2 }] : []),
    ...plain(d, s).map((t) => ({ t, px: 3.6 * u, w: 500, c: s.color, max: 3 })), ...proof(d, u, s.color)], maxW, NARROW);
  return { h: head.h + gap + body.h, w: Math.max(head.w, body.w), draw(x, y) { shadow(ctx, u); head.draw(x, y); body.draw(x, y + head.h + gap); } };
}

function tag(ctx, u, maxW, d, s) {
  const [name, color] = TAGS[s.tag];
  const inner = basic(ctx, u, maxW, d, s);
  ctx.font = font(4.4 * u, 800);
  const w = ctx.measureText(name).width + 5 * u, h = 7.6 * u;
  return {
    h: h + 1.8 * u + inner.h, w: Math.max(w, inner.w),
    draw(x, y) {
      shadow(ctx, u, false); box(ctx, x, y, w, h, 1.2 * u, color);
      ctx.fillStyle = '#fff'; ctx.font = font(4.4 * u, 800); ctx.fillText(name, x + 2.5 * u, y + 1.7 * u);
      inner.draw(x, y + h + 1.8 * u);
    },
  };
}

function site(ctx, u, maxW, d, s) {
  const w = Math.min(maxW, 76 * u), p = 2.8 * u, px = 3.4 * u, col = 22 * u;
  const title = textBlock(ctx, [{ t: s.company || 'ẢNH CÔNG TRƯỜNG', px: 4 * u, w: 800, c: '#1b1400', max: 2 }], w - 2 * p);
  const hh = title.h + 2.4 * u;
  const list = [['Thời gian', `${d.time}  ${d.date}`], ...rows(d, s)].map(([k, v]) => ({ k, b: textBlock(ctx, [{ t: v, px, w: 600, c: s.color, max: 4 }], w - 2 * p - col) }));
  const foot = textBlock(ctx, proof(d, u, 'rgba(255,255,255,.8)'), w - 2 * p);
  const h = hh + p + list.reduce((a, r) => a + r.b.h + 0.9 * u, 0) + 0.6 * u + foot.h + p * 0.6;
  return {
    h, w,
    draw(x, y) {
      shadow(ctx, u, false);
      ctx.save(); ctx.beginPath(); ctx.roundRect(x, y, w, h, 1.6 * u); ctx.clip();
      ctx.fillStyle = 'rgba(14,20,28,.68)'; ctx.fillRect(x, y, w, h);
      ctx.fillStyle = '#ffb000'; ctx.fillRect(x, y, w, hh);
      title.draw(x + p, y + 1.3 * u);
      let cy = y + hh + p;
      for (const r of list) {
        ctx.font = font(px, 500); ctx.fillStyle = 'rgba(255,255,255,.78)'; ctx.fillText(r.k, x + p, cy);
        r.b.draw(x + p + col, cy); cy += r.b.h + 0.9 * u;
      }
      foot.draw(x + p, cy + 0.6 * u); ctx.restore();
    },
  };
}

function map(ctx, u, maxW, d, s) {
  const p = 2 * u, side = 28 * u, tw = maxW - side - 3 * p;
  const body = textBlock(ctx, [
    { t: `${d.time}  ${d.date}`, px: 4.3 * u, w: 700, c: s.color, gap: 0.6 * u, max: 2 },
    ...(s.company ? [{ t: s.company, px: 3.2 * u, w: 700, c: s.color, max: 2 }] : []),
    ...plain(d, s).map((t) => ({ t, px: 3.2 * u, w: 500, c: s.color, max: 3 })), ...proof(d, u, 'rgba(255,255,255,.8)')], tw);
  const h = Math.max(side, body.h) + 2 * p;
  return {
    h,
    draw(x, y) {
      shadow(ctx, u, false);
      box(ctx, x, y, maxW, h, 1.6 * u, 'rgba(14,20,28,.68)');
      const mx = x + p, my = y + p;
      if (d.map) drawMap(ctx, mx, my, side, d);
      else {
        box(ctx, mx, my, side, side, u, 'rgba(255,255,255,.12)');
        ctx.fillStyle = '#fff'; ctx.font = font(3 * u); ctx.fillText('Chưa có bản đồ', mx + 2.5 * u, my + side / 2 - 1.5 * u);
      }
      body.draw(x + side + 2 * p, y + p);
    },
  };
}
