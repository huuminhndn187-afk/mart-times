import { drawWatermark, TAGS } from './watermark.js';
import { insertExif } from './exif.js';
import { Beauty, LOOKS, SLIDERS, isPlain } from './beauty.js';
import * as store from './store.js';
import * as sensors from './sensors.js';
const { live } = sensors;
const $ = (id) => document.getElementById(id);

/* ---------- Cài đặt ---------- */
const DEFAULTS = {
  template: 'basic', tag: 'in', project: '', note: '', person: '', company: '', logo: '',
  showAddress: true, showGps: false, corner: 'map', portrait: '', mirror: true, seconds: false, showWeather: false, showAlt: false, showCompass: false,
  dateFmt: 'long', tz: 'vn', size: 'm', position: 'bottom', color: '#ffffff', quality: 'fhd', ratio: '3:4', facing: 'environment', projects: [], grid: false, v: 2,
  looks: { environment: { id: 'clear', ...LOOKS.clear[1] }, user: { id: 'white', ...LOOKS.white[1] } },
};
let s = { ...DEFAULTS };
try { 
  const old = JSON.parse(localStorage.getItem('settings')) || {};
  // Bản 1: giữ nội dung đã nhập, đổi kiểu dấu sang mẫu mới
  if (!old.v) for (const k of ['showGps', 'dateFmt', 'quality', 'template']) delete old[k];
  if (old.showMap === false) old.corner = 'none';
  delete old.showMap;
  s = { ...s, ...old, v: 2 }; } catch { /* cài đặt hỏng: dùng mặc định */ }
function save() {
  try { localStorage.setItem('settings', JSON.stringify(s)); } catch { toast('Máy hết chỗ, chưa lưu được cài đặt'); }
}

/* ---------- Tiện ích ---------- */
let toastTimer;
function toast(text) {
  const t = $('toast'); t.textContent = text;
  if (t.matches(':popover-open')) t.hidePopover();
  t.showPopover(); // lớp trên cùng, nằm trên cả hộp thoại
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.hidePopover(), 3200);
}
function ask(text, yes, no = 'Hủy') {
  $('askText').textContent = text; $('askYes').textContent = yes; $('askNo').textContent = no; $('askNo').hidden = !no;
  $('ask').showModal();
  return new Promise((ok) => { answer = ok; });
}
// Trả lời thẳng từ nút bấm: sự kiện close có thể tới muộn và lẫn sang hộp kế tiếp
let answer = () => {};
const reply = (v) => { $('ask').close(); answer(v); };
$('askYes').onclick = () => reply(true);
$('askNo').onclick = () => reply(false);
$('ask').oncancel = (e) => { e.preventDefault(); reply(false); };
document.querySelectorAll('[data-close]').forEach((b) => { b.onclick = () => b.closest('dialog').close(); });
$('settings').onclick = (e) => { if (e.target === $('settings')) $('settings').close(); };

const zone = (tz) => (tz === 'device' ? undefined : 'Asia/Ho_Chi_Minh');
function parts(ms, tz) {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: zone(tz), hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const o = Object.fromEntries(f.formatToParts(ms).map((p) => [p.type, p.value]));
  const min = Math.round((Date.UTC(o.year, o.month - 1, o.day, o.hour, o.minute, o.second) - Math.floor(ms / 1000) * 1000) / 60000);
  const a = Math.abs(min), p2 = (n) => String(n).padStart(2, '0');
  return { ...o, offset: `${min < 0 ? '-' : '+'}${p2(Math.floor(a / 60))}:${p2(a % 60)}` };
}
function dateText(p, fmt) {
  if (fmt === 'long') return `${p.day} Tháng ${+p.month}, ${p.year}`;
  if (fmt === 'y-m-d') return `${p.year}-${p.month}-${p.day}`;
  return [p.day, p.month, p.year].join(fmt === 'd-m-y' ? '-' : '/');
}

