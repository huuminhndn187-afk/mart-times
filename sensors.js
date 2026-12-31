// Giờ mạng, GPS, địa chỉ, thời tiết, la bàn, bản đồ.
export const live = { pos: null, posAt: 0, posError: '', address: '', weather: '', heading: null, map: null };
let changed = () => {};
export const onChange = (fn) => { changed = fn; };

/* ---- Giờ mạng: đọc tiêu đề Date của máy chủ, sau đó đếm bằng đồng hồ đơn điệu ---- */
let anchor = null, syncing = null;
const drift = () => Date.now() - performance.now();
export function now() {
  // Đồng hồ điện thoại bị chỉnh, hoặc máy vừa ngủ: bỏ mốc cũ, đồng bộ lại
  if (anchor && Math.abs(drift() - anchor.drift) > 2000) { anchor = null; syncTime(); }
  return anchor ? { ms: anchor.server + performance.now() - anchor.at, trusted: true } : { ms: Date.now(), trusted: false };
}
export function syncTime() {
  return (syncing ||= (async () => {
    try {
      const t0 = performance.now();
      // Địa chỉ ngẫu nhiên không tồn tại, nên bộ nhớ đệm không thể trả về giờ cũ
      const r = await fetch(`./__time/${crypto.randomUUID()}`, { method: 'HEAD', cache: 'no-store', signal: AbortSignal.timeout(8000) });
      const at = performance.now(), date = Date.parse(r.headers.get('date'));
      if (!date || at - t0 > 5000 || +(r.headers.get('age') || 0) > 0) return;
      anchor = { server: date + 500 + (at - t0) / 2, at, drift: drift() };
    } catch { /* mất mạng: giữ mốc đang có */ } finally { syncing = null; changed(); }
  })());
}

/* ---- GPS ---- */
export function distance(a, b) {
  const r = Math.PI / 180, x = (b.lon - a.lon) * r * Math.cos(((a.lat + b.lat) / 2) * r), y = (b.lat - a.lat) * r;
  return Math.hypot(x, y) * 6371000;
}
let watch = null, want = {};
export function startGps() {
  if (!navigator.geolocation) { live.posError = 'Máy không hỗ trợ GPS'; return changed(); }
  if (watch != null) navigator.geolocation.clearWatch(watch);
  watch = navigator.geolocation.watchPosition((p) => {
    const c = p.coords;
    live.pos = { lat: c.latitude, lon: c.longitude, acc: c.accuracy, alt: c.altitude };
    live.posAt = performance.now(); live.posError = '';
    refresh(); changed();
  }, (e) => { live.posError = e.code === 1 ? 'Chưa cho phép vị trí' : 'Không bắt được GPS'; changed(); },
  { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
}
export const setWanted = (w) => { want = w; refresh(); };
function refresh() {
  if (!live.pos) return;
  if (want.address) updateAddress();
  if (want.weather) updateWeather();
  if (want.map) updateMap();
}
addEventListener('online', () => { syncTime(); refresh(); });

/* ---- Địa chỉ (OpenStreetMap Nominatim), nhớ lại để dùng khi mất mạng ---- */
let places = [];
try { places = JSON.parse(localStorage.getItem('places3')) || []; } catch { /* dữ liệu hỏng: bắt đầu lại */ }
let addrAt = -1e9, addrBusy = false;
function nearest(max) {
  return places.map((p) => [distance(p, live.pos), p]).filter(([m]) => m < max).sort((a, b) => a[0] - b[0])[0]?.[1];
}
const short = (x) => x && x.replace(/^Phường /, 'P. ').replace(/^Đường /, '');
export function formatAddress(j) {
  const a = j.address || {};
  const areas = [a.suburb, a.quarter, a.village, a.city_district, a.town, a.municipality, a.neighbourhood, a.hamlet].filter(Boolean);
  const ward = areas.find((x) => /^(Phường|Xã|Thị trấn|Đặc khu) /.test(x)) || areas[0];
  const building = j.category === 'building' || a.building ? j.name || a.building : '';
  const parts = [building, [a.house_number, short(a.road)].filter(Boolean).join(' '), short(ward), a.county, a.city, a.state].filter(Boolean);
  return [...new Set(parts)].join(', ') || j.display_name || '';
}
async function updateAddress() {
  const near = nearest(30);
  if (near) { live.address = near.text; return; }
  live.address = nearest(120)?.text || '';
  if (addrBusy || !navigator.onLine || performance.now() - addrAt < 6000) return;
  addrBusy = true; addrAt = performance.now();
  const at = { lat: live.pos.lat, lon: live.pos.lon };
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&accept-language=vi&lat=${at.lat}&lon=${at.lon}`, { signal: AbortSignal.timeout(10000) });
    const j = await r.json(), text = formatAddress(j);
    if (text) {
      places = [{ ...at, text }, ...places].slice(0, 200);
      localStorage.setItem('places3', JSON.stringify(places));
      if (distance(at, live.pos) < 120) live.address = text;
    }
  } catch { /* sẽ thử lại ở lần GPS kế tiếp */ } finally { addrBusy = false; changed(); }
}

/* ---- Thời tiết (Open-Meteo) ---- */
const SKY = [[0, 'Trời quang'], [2, 'Ít mây'], [3, 'Nhiều mây'], [48, 'Sương mù'], [57, 'Mưa phùn'], [67, 'Mưa'], [77, 'Tuyết'], [82, 'Mưa rào'], [86, 'Mưa tuyết'], [99, 'Dông']];
let wx = null, wxTry = -1e9;
async function updateWeather() {
  const age = wx ? performance.now() - wx.at : Infinity;
  if (wx && (age > 3600e3 || distance(wx.pos, live.pos) > 10000)) live.weather = '';
  if (wx && age < 900e3 && distance(wx.pos, live.pos) < 3000) return;
  if (!navigator.onLine || performance.now() - wxTry < 30000) return;
  wxTry = performance.now();
  const pos = live.pos;
  try {
    const r = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${pos.lat.toFixed(2)}&longitude=${pos.lon.toFixed(2)}&current=temperature_2m,relative_humidity_2m,weather_code`, { signal: AbortSignal.timeout(10000) });
    const c = (await r.json()).current;
    live.weather = `${Math.round(c.temperature_2m)}°C ${SKY.find(([n]) => c.weather_code <= n)[1]}, ẩm ${c.relative_humidity_2m}%`;
    wx = { at: performance.now(), pos }; changed();
  } catch { /* thử lại sau */ }
}

