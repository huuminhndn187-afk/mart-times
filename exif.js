// Ghi EXIF (giờ chụp + GPS) vào đầu tệp JPEG để app Ảnh, Google Earth... đọc được vị trí.
const enc = new TextEncoder();
const ascii = (s) => { const b = enc.encode(s + '\0'); return { type: 2, count: b.length, bytes: b }; };
const bytes = (a) => ({ type: 1, count: a.length, bytes: Uint8Array.from(a) });
const long = (n) => { const b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n); return { type: 4, count: 1, bytes: b }; };
const rational = (list) => {
  const b = new Uint8Array(list.length * 8), v = new DataView(b.buffer);
  list.forEach(([n, d], i) => { v.setUint32(i * 8, n); v.setUint32(i * 8 + 4, d); });
  return { type: 5, count: list.length, bytes: b };
};
const pad2 = (n) => n + (n % 2);
const ifdSize = (e) => 2 + e.length * 12 + 4 + e.reduce((s, [, f]) => s + (f.bytes.length > 4 ? pad2(f.bytes.length) : 0), 0);

function writeIfd(entries, offset) {
  const out = new Uint8Array(ifdSize(entries)), v = new DataView(out.buffer);
  v.setUint16(0, entries.length);
  let data = 2 + entries.length * 12 + 4;
  entries.forEach(([tag, f], i) => {
    const p = 2 + i * 12;
    v.setUint16(p, tag); v.setUint16(p + 2, f.type); v.setUint32(p + 4, f.count);
    if (f.bytes.length <= 4) out.set(f.bytes, p + 8);
    else { v.setUint32(p + 8, offset + data); out.set(f.bytes, data); data += pad2(f.bytes.length); }
  });
  return out;
}
function dms(x) {
  const total = Math.round(Math.abs(x) * 3600 * 1000);
  return rational([[Math.floor(total / 3600000), 1], [Math.floor(total / 60000) % 60, 1], [total % 60000, 1000]]);
}

export function buildExif({ local, offset, utc, lat, lon, alt, heading }) {
  const p = (n) => String(n).padStart(2, '0');
  const exif = [[0x9003, ascii(local)], [0x9004, ascii(local)]];
  if (offset) exif.push([0x9010, ascii(offset)], [0x9011, ascii(offset)]);
  const gps = [];
  if (lat != null) {
    gps.push([0, bytes([2, 3, 0, 0])], [1, ascii(lat < 0 ? 'S' : 'N')], [2, dms(lat)], [3, ascii(lon < 0 ? 'W' : 'E')], [4, dms(lon)]);
    if (alt != null) gps.push([5, bytes([alt < 0 ? 1 : 0])], [6, rational([[Math.round(Math.abs(alt) * 100), 100]])]);
    gps.push([7, rational([[utc.getUTCHours(), 1], [utc.getUTCMinutes(), 1], [utc.getUTCSeconds(), 1]])]);
    if (heading != null) gps.push([16, ascii('M')], [17, rational([[Math.round(heading * 100), 100]])]);
    gps.push([29, ascii(`${utc.getUTCFullYear()}:${p(utc.getUTCMonth() + 1)}:${p(utc.getUTCDate())}`)]);
  }
  const ifd0 = [[0x0131, ascii('Mart Times')], [0x0132, ascii(local)], [0x8769, long(0)]];
  if (gps.length) ifd0.push([0x8825, long(0)]);
  const exifAt = 8 + ifdSize(ifd0), gpsAt = exifAt + ifdSize(exif);
  ifd0[2][1] = long(exifAt);
  if (gps.length) ifd0[3][1] = long(gpsAt);
  const parts = [Uint8Array.from([0x4d, 0x4d, 0, 42, 0, 0, 0, 8]), writeIfd(ifd0, 8), writeIfd(exif, exifAt)];
  if (gps.length) parts.push(writeIfd(gps, gpsAt));
  const len = parts.reduce((s, a) => s + a.length, 0);
  const seg = new Uint8Array(10 + len);
  seg.set([0xff, 0xe1, (len + 8) >> 8, (len + 8) & 255, 0x45, 0x78, 0x69, 0x66, 0, 0]);
  let at = 10;
  for (const a of parts) { seg.set(a, at); at += a.length; }
  return seg;
}

export function insertExif(jpeg, info) {
  const seg = buildExif(info), out = new Uint8Array(jpeg.length + seg.length);
  out.set(jpeg.subarray(0, 2)); out.set(seg, 2); out.set(jpeg.subarray(2), 2 + seg.length);
  return out;
}