/* ---------- Dữ liệu in lên ảnh ---------- */
const art = { logo: null, portrait: null };
function loadArt(k) {
  $(`${k}Del`).hidden = !s[k];
  if (!s[k]) { art[k] = null; return paint(); }
  const im = new Image(); im.onload = () => { art[k] = im; paint(); }; im.src = s[k];
}
function snapshot() {
  const t = sensors.now(), p = parts(t.ms, s.tz), pos = live.pos;
  const age = pos ? (performance.now() - live.posAt) / 1000 : 0;
  let gps = live.posError || 'Đang tìm GPS';
  if (pos) {
    gps = `${pos.lat.toFixed(6)}, ${pos.lon.toFixed(6)} (±${Math.round(pos.acc)} m)`;
    if (age > 90) { const q = parts(t.ms - age * 1000, s.tz); gps += `, vị trí lúc ${q.hour}:${q.minute}`; }
  }
  return {
    ms: t.ms, trusted: t.trusted, p, pos, gps, ...art, map: live.map,
    time: `${p.hour}:${p.minute}${s.seconds ? ':' + p.second : ''}`,
    date: dateText(p, s.dateFmt),
    weekday: new Intl.DateTimeFormat('vi-VN', { timeZone: zone(s.tz), weekday: 'long' }).format(t.ms) + (p.offset === '+07:00' ? '' : ` GMT${p.offset}`),
    address: live.address, weather: live.weather, alt: pos?.alt ?? null, heading: live.heading,
    compass: live.heading == null ? '' : sensors.compassText(live.heading),
    proof: t.trusted ? '' : 'Giờ máy, chưa đối chiếu mạng',
  };
}

/* ---------- Khung ngắm ---------- */
const video = $('video'), overlay = $('overlay');
const RATIOS = ['3:4', '9:16', '1:1'];
let stream = null, lens = 1, zoom = 1, busy = false; // lens: mức người dùng chọn, zoom: phần phải cắt số
function ratioValue() {
  const [a, b] = s.ratio.split(':').map(Number);
  const wide = video.videoWidth ? video.videoWidth > video.videoHeight : innerWidth > innerHeight;
  return wide ? b / a : a / b;
}
function layout() {
  const w = $('stageWrap'), r = ratioValue(), W = Math.min(w.clientWidth, w.clientHeight * r);
  $('stage').style.width = `${W}px`; $('stage').style.height = `${W / r}px`;
  const k = Math.min(devicePixelRatio || 1, 3);
  overlay.width = Math.round(W * k); overlay.height = Math.round((W / r) * k);
  video.style.transform = `scale(${s.facing === 'user' ? -zoom : zoom}, ${zoom})`;
  paint();
}
// Phần khung hình được giữ lại theo tỷ lệ và mức phóng
function crop() {
  const vw = video.videoWidth, vh = video.videoHeight, r = ratioValue(), w = Math.min(vw, vh * r) / zoom, h = w / r;
  return { x: (vw - w) / 2, y: (vh - h) / 2, w, h };
}
/* Làm đẹp: vẽ từng khung hình camera qua WebGL đè lên video */
const fx = $('fx'), preview = new Beauty(fx);
let shotFx = null, comparing = false;
const lookNow = () => s.looks[s.facing];
const beautyOn = () => !comparing && !isPlain(lookNow());
function drawFx() {
  const on = !!stream && preview.ok && video.videoWidth > 0 && video.readyState > 1 && beautyOn();
  if (on) {
    const k = Math.min(devicePixelRatio || 1, 2), st = $('stage');
    preview.render(video, video.videoWidth, video.videoHeight, crop(), Math.round(st.clientWidth * k), Math.round(st.clientHeight * k), lookNow());
    fx.style.transform = s.facing === 'user' ? 'scaleX(-1)' : '';
  }
  fx.hidden = !on;
}
function fxLoop() {
  if (!document.hidden) drawFx();
  if (video.requestVideoFrameCallback && stream && video.readyState > 1) video.requestVideoFrameCallback(fxLoop); else setTimeout(fxLoop, 100);
}
function paint() {
  if (!overlay.width) return;
  const g = overlay.getContext('2d'); g.clearRect(0, 0, overlay.width, overlay.height);
  const b = drawWatermark(g, overlay.width, overlay.height, snapshot(), s), k = $('stage').clientWidth / overlay.width, pad = 5;
  Object.assign($('stamp').style, { left: `${b.x * k - pad}px`, top: `${b.y * k - pad}px`, width: `${b.w * k + 2 * pad}px`, height: `${b.h * k + 2 * pad}px` });
}
new ResizeObserver(layout).observe($('stageWrap'));
video.addEventListener('resize', layout);