/* ---- Bản đồ nhỏ (ô bản đồ OpenStreetMap) ---- */
let mapPos = null, mapBusy = false, mapTry = -1e9;
async function updateMap() {
  if (mapPos && distance(mapPos, live.pos) < 25) return;
  if (mapPos && distance(mapPos, live.pos) > 200) { live.map = null; mapPos = null; }
  if (mapBusy || !navigator.onLine || performance.now() - mapTry < 8000) return;
  mapBusy = true; mapTry = performance.now();
  const pos = live.pos, z = 17, n = 2 ** z, S = 384, sin = Math.sin(pos.lat * Math.PI / 180);
  const px = (pos.lon + 180) / 360 * n * 256, py = (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * n * 256;
  const left = px - S / 2, top = py - S / 2, cv = Object.assign(document.createElement('canvas'), { width: S, height: S }), g = cv.getContext('2d'), jobs = [];
  for (let x = Math.floor(left / 256); x * 256 < left + S; x++) for (let y = Math.floor(top / 256); y * 256 < top + S; y++) {
    jobs.push(new Promise((ok, no) => {
      const im = new Image(); im.crossOrigin = 'anonymous'; im.referrerPolicy = 'strict-origin-when-cross-origin';
      im.onload = () => { g.drawImage(im, Math.round(x * 256 - left), Math.round(y * 256 - top)); ok(); };
      im.onerror = no; im.src = `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;
    }));
  }
  try {
    await Promise.all(jobs);
    g.fillStyle = 'rgba(255,255,255,.85)'; g.fillRect(S - 196, S - 32, 196, 32);
    g.fillStyle = '#222'; g.font = '20px sans-serif'; g.fillText('© OpenStreetMap', S - 188, S - 12, 172);
    live.map = cv; mapPos = pos;
  } catch { /* thử lại sau */ } finally { mapBusy = false; changed(); }
}

/* ---- La bàn: iOS bắt buộc xin quyền ngay trong một lần chạm ---- */
let compassOn = false;
export async function startCompass() {
  if (compassOn) return true;
  const D = window.DeviceOrientationEvent;
  if (!D) return false;
  try { if (D.requestPermission && (await D.requestPermission()) !== 'granted') return false; } catch { return false; }
  compassOn = true;
  addEventListener('deviceorientation', (e) => { if (e.webkitCompassHeading != null) live.heading = e.webkitCompassHeading; });
  return true;
}
export const compassText = (h) => `${Math.round(h) % 360}° ${['Bắc', 'Đông Bắc', 'Đông', 'Đông Nam', 'Nam', 'Tây Nam', 'Tây', 'Tây Bắc'][Math.round(h / 45) % 8]}`;
