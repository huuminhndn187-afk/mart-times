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
    if (short.some((x) => x[0] === k)) continue;
    out.push(k === 'Địa điểm' || k === 'Nội dung' || k === 'GPS' ? v : `${k}: ${v}`);
  }
  if (short.length) out.push(short.map(([k, v]) => (k === 'Độ cao' ? `Cao ${v}` : v)).join('  ·  '));
  return out;
}

export function drawWatermark(ctx, W, H, d, s) {
  const u = (Math.min(W, H) / 100) * ({ s: 0.82, m: 1, l: 1.22 }[s.size] || 1);
  const m = (Math.min(W, H) / 100) * 4;
  const maxW = Math.min(W - 2 * m, u * 92);
  ctx.save();
  ctx.textBaseline = 'top'; ctx.textAlign = 'left';
  const block = { basic, site, tag, map }[s.template](ctx, u, maxW, d, s);
  block.draw(m, s.position === 'top' ? m : H - m - block.h);
  if (d.logo) {
    const k = Math.min((u * 26) / d.logo.width, (u * 13) / d.logo.height);
    const w = d.logo.width * k, h = d.logo.height * k;
    shadow(ctx, u, false);
    ctx.drawImage(d.logo, W - m - w, s.position === 'top' ? H - m - h : m, w, h);
  }
  ctx.restore();
}

// Khối chữ: danh sách dòng {t, px, w, c}
function textBlock(ctx, items, maxW) {
  const lines = []; let h = 0;
  for (const it of items) {
    ctx.font = font(it.px, it.w);
    for (const t of wrap(ctx, it.t, maxW, it.max)) { lines.push({ ...it, t, y: h }); h += it.px * 1.3; }
    h += it.gap || 0;
  }
  return { h, draw(x, y) { for (const l of lines) { ctx.font = font(l.px, l.w); ctx.fillStyle = l.c; ctx.fillText(l.t, x, y + l.y); } } };
}
const proof = (d, u, c) => ({ t: d.proof, px: u * 2.4, w: 500, c });

function timeHead(ctx, u, d, color, big = 12) {
  ctx.font = font(big * u, 700);
  const tw = ctx.measureText(d.time).width;
  return {
    h: big * u * 1.08,
    draw(x, y) {
      ctx.fillStyle = color; ctx.font = font(big * u, 700); ctx.fillText(d.time, x, y);
      const bx = x + tw + 2.2 * u;
      ctx.fillStyle = '#ffb000'; ctx.fillRect(bx, y + 0.8 * u, 0.7 * u, big * u * 0.82);
      ctx.fillStyle = color; ctx.font = font(3.9 * u, 600);
      ctx.fillText(d.date, bx + 2.6 * u, y + 1.1 * u);
      ctx.fillText(d.weekday, bx + 2.6 * u, y + 6 * u);
    },
  };
}

function basic(ctx, u, maxW, d, s) {
  const head = timeHead(ctx, u, d, s.color, s.seconds ? 10 : 12);
  const body = textBlock(ctx, [
    ...(s.company ? [{ t: s.company, px: 3.6 * u, w: 700, c: s.color, max: 2 }] : []),
    ...plain(d, s).map((t) => ({ t, px: 3.6 * u, w: 500, c: s.color, max: 3 })), proof(d, u, s.color)], maxW);
  return { h: head.h + 1.4 * u + body.h, draw(x, y) { shadow(ctx, u); head.draw(x, y); body.draw(x, y + head.h + 1.4 * u); } };
}

function tag(ctx, u, maxW, d, s) {
  const [name, color] = TAGS[s.tag];
  const inner = basic(ctx, u, maxW, d, s);
  ctx.font = font(4.4 * u, 800);
  const w = ctx.measureText(name).width + 5 * u, h = 7.6 * u;
  return {
    h: h + 1.8 * u + inner.h,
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
  const foot = textBlock(ctx, [proof(d, u, 'rgba(255,255,255,.8)')], w - 2 * p);
  const h = hh + p + list.reduce((a, r) => a + r.b.h + 0.9 * u, 0) + 0.6 * u + foot.h + p * 0.6;
  return {
    h,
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
    ...plain(d, s).map((t) => ({ t, px: 3.2 * u, w: 500, c: s.color, max: 3 })), proof(d, u, 'rgba(255,255,255,.8)')], tw);
  const h = Math.max(side, body.h) + 2 * p;
  return {
    h,
    draw(x, y) {
      shadow(ctx, u, false);
      box(ctx, x, y, maxW, h, 1.6 * u, 'rgba(14,20,28,.68)');
      const mx = x + p, my = y + p;
      if (d.map) ctx.drawImage(d.map, mx, my, side, side);
      else {
        box(ctx, mx, my, side, side, u, 'rgba(255,255,255,.12)');
        ctx.fillStyle = '#fff'; ctx.font = font(3 * u); ctx.fillText('Chưa có bản đồ', mx + 2.5 * u, my + side / 2 - 1.5 * u);
      }
      body.draw(x + side + 2 * p, y + p);
    },
  };
}