function chips() {
  const t = sensors.now(), a = $('timeChip'), b = $('gpsChip');
  a.className = `chip ${t.trusted ? 'ok' : ''}`; a.textContent = t.trusted ? 'Giờ mạng' : 'Giờ máy';
  const old = live.pos && performance.now() - live.posAt > 90000;
  b.className = `chip ${live.pos && !old ? (live.pos.acc <= 50 ? 'ok' : '') : live.posError ? 'bad' : ''}`;
  b.textContent = live.pos && !old ? `GPS ±${Math.round(live.pos.acc)} m` : live.posError || (old ? 'GPS cũ' : 'Đang tìm GPS');
}
sensors.onChange(() => { chips(); paint(); });
setInterval(() => { if (!document.hidden) { chips(); paint(); } }, 1000);
$('timeChip').onclick = async () => {
  await sensors.syncTime();
  toast(sensors.now().trusted ? 'Đang dùng giờ mạng, không theo đồng hồ điện thoại' : 'Chưa lấy được giờ mạng. Ảnh sẽ ghi rõ là giờ máy');
};
$('gpsChip').onclick = $('placeBtn').onclick = async () => {
  const p = live.pos;
  const text = p ? `${live.address || 'Chưa tra được địa chỉ'}\n\n${p.lat.toFixed(6)}, ${p.lon.toFixed(6)}\nSai số khoảng ${Math.round(p.acc)} m`
    : live.posError === 'Chưa cho phép vị trí' ? 'Chưa cho phép vị trí. Bật ở Cài đặt > Quyền riêng tư > Dịch vụ định vị > Trang web Safari.' : 'Đang tìm GPS. Hãy ra chỗ thoáng nếu chờ lâu.';
  if (await ask(text, 'Cập nhật vị trí', 'Đóng')) sensors.startGps();
};

/* Ống kính góc rộng: iPhone liệt kê thành camera riêng, hoặc cho zoom xuống 0,5 */
let wideId = '', wideZoom = false;
const zoomRange = (track) => track.getCapabilities?.().zoom;
async function findWide(track) {
  if (s.facing === 'user') { wideId = ''; wideZoom = false; return; }
  if (lens !== 0.5 || !wideId) wideZoom = zoomRange(track)?.min <= 0.5;
  const list = await navigator.mediaDevices.enumerateDevices().catch(() => []);
  wideId = list.find((d) => d.kind === 'videoinput' && /ultra|siêu rộng|cực rộng/i.test(d.label) && !/front|trước/i.test(d.label))?.deviceId || '';
}
async function applyLens(track) {
  const want = lens === 0.5 && wideId ? 1 : lens, z = zoomRange(track);
  zoom = Math.max(1, want);
  if (z && want >= z.min && want <= z.max) {
    try { await track.applyConstraints({ advanced: [{ zoom: want }] }); if (track.getSettings().zoom === want) zoom = 1; } catch { /* máy không cho: cắt số */ }
  }
}
for (const b of $('lenses').children) b.onclick = async () => {
  const next = +b.value, swap = wideId && (next === 0.5 || lens === 0.5) && next !== lens;
  lens = next; labels();
  if (swap || !stream) return startCamera();
  await applyLens(stream.getVideoTracks()[0]); layout();
};

let camRun = 0;
async function startCamera() {
  const run = ++camRun;
  stopCamera(); $('blocked').hidden = true;
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('unsupported');
    const got = await navigator.mediaDevices.getUserMedia({ audio: false, video: { ...(lens === 0.5 && wideId ? { deviceId: { exact: wideId } } : { facingMode: s.facing }), width: { ideal: 1920 }, height: { ideal: 1440 } } });
    if (run !== camRun) return got.getTracks().forEach((t) => t.stop());
    stream = got; video.srcObject = got; await video.play();
    const track = got.getVideoTracks()[0];
    track.onended = () => { if (stream === got && !document.hidden) blocked('Camera đã bị ngắt.'); };
    $('torch').hidden = !track.getCapabilities?.().torch; $('torch').setAttribute('aria-pressed', 'false');
    await findWide(track); await applyLens(track);
    if (run !== camRun) return;
    $('shutter').disabled = false; labels(); layout();
  } catch (e) {
    if (run !== camRun) return;
    if (e.name === 'NotAllowedError') blocked('Chưa có quyền dùng camera. Bấm nút dưới rồi chọn Cho phép.');
    else if (e.message === 'unsupported') blocked('Trang này cần mở bằng địa chỉ https trong Safari.');
    else blocked('Không mở được camera. Hãy đóng app khác đang dùng camera rồi thử lại.');
  }
}
function stopCamera() { stream?.getTracks().forEach((t) => t.stop()); stream = null; $('shutter').disabled = true; }
function blocked(text) { stopCamera(); $('blockedText').textContent = text; $('blocked').hidden = false; }
$('retry').onclick = startCamera;
$('flip').onclick = () => { s.facing = s.facing === 'user' ? 'environment' : 'user'; lens = 1; save(); labels(); startCamera(); };
$('torch').onclick = async () => {
  const on = $('torch').getAttribute('aria-pressed') !== 'true';
  try { await stream.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: on }] }); $('torch').setAttribute('aria-pressed', on); } catch { toast('Không bật được đèn'); }
};
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { camRun++; stopCamera(); } else { startCamera(); sensors.syncTime(); sensors.startGps(); }
});

/* ---------- Chụp ---------- */
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha = async (buf) => hex(await crypto.subtle.digest('SHA-256', buf));
const newCode = () => { const a = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', r = crypto.getRandomValues(new Uint8Array(8)); return [...r].map((n, i) => (i === 4 ? '-' : '') + a[n % a.length]).join(''); };

// Cạnh dài: HD 1280, Full HD 1920 điểm ảnh (ảnh vuông lấy cạnh ngắn của khổ 3:4)
function outSize(r) {
  const L = s.quality === 'hd' ? 1280 : 1920;
  if (s.ratio === '1:1') return [L * 0.75, L * 0.75];
  return r > 1 ? [L, Math.round(L / r)] : [Math.round(L * r), L];
}
$('shutter').onclick = async () => {
  if (busy || !video.videoWidth) return;
  busy = true; $('shutter').disabled = true;
  if (s.showCompass) sensors.startCompass();
  try {
    const code = newCode(), d = snapshot(), set = { ...s }; // chốt số liệu cùng lúc với khung hình
    const vw = video.videoWidth, vh = video.videoHeight, r = ratioValue();
    const c = crop(), look = { ...lookNow() };
    const [ow, oh] = outSize(r);
    const cv = document.createElement('canvas'); cv.width = ow; cv.height = oh;
    const g = cv.getContext('2d');
    g.imageSmoothingQuality = 'high';
    const flip = s.facing === 'user' && s.mirror; // chỉ lật hình, chữ đóng dấu vẽ sau nên không ngược
    if (flip) g.setTransform(-1, 0, 0, 1, ow, 0);
    let styled = false;
    if (!isPlain(look)) {
      shotFx ||= new Beauty(document.createElement('canvas'));
      styled = shotFx.render(video, vw, vh, c, ow, oh, look);
      if (styled) g.drawImage(shotFx.canvas, 0, 0);
    }
    if (!styled) g.drawImage(video, c.x, c.y, c.w, c.h, 0, 0, ow, oh);
    g.setTransform(1, 0, 0, 1, 0, 0);
    $('flash').classList.remove('on'); void $('flash').offsetWidth; $('flash').classList.add('on');
    drawWatermark(g, cv.width, cv.height, d, set);
    const blob = await new Promise((ok) => cv.toBlob(ok, 'image/jpeg', 0.92));
    if (!blob) throw new Error('Không tạo được ảnh');
    const p = d.p, buf = insertExif(new Uint8Array(await blob.arrayBuffer()), {
      local: `${p.year}:${p.month}:${p.day} ${p.hour}:${p.minute}:${p.second}`, offset: p.offset, utc: new Date(d.ms),
      lat: d.pos?.lat, lon: d.pos?.lon, alt: d.pos?.alt, heading: d.heading,
    }).buffer;
    const tc = document.createElement('canvas'), k = 240 / Math.min(cv.width, cv.height);
    tc.width = cv.width * k; tc.height = cv.height * k; tc.getContext('2d').drawImage(cv, 0, 0, tc.width, tc.height);
    const meta = {
      id: crypto.randomUUID(), code, size: `${ow}×${oh}`, look: styled ? LOOKS[look.id]?.[0] || 'Tự chỉnh' : '', ts: d.ms, tz: set.tz, trusted: d.trusted, hash: await sha(buf), thumb: tc.toDataURL('image/jpeg', 0.7),
      name: `${p.year}${p.month}${p.day}_${p.hour}${p.minute}${p.second}_${code}.jpg`,
      lat: d.pos?.lat ?? null, lon: d.pos?.lon ?? null, acc: d.pos?.acc ?? null, address: d.address,
      project: set.project, note: set.note, person: set.person, tag: set.template === 'tag' ? TAGS[set.tag][0] : '',
    };
    cv.width = 0;
    try { await store.addPhoto(meta, buf); setThumb(meta); fresh.set(meta.id, toFile(meta, buf)); freshChanged(); } catch {
      openViewer(meta, buf); toast('Bộ nhớ app đã đầy. Hãy lưu ảnh này ra ngoài ngay');
    }
  } catch (e) { console.error(e); toast('Chụp chưa được, hãy thử lại'); } finally { busy = false; $('shutter').disabled = !stream; }
};
function setThumb(m) { const b = $('thumb'); b.classList.toggle('has', !!m); b.style.backgroundImage = m ? `url(${m.thumb})` : ''; }

/* ---------- Nút nhanh và biểu mẫu ---------- */
function labels() {
  $('ratio').textContent = s.ratio; $('quality').textContent = s.quality === 'hd' ? 'HD' : 'Full HD';
  for (const b of $('lenses').children) { b.setAttribute('aria-pressed', +b.value === lens); b.textContent = b.value + (+b.value === lens ? 'x' : ''); if (b.value === '0.5') b.hidden = !(wideId || wideZoom); }
  for (const b of $('modes').children) b.setAttribute('aria-pressed', b.value === s.template);
  $('beautyBtn').setAttribute('aria-pressed', !isPlain(lookNow()));
  $('gridBtn').setAttribute('aria-pressed', s.grid); $('gridLines').hidden = !s.grid;
  $('projectBtn').textContent = s.project ? `${s.project}  →` : 'Thêm tên dự án  →';
  $('tags').hidden = s.template !== 'tag';
  for (const b of $('tags').children) b.setAttribute('aria-pressed', b.value === s.tag);
}
for (const [k, [name]] of Object.entries(TAGS)) {
  const b = Object.assign(document.createElement('button'), { value: k, textContent: name[0] + name.slice(1).toLowerCase() });
  b.onclick = () => { s.tag = k; save(); labels(); paint(); };
  $('tags').append(b);
}
$('ratio').onclick = () => { s.ratio = RATIOS[(RATIOS.indexOf(s.ratio) + 1) % 3]; save(); labels(); layout(); };
$('quality').onclick = () => { s.quality = s.quality === 'hd' ? 'fhd' : 'hd'; save(); labels(); const [a, b] = outSize(ratioValue()); toast(`Ảnh ${$('quality').textContent}: ${a}×${b} điểm ảnh`); };
$('gridBtn').onclick = () => { s.grid = !s.grid; save(); labels(); };
for (const b of $('modes').children) b.onclick = () => { s.template = b.value; save(); wanted(); labels(); layout(); };
/* Bảng làm đẹp: camera trước và sau nhớ riêng */
const bars = {};
for (const [k, name, min] of SLIDERS) {
  const row = document.createElement('label'), input = Object.assign(document.createElement('input'), { type: 'range', min, max: min < 0 ? 50 : 100 }), out = document.createElement('output');
  row.className = 'slide'; row.append(name, input, out); $('sliders').append(row); bars[k] = { input, out };
  input.oninput = () => { s.looks[s.facing] = { ...lookNow(), id: 'custom', [k]: +input.value }; save(); showLook(); };
}
for (const [id, [name, v]] of Object.entries(LOOKS)) {
  const b = Object.assign(document.createElement('button'), { value: id, textContent: name });
  b.onclick = () => { s.looks[s.facing] = { id, ...v }; save(); showLook(); };
  $('looks').append(b);
}
function showLook() {
  const v = lookNow();
  for (const [k] of SLIDERS) { bars[k].input.value = v[k]; bars[k].out.textContent = v[k]; }
  for (const b of $('looks').children) b.setAttribute('aria-pressed', b.value === v.id);
  labels(); drawFx();
}
$('beautyBtn').onclick = () => {
  if (!preview.ok) return toast('Máy này chưa hỗ trợ làm đẹp ảnh');
  showLook(); $('beauty').showModal();
};
$('beauty').onclick = (e) => { if (e.target === $('beauty')) $('beauty').close(); };
$('compare').onpointerdown = () => { comparing = true; drawFx(); };
for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) $('compare').addEventListener(ev, () => { comparing = false; drawFx(); });
$('compare').oncontextmenu = (e) => e.preventDefault();
const form = $('form');
function openSettings(focus) {
  for (const el of form.elements) {
    if (!el.name) continue;
    if (el.type === 'radio') el.checked = s[el.name] === el.value; else if (el.type === 'checkbox') el.checked = s[el.name]; else el.value = s[el.name];
  }
  $('projects').replaceChildren(...s.projects.map((p) => new Option(p, p)));
  $('settings').showModal();
  if (focus) form.elements[focus].focus(); else form.scrollTop = 0;
}
$('openSet').onclick = $('menu').onclick = $('stamp').onclick = () => openSettings();
$('noteBtn').onclick = () => openSettings('note');
$('projectBtn').onclick = () => openSettings('project');
form.onsubmit = (e) => { e.preventDefault(); $('settings').close(); };
form.oninput = async (e) => {
  const el = e.target; if (!el.name) return;
  s[el.name] = el.type === 'checkbox' ? el.checked : el.value;
  if (el.name === 'corner' && el.value === 'card' && !s.portrait) toast('Chọn ảnh chân dung để hiện thẻ tên');
  if (el.name === 'showCompass' && el.checked && !(await sensors.startCompass())) { el.checked = s.showCompass = false; toast('Máy chưa cho phép dùng la bàn'); }
  save(); wanted(); labels(); layout();
};
$('settings').onclose = () => {
  for (const k of ['project', 'note', 'person', 'company']) s[k] = s[k].trim();
  if (s.project) s.projects = [s.project, ...s.projects.filter((p) => p !== s.project)].slice(0, 30);
  save(); labels(); paint();
};
const wanted = () => sensors.setWanted({ address: s.showAddress, weather: s.showWeather, map: s.template === 'map' || (s.corner === 'map' && s.template !== 'site') });
for (const k of ['logo', 'portrait']) {
  $(`${k}Pick`).onclick = () => $(`${k}File`).click();
  $(`${k}Del`).onclick = () => { s[k] = ''; if (k === 'portrait' && s.corner === 'card') setCorner('map'); save(); loadArt(k); };
  $(`${k}File`).onchange = (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    const url = URL.createObjectURL(f), im = new Image();
    im.onload = () => {
      const r = Math.min(1, 480 / Math.max(im.width, im.height)), c = document.createElement('canvas');
      c.width = im.width * r; c.height = im.height * r;
      const g = c.getContext('2d'); g.drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      // Ảnh nền trong suốt giữ PNG, còn lại dùng JPEG cho nhẹ
      const px = g.getImageData(0, 0, c.width, c.height).data; let clear = false;
      for (let i = 3; i < px.length; i += 4) if (px[i] < 250) { clear = true; break; }
      s[k] = clear ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', 0.9);
      if (k === 'portrait') setCorner('card');
      save(); loadArt(k);
    };
    im.onerror = () => { URL.revokeObjectURL(url); toast('Không đọc được tệp ảnh này'); }; im.src = url;
  };
}
function setCorner(v) { s.corner = v; for (const r of form.elements.corner) r.checked = r.value === v; wanted(); }

/* ---------- Thư viện ---------- */
let photos = [], picking = false;
const picked = new Map(); // id -> File, nạp sẵn để iOS cho mở bảng chia sẻ ngay khi bấm
const toFile = (m, buf) => new File([buf], m.name, { type: 'image/jpeg', lastModified: m.ts });
const visible = () => photos.filter((m) => !$('filter').value || m.project === $('filter').value.slice(1));
async function reload() {
  photos = await store.listPhotos(); setThumb(photos[0]);
  const keep = $('filter').value, names = [...new Set(photos.map((m) => m.project))];
  $('filter').replaceChildren(new Option('Tất cả dự án', ''), ...names.map((n) => new Option(n || 'Chưa ghi dự án', '=' + n)));
  $('filter').value = names.includes(keep.slice(1)) ? keep : '';
  grid();
}
function grid() {
  const out = []; let day = '', cells;
  for (const m of visible()) {
    const p = parts(m.ts, m.tz), d = dateText(p, 'd/m/y');
    if (d !== day) { day = d; const h = document.createElement('h3'); h.textContent = d; cells = document.createElement('div'); cells.className = 'cells'; out.push(h, cells); }
    const b = document.createElement('button');
    b.style.backgroundImage = `url(${m.thumb})`; b.setAttribute('aria-label', `Ảnh lúc ${p.hour}:${p.minute} ${m.note || m.project}`);
    if (picking) b.setAttribute('aria-pressed', picked.has(m.id));
    b.onclick = () => (picking ? toggle(m, b) : store.getFile(m.id).then((buf) => openViewer(m, buf)));
    cells.append(b);
  }
  if (!out.length) { const e = document.createElement('p'); e.className = 'empty'; e.textContent = 'Chưa có ảnh nào. Ảnh bạn chụp sẽ nằm ở đây.'; out.push(e); }
  $('grid').replaceChildren(...out); selBar();
}
async function toggle(m, b) {
  if (picked.has(m.id)) picked.delete(m.id);
  else { picked.set(m.id, null); store.getFile(m.id).then((buf) => { if (picked.has(m.id)) picked.set(m.id, toFile(m, buf)); }); }
  b.setAttribute('aria-pressed', picked.has(m.id)); selBar();
}
function selBar() { $('selBar').hidden = !picking || !picked.size; $('selCount').textContent = `${picked.size} ảnh`; $('select').textContent = picking ? 'Bỏ chọn' : 'Chọn'; }
function setPicking(v) { picking = v; picked.clear(); grid(); }
$('select').onclick = () => setPicking(!picking);
$('filter').onchange = () => setPicking(false);
$('openLib').onclick = async () => { $('library').showModal(); try { await reload(); } catch { toast('Không đọc được thư viện ảnh'); } };
$('library').onclose = () => { picking = false; picked.clear(); };

/* Ảnh mới chụp chưa lưu ra ứng dụng Ảnh. iOS chỉ cho lưu qua bảng Chia sẻ, nên gom lại để bấm một lần */
const fresh = new Map();
function freshChanged() {
  localStorage.setItem('fresh', JSON.stringify([...fresh.keys()]));
  $('saveNew').hidden = !fresh.size; $('saveNew').textContent = `Lưu ${fresh.size} ảnh`;
}
function exported(ids) { ids.forEach((id) => fresh.delete(id)); freshChanged(); }
$('saveNew').onclick = async () => {
  const batch = [...fresh].slice(0, 20);
  if (await share(batch.map(([, f]) => f))) { exported(batch.map(([id]) => id)); toast('Đã chuyển ảnh ra khỏi app'); }
};
async function loadFresh() {
  let ids = []; try { ids = JSON.parse(localStorage.getItem('fresh')) || []; } catch { /* bỏ qua */ }
  const all = new Map((await store.listPhotos()).map((m) => [m.id, m]));
  for (const id of ids.slice(-40)) { const m = all.get(id), buf = m && await store.getFile(id); if (buf) fresh.set(id, toFile(m, buf)); }
  if (fresh.size) freshChanged();
}

// Trả về true khi người dùng đã chọn nơi lưu hoặc gửi
async function share(files) {
  if (files.some((f) => !f)) { toast('Đang chuẩn bị ảnh, bấm lại sau giây lát'); return false; }
  if (navigator.canShare?.({ files })) {
    try { await navigator.share({ files }); return true; } catch (e) { if (e.name !== 'AbortError') toast('Chưa gửi được, hãy thử với ít ảnh hơn'); return false; }
  }
  for (const f of files) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
  return true;
}
async function remove(ids) {
  if (!(await ask(`Xóa ${ids.length} ảnh khỏi app? Không khôi phục được. Ảnh đã lưu ra ngoài vẫn còn.`, 'Xóa'))) return false;
  try { await store.removePhotos(ids); exported(ids); await reload(); return true; } catch { toast('Chưa xóa được'); return false; }
}
$('selShare').onclick = async () => { const ids = [...picked.keys()]; if (await share([...picked.values()])) exported(ids); };
$('selDel').onclick = async () => { if (await remove([...picked.keys()])) setPicking(false); };

const describe = (m) => {
  const p = parts(m.ts, m.tz);
  return [`${p.hour}:${p.minute}:${p.second} ngày ${dateText(p, 'd/m/y')} (${m.trusted ? 'giờ mạng' : 'giờ máy, chưa đối chiếu'})`, m.address, [m.tag, m.project, m.note].filter(Boolean).join(' · '), [`Mã ${m.code}`, m.size, m.look && `Bộ lọc ${m.look}`].filter(Boolean).join(' · ')].filter(Boolean).join('\n');
};
let current = null;
function openViewer(m, buf) {
  if (!buf) return toast('Không tìm thấy tệp ảnh này');
  const file = toFile(m, buf); current = { m, file, url: URL.createObjectURL(file) };
  $('vImg').src = current.url; $('vImg').alt = m.note || m.project || 'Ảnh đã chụp'; $('vText').textContent = describe(m);
  $('vMap').hidden = m.lat == null; $('vMap').href = `https://maps.apple.com/?q=${m.lat},${m.lon}`;
  $('viewer').showModal();
}
$('viewer').onclose = () => { URL.revokeObjectURL(current?.url); $('vImg').removeAttribute('src'); current = null; };
$('vShare').onclick = async () => { const { m, file } = current; if (await share([file])) exported([m.id]); };
$('vDel').onclick = async () => { if (await remove([current.m.id])) $('viewer').close(); };

$('csv').onclick = () => {
  const list = visible(); if (!list.length) return toast('Chưa có ảnh để xuất');
  const cell = (v) => { v = String(v ?? ''); if (/^[=+\-@]/.test(v) && isNaN(v)) v = `'${v}`; return `"${v.replace(/"/g, '""')}"`; };
  const lines = [['Ngày', 'Giờ', 'Nguồn giờ', 'Nhãn', 'Dự án', 'Nội dung', 'Người chụp', 'Địa chỉ', 'Vĩ độ', 'Kinh độ', 'Sai số (m)', 'Mã ảnh', 'Tên tệp', 'SHA-256'],
    ...list.map((m) => { const p = parts(m.ts, m.tz); return [dateText(p, 'd/m/y'), `${p.hour}:${p.minute}:${p.second}`, m.trusted ? 'Mạng' : 'Máy', m.tag, m.project, m.note, m.person, m.address, m.lat, m.lon, m.acc && Math.round(m.acc), m.code, m.name, m.hash]; })];
  share([new File(['\ufeff' + lines.map((r) => r.map(cell).join(',')).join('\r\n')], 'danh-sach-anh.csv', { type: 'text/csv' })]);
};
$('verify').onclick = async () => { photos = await store.listPhotos().catch(() => []); if (await ask('Chọn một ảnh gốc để kiểm tra ảnh có bị sửa sau khi chụp không. Chỉ kiểm tra được ảnh chụp bằng máy này và còn trong Thư viện.', 'Chọn ảnh')) $('checkFile').click(); };
$('check').onclick = () => $('checkFile').click();
$('checkFile').onchange = async (e) => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  const h = await sha(await f.arrayBuffer()), m = photos.find((x) => x.hash === h);
  ask(m ? `Ảnh còn nguyên gốc, đúng như lúc chụp.\n\n${describe(m)}` : 'Không khớp ảnh gốc nào trong app trên máy này.\n\nẢnh có thể đã bị sửa, bị Zalo nén lại, chụp từ máy khác hoặc đã xóa khỏi app.', 'Đóng', '');
};

/* ---------- Khởi động ---------- */
labels(); loadArt('logo'); loadArt('portrait'); wanted(); layout(); chips();
fxLoop();
startCamera(); sensors.syncTime(); sensors.startGps();
if (s.showCompass) addEventListener('click', () => sensors.startCompass(), { once: true });
store.listPhotos().then((l) => { setThumb(l[0]); return loadFresh(); }).catch(() => toast('Không mở được bộ nhớ ảnh. Hãy tắt chế độ duyệt web riêng tư'));
navigator.storage?.persist?.();
if (navigator.serviceWorker?.controller) navigator.serviceWorker.addEventListener('controllerchange', () => { if (!busy && !document.querySelector('dialog[open]')) location.reload(); }, { once: true });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(console.warn);
const ios = /iPhone|iPad/.test(navigator.userAgent), installed = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
$('install').hidden = !ios || installed || !!sessionStorage.getItem('noInstall');
$('installNo').onclick = () => { $('install').hidden = true; sessionStorage.setItem('noInstall', 1); };
